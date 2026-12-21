"""Builds the viewer's furni picture library from the Habbo AIR client cache (.swf files).

For every furni class found in the cache: one PNG per direction and state, drawn the way the room draws it at
zoom 64, plus where the picture sits relative to the furni's anchor point (the tile it stands on) and the
furni's dimensions from its logic XML. The library only grows: classes already in it stay, and a class found
again in the cache is redone.

    python -I visualizador/ferramentas/extrair_sprites.py [--refazer] [more folders with .swf files...]

--refazer draws again only the furni already in the library (after a change to servidor/desenho.py), and adds
none: any other floor furni comes from the picture service (servidor/mobis.py).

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

from PIL import Image

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
sys.path.insert(0, os.path.join(RAIZ, "servidor"))
from desenho import extrair  # noqa: E402  (the same drawing the picture service uses)

DADOS = os.path.join(RAIZ, "web", "dados")
PASTA_SPRITES = os.path.join(DADOS, "sprites")
INDICE = os.path.join(DADOS, "sprites.json")
WIKI_SPRITES = os.path.join(os.path.dirname(RAIZ), "wired-docs", "wiki", "sprites")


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
    args = [a for a in sys.argv[1:] if a != "--refazer"]
    achados = arquivos_cache(args)
    if "--refazer" in sys.argv[1:]:
        achados = {c: p for c, p in achados.items() if indice.get(c, {}).get("fonte") == "jogo"}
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
