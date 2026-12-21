"""Builds the viewer's furni picture library from the Habbo AIR client cache (.swf files).

For every furni class found in the cache: one PNG per direction and state, drawn the way the room draws it at
zoom 64, plus where the picture sits relative to the furni's anchor point (the tile it stands on) and the
furni's dimensions from its logic XML. The library only grows: classes already in it stay, and a class found
again in the cache is redone.

    python -I visualizador/ferramentas/extrair_sprites.py [more folders with .swf files...]

The AIR client caches every furni it shows in %LOCALAPPDATA%/Microsoft/Windows/INetCache, so visiting a room in
the game is enough to make its furni available here. Wired boxes that are not cached get their picture from the
wiki (wired-docs/wiki/sprites), placed like a cached wired box of the same size.
"""
import glob
import hashlib
import json
import os
import re
import sys
import xml.etree.ElementTree as ET

from PIL import Image, ImageChops

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
from swf_furni import read_swf  # noqa: E402

RAIZ = os.path.dirname(AQUI)
DADOS = os.path.join(RAIZ, "web", "dados")
PASTA_SPRITES = os.path.join(DADOS, "sprites")
INDICE = os.path.join(DADOS, "sprites.json")
WIKI_SPRITES = os.path.join(os.path.dirname(RAIZ), "wired-docs", "wiki", "sprites")
LETRAS = "abcdefghijklmnopqrstuvwxyz"
TAMANHO = 64


def _xml(xmls, cls, nome):
    txt = xmls.get(cls + "_" + nome) or xmls.get(nome)
    return ET.fromstring(txt.encode("latin-1", "replace")) if txt else None


def compor(imgs, assets, cls, vis, direcao, anim):
    """The furni drawn in one direction and animation (frame 0 of each layer): (picture, left, top) where
    left/top place the picture's top-left corner relative to the anchor point, or None."""
    n = int(vis.get("layerCount", "1"))
    camadas = {i: {"z": 0, "ink": None, "alpha": 255, "ignora": False} for i in range(n)}
    lyr = vis.find("layers")
    if lyr is not None:
        for l in lyr.iter("layer"):
            d = camadas.setdefault(int(l.get("id")), {"z": 0, "ink": None, "alpha": 255, "ignora": False})
            if l.get("z"): d["z"] = int(l.get("z"))
            if l.get("ink"): d["ink"] = l.get("ink")
            if l.get("alpha"): d["alpha"] = int(l.get("alpha"))
            if l.get("ignoreMouse") == "1" and l.get("tag") == "shadow": d["ignora"] = True
    dnode = next((d for d in vis.iter("direction") if d.get("id") == str(direcao)), None)
    if dnode is not None:
        for l in dnode.iter("layer"):
            if l.get("z") and int(l.get("id")) in camadas:
                camadas[int(l.get("id"))]["z"] = int(l.get("z"))
    quadros = {}
    anims = vis.find("animations")
    if anims is not None:
        an = next((a for a in anims.iter("animation") if a.get("id") == str(anim)), None)
        if an is not None:
            for al in an.iter("animationLayer"):
                fr = al.find("frameSequence/frame")
                if fr is not None:
                    quadros[int(al.get("id"))] = int(fr.get("id"))
    pecas = []
    for i, d in sorted(camadas.items(), key=lambda kv: (kv[1]["z"], kv[0])):
        if i >= len(LETRAS):
            continue
        nome = "%s_%d_%s_%d_%d" % (cls, TAMANHO, LETRAS[i], direcao, quadros.get(i, 0))
        a = assets.get(nome)
        im = imgs.get(a.get("source") or nome) if a is not None else None
        if im is None:
            pref = "%s_%d_%s_%d_" % (cls, TAMANHO, LETRAS[i], direcao)
            alt = sorted((int(k[len(pref):]), k) for k in assets if k.startswith(pref) and k[len(pref):].isdigit()
                         and imgs.get(assets[k].get("source") or k) is not None)
            if not alt:
                continue
            nome = alt[0][1]; a = assets[nome]
            im = imgs[a.get("source") or nome]
        if a.get("flipH") == "1":
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
            esq = int(a.get("x", 0)) - im.width
        else:
            esq = -int(a.get("x", 0))
        pecas.append((im, esq, -int(a.get("y", 0)), d))
    if not pecas:
        return None
    x0 = min(p[1] for p in pecas); y0 = min(p[2] for p in pecas)
    x1 = max(p[1] + p[0].width for p in pecas); y1 = max(p[2] + p[0].height for p in pecas)
    can = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    for im, l, t, d in pecas:
        im = im.convert("RGBA")
        if d["alpha"] < 255:
            im.putalpha(im.getchannel("A").point(lambda v, k=d["alpha"]: v * k // 255))
        pos = (l - x0, t - y0)
        if d["ink"] == "ADD":
            camada = Image.new("RGBA", can.size, (0, 0, 0, 0)); camada.paste(im, pos)
            al = camada.getchannel("A")
            rgb = Image.composite(camada.convert("RGB"), Image.new("RGB", can.size), al)
            soma = ImageChops.add(can.convert("RGB"), rgb)
            can = Image.merge("RGBA", (*soma.split(), ImageChops.lighter(can.getchannel("A"), al)))
        else:
            can.alpha_composite(im, pos)
    caixa = can.getbbox()
    if not caixa:
        return None
    return can.crop(caixa), x0 + caixa[0], y0 + caixa[1]


def extrair(caminho, cls):
    """{'dims': [x, y, z], 'dirs': {dir: {estado: (picture, left, top)}}} for one cached .swf, or None."""
    imgs, xmls = read_swf(caminho)
    # symbols inside the file are named "<cls>_<cls>_64_a_2_0", "<cls>_<cls>_assets"...: drop the first prefix
    imgs = {k[len(cls) + 1:] if k.startswith(cls + "_" + cls) else k: v for k, v in imgs.items()}
    xmls = {k[len(cls) + 1:] if k.startswith(cls + "_" + cls) else k: v for k, v in xmls.items()}
    raiz_assets = _xml(xmls, cls, "assets")
    raiz_vis = _xml(xmls, cls, "visualization")
    if raiz_assets is None or raiz_vis is None:
        return None
    assets = {a.get("name"): a for a in raiz_assets.iter("asset")}
    vis = next((v for v in raiz_vis.iter("visualization") if v.get("size") == str(TAMANHO)), None)
    if vis is None:
        return None
    dims = [1, 1, 0.0]
    logica = _xml(xmls, cls, "logic")
    if logica is not None:
        dm = logica.find(".//dimensions")
        if dm is not None:
            dims = [int(dm.get("x", 1)), int(dm.get("y", 1)), float(dm.get("z", 0))]
    direcoes = sorted({int(d.get("id")) for d in vis.iter("direction")}) or [0]
    anims = [0]
    an = vis.find("animations")
    if an is not None:
        anims = sorted({int(a.get("id")) for a in an.iter("animation") if a.get("id", "").isdigit()}) or [0]
        # ids under 100 are the furni's states; 100 and up are the short transitions between them (the wired
        # boxes' blink). Keep the states, or the first animation when a furni only has transitions.
        anims = [a for a in anims if a < 100] or anims[:1]
    out = {}
    for dr in direcoes:
        estados = {}
        base = None
        for st in anims:
            r = compor(imgs, assets, cls, vis, dr, st)
            if r is None:
                continue
            if base is None:
                base = r
            elif r[0].tobytes() == base[0].tobytes() and r[1:] == base[1:]:
                continue
            estados[st] = r
        if estados:
            out[dr] = estados
    return {"dims": dims, "dirs": out} if out else None


def arquivos_cache(extras):
    pastas = [os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "Windows", "INetCache")] + extras
    achados = {}
    for pasta in pastas:
        for p in glob.glob(os.path.join(pasta, "**", "*.swf"), recursive=True):
            cls = re.sub(r"\[\d+\]", "", os.path.basename(p))[:-4]
            if cls not in achados or os.path.getmtime(p) > os.path.getmtime(achados[cls]):
                achados[cls] = p
    return achados


def salvar(cls, dr, st, im):
    nome = "%s_%d%s.png" % (cls, dr, "" if st == 0 else "_s%d" % st)
    im.save(os.path.join(PASTA_SPRITES, nome), optimize=True)
    return "sprites/" + nome


def do_wiki(indice):
    """Wired boxes missing from the cache: the wiki's picture, placed like a cached box with the same picture size
    (all wired cubes share one shape); anything else lands with its bottom centre on the tile's bottom corner."""
    if not os.path.isdir(WIKI_SPRITES):
        return 0
    modelos = {}
    for cls, e in indice.items():
        if e.get("fonte") == "jogo" and cls.startswith("wf_") and "2" in e["dirs"]:
            d = e["dirs"]["2"][min(e["dirs"]["2"], key=int)]
            modelos.setdefault((d["w"], d["h"]), (d["ox"], d["oy"]))
    n = 0
    for p in sorted(glob.glob(os.path.join(WIKI_SPRITES, "*.png"))):
        cls = os.path.basename(p)[:-4]
        if cls in indice and indice[cls].get("fonte") == "jogo":
            continue
        im = Image.open(p).convert("RGBA")
        ox, oy = modelos.get(im.size, (-im.width // 2, 32 - im.height))
        caminho = salvar(cls, 2, 0, im)
        indice[cls] = {"fonte": "wiki", "dims": [1, 1, 0.5],
                       "dirs": {"2": {"0": {"img": caminho, "ox": ox, "oy": oy, "w": im.width, "h": im.height,
                                            "aprox": (im.width, im.height) not in modelos}}}}
        n += 1
    return n


def main():
    os.makedirs(PASTA_SPRITES, exist_ok=True)
    indice = json.load(open(INDICE, encoding="utf-8")) if os.path.exists(INDICE) else {}
    achados = arquivos_cache(sys.argv[1:])
    novos, falhas = 0, []
    for cls, caminho in sorted(achados.items()):
        try:
            r = extrair(caminho, cls)
        except Exception as e:  # noqa: BLE001
            falhas.append("%s (%s)" % (cls, e)); continue
        if r is None:
            continue          # avatar clothes, effects and other non-furni files
        for velho in glob.glob(os.path.join(PASTA_SPRITES, cls + "_*.png")):
            if re.fullmatch(re.escape(cls) + r"_\d+(_s\d+)?\.png", os.path.basename(velho)):
                os.remove(velho)
        dirs = {}
        for dr, estados in r["dirs"].items():
            dirs[str(dr)] = {}
            for st, (im, ox, oy) in estados.items():
                dirs[str(dr)][str(st)] = {"img": salvar(cls, dr, st, im), "ox": ox, "oy": oy,
                                          "w": im.width, "h": im.height}
        indice[cls] = {"fonte": "jogo", "dims": r["dims"], "dirs": dirs,
                       "hash": hashlib.md5(open(caminho, "rb").read()).hexdigest()[:12]}
        novos += 1
    wiki = do_wiki(indice)
    json.dump(indice, open(INDICE, "w", encoding="utf-8", newline="\n"), ensure_ascii=False, indent=0, sort_keys=True)
    print("do jogo: %d classes; da wiki: %d; total na biblioteca: %d" % (novos, wiki, len(indice)))
    if falhas:
        print("falhas:", "; ".join(falhas))


if __name__ == "__main__":
    main()
