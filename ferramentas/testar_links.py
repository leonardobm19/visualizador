"""Tests the short-link service (servidor/links.py) through real HTTP requests, on a free local port and in a
temporary folder: what it must accept, and everything it must refuse.

    python visualizador/ferramentas/testar_links.py
"""
import base64
import http.client
import json
import os
import sys
import tempfile
import threading
import time
import zlib
from http.server import ThreadingHTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "servidor"))
import links  # noqa: E402


def w1(obj=None, cru=None):
    dados = cru if cru is not None else json.dumps(obj).encode("utf-8")
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return base64.urlsafe_b64encode(c.compress(dados) + c.flush()).decode().rstrip("=")


def pacote(n=3, **extra):
    p = {"formato": "visualizador-wired/1", "titulo": "teste",
         "preset": {"f": [[i + 1, "wf_act_show_message", i, 0, 0, 0, i] for i in range(n)],
                    "w": {"effects": [{"wiredId": i + 1, "options": [0], "config": "oi %d" % i} for i in range(n)]}}}
    p.update(extra)
    return p


def main():
    falhas = []
    with tempfile.TemporaryDirectory() as pasta:
        servico = links.Links(pasta)
        handler = type("Teste", (links.Api, links._SoApi), {"links": servico, "prefixo": "/v/api", "log_message": lambda *a: None})
        srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        porta = srv.server_address[1]

        def pedir(metodo, caminho, corpo=None, cab=None, ip="10.0.0.1"):
            c = http.client.HTTPConnection("127.0.0.1", porta, timeout=20)
            h = {"X-Real-IP": ip}
            if metodo == "POST":
                h.update({"Content-Type": "text/plain", "X-Requested-With": "visualizador"})
            h.update(cab or {})
            c.request(metodo, caminho, body=corpo, headers=h)
            r = c.getresponse()
            dados = r.read()
            c.close()
            try:
                return r.status, json.loads(dados), r
            except ValueError:
                return r.status, None, r

        def espera(nome, obtido, status, erro=None):
            if obtido[0] != status or (erro and (obtido[1] or {}).get("erro") != erro):
                falhas.append("%s: veio %s %s, esperava %s %s" % (nome, obtido[0], obtido[1], status, erro or ""))

        bom = w1(pacote())
        a = pedir("POST", "/v/api/links", bom)
        espera("criar", a, 201)
        ident = (a[1] or {}).get("id", "")
        if not links.RE_ID.match(ident):
            falhas.append("id fora do formato: %r" % ident)
        if a[2].getheader("Content-Type") != "application/json; charset=utf-8" or a[2].getheader("X-Content-Type-Options") != "nosniff":
            falhas.append("cabeçalhos da resposta: %s" % a[2].getheaders())
        b = pedir("POST", "/v/api/links", bom)
        espera("criar de novo", b, 200)
        if (b[1] or {}).get("id") != ident:
            falhas.append("o mesmo preset ganhou outro id")
        r = pedir("GET", "/v/api/links/" + ident)
        espera("ler", r, 200)
        if (r[1] or {}).get("w1") != bom:
            falhas.append("o texto lido não é o que foi guardado")
        guardados = [os.path.join(d, n) for d, _, ns in os.walk(pasta) for n in ns]
        if len(guardados) != 1 or open(guardados[0], "rb").read() != bom.encode():
            falhas.append("arquivos na pasta: %s" % guardados)

        # everything that must be refused (each from its own address, so the per-visitor limit does not interfere)
        api = pacote()
        api["preset"]["f"].append([9, "wf_xtra_var_web_api", 5, 0, 0, 0, 0])
        api["preset"]["w"]["addons"] = [{"wiredId": 9, "options": [0], "config": "LEITURA\tESCRITA"}]
        sem = pacote()
        sem["preset"]["f"].append([9, "wf_xtra_var_web_api", 5, 0, 0, 0, 0])
        sem["preset"]["w"]["addons"] = [{"wiredId": 9, "options": [0]}]
        fundo = pacote()
        x = fundo
        for _ in range(40):
            x["a"] = {}
            x = x["a"]
        casos = [
            ("vazio", "", 400, "vazio"),
            ("caracteres fora do alfabeto", bom + "<script>", 400, "caracteres"),
            ("não é deflate", "AAAA" * 50, 422, "formato"),
            ("deflate cortado", bom[: len(bom) // 2], 422, "formato"),
            ("não é JSON", w1(cru=b"<html><script>alert(1)</script>"), 422, "formato"),
            ("JSON com NaN", w1(cru=b'{"preset": {"f": [], "w": {}}, "x": NaN}'), 422, "formato"),
            ("lista em vez de pacote", w1([1, 2, 3]), 422, "pacote"),
            ("sem preset", w1({"titulo": "x"}), 422, "pacote"),
            ("mobi com HTML no nome da classe", w1(pacote(preset={"f": [[1, "<img src=x>", 0, 0, 0, 0]], "w": {}})), 422, "mobi"),
            ("mobi fora do chão", w1(pacote(preset={"f": [[1, "wf_act_x", 5000, 0, 0, 0]], "w": {}})), 422, "mobi"),
            ("caixa que não é objeto", w1(pacote(preset={"f": [], "w": {"effects": ["x"]}})), 422, "caixa"),
            ("texto de 10.001 caracteres", w1(pacote(descricao="a" * 10001)), 422, "texto"),
            ("campo __proto__", w1(cru=b'{"preset": {"f": [], "w": {}}, "__proto__": {"a": 1}}'), 422, "campo"),
            ("aninhado demais", w1(fundo), 413, "grande"),
            ("bomba: 9 MB de zeros", w1(cru=b'{"preset": {"f": [], "w": {}}, "x": "' + b"0" * (9 * 1024 * 1024) + b'"}'), 413, "grande"),
            ("caixa Web API com chaves", w1(api), 422, "chaves"),
        ]
        for i, (nome, corpo, status, erro) in enumerate(casos):
            espera(nome, pedir("POST", "/v/api/links", corpo, ip="10.1.0.%d" % i), status, erro)
        espera("caixa Web API sem chaves", pedir("POST", "/v/api/links", w1(sem), ip="10.2.0.1"), 201)
        espera("maior que o limite", pedir("POST", "/v/api/links", "A" * (links.LIM["texto"] + 1), ip="10.2.0.2"), 413, "grande")
        espera("sem o cabeçalho do site", pedir("POST", "/v/api/links", bom, cab={"X-Requested-With": ""}, ip="10.2.0.3"), 403, "origem")
        for nome, caminho in [("id com ../", "/v/api/links/..%2F..%2Fetc%2Fpasswd"), ("id com ponto", "/v/api/links/../../x"),
                              ("id curto", "/v/api/links/abc"), ("id que não existe", "/v/api/links/AAAAAAAAAA"),
                              ("fora do prefixo", "/outra/coisa"), ("a pasta", "/v/api/links/"), ("a lista", "/v/api/links")]:
            espera(nome, pedir("GET", caminho, ip="10.3.0.1"), 404)
        espera("POST em outro caminho", pedir("POST", "/v/api/outro", bom, ip="10.3.0.2"), 404)
        r = pedir("PUT", "/v/api/links/" + ident, bom, ip="10.3.0.3")
        if r[0] not in (405, 501):
            falhas.append("PUT: veio %s" % r[0])
        r = pedir("DELETE", "/v/api/links/" + ident, ip="10.3.0.3")
        if r[0] not in (405, 501):
            falhas.append("DELETE: veio %s" % r[0])
        espera("continua lá depois de tudo", pedir("GET", "/v/api/links/" + ident, ip="10.3.0.4"), 200)
        if len([n for d, _, ns in os.walk(pasta) for n in ns]) != 2:
            falhas.append("um pedido recusado deixou arquivo na pasta")

        # per-visitor limit
        vezes = [pedir("POST", "/v/api/links", w1(pacote(titulo="t%d" % i)), ip="10.4.0.1")[0] for i in range(links.LIM["criar_min"] + 2)]
        if vezes.count(201) != links.LIM["criar_min"] or vezes[-1] != 429:
            falhas.append("limite por visitante: %s" % vezes)
        espera("outro visitante não é afetado", pedir("POST", "/v/api/links", w1(pacote(titulo="outro")), ip="10.4.0.2"), 201)

        # full folder, then old links removed
        antes = links.LIM["pasta"]
        links.LIM["pasta"] = servico.total + 10
        espera("pasta cheia", pedir("POST", "/v/api/links", w1(pacote(titulo="cheio")), ip="10.5.0.1"), 507, "cheio")
        links.LIM["pasta"] = antes
        velho = time.time() - (links.LIM["dias"] + 1) * 86400
        os.utime(servico._caminho(ident), (velho, velho))
        servico.limpar()
        espera("link que ninguém abriu em um ano", pedir("GET", "/v/api/links/" + ident, ip="10.5.0.2"), 404)
        srv.shutdown()

    print("links curtos: %d falha(s)" % len(falhas))
    for f in falhas:
        print("  ", f)
    sys.exit(1 if falhas else 0)


if __name__ == "__main__":
    main()
