"""Tests the furni picture service (servidor/mobis.py) without the network and without Habbo's files: the furni
here is a small .swf this script writes itself, and "Habbo" is a dictionary of answers.

    python -I visualizador/ferramentas/testar_mobis.py
"""
import gzip
import io
import json
import os
import shutil
import struct
import sys
import tempfile
import threading
import urllib.request
import zlib
from http.server import ThreadingHTTPServer

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(RAIZ, "servidor"))
import mobis  # noqa: E402
from PIL import Image  # noqa: E402

falhas = []
feitas = [0]


def confere(cond, nome):
    feitas[0] += 1
    if not cond:
        falhas.append(nome)
        print("FALHOU:", nome)


# ---------- a furni .swf written here ----------
def _tag(codigo, dados):
    if len(dados) < 63:
        return struct.pack("<H", (codigo << 6) | len(dados)) + dados
    return struct.pack("<HI", (codigo << 6) | 0x3F, len(dados)) + dados


def swf_de(cls):
    """A 2x1 furni with one layer, drawn in directions 2 and 4, and colour variant 1 painting layer 0 red."""
    simbolos, tags, cid = [], [], 1
    w, h = 12, 8
    pix = bytes([255, 255, 255, 255]) * (w * h)   # ARGB: opaque white
    for d in (2, 4):
        tags.append(_tag(36, struct.pack("<HBHH", cid, 5, w, h) + zlib.compress(pix)))
        simbolos.append((cid, "%s_%s_64_a_%d_0" % (cls, cls, d)))
        cid += 1
    xmls = {
        "assets": '<assets><asset name="%s_64_a_2_0" x="6" y="20"/><asset name="%s_64_a_4_0" x="6" y="20"/></assets>' % (cls, cls),
        "visualization": '<visualizationData><graphics><visualization size="64" layerCount="1" angle="45">'
                         '<directions><direction id="2"/><direction id="4"/></directions>'
                         '<colors><color id="1"><colorLayer id="0" color="FF0000"/></color></colors>'
                         '</visualization></graphics></visualizationData>',
        "logic": '<objectData type="%s"><model><dimensions x="2" y="1" z="1.25"/></model></objectData>' % cls,
    }
    for nome, txt in xmls.items():
        tags.append(_tag(87, struct.pack("<HI", cid, 0) + txt.encode()))
        simbolos.append((cid, "%s_%s_%s" % (cls, cls, nome)))
        cid += 1
    corpo = struct.pack("<H", len(simbolos)) + b"".join(struct.pack("<H", c) + n.encode() + b"\0" for c, n in simbolos)
    tags.append(_tag(76, corpo))
    tags.append(_tag(0, b""))
    resto = bytes([0]) + struct.pack("<HH", 24 << 8, 1) + b"".join(tags)   # RECT with no bits, frame rate, count
    return b"FWS" + bytes([10]) + struct.pack("<I", 8 + len(resto)) + resto


def swf_luz(cls):
    """A lamp: body a (one picture under two names, frames 0 and 1), light b (ink ADD: black square with a red
    centre), flame c (only frame 1). Colour 0 paints the body blue. State 0 asks for c frame 0, which is missing."""
    def px(w, h, f):
        return b"".join(bytes(f(x, y)) for y in range(h) for x in range(w))
    branco = px(12, 8, lambda x, y: (255, 255, 255, 255))
    luz = px(10, 10, lambda x, y: (255, 255, 0, 0) if (x, y) == (5, 5) else (255, 0, 0, 0))   # ARGB
    chama = px(4, 4, lambda x, y: (255, 255, 255, 0))
    imagens = [(["a_2_0", "a_2_1"], 12, 8, branco), (["b_2_0"], 10, 10, luz), (["c_2_1"], 4, 4, chama)]
    simbolos, tags, cid = [], [], 1
    for nomes, w, h, pix in imagens:
        tags.append(_tag(36, struct.pack("<HBHH", cid, 5, w, h) + zlib.compress(pix)))
        simbolos += [(cid, "%s_%s_64_%s" % (cls, cls, n)) for n in nomes]
        cid += 1
    pos = {"a_2_0": (6, 20), "a_2_1": (6, 20), "b_2_0": (5, 30), "c_2_1": (2, 40)}
    xmls = {
        "assets": "<assets>%s</assets>" % "".join('<asset name="%s_64_%s" x="%d" y="%d"/>' % (cls, n, x, y)
                                                  for n, (x, y) in pos.items()),
        "visualization": '<visualizationData><graphics><visualization size="64" layerCount="3" angle="45">'
                         '<layers><layer id="1" ink="ADD"/></layers><directions><direction id="2"/></directions>'
                         '<colors><color id="0"><colorLayer id="0" color="0000FF"/></color></colors><animations>'
                         '<animation id="0"><animationLayer id="0"><frameSequence><frame id="0"/></frameSequence></animationLayer>'
                         '<animationLayer id="1"><frameSequence><frame id="0"/></frameSequence></animationLayer>'
                         '<animationLayer id="2"><frameSequence><frame id="0"/></frameSequence></animationLayer></animation>'
                         '<animation id="1"><animationLayer id="0"><frameSequence><frame id="1"/></frameSequence></animationLayer>'
                         '<animationLayer id="2"><frameSequence><frame id="1"/></frameSequence></animationLayer></animation>'
                         '</animations></visualization></graphics></visualizationData>',
        "logic": '<objectData type="%s"><model><dimensions x="1" y="1" z="0"/></model></objectData>' % cls,
    }
    for nome, txt in xmls.items():
        tags.append(_tag(87, struct.pack("<HI", cid, 0) + txt.encode()))
        simbolos.append((cid, "%s_%s_%s" % (cls, cls, nome)))
        cid += 1
    corpo = struct.pack("<H", len(simbolos)) + b"".join(struct.pack("<H", c) + n.encode() + b"\0" for c, n in simbolos)
    tags.append(_tag(76, corpo))
    tags.append(_tag(0, b""))
    resto = bytes([0]) + struct.pack("<HH", 24 << 8, 1) + b"".join(tags)
    return b"FWS" + bytes([10]) + struct.pack("<I", 8 + len(resto)) + resto


def testar_desenho():
    """The drawing rules that real furni showed wrong: colour 0, a frame the file lacks, ADD light, shared pictures."""
    import desenho
    swf = swf_luz("teste_luz")
    r = desenho.extrair(swf, "teste_luz")
    e = r["dirs"].get(2, {}) if r else {}
    confere(sorted(e) == [0, 1], "desenho: estados 0 e 1")
    if sorted(e) != [0, 1]:
        return

    def cor(st, x, y):   # the colour at a point given relative to the furni's anchor
        im, esq, topo = e[st]
        if not (0 <= x - esq < im.width and 0 <= y - topo < im.height):
            return None
        return im.getpixel((x - esq, y - topo))
    confere(cor(0, 0, -15) == (255, 255, 255, 255), "desenho: corpo branco sem cor")
    confere(cor(0, 0, -25) == (255, 0, 0, 255), "desenho: luz somada (ADD) aparece")
    confere(cor(0, -4, -29) in (None, (0, 0, 0, 0)) or cor(0, -4, -29)[3] == 0, "desenho: fundo preto da luz fica transparente")
    confere(e[0][2] > -36, "desenho: quadro que o arquivo não tem não é desenhado (sem chama no estado 0)")
    confere(e[1][2] == -40 and cor(1, 0, -38) == (255, 255, 0, 255), "desenho: chama no estado 1")
    confere(cor(1, 0, -15) == (255, 255, 255, 255), "desenho: imagem com dois nomes serve aos dois quadros")
    r0 = desenho.extrair(swf, "teste_luz", 0)
    im, esq, topo = r0["dirs"][2][0]
    confere(im.getpixel((0 - esq, -15 - topo)) == (0, 0, 255, 255), "desenho: a cor 0 também pinta")


def png(w, h, cor):
    buf = io.BytesIO()
    Image.new("RGBA", (w, h), cor).save(buf, "PNG")
    return buf.getvalue()


def furnidata():
    tipos = [
        {"classname": "teste_cubo", "name": "Cubo de Teste", "revision": 7, "xdim": 2, "ydim": 1, "category": "table",
         "defaultdir": 4, "bc": True, "partcolors": {"color": ["0"]}},
        {"classname": "teste_cubo*1", "name": "Cubo de Teste", "revision": 7, "xdim": 2, "ydim": 1, "category": "table",
         "partcolors": {"color": ["#ffffff", "#ff0000"]}},
        {"classname": "teste_cubo*2", "name": "Cubo Azul", "revision": 7, "xdim": 2, "ydim": 1, "category": "table",
         "partcolors": {"color": ["#0000ff"]}},
        {"classname": "teste_zero*0", "name": "Só com asterisco", "revision": 5},   # Habbo lists some furni only as base*0
        {"classname": "teste_zero*1", "name": "Só com asterisco", "revision": 5},
        {"classname": "teste_quebrado", "name": "Quebrado", "revision": 3},
        {"classname": "teste_sumiu", "name": "Sumiu", "revision": 3},
        {"classname": "teste_rede", "name": "Rede", "revision": 3},
        {"classname": "../lista", "name": "Mau", "revision": 1},
        {"classname": "teste_mau_nome", "name": "<img src=x onerror=alert(1)>", "revision": 2},
    ] + [{"classname": "enchimento_%d" % i, "name": "Enchimento %d" % i, "revision": 1} for i in range(120)]
    return {"roomitemtypes": {"furnitype": tipos}, "wallitemtypes": {"furnitype": [{"classname": "parede_x", "revision": 1}]}}


class Habbo:
    def __init__(self):
        self.pedidos = []
        self.trava = threading.Lock()
        base = "https://images.habbo.com/dcr/hof_furni/"
        self.arquivos = {
            mobis.FONTE_LISTA: json.dumps(furnidata()).encode(),
            base + "7/teste_cubo.swf": swf_de("teste_cubo"),
            base + "7/teste_cubo_icon.png": png(20, 16, (10, 200, 10, 255)),
            base + "5/teste_zero.swf": swf_de("teste_zero"),
            base + "3/teste_quebrado.swf": b"isto nao e um swf",
            base + "2/teste_mau_nome.swf": swf_de("teste_mau_nome"),
        }

    def __call__(self, url, limite):
        with self.trava:
            self.pedidos.append(url)
        if url.endswith("teste_rede.swf"):
            raise mobis.FalhaRede("rede")
        if url not in self.arquivos:
            raise mobis.FalhaRede("http 404", permanente=True)
        dados = self.arquivos[url]
        if len(dados) > limite:
            raise mobis.FalhaRede("grande", permanente=True)
        return dados


def main():
    testar_desenho()
    pasta = tempfile.mkdtemp(prefix="vw-mobis-teste-")
    hab = Habbo()
    m = mobis.Mobis(pasta, buscar=hab, atualizar=False)

    # the list
    confere(m.sprite("teste_cubo", "a")[0] == 503, "sem lista: 503")
    confere(m.lista("a", False)[0] == 503, "sem lista: catálogo 503")
    confere(m.atualizar_lista() == 129, "lista: só os mobis de chão com nome de classe válido")
    itens, cat = mobis.montar_lista(furnidata())
    grupo = next(e for e in cat["m"] if e[0] == "teste_cubo")
    confere(grupo[1:7] == ["Cubo de Teste", 2, 1, cat["cats"].index("table"), 1, 4], "lista: grupo do cubo")
    confere(grupo[7] == [[0, ""], [1, "ff0000"], [2, "0000ff"]], "lista: variações de cor")
    confere(grupo[8] == ["Cubo Azul"], "lista: nome diferente de uma variação")
    confere("parede_x" not in itens and "../lista" not in itens, "lista: sem mobis de parede nem nomes inválidos")
    confere(any(e[0] == "enchimento_5" and e[7] == 0 for e in cat["m"]), "lista: mobi sem cores")
    zero = next(e for e in cat["m"] if e[0] == "teste_zero")
    confere(len(zero) == 10 and zero[9] == 1 and len(grupo) == 9, "lista: marca o grupo que só existe como base*0")

    # pictures
    st, corpo, tipo, cache, _ = m.sprite("teste_cubo", "a")
    e = json.loads(corpo) if st == 200 else {}
    confere(st == 200 and tipo.startswith("application/json"), "sprite: 200 JSON")
    confere(e.get("nome") == "Cubo de Teste" and e.get("dims") == [2, 1, 1.25] and e.get("dir") == 4, "sprite: nome, tamanho, direção")
    confere(sorted(e.get("dirs", {})) == ["2", "4"], "sprite: direções 2 e 4")
    img = e["dirs"]["2"]["0"] if e else {}
    confere(img.get("ox") == -6 and img.get("oy") == -20 and img.get("w") == 12 and img.get("h") == 8, "sprite: posição da imagem")
    st, dados, tipo, cache, _ = m.imagem(img.get("img", ""), "a")
    confere(st == 200 and tipo == "image/png" and cache >= 86400 * 365, "imagem: 200 PNG guardado por um ano")
    confere(Image.open(io.BytesIO(dados)).getpixel((3, 3)) == (255, 255, 255, 255), "imagem: branca sem cor")
    st, corpo, *_ = m.sprite("teste_cubo*1", "a")
    e1 = json.loads(corpo) if st == 200 else {}
    st, dados, *_ = m.imagem(e1.get("dirs", {}).get("2", {}).get("0", {}).get("img", ""), "a")
    confere(st == 200 and Image.open(io.BytesIO(dados)).getpixel((3, 3)) == (255, 0, 0, 255), "variação 1: camada pintada de vermelho")
    antes = len(hab.pedidos)
    confere(m.sprite("teste_cubo", "a")[0] == 200 and len(hab.pedidos) == antes, "sprite guardado: não baixa de novo")
    st, corpo, *_ = m.sprite("teste_mau_nome", "a")
    confere(st == 200 and json.loads(corpo)["nome"] == "<img src=x onerror=alert(1)>", "nome com HTML vai como texto no JSON")

    # "x" and "x*0" are the same furni: both spellings find it
    confere(m.sprite("teste_zero", "a")[0] == 200 and m.sprite("teste_zero*0", "a")[0] == 200, "base sem *0 acha base*0")
    confere(m.sprite("teste_cubo*0", "a")[0] == 200, "base*0 acha a base")
    confere(m.icone("teste_zero", "a")[0] == 200, "ícone de base sem *0")
    confere(m.sprite("teste_zero*2", "a")[0] == 404, "cor que não existe: 404")

    # failures
    confere(m.sprite("teste_quebrado", "a")[1] == {"erro": "sem_imagem"}, "arquivo quebrado: sem_imagem")
    antes = len(hab.pedidos)
    confere(m.sprite("teste_quebrado", "a")[0] == 404 and len(hab.pedidos) == antes, "arquivo quebrado: não tenta de novo logo")
    confere(m.sprite("teste_sumiu", "a")[0] == 404, "arquivo que o Habbo não tem: 404")
    confere(m.sprite("teste_rede", "a")[0] == 502, "falha de rede: 502")
    antes = len(hab.pedidos)
    m.sprite("teste_rede", "a")
    confere(len(hab.pedidos) == antes + 1, "falha de rede: tenta de novo no pedido seguinte")
    for mau in ["nao_existe", "../lista", "..%2Flista", "a/b", "x" * 200, "", "teste_cubo*", "teste_cubo*1*2", "parede_x"]:
        confere(m.sprite(mau, "a")[0] == 404 and m.icone(mau, "a")[0] == 404, "classe recusada: %r" % mau[:20])
    for mau in ["../lista.json", "lista.json", "..\\lista.json", "0123456789abcdef_9_0.png", "x.png"]:
        confere(m.imagem(mau, "a")[0] == 404, "imagem recusada: %r" % mau)

    # icons
    st, dados, tipo, *_ = m.icone("teste_cubo", "a")
    confere(st == 200 and tipo == "image/png" and Image.open(io.BytesIO(dados)).size == (20, 16), "ícone do Habbo")
    st, dados, *_ = m.icone("teste_cubo*2", "a")
    confere(st == 200 and Image.open(io.BytesIO(dados)).size == (12, 8), "sem ícone no Habbo: cópia pequena do desenho")
    hab.arquivos["https://images.habbo.com/dcr/hof_furni/1/enchimento_1_icon.png"] = b"<html>nao e png</html>"
    confere(m.icone("enchimento_1", "a")[0] == 404, "ícone que não é PNG e mobi sem desenho: 404")
    hab.arquivos["https://images.habbo.com/dcr/hof_furni/1/enchimento_2_icon.png"] = png(300, 300, (1, 2, 3, 255))
    st, dados, *_ = m.icone("enchimento_2", "a")
    confere(st == 200 and max(Image.open(io.BytesIO(dados)).size) <= mobis.LIM["lado_icone"], "ícone grande: reduzido")

    # the same new furni asked by many at once: drawn once
    hab.arquivos["https://images.habbo.com/dcr/hof_furni/1/enchimento_3.swf"] = swf_de("enchimento_3")
    antes = len(hab.pedidos)
    fios = [threading.Thread(target=m.sprite, args=("enchimento_3", "v%d" % i)) for i in range(8)]
    [f.start() for f in fios]
    [f.join() for f in fios]
    confere(len(hab.pedidos) == antes + 1, "oito pedidos ao mesmo tempo: um download")

    # limits
    velho = dict(mobis.LIM)
    try:
        mobis.LIM["desenhar_min"] = 2
        m2 = mobis.Mobis(pasta, buscar=hab, atualizar=False)
        for i in range(10, 13):
            hab.arquivos["https://images.habbo.com/dcr/hof_furni/1/enchimento_%d.swf" % i] = swf_de("enchimento_%d" % i)
        r = [m2.sprite("enchimento_%d" % i, "mesmo")[0] for i in range(10, 13)]
        confere(r == [200, 200, 429], "limite de desenhos por visitante: %s" % r)
        confere(m2.sprite("enchimento_10", "mesmo")[0] == 200, "limite não vale para o que já foi desenhado")
        mobis.LIM["pasta"] = m2.total + 10
        hab.arquivos["https://images.habbo.com/dcr/hof_furni/1/enchimento_20.swf"] = swf_de("enchimento_20")
        confere(m2.sprite("enchimento_20", "outro")[0] == 507, "pasta cheia: 507")
    finally:
        mobis.LIM.clear()
        mobis.LIM.update(velho)

    # downloads only from Habbo, over https
    for url in ["http://images.habbo.com/x.swf", "https://example.com/x.swf", "https://images.habbo.com.evil.com/x",
                "https://user@images.habbo.com/x", "https://images.habbo.com:8443/x", "file:///etc/passwd", "ftp://images.habbo.com/x"]:
        try:
            mobis.baixar(url, 10)
            confere(False, "baixar recusa %s" % url)
        except mobis.FalhaRede as ex:
            confere(str(ex) == "endereço", "baixar recusa %s (%s)" % (url, ex))

    # over HTTP, as the browser sees it
    handler = type("T", (mobis.Api, mobis._SoApi), {"mobis": m, "prefixo": "/api", "log_message": lambda *a: None})
    srv = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:%d/api/mobis/" % srv.server_address[1]

    def pedir(caminho, cab=None):
        req = urllib.request.Request(base + caminho, headers=cab or {})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, r.read(), r.headers
        except urllib.error.HTTPError as ex:
            return ex.code, ex.read(), ex.headers

    st, corpo, cab = pedir("catalogo", {"Accept-Encoding": "gzip"})
    confere(st == 200 and cab.get("Content-Encoding") == "gzip" and json.loads(gzip.decompress(corpo))["m"], "HTTP: catálogo em gzip")
    confere(cab.get("X-Content-Type-Options") == "nosniff" and cab.get("Cross-Origin-Resource-Policy") == "same-origin",
            "HTTP: cabeçalhos de segurança")
    st, _, _ = pedir("catalogo", {"If-None-Match": cab.get("ETag", "x")})
    confere(st == 304, "HTTP: catálogo não mudou: 304")
    confere(cab.get("Cache-Control") == "no-cache", "HTTP: catálogo revalidado a cada vez")
    st, corpo, cab = pedir("sprite/teste_cubo%2A1")
    confere(st == 200 and json.loads(corpo)["dims"] == [2, 1, 1.25], "HTTP: sprite com * codificado")
    confere("immutable" not in cab.get("Cache-Control", ""), "HTTP: sprite não é eterno")
    st, corpo, cab = pedir("img/" + img.get("img", ""))
    confere(st == 200 and cab.get("Content-Type") == "image/png" and "immutable" in cab.get("Cache-Control", ""), "HTTP: imagem")
    for mau in ["sprite/..%2F..%2Flista", "img/..%2Flista.json", "sprite", "nada/x", "sprite/a/b", "img/"]:
        st, corpo, cab = pedir(mau)
        confere(st == 404 and cab.get("Cache-Control") == "no-store", "HTTP: recusa %s" % mau)
    srv.shutdown()
    srv.server_close()
    shutil.rmtree(pasta, ignore_errors=True)

    print("mobis: %d verificações, %d falha(s)" % (feitas[0], len(falhas)))
    sys.exit(1 if falhas else 0)


if __name__ == "__main__":
    main()
