"""Furni pictures for the viewer, made on demand from Habbo's own files.

The viewer ships pictures for the wired boxes and a few furni. For any other floor furni of the catalogue, this
service draws it the first time someone needs it and keeps the result:

- the furni list is Habbo's public furnidata (names in Portuguese, size, colours, the file's revision). It is
  downloaded at most once every LIM["lista_horas"] hours and kept on disk; the viewer gets a trimmed copy for its
  furni menu;
- a furni's pictures come from its .swf on Habbo's image server, drawn with servidor/desenho.py (the same code the
  project's own picture library uses), one PNG per direction and state; the .swf itself is not kept;
- a furni's menu icon is Habbo's own icon file, or, when Habbo has none, a small copy of its picture.

Everything is kept under --pasta and served from there afterwards: Habbo is asked about a furni once, and again
only when Habbo publishes a new revision of it. Nothing about the visitor is kept: not the presets, not addresses.

It only downloads from the two Habbo hosts in HOSTS, only files of furni that are in the furni list, with size and
rate limits, and every PNG it serves was drawn or re-encoded here.

    python mobis.py --pasta PASTA [--porta 8772] [--prefixo /visualizador/api]
    python mobis.py --pasta PASTA --atualizar          (download the furni list now and leave)

    GET <prefixo>/mobis/catalogo       the trimmed furni list (JSON, gzip when the browser takes it)
    GET <prefixo>/mobis/sprite/<cls>   {"nome", "dims", "dir", "dirs": {dir: {state: {"img", "ox", "oy", "w", "h"}}}}
    GET <prefixo>/mobis/icone/<cls>    PNG
    GET <prefixo>/mobis/img/<file>     PNG named in a sprite answer

Needs Pillow. Meant to listen on 127.0.0.1 behind a web server that gives the visitor's address in X-Real-IP.
"""
import argparse
import gzip
import hashlib
import http.client
import io
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

AQUI = os.path.dirname(os.path.abspath(__file__))
if AQUI not in sys.path:
    sys.path.insert(0, AQUI)
from PIL import Image  # noqa: E402

from desenho import extrair  # noqa: E402
from links import Limite  # noqa: E402

FONTE_LISTA = "https://www.habbo.com.br/gamedata/furnidata_json/1"
FONTE_ARQUIVOS = "https://images.habbo.com/dcr/hof_furni/%s/%s"
HOSTS = {"www.habbo.com.br", "images.habbo.com"}
AGENTE = "Mozilla/5.0 (compatible; visualizador)"
VERSAO_DESENHO = 2   # raise it when servidor/desenho.py draws differently: every furni is drawn again
FORMATO_LISTA = 2    # raise it when montar_lista changes: a list stored in an older format is fetched again at once

LIM = {
    "lista": 64 * 1024 * 1024,         # bytes of the furni list download
    "arquivo": 8 * 1024 * 1024,        # bytes of one furni .swf
    "icone": 256 * 1024,               # bytes of one icon download
    "lado_icone": 64,                  # icons are at most this many pixels on each side
    "pasta": 4 * 1024 * 1024 * 1024,   # bytes kept on disk; past that, nothing new is drawn
    "lista_horas": 24,                 # the furni list is downloaded again after this many hours
    "sem_imagem_dias": 7,              # a furni that could not be drawn is tried again after this many days
    "ler_min": 3000,                   # answers per visitor per minute (all of them)
    "desenhar_min": 60,                # furni drawn for one visitor per minute (only those not drawn before)
    "desenhar_todos_min": 300,         # furni drawn per minute, all visitors together
    "icone_min": 400,                  # icons fetched for one visitor per minute (only those not kept yet)
    "icone_todos_min": 1200,
    "simultaneos": 3,                  # furni being drawn at the same time
    "espera": 25,                      # seconds a request waits for a free slot before giving up
}
RE_CLASSE = re.compile(r"^[A-Za-z0-9_.\-]{1,80}(\*[0-9]{1,4})?$")
RE_IMG = re.compile(r"^[0-9a-f]{16}_[0-7]_[0-9]{1,3}\.png$")


class Recusa(Exception):
    def __init__(self, status, erro):
        super().__init__(erro)
        self.status, self.erro = status, erro


class FalhaRede(Exception):
    def __init__(self, motivo, permanente=False):
        super().__init__(motivo)
        self.permanente = permanente   # Habbo said the file does not exist (as opposed to a network hiccup)


class _SemRedirecionar(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):   # redirects are followed by hand, to check where they go
        return None


_ABRIDOR = urllib.request.build_opener(_SemRedirecionar, urllib.request.ProxyHandler({}))


def baixar(url, limite):
    """The bytes at `url`, only from HOSTS over https, at most `limite` of them."""
    for _ in range(4):
        u = urllib.parse.urlsplit(url)
        if u.scheme != "https" or u.hostname not in HOSTS or u.username or u.port not in (None, 443):
            raise FalhaRede("endereço")
        req = urllib.request.Request(url, headers={"User-Agent": AGENTE, "Accept-Encoding": "identity"})
        try:
            with _ABRIDOR.open(req, timeout=20) as r:
                dados = r.read(limite + 1)
            if len(dados) > limite:
                raise FalhaRede("grande", permanente=True)
            return dados
        except urllib.error.HTTPError as e:
            if e.code in (301, 302, 303, 307, 308) and e.headers.get("Location"):
                url = urllib.parse.urljoin(url, e.headers["Location"])
                continue
            raise FalhaRede("http %d" % e.code, permanente=e.code in (403, 404, 410))
        except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as e:
            raise FalhaRede("rede: %s" % type(e).__name__)
    raise FalhaRede("redirecionamentos")


def _texto(v):
    return v.strip() if isinstance(v, str) else ""


def _amostra(partes):
    """The colour a variant shows in the menu: the last colour of its parts that is a real colour."""
    cores = partes.get("color") if isinstance(partes, dict) else None
    for c in reversed(cores if isinstance(cores, list) else []):
        c = _texto(c).lstrip("#").lower()
        if re.fullmatch(r"[0-9a-f]{6}", c):
            return c
    return ""


def montar_lista(furnidata):
    """(itens, catalogo) from Habbo's furnidata JSON.

    itens: {class name: [revision, name, default direction]} for every floor furni, what this service looks up.
    catalogo: what the viewer's furni menu gets: {"versao", "cats": [...], "m": [[base class, name, x, y,
    category index, bc 0/1, default direction, variants, other names], ...]}, where variants is 0 for a furni
    without colours, else [[n, "rrggbb"], ...] (n = 0 is the class without "*n"), and other names lists the
    names some colour variants have that differ from the first one; a tenth value, 1, says that the group's
    colour 0 is spelled "base*0" (some furni exist only that way)."""
    tipos = furnidata.get("roomitemtypes", {}).get("furnitype", []) if isinstance(furnidata, dict) else []
    itens, grupos, cats = {}, {}, []
    for f in tipos if isinstance(tipos, list) else []:
        if not isinstance(f, dict):
            continue
        cls = _texto(f.get("classname"))
        rev = f.get("revision")
        if not RE_CLASSE.match(cls) or not isinstance(rev, int) or isinstance(rev, bool) or rev < 0:
            continue
        nome = _texto(f.get("name"))[:120] or cls
        d = f.get("defaultdir")
        d = d if isinstance(d, int) and not isinstance(d, bool) and 0 <= d <= 7 else 0
        itens[cls] = [rev, nome, d]
        base, _, n = cls.partition("*")
        n = int(n) if n else 0
        cat = _texto(f.get("category"))[:40] or "other"
        if cat not in cats:
            cats.append(cat)
        g = grupos.get(base)
        x, y = f.get("xdim"), f.get("ydim")
        x = x if isinstance(x, int) and 0 < x <= 64 else 1
        y = y if isinstance(y, int) and 0 < y <= 64 else 1
        if g is None:
            g = grupos[base] = {"nome": nome, "n0": n, "x": x, "y": y, "cat": cats.index(cat), "bc": 0, "dir": d,
                                "var": {}, "nomes": [], "zero": set()}
        elif n < g["n0"]:   # the plain class (or the lowest variant) gives the group its name and size
            if g["nome"] not in g["nomes"]:
                g["nomes"].append(g["nome"])
            g.update(nome=nome, n0=n, x=x, y=y, cat=cats.index(cat), dir=d)
        if nome != g["nome"] and nome not in g["nomes"]:
            g["nomes"].append(nome)
        if f.get("bc") is True:
            g["bc"] = 1
        g["var"][n] = _amostra(f.get("partcolors"))
        if n == 0:
            g["zero"].add("*" in cls)
    m = []
    for base, g in grupos.items():
        var = 0 if list(g["var"]) == [0] else [[n, g["var"][n]] for n in sorted(g["var"])]
        nomes = [x for x in g["nomes"] if x != g["nome"]][:12]
        e = [base, g["nome"], g["x"], g["y"], g["cat"], g["bc"], g["dir"], var, nomes]
        if g["zero"] == {True}:   # only "base*0" exists, not "base"
            e.append(1)
        m.append(e)
    m.sort(key=lambda e: (e[1].lower(), e[0]))
    return itens, {"versao": hashlib.sha256(json.dumps(m).encode()).hexdigest()[:12], "cats": cats, "m": m}


def _gravar(caminho, dados):
    with open(caminho + ".tmp", "wb") as arq:
        arq.write(dados)
    os.replace(caminho + ".tmp", caminho)


class Mobis:
    def __init__(self, pasta, buscar=None, atualizar=True):
        self.pasta = os.path.abspath(pasta)
        for sub in ("img", "sprites", "icones"):
            os.makedirs(os.path.join(self.pasta, sub), exist_ok=True)
        self.buscar = buscar or baixar
        self.travas = [threading.RLock() for _ in range(64)]   # one furni is drawn by one request at a time
        self.trava_total = threading.Lock()
        self.desenhando = threading.BoundedSemaphore(LIM["simultaneos"])
        self.ler = Limite(LIM["ler_min"], 60)
        self.desenhar = Limite(LIM["desenhar_min"], 60)
        self.desenhar_todos = Limite(LIM["desenhar_todos_min"], 60)
        self.icone_min = Limite(LIM["icone_min"], 60)
        self.icone_todos = Limite(LIM["icone_todos_min"], 60)
        self.itens, self.catalogo, self.lista_em = {}, None, 0
        self.total = 0
        for raiz, _, nomes in os.walk(self.pasta):
            for nome in nomes:
                caminho = os.path.join(raiz, nome)
                if nome.endswith(".tmp"):
                    os.remove(caminho)
                else:
                    self.total += os.path.getsize(caminho)
        self._ler_lista()
        if atualizar:
            threading.Thread(target=self._manter_lista, daemon=True).start()

    # ---------- the furni list ----------
    def _ler_lista(self):
        try:
            with open(os.path.join(self.pasta, "lista.json"), "rb") as arq:
                d = json.loads(arq.read().decode("utf-8"))
            # an older format still serves until the new list arrives, which the keeper fetches at once
            self._usar_lista(d["itens"], d["catalogo"], d["quando"] if d.get("formato") == FORMATO_LISTA else 0)
        except (OSError, ValueError, KeyError, TypeError):
            pass

    def _usar_lista(self, itens, catalogo, quando):
        bruto = json.dumps(catalogo, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.catalogo = (bruto, gzip.compress(bruto, 9), '"%s"' % catalogo["versao"])
        self.itens, self.lista_em = itens, quando

    def atualizar_lista(self):
        dados = self.buscar(FONTE_LISTA, LIM["lista"])
        itens, catalogo = montar_lista(json.loads(dados.decode("utf-8")))
        if len(itens) < 100:
            raise ValueError("a lista veio quase vazia (%d mobis)" % len(itens))
        quando = time.time()
        _gravar(os.path.join(self.pasta, "lista.json"),
                json.dumps({"formato": FORMATO_LISTA, "quando": quando, "itens": itens, "catalogo": catalogo},
                           ensure_ascii=False).encode("utf-8"))
        self._usar_lista(itens, catalogo, quando)
        return len(itens)

    def _manter_lista(self):
        while True:
            espera = 3600
            if time.time() - self.lista_em > LIM["lista_horas"] * 3600:
                try:
                    n = self.atualizar_lista()
                    sys.stderr.write("%s lista de mobis atualizada: %d mobis\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), n))
                except (FalhaRede, ValueError, OSError) as e:
                    sys.stderr.write("%s lista de mobis não atualizou: %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), e))
                    espera = 300 if not self.itens else 3600
            time.sleep(espera)

    # ---------- helpers ----------
    def _nome(self, cls):
        """The furni's class as the list has it: "x" and "x*0" are the same furni, and Habbo lists only one of them."""
        if isinstance(cls, str) and cls not in self.itens:
            outro = cls[:-2] if cls.endswith("*0") else cls + "*0" if "*" not in cls else None
            if outro and outro in self.itens:
                return outro
        return cls

    def _info(self, cls):
        if not isinstance(cls, str) or not RE_CLASSE.match(cls):
            raise Recusa(404, "nao_existe")
        if not self.itens:
            raise Recusa(503, "carregando")
        info = self.itens.get(cls)
        if info is None:
            raise Recusa(404, "nao_existe")
        return info

    def _chave(self, tipo, cls, rev):
        return hashlib.sha256(("%s|%s|%s|%d" % (tipo, cls, rev, VERSAO_DESENHO)).encode()).hexdigest()[:16]

    def _trava(self, cls):
        # by class name, so a furni's icon and its pictures share one (re-entrant) lock and no request ever holds two
        return self.travas[int(hashlib.sha256(cls.encode()).hexdigest()[:4], 16) % len(self.travas)]

    def _guardar(self, caminho, dados):
        with self.trava_total:
            if self.total + len(dados) > LIM["pasta"]:
                raise Recusa(507, "cheio")
            self.total += len(dados)
        _gravar(caminho, dados)

    def _falhou_ha_pouco(self, caminho):
        try:
            return time.time() - os.stat(caminho).st_mtime < LIM["sem_imagem_dias"] * 86400
        except OSError:
            return False

    # ---------- answers: (status, body bytes or dict, content type, cache seconds) ----------
    def lista(self, ip, gzip_ok, etag=None):
        try:
            if not self.ler.passa(ip):
                raise Recusa(429, "devagar")
            if self.catalogo is None:
                raise Recusa(503, "carregando")
            bruto, comprimido, tag = self.catalogo
            if etag and etag == tag:
                return 304, b"", "application/json", -1, {"ETag": tag}
            extra = {"ETag": tag, "Vary": "Accept-Encoding"}
            if gzip_ok:
                extra["Content-Encoding"] = "gzip"
                return 200, comprimido, "application/json; charset=utf-8", -1, extra
            return 200, bruto, "application/json; charset=utf-8", -1, extra
        except Recusa as e:
            return e.status, {"erro": e.erro}, None, 0, {}

    def sprite(self, cls, ip):
        try:
            if not self.ler.passa(ip):
                raise Recusa(429, "devagar")
            return 200, self._sprite(self._nome(cls), ip), "application/json; charset=utf-8", 86400, {}
        except Recusa as e:
            return e.status, {"erro": e.erro}, None, 0, {}

    def _sprite(self, cls, ip):
        """The furni's sprite entry as JSON bytes, drawn now if it was not drawn before."""
        rev, nome, direcao = self._info(cls)
        chave = self._chave("sprite", cls, rev)
        caminho = os.path.join(self.pasta, "sprites", chave + ".json")
        sem = caminho[:-5] + ".sem"
        if os.path.exists(caminho):
            with open(caminho, "rb") as arq:
                return arq.read()
        if self._falhou_ha_pouco(sem):
            raise Recusa(404, "sem_imagem")
        if not self.desenhar.passa(ip) or not self.desenhar_todos.passa(""):
            raise Recusa(429, "devagar")
        with self._trava(cls):
            if os.path.exists(caminho):   # drawn by another request meanwhile
                with open(caminho, "rb") as arq:
                    return arq.read()
            if not self.desenhando.acquire(timeout=LIM["espera"]):
                raise Recusa(503, "ocupado")
            try:
                base, _, n = cls.partition("*")
                try:
                    swf = self.buscar(FONTE_ARQUIVOS % (rev, base + ".swf"), LIM["arquivo"])
                except FalhaRede as e:
                    if not e.permanente:
                        raise Recusa(502, "habbo")
                    swf = None
                r = None
                if swf is not None:
                    try:
                        r = extrair(swf, base, int(n) if n else None)
                    except Exception:  # noqa: BLE001  (a file this renderer cannot read: no picture)
                        r = None
                if r is None:
                    self._guardar(sem, b"")
                    raise Recusa(404, "sem_imagem")
                dirs = {}
                for d, estados in r["dirs"].items():
                    for s, (im, esq, topo) in estados.items():
                        arquivo = "%s_%d_%d.png" % (chave, d, s)
                        buf = io.BytesIO()
                        im.save(buf, "PNG", optimize=True)
                        self._guardar(os.path.join(self.pasta, "img", arquivo), buf.getvalue())
                        dirs.setdefault(str(d), {})[str(s)] = {"img": arquivo, "ox": esq, "oy": topo,
                                                               "w": im.width, "h": im.height}
                entrada = {"nome": nome, "dims": r["dims"], "dir": direcao, "dirs": dirs}
                dados = json.dumps(entrada, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
                self._guardar(caminho, dados)
                return dados
            finally:
                self.desenhando.release()

    def icone(self, cls, ip):
        try:
            if not self.ler.passa(ip):
                raise Recusa(429, "devagar")
            cls = self._nome(cls)
            rev, _, direcao = self._info(cls)
            chave = self._chave("icone", cls, rev)
            caminho = os.path.join(self.pasta, "icones", chave + ".png")
            sem = caminho[:-4] + ".sem"
            if not os.path.exists(caminho):
                if self._falhou_ha_pouco(sem):
                    raise Recusa(404, "sem_imagem")
                if not self.icone_min.passa(ip) or not self.icone_todos.passa(""):
                    raise Recusa(429, "devagar")
                with self._trava(cls):
                    if not os.path.exists(caminho):
                        png = self._fazer_icone(cls, rev, direcao, ip)
                        if png is None:
                            self._guardar(sem, b"")
                            raise Recusa(404, "sem_imagem")
                        self._guardar(caminho, png)
            with open(caminho, "rb") as arq:
                return 200, arq.read(), "image/png", 7 * 86400, {}
        except Recusa as e:
            return e.status, {"erro": e.erro}, None, 0, {}

    def _fazer_icone(self, cls, rev, direcao, ip):
        base, _, n = cls.partition("*")
        im = None
        try:   # Habbo's own icon: "<base>_icon.png", "<base>_<n>_icon.png" for a colour variant
            dados = self.buscar(FONTE_ARQUIVOS % (rev, "%s%s_icon.png" % (base, "_" + n if n else "")), LIM["icone"])
            im = Image.open(io.BytesIO(dados))
            if im.format != "PNG" or im.width * im.height > 512 * 512:
                im = None
            else:
                im = im.convert("RGBA")
        except FalhaRede as e:
            if not e.permanente:
                raise Recusa(502, "habbo")
        except Exception:  # noqa: BLE001  (not a picture)
            im = None
        if im is None:   # no icon at Habbo: a small copy of the furni's own picture
            try:
                entrada = json.loads(self._sprite(cls, ip).decode("utf-8"))
            except Recusa as e:
                if e.status == 404:
                    return None
                raise
            dirs = entrada["dirs"]
            d = str(direcao) if str(direcao) in dirs else "2" if "2" in dirs else sorted(dirs, key=int)[0]
            img = dirs[d][sorted(dirs[d], key=int)[0]]["img"]
            im = Image.open(os.path.join(self.pasta, "img", img)).convert("RGBA")
        lado = LIM["lado_icone"]
        if im.width > lado or im.height > lado:
            im.thumbnail((lado, lado), Image.LANCZOS)
        buf = io.BytesIO()
        im.save(buf, "PNG", optimize=True)   # re-encoded here: only pixels leave this service
        return buf.getvalue()

    def imagem(self, arquivo, ip):
        try:
            if not self.ler.passa(ip):
                raise Recusa(429, "devagar")
            if not RE_IMG.match(arquivo or ""):
                raise Recusa(404, "nao_existe")
            try:
                with open(os.path.join(self.pasta, "img", arquivo), "rb") as arq:
                    return 200, arq.read(), "image/png", 365 * 86400, {}
            except OSError:
                raise Recusa(404, "nao_existe")
        except Recusa as e:
            return e.status, {"erro": e.erro}, None, 0, {}


class Api:
    """Mix-in for a request handler: answers <prefixo>/mobis/..., leaves any other path to the class it is mixed with."""
    mobis = None
    prefixo = "/api"
    timeout = 30

    def _de_mobis(self):
        return self.path.split("?", 1)[0].startswith(self.prefixo + "/mobis/")

    def _quem(self):
        par = self.client_address[0]
        if par in ("127.0.0.1", "::1"):   # behind the web server: it tells who the visitor is
            return self.headers.get("X-Real-IP", par).strip()[:64] or par
        return par

    def _enviar(self, status, corpo, tipo, cache, extra):
        if isinstance(corpo, dict):
            corpo = json.dumps(corpo).encode("utf-8")
            tipo = "application/json; charset=utf-8"
        self.send_response(status)
        self.send_header("Content-Type", tipo)
        if status != 304:
            self.send_header("Content-Length", str(len(corpo)))
        # cache -1: the browser keeps it but asks each time (a 304 when nothing changed), so a new list shows at once
        self.send_header("Cache-Control", "no-store" if status not in (200, 304) or not cache else "no-cache" if cache < 0 else
                         "public, max-age=%d%s" % (cache, ", immutable" if cache >= 365 * 86400 else ""))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'none'")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        for k, v in extra.items():
            self.send_header(k, v)
        BaseHTTPRequestHandler.end_headers(self)   # only these headers, whatever the class it is mixed with adds
        if status != 304 and self.command != "HEAD":
            self.wfile.write(corpo)

    def do_GET(self):
        if not self._de_mobis():
            return super().do_GET()
        resto = self.path.split("?", 1)[0][len(self.prefixo + "/mobis/"):]
        partes = resto.split("/")
        ip = self._quem()
        if partes == ["catalogo"]:
            gz = "gzip" in self.headers.get("Accept-Encoding", "")
            return self._enviar(*self.mobis.lista(ip, gz, self.headers.get("If-None-Match")))
        if len(partes) == 2 and partes[0] in ("sprite", "icone", "img"):
            alvo = urllib.parse.unquote(partes[1])
            if partes[0] == "sprite":
                return self._enviar(*self.mobis.sprite(alvo, ip))
            if partes[0] == "icone":
                return self._enviar(*self.mobis.icone(alvo, ip))
            return self._enviar(*self.mobis.imagem(alvo, ip))
        self._enviar(404, {"erro": "nao_existe"}, None, 0, {})

    def log_message(self, formato, *args):   # one line per request, without the visitor's address
        if self._de_mobis():
            sys.stderr.write("%s %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), formato % args))
        else:
            super().log_message(formato, *args)


class _SoApi(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_error(404)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--pasta", required=True, help="where the furni list and the pictures are kept (outside the site)")
    ap.add_argument("--porta", type=int, default=8772)
    ap.add_argument("--prefixo", default="/visualizador/api", help="path the web server passes on to this service")
    ap.add_argument("--atualizar", action="store_true", help="download the furni list now and leave")
    args = ap.parse_args()
    if args.atualizar:
        print("mobis na lista:", Mobis(args.pasta, atualizar=False).atualizar_lista())
        return
    mobis = Mobis(args.pasta)
    handler = type("Servico", (Api, _SoApi), {"mobis": mobis, "prefixo": args.prefixo.rstrip("/")})
    with ThreadingHTTPServer(("127.0.0.1", args.porta), handler) as srv:
        print("mobis em http://127.0.0.1:%d%s/mobis/ (pasta %s, %d mobis na lista)"
              % (args.porta, args.prefixo, mobis.pasta, len(mobis.itens)), flush=True)
        srv.serve_forever()


if __name__ == "__main__":
    main()
