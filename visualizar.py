"""Turns a wired plan, a G-Presets preset or a :ep export into a 3D view: one standalone HTML file (opens with a
double click, no internet needed) plus the viewer package (.json) that the web version opens.

    python -I visualizador/visualizar.py <plan | preset | export | package .json> [options]

Options:
    --saida PASTA            where to write (default: <project>/visual/ for plans in a planos/ folder,
                             otherwise visualizador/saida/)
    --titulo TEXTO           title shown in the viewer (default: the plan's or file's name)
    --descricao TEXTO        one line under the title
    --marcas ARQUIVO.json    extra marks: [{"pos": "y2:x5#3", "tipo": "mao|conferir|info", "texto": "..."}]
                             (room coordinates, box number counted from the bottom)
    --passos ARQUIVO.json    tutorial steps: [{"titulo": "...", "texto": "...", "marcas": [1, 2], "pisos": ["y2:x5"]}]
    --deslocamento X,Y       room tile of the preset's corner (default 1,1 for plans and presets: the :ip tile
                             is y1:x1; exports from ":ep all" already carry room coordinates: 0,0)
    --sem-rede               do not fetch from Habbo the pictures of furni the site does not bundle (they stay blocks)

Furni the site does not bundle are drawn from Habbo's own files, as the site's furni service does (servidor/mobis.py),
and kept in the same local cache folder the local server uses, so each furni is downloaded once.

In a plan, any box, variable or mobi can carry a mark: "marca": {"tipo": "mao", "texto": "..."}. The pointer
variable and the boxes that use it get a "mao" mark on their own (the server refuses the pointer on print).
"""
import argparse
import base64
import hashlib
import json
import os
import re
import sys
import tempfile

AQUI = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(AQUI, "web")
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, os.path.join(RAIZ, "impressora-wired"))
sys.path.insert(0, os.path.join(AQUI, "servidor"))
RE_GLIFO = re.compile(r"^bc_alpha1_[a-z0-9]+_recolorable$")   # BC letter blocks: the page draws them as letters

TEXTO_PONTEIRO = ("O servidor recusa o Ponteiro na impressão (aviso missing_variable). Abra a caixa e configure à mão: "
                  "alvo Usuário, nome {nome}, Variável de contexto identificadora {ctx}. Pronto.")
TEXTO_USA_PONTEIRO = ("Esta caixa usa o Ponteiro {nome} e fica sem variável depois da impressão. Configure o Ponteiro "
                      "primeiro, depois escolha {nome} aqui e clique em Pronto.")


def de_plano(plano):
    """(preset, names by tile, marks) for a plan, replaying the printer's furni order to know which id is what."""
    try:
        import gerar_preset
    except ImportError:
        raise SystemExit("Este arquivo é um plano da impressora de wired, uma ferramenta que não faz parte deste projeto. "
                         "O visualizador abre presets do G-Presets e pacotes do próprio visualizador.")
    preset = gerar_preset.generate(plano)
    gerar_preset.validate(preset)
    nomes, marcas, prox = {}, [], [1]

    def novo():
        i = prox[0]; prox[0] += 1
        return i

    def marcar(fid, obj):
        if "marca" in obj:
            m = obj["marca"]
            marcas.append({"id": fid, "tipo": m.get("tipo", "info"), "texto": m.get("texto", "")})

    def rotulo(tile, txt):
        k = "%d,%d" % tuple(tile)
        nomes[k] = (nomes[k] + " + " + txt) if k in nomes else txt

    for m in plano.get("mobis", []):
        fid = novo(); marcar(fid, m)
        if not m["classe"].startswith("wf_antenna"):
            rotulo(m["tile"], m["ref"])
    ponteiros = {}
    for v in plano.get("variaveis", []):
        if v.get("existente"):        # already in the room (placed by hand): no box in the preset
            continue
        fid = novo(); marcar(fid, v)
        rotulo(v["tile"], v["nome"])
        if v.get("tipo") == "ponteiro":
            ponteiros[v["nome"]] = v.get("contexto", "")
            if "marca" not in v:
                marcas.append({"id": fid, "tipo": "mao", "texto": TEXTO_PONTEIRO.format(nome=v["nome"], ctx=v.get("contexto", ""))})
        for extra in v.get("extras", []):
            marcar(novo(), extra)
    for s in plano["stacks"]:
        rotulo(s["tile"], s["nome"])
        for box in s["caixas"]:
            fid = novo(); marcar(fid, box)
            if "marca" not in box and box.get("var") in ponteiros and box["tipo"] in ("mudar", "dar", "cond_valor"):
                marcas.append({"id": fid, "tipo": "mao", "texto": TEXTO_USA_PONTEIRO.format(nome=box["var"])})
    assert prox[0] - 1 == len(preset["furni"]), "furni order changed in the printer"
    return preset, nomes, marcas


def montar_pacote(entrada, args):
    dados = json.load(open(entrada, encoding="utf-8"))
    base = os.path.splitext(os.path.basename(entrada))[0]
    if "stacks" in dados and "caixas" in json.dumps(dados["stacks"][:1]):
        preset, nomes, marcas = de_plano(dados)
        pac = {"formato": "visualizador-wired/1", "titulo": dados.get("nome", base),
               "descricao": dados.get("descricao", ""), "preset": preset, "nomes": nomes, "marcas": marcas,
               "deslocamento": {"x": 1, "y": 1}}
    elif dados.get("formato", "").startswith("visualizador-wired"):
        pac = dados
    elif "furni" in dados and "wired" in dados:
        zero = any(f["location"]["x"] == 0 or f["location"]["y"] == 0 for f in dados["furni"])
        pac = {"formato": "visualizador-wired/1", "titulo": base, "preset": dados, "marcas": [],
               "deslocamento": {"x": 1, "y": 1} if zero else {"x": 0, "y": 0}}
    else:
        raise SystemExit("Não reconheci %s: espero um plano, um preset do G-Presets ou um pacote." % entrada)
    if args.titulo: pac["titulo"] = args.titulo
    if args.descricao: pac["descricao"] = args.descricao
    if args.deslocamento:
        x, y = (int(v) for v in args.deslocamento.split(","))
        pac["deslocamento"] = {"x": x, "y": y}
    if args.marcas:
        pac.setdefault("marcas", []).extend(json.load(open(args.marcas, encoding="utf-8")))
    if args.passos:
        pac["passos"] = json.load(open(args.passos, encoding="utf-8"))
    for i, m in enumerate(pac.get("marcas", [])):   # number marks in order: hand-config first, then checks
        m.setdefault("tipo", "info")
    ordem = {"mao": 0, "conferir": 1, "info": 2}
    pac["marcas"] = sorted(pac.get("marcas", []), key=lambda m: ordem.get(m["tipo"], 3))
    for i, m in enumerate(pac["marcas"]):
        m["n"] = i + 1
    tirar_segredos(pac)
    return pac


CLS_API = "wf_xtra_var_web_api"   # its settings may hold the room's API keys: they never go into a view


def tirar_segredos(pac):
    api = {f.get("id") for f in pac["preset"]["furni"] if f.get("className") == CLS_API}
    for lista in pac["preset"]["wired"].values():
        if isinstance(lista, list):
            for e in lista:
                if isinstance(e, dict) and e.get("wiredId") in api:
                    e["config"] = ""


def sem_proto(v):
    """The data goes into the page as a JavaScript literal, where a "__proto__" key would swap an object's prototype."""
    if isinstance(v, dict):
        return {k: sem_proto(x) for k, x in v.items() if k != "__proto__"}
    if isinstance(v, list):
        return [sem_proto(x) for x in v]
    return v


def sha256_csp(texto):
    return "'sha256-%s'" % base64.b64encode(hashlib.sha256(texto.encode("utf-8")).digest()).decode()


def do_habbo(classes, avisar):
    """{class: sprite entry with data: pictures} for furni drawn from Habbo's files, through the furni service's code
    and its local cache folder; furni it cannot draw are left out."""
    if not classes:
        return {}
    try:
        import mobis
        m = mobis.Mobis(os.path.join(tempfile.gettempdir(), "visualizador-mobis-local"), atualizar=False)
        if not m.itens or __import__("time").time() - m.lista_em > mobis.LIM["lista_horas"] * 3600:
            m.atualizar_lista()
    except Exception as e:   # no network, or the list did not come: the file is made anyway, with blocks
        avisar("lista de mobis do Habbo não veio (%s): os mobis sem imagem ficam como bloco" % e)
        return {}
    saida = {}
    for cls in classes:
        try:
            e = json.loads(m._sprite(m._nome(cls), "visualizar"))
        except Exception:
            continue
        copia = {"dims": e["dims"], "dirs": {}, "nome": e.get("nome", "")}
        if e.get("dir") is not None:
            copia["dir"] = e["dir"]
        for d, estados in e["dirs"].items():
            copia["dirs"][d] = {}
            for s_, v in estados.items():
                raw = open(os.path.join(m.pasta, "img", v["img"]), "rb").read()
                copia["dirs"][d][s_] = {**v, "img": "data:image/png;base64," + base64.b64encode(raw).decode()}
        saida[cls] = copia
    return saida


def embutir(pac, rede=True, avisar=print):
    """Standalone HTML: viewer code and style inline, the pictures this preset uses and every box name."""
    sprites_idx = json.load(open(os.path.join(WEB, "dados", "sprites.json"), encoding="utf-8"))
    wired_idx = json.load(open(os.path.join(WEB, "dados", "wired.json"), encoding="utf-8"))
    classes = sorted({f["className"] for f in pac["preset"]["furni"]})
    sprites, cache = {}, {}
    for cls in classes:
        e = sprites_idx.get(cls) or sprites_idx.get(cls.split("*")[0])   # "one_way_door*4": colour 4
        if not e:
            continue
        copia = {"dims": e["dims"], "dirs": {}}
        for d, estados in e["dirs"].items():
            copia["dirs"][d] = {}
            for s, v in estados.items():
                if v["img"] not in cache:
                    raw = open(os.path.join(WEB, "dados", v["img"]), "rb").read()
                    cache[v["img"]] = "data:image/png;base64," + base64.b64encode(raw).decode()
                copia["dirs"][d][s] = {**v, "img": cache[v["img"]]}
        sprites[cls] = copia
    if rede:
        sprites.update(do_habbo([c for c in classes if c not in sprites and c not in wired_idx and not RE_GLIFO.match(c)],
                                avisar))
    wired = wired_idx   # every box's name and template (~90 KB), so the file can also be edited by hand
    emb = json.dumps({"sprites": sprites, "wired": wired, "pacote": sem_proto(pac)}, ensure_ascii=False, separators=(",", ":"))
    emb = emb.replace("<", "\\u003c")   # no text of a preset can close the script or open a comment in it
    html = open(os.path.join(WEB, "index.html"), encoding="utf-8").read()
    css = open(os.path.join(WEB, "estilo.css"), encoding="utf-8").read()
    js = open(os.path.join(WEB, "visualizador.js"), encoding="utf-8").read().replace("</", "<\\/")
    # the links carry a version (estilo.css?v=..., see ferramentas/versao.py); a function as the replacement keeps
    # backslashes in the code as they are
    # The page's policy lets it run only these two scripts, by their hashes, and load nothing from anywhere: whatever
    # a preset carries, no other script runs in this file.
    dados_js, codigo_js = "window.VW_EMBUTIDO = " + emb + ";", "\n" + js
    politica = ("default-src 'none'; script-src %s %s; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; "
                "form-action 'none'" % (sha256_csp(dados_js), sha256_csp(codigo_js)))
    html, n = re.subn(r'<meta http-equiv="Content-Security-Policy" content="[^"]*">',
                      lambda m: '<meta http-equiv="Content-Security-Policy" content="%s">' % politica, html)
    if n != 1:
        raise SystemExit("index.html: the Content-Security-Policy meta was not found")
    # a file has no short-link service and no furni picture service
    html = re.sub(r'(<!--[^>]*-->\s*)?<meta name="vw-(links|mobis)"[^>]*>\s*', '', html)
    html = re.sub(r'<link rel="stylesheet" href="estilo\.css(\?v=[0-9a-f]*)?">', lambda m: "<style>\n" + css + "</style>", html)
    html = html.replace("<!--EMBUTIDO-->", "<script>" + dados_js + "</script>")
    html = re.sub(r'<script src="visualizador\.js(\?v=[0-9a-f]*)?"></script>', lambda m: "<script>" + codigo_js + "</script>", html)
    if re.search(r'<script src="visualizador\.js|<link rel="stylesheet" href="estilo\.css', html):
        raise SystemExit("index.html: the style or script link was not inlined")
    faltam = [c for c in classes if c not in sprites and not RE_GLIFO.match(c)]
    return html, faltam


def pasta_padrao(entrada):
    pasta = os.path.dirname(os.path.abspath(entrada))
    if os.path.basename(pasta) == "planos":
        return os.path.join(os.path.dirname(pasta), "visual")
    return os.path.join(AQUI, "saida")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("entrada")
    ap.add_argument("--saida"); ap.add_argument("--titulo"); ap.add_argument("--descricao")
    ap.add_argument("--marcas"); ap.add_argument("--passos"); ap.add_argument("--deslocamento")
    ap.add_argument("--sem-rede", action="store_true")
    args = ap.parse_args()
    pac = montar_pacote(args.entrada, args)
    saida = args.saida or pasta_padrao(args.entrada)
    os.makedirs(saida, exist_ok=True)
    nome = "".join(c for c in pac["titulo"] if c not in '<>:"/\\|?*').strip() or "visual"
    html, faltam = embutir(pac, rede=not args.sem_rede)
    caminho_html = os.path.join(saida, nome + ".html")
    open(caminho_html, "w", encoding="utf-8", newline="\n").write(html)
    json.dump(pac, open(os.path.join(saida, nome + ".pacote.json"), "w", encoding="utf-8", newline="\n"), ensure_ascii=False)
    print("OK: %s (%d mobis, %d marcas)" % (caminho_html, len(pac["preset"]["furni"]), len(pac["marcas"])))
    if faltam:
        print("sem imagem ainda (aparecem como bloco):", ", ".join(faltam))


if __name__ == "__main__":
    main()
