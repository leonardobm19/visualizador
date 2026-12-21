"""Draws a Habbo furni from its .swf file the way the room draws it at zoom 64.

    r = extrair(path_or_bytes, "table_plasto_square", cor=3)
    # {"dims": [x, y, z], "dirs": {direction: {state: (picture, left, top)}}} or None

`left`/`top` place the picture's top-left corner relative to the furni's anchor point (the tile it stands on).
`cor` is the colour variant of the class name ("table_plasto_square*3" is variant 3): the file's <colors> list
says which layers take which colour, and those layers are multiplied by it, as the game does.

Used by the picture service (servidor/mobis.py) and by ferramentas/extrair_sprites.py, so a furni looks the same
whichever way it reached the viewer.
"""
import math
import xml.etree.ElementTree as ET

from PIL import Image, ImageChops

from swf_furni import read_swf

LETRAS = "abcdefghijklmnopqrstuvwxyz"
TAMANHO = 64


def _xml(xmls, cls, nome):
    txt = xmls.get(cls + "_" + nome) or xmls.get(nome)
    if not txt:
        return None
    try:
        return ET.fromstring(txt.encode("latin-1", "replace"))
    except ET.ParseError:
        return None


def _hex(txt):
    txt = (txt or "").strip().lstrip("#")
    if len(txt) != 6:
        return None
    try:
        return tuple(int(txt[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return None


def _tingir(im, cor):
    """Multiplies a layer's colours by `cor`, keeping its transparency."""
    rgb = ImageChops.multiply(im.convert("RGB"), Image.new("RGB", im.size, cor))
    return Image.merge("RGBA", (*rgb.split(), im.getchannel("A")))


def _num(valor, padrao=0):
    """A whole number from a furni file's attribute. Some files write 1.95, 0.3125 or even NaN where the game reads a
    number: round it, and use the default for anything that is not a finite number."""
    try:
        n = float(valor)
    except (TypeError, ValueError):
        return padrao
    return int(round(n)) if math.isfinite(n) else padrao


def _altura(valor):
    """The furni's height in tiles, or 0 when the file has none or writes something that is not a number."""
    try:
        n = float(valor)
    except (TypeError, ValueError):
        return 0.0
    return n if math.isfinite(n) and n >= 0 else 0.0


def cores_da_variante(vis, cor):
    """{layer id: (r, g, b)} for colour variant `cor` of a visualization, or {}. Colour 0 is a colour like any
    other ("rare_dragonlamp*0" is the red one): only None means no colour."""
    if cor is None:
        return {}
    for c in vis.iter("color"):
        if c.get("id") == str(cor):
            out = {}
            for cl in c.iter("colorLayer"):
                rgb = _hex(cl.get("color"))
                if rgb is not None and (cl.get("id") or "").isdigit():
                    out[int(cl.get("id"))] = rgb
            return out
    return {}


def _somar_luz(can, im, pos):
    """Draws an ADD-ink layer: its colours are light added to what is below, so its black adds nothing. The game
    adds it to the room; here the light is kept in the picture's own transparency, so a black glow background does
    not become a black box and the light still shows over any floor."""
    x, y = pos
    caixa = (x, y, x + im.width, y + im.height)
    base = can.crop(caixa)
    saida = []
    for (br, bg, bb, ba), (lr, lg, lb, la) in zip(base.getdata(), im.getdata()):
        if la == 0 or not (lr or lg or lb):
            saida.append((br, bg, bb, ba))
            continue
        k, j = la / 255, ba / 255
        lr, lg, lb = lr * k, lg * k, lb * k
        a = min(255.0, max(ba, lr, lg, lb))   # the light is as opaque as it is bright
        f = 255 / a
        saida.append((min(255, round((br * j + lr) * f)), min(255, round((bg * j + lg) * f)),
                      min(255, round((bb * j + lb) * f)), round(a)))
    base.putdata(saida)
    can.paste(base, caixa)


def compor(imgs, assets, cls, vis, direcao, anim, cores=None):
    """The furni drawn in one direction and animation (frame 0 of each layer): (picture, left, top) where
    left/top place the picture's top-left corner relative to the anchor point, or None."""
    cores = cores or {}
    n = _num(vis.get("layerCount"), 1)
    camadas = {i: {"z": 0, "ink": None, "alpha": 255} for i in range(n)}
    lyr = vis.find("layers")
    if lyr is not None:
        for l in lyr.iter("layer"):
            d = camadas.setdefault(int(l.get("id")), {"z": 0, "ink": None, "alpha": 255})
            if l.get("z"):
                d["z"] = _num(l.get("z"))
            if l.get("ink"):
                d["ink"] = l.get("ink")
            if l.get("alpha"):
                d["alpha"] = max(0, min(255, _num(l.get("alpha"), 255)))
    dnode = next((d for d in vis.iter("direction") if d.get("id") == str(direcao)), None)
    if dnode is not None:
        for l in dnode.iter("layer"):
            if l.get("z") and int(l.get("id")) in camadas:
                camadas[int(l.get("id"))]["z"] = _num(l.get("z"))
    quadros = {}   # layer: the frame this animation asks for (a layer it does not list shows frame 0)
    anims = vis.find("animations")
    if anims is not None:
        an = next((a for a in anims.iter("animation") if a.get("id") == str(anim)), None)
        if an is not None:
            for al in an.iter("animationLayer"):
                fr = al.find("frameSequence/frame")
                if fr is not None and (al.get("id") or "").isdigit():
                    quadros[int(al.get("id"))] = _num(fr.get("id"), -1)   # -1 (no such frame) for "NaN" and the like
    pecas = []
    for i, d in sorted(camadas.items(), key=lambda kv: (kv[1]["z"], kv[0])):
        if i >= len(LETRAS):
            continue
        nome = "%s_%d_%s_%d_%d" % (cls, TAMANHO, LETRAS[i], direcao, quadros.get(i, 0))
        a = assets.get(nome)
        im = imgs.get(a.get("source") or nome) if a is not None else None
        if im is None and i in quadros:
            continue   # the animation asks for a frame the file does not have: the game draws nothing there
        if im is None:
            pref = "%s_%d_%s_%d_" % (cls, TAMANHO, LETRAS[i], direcao)
            alt = sorted((int(k[len(pref):]), k) for k in assets if k.startswith(pref) and k[len(pref):].isdigit()
                         and imgs.get(assets[k].get("source") or k) is not None)
            if not alt:
                continue
            nome = alt[0][1]
            a = assets[nome]
            im = imgs[a.get("source") or nome]
        if a.get("flipH") == "1":
            im = im.transpose(Image.FLIP_LEFT_RIGHT)
            esq = _num(a.get("x")) - im.width
        else:
            esq = -_num(a.get("x"))
        pecas.append((im, esq, -_num(a.get("y")), d, cores.get(i)))
    if not pecas:
        return None
    x0 = min(p[1] for p in pecas)
    y0 = min(p[2] for p in pecas)
    x1 = max(p[1] + p[0].width for p in pecas)
    y1 = max(p[2] + p[0].height for p in pecas)
    can = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    for im, l, t, d, cor in pecas:
        im = im.convert("RGBA")
        if cor is not None:
            im = _tingir(im, cor)
        if d["alpha"] < 255:
            im.putalpha(im.getchannel("A").point(lambda v, k=d["alpha"]: v * k // 255))
        pos = (l - x0, t - y0)
        if d["ink"] == "ADD":
            _somar_luz(can, im, pos)
        else:
            can.alpha_composite(im, pos)
    caixa = can.getbbox()
    if not caixa:
        return None
    return can.crop(caixa), x0 + caixa[0], y0 + caixa[1]


def extrair(origem, cls, cor=None):
    """{'dims': [x, y, z], 'dirs': {dir: {state: (picture, left, top)}}} for one furni .swf, or None.
    `cls` is the class name without the colour suffix; `cor` the colour variant number, if any."""
    marca = "_%d_" % TAMANHO
    imgs, xmls = read_swf(origem, quer=lambda nome: marca in nome)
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
    cores = cores_da_variante(vis, cor)
    dims = [1, 1, 0.0]
    logica = _xml(xmls, cls, "logic")
    if logica is not None:
        dm = logica.find(".//dimensions")
        if dm is not None:
            try:
                dims = [max(1, _num(dm.get("x"), 1)), max(1, _num(dm.get("y"), 1)), _altura(dm.get("z"))]
            except ValueError:
                pass
    direcoes = sorted({int(d.get("id")) for d in vis.iter("direction") if (d.get("id") or "").isdigit()}) or [0]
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
            r = compor(imgs, assets, cls, vis, dr, st, cores)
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
