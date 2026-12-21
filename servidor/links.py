"""Short links for the viewer: keeps the text of a share link and gives back a short id.

The viewer's share link carries the whole preset after "#w1=" (compact JSON, deflate-raw, base64url). This service
stores that text and answers with an id, so "…/#s=<id>" opens the same preset. It is the only part of the project
that receives anything from visitors, so it is strict about what it takes:

- only the w1 alphabet, up to LIM["texto"] characters, and it must unpack (to at most LIM["aberto"] bytes) into JSON
  shaped like a viewer package; the browser validates everything again when the link is opened;
- a package where the Web API box still has settings (the room's API keys) is refused;
- the text is kept as data, in a file named by an id made here, and only ever sent back inside JSON;
- limits per visitor and for the whole folder, and links nobody opens for LIM["dias"] days are removed.

    python links.py --pasta PASTA [--porta 8771] [--prefixo /visualizador/api]

    POST <prefixo>/links        body: the w1 text (text/plain), header X-Requested-With: visualizador
                                -> 201 or 200 {"id": "..."}
    GET  <prefixo>/links/<id>   -> 200 {"w1": "..."}

Only the standard library. Meant to listen on 127.0.0.1 behind a web server that gives the visitor's address in
X-Real-IP. To take a link down: python links.py --pasta PASTA --apagar ID
"""
import argparse
import base64
import collections
import hashlib
import json
import os
import re
import sys
import threading
import time
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LIM = {
    "texto": 400_000,            # characters of w1 text (the largest real room so far takes 49,000)
    "aberto": 8 * 1024 * 1024,   # bytes it may unpack to
    "furni": 20_000,             # the same limits the viewer has
    "string": 10_000,
    "chave": 200,
    "nos": 1_500_000,            # values in the whole JSON
    "fundo": 16,                 # nesting
    "pasta": 300 * 1024 * 1024,  # bytes kept on disk, all links together
    "dias": 365,                 # a link nobody opened for this long is removed
    "criar_min": 10,             # new links per visitor, per minute and per day
    "criar_dia": 100,
    "criar_todos_min": 120,      # new links per minute, all visitors together
    "ler_min": 240,              # links opened per visitor per minute
}
RE_W1 = re.compile(r"^[A-Za-z0-9_-]+$")
RE_ID = re.compile(r"^[A-Za-z0-9]{10,16}$")
RE_CLASSE = re.compile(r"^[A-Za-z0-9_*.\-]{1,80}$")
CLS_API = "wf_xtra_var_web_api"
B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"


class Recusa(Exception):
    def __init__(self, status, erro):
        super().__init__(erro)
        self.status, self.erro = status, erro


def _inteiro(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _numero(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _nada_de_constantes(nome):   # NaN, Infinity: not JSON
    raise ValueError(nome)


def conferir(texto):
    """Raises Recusa unless `texto` is a w1 text that unpacks into something shaped like a viewer package."""
    if not isinstance(texto, str) or not texto:
        raise Recusa(400, "vazio")
    if len(texto) > LIM["texto"]:
        raise Recusa(413, "grande")
    if not RE_W1.match(texto):
        raise Recusa(400, "caracteres")
    try:
        cru = base64.urlsafe_b64decode(texto + "=" * (-len(texto) % 4))
        d = zlib.decompressobj(-15)
        aberto = d.decompress(cru, LIM["aberto"] + 1)
    except Exception:
        raise Recusa(422, "formato")
    if len(aberto) > LIM["aberto"] or d.unconsumed_tail:
        raise Recusa(413, "grande")
    if not d.eof or d.unused_data:
        raise Recusa(422, "formato")
    try:
        pac = json.loads(aberto.decode("utf-8"), parse_constant=_nada_de_constantes)
    except (ValueError, RecursionError):
        raise Recusa(422, "formato")

    nos = 0
    pilha = [(pac, 0)]
    while pilha:   # sizes, without recursion
        v, fundo = pilha.pop()
        nos += 1
        if nos > LIM["nos"] or fundo > LIM["fundo"]:
            raise Recusa(413, "grande")
        if isinstance(v, str):
            if len(v) > LIM["string"]:
                raise Recusa(422, "texto")
        elif isinstance(v, dict):
            for k, x in v.items():
                if len(k) > LIM["chave"] or k == "__proto__":
                    raise Recusa(422, "campo")
                pilha.append((x, fundo + 1))
        elif isinstance(v, list):
            pilha.extend((x, fundo + 1) for x in v)

    if not isinstance(pac, dict) or not isinstance(pac.get("preset"), dict):
        raise Recusa(422, "pacote")
    f, w = pac["preset"].get("f", []), pac["preset"].get("w", {})
    if not isinstance(f, list) or not isinstance(w, dict) or len(f) > LIM["furni"]:
        raise Recusa(422, "pacote")
    api = set()
    for r in f:   # [id, className, x, y, z, rotation, name number?, other fields?]
        if not (isinstance(r, list) and 6 <= len(r) <= 8 and _inteiro(r[0]) and isinstance(r[1], str)
                and RE_CLASSE.match(r[1]) and _inteiro(r[2]) and 0 <= r[2] <= 199 and _inteiro(r[3])
                and 0 <= r[3] <= 199 and _numero(r[4]) and _inteiro(r[5]) and 0 <= r[5] <= 7):
            raise Recusa(422, "mobi")
        if r[1] == CLS_API:
            api.add(r[0])
    for lista in w.values():
        if isinstance(lista, dict):
            continue
        if not isinstance(lista, list) or not all(isinstance(e, dict) for e in lista):
            raise Recusa(422, "caixa")
        if any(e.get("wiredId") in api and e.get("config") for e in lista):
            raise Recusa(422, "chaves")   # the room's API keys: the viewer never sends them
    return texto


class Limite:
    """At most `n` events per `janela` seconds for each key (a visitor's address)."""

    def __init__(self, n, janela):
        self.n, self.janela = n, janela
        self.vistos = {}
        self.trava = threading.Lock()

    def passa(self, chave, agora=None):
        agora = time.time() if agora is None else agora
        with self.trava:
            fila = self.vistos.get(chave)
            if fila is None:
                if len(self.vistos) > 50_000:   # forget everyone whose window is over
                    self.vistos = {k: q for k, q in self.vistos.items() if q and agora - q[-1] < self.janela}
                fila = self.vistos[chave] = collections.deque()
            while fila and agora - fila[0] >= self.janela:
                fila.popleft()
            if len(fila) >= self.n:
                return False
            fila.append(agora)
            return True


class Links:
    def __init__(self, pasta):
        self.pasta = os.path.abspath(pasta)
        os.makedirs(self.pasta, exist_ok=True)
        self.trava = threading.Lock()
        self.criar_min = Limite(LIM["criar_min"], 60)
        self.criar_dia = Limite(LIM["criar_dia"], 86400)
        self.criar_todos = Limite(LIM["criar_todos_min"], 60)
        self.ler_min = Limite(LIM["ler_min"], 60)
        self.ultima_limpeza = 0
        self.total = 0
        self.limpar()

    def _caminho(self, ident):
        if not RE_ID.match(ident):   # the only thing that ever reaches the file system from a visitor
            raise Recusa(404, "nao_existe")
        return os.path.join(self.pasta, ident[:2], ident)

    def limpar(self, agora=None):
        """Removes links nobody opened for LIM['dias'] days and counts what is left."""
        agora = time.time() if agora is None else agora
        self.ultima_limpeza = agora
        total = 0
        for raiz, _, nomes in os.walk(self.pasta):
            for nome in nomes:
                caminho = os.path.join(raiz, nome)
                try:
                    st = os.stat(caminho)
                    if nome.endswith(".tmp") or agora - st.st_mtime > LIM["dias"] * 86400:
                        os.remove(caminho)
                    else:
                        total += st.st_size
                except OSError:
                    pass
        self.total = total

    def criar(self, texto, ip):
        try:
            if not self.criar_min.passa(ip) or not self.criar_dia.passa(ip) or not self.criar_todos.passa(""):
                raise Recusa(429, "devagar")
            conferir(texto)
            dados = texto.encode("ascii")
            resumo = hashlib.sha256(dados).digest()
            n = int.from_bytes(resumo[:12], "big")
            base = ""
            while len(base) < 16:
                n, r = divmod(n, 62)
                base += B62[r]
            with self.trava:
                if time.time() - self.ultima_limpeza > 3600:
                    self.limpar()
                for tamanho in (10, 13, 16):   # the same preset gets the same id; a longer one only if two collide
                    ident = base[:tamanho]
                    caminho = self._caminho(ident)
                    if not os.path.exists(caminho):
                        break
                    with open(caminho, "rb") as arq:
                        if arq.read() == dados:
                            os.utime(caminho, None)
                            return 200, {"id": ident}
                else:
                    raise Recusa(507, "cheio")
                if self.total + len(dados) > LIM["pasta"]:
                    self.limpar()
                    if self.total + len(dados) > LIM["pasta"]:
                        raise Recusa(507, "cheio")
                os.makedirs(os.path.dirname(caminho), exist_ok=True)
                with open(caminho + ".tmp", "wb") as arq:
                    arq.write(dados)
                os.replace(caminho + ".tmp", caminho)
                self.total += len(dados)
            return 201, {"id": ident}
        except Recusa as e:
            return e.status, {"erro": e.erro}

    def ler(self, ident, ip):
        try:
            if not self.ler_min.passa(ip):
                raise Recusa(429, "devagar")
            caminho = self._caminho(ident)
            try:
                with open(caminho, "rb") as arq:
                    dados = arq.read()
                if time.time() - os.stat(caminho).st_mtime > 86400:   # "opened today" is enough to keep it
                    os.utime(caminho, None)
            except OSError:
                raise Recusa(404, "nao_existe")
            return 200, {"w1": dados.decode("ascii")}
        except Recusa as e:
            return e.status, {"erro": e.erro}

    def apagar(self, ident):
        with self.trava:
            caminho = self._caminho(ident)
            tamanho = os.path.getsize(caminho)
            os.remove(caminho)
            self.total -= tamanho


class Api:
    """Mix-in for a request handler: answers <prefixo>/links, leaves any other path to the class it is mixed with."""
    links = None
    prefixo = "/api"
    timeout = 15   # seconds a connection may stay silent

    def _da_api(self):
        return self.path.split("?", 1)[0].startswith(self.prefixo + "/")

    def _visitante(self):
        par = self.client_address[0]
        if par in ("127.0.0.1", "::1"):   # behind the web server: it tells who the visitor is
            return self.headers.get("X-Real-IP", par).strip()[:64] or par
        return par

    def _responder(self, status, corpo):
        dados = json.dumps(corpo).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(dados)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'")
        BaseHTTPRequestHandler.end_headers(self)   # only these headers, whatever the class it is mixed with adds
        self.wfile.write(dados)

    def do_GET(self):
        if not self._da_api():
            return super().do_GET()
        m = re.match(r"^/links/([^/?]+)$", self.path.split("?", 1)[0][len(self.prefixo):])
        if not m:
            return self._responder(404, {"erro": "nao_existe"})
        self._responder(*self.links.ler(m.group(1), self._visitante()))

    def do_POST(self):
        if self.path.split("?", 1)[0] != self.prefixo + "/links":
            return self._responder(404, {"erro": "nao_existe"})
        # a page of another site cannot send this header without asking first, and nothing here answers that question
        if self.headers.get("X-Requested-With") != "visualizador":
            return self._responder(403, {"erro": "origem"})
        tamanho = self.headers.get("Content-Length", "")
        if not tamanho.isdigit():
            return self._responder(411, {"erro": "tamanho"})
        if int(tamanho) > LIM["texto"]:
            self.close_connection = True
            return self._responder(413, {"erro": "grande"})
        try:
            texto = self.rfile.read(int(tamanho)).decode("ascii")
        except (UnicodeDecodeError, OSError):
            return self._responder(400, {"erro": "caracteres"})
        self._responder(*self.links.criar(texto, self._visitante()))

    def log_message(self, formato, *args):   # one line per request, without the visitor's address
        if self._da_api():
            sys.stderr.write("%s %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), formato % args))
        else:
            super().log_message(formato, *args)


class _SoApi(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_error(404)

    do_HEAD = do_GET


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--pasta", required=True, help="where the links are kept (outside the site's folder)")
    ap.add_argument("--porta", type=int, default=8771)
    ap.add_argument("--prefixo", default="/visualizador/api", help="path the web server passes on to this service")
    ap.add_argument("--apagar", metavar="ID", help="remove one link and leave")
    args = ap.parse_args()
    links = Links(args.pasta)
    if args.apagar:
        try:
            links.apagar(args.apagar)
        except (Recusa, OSError):
            sys.exit("não há link com esse id")
        print("apagado:", args.apagar)
        return
    handler = type("Servico", (Api, _SoApi), {"links": links, "prefixo": args.prefixo.rstrip("/")})
    with ThreadingHTTPServer(("127.0.0.1", args.porta), handler) as srv:
        print("links curtos em http://127.0.0.1:%d%s/links (pasta %s, %d bytes guardados)"
              % (args.porta, args.prefixo, links.pasta, links.total), flush=True)
        srv.serve_forever()


if __name__ == "__main__":
    main()
