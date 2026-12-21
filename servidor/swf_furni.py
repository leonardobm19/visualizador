"""Reads Habbo furni .swf files: embedded bitmaps (by symbol name) and XML (assets, visualization, logic, index).

    imgs, xmls = read_swf(path_or_bytes, quer=lambda nome: "_64_" in nome)

`quer` picks which bitmaps to decode (by symbol name); the others are skipped, which halves the work for a furni
drawn only at one size. The reader refuses files that would unpack to more than LIM_ABERTO bytes and skips
bitmaps larger than LIM_PIXELS, so a broken or hostile file cannot take the machine's memory.
"""
import struct
import zlib

from PIL import Image

LIM_ABERTO = 64 * 1024 * 1024   # bytes a compressed .swf may unpack to (real furni: well under 2 MB)
LIM_PIXELS = 4096 * 4096        # pixels in one bitmap


class SwfInvalido(ValueError):
    pass


class Bits:
    def __init__(self, b, pos):
        self.b, self.pos, self.bit = b, pos, 0

    def read(self, n):
        v = 0
        for _ in range(n):
            byte = self.b[self.pos]
            v = (v << 1) | ((byte >> (7 - self.bit)) & 1)
            self.bit += 1
            if self.bit == 8:
                self.bit = 0
                self.pos += 1
        return v


def _descomprimir(dados, limite):
    d = zlib.decompressobj()
    out = d.decompress(dados, limite)
    if d.unconsumed_tail:
        raise SwfInvalido("arquivo grande demais")
    return out


def _bitmap(tag, data):
    """(id, RGBA image) for a DefineBitsLossless(2) tag, or (id, None) for a format this reader does not draw."""
    cid, fmt, w, h = struct.unpack_from("<HBHH", data, 0)
    if w * h == 0 or w * h > LIM_PIXELS:
        return cid, None
    alpha = tag == 36
    if fmt == 3:   # 8-bit colour map: rows padded to 4 bytes
        ncol = data[7] + 1
        csz = 4 if alpha else 3
        stride = (w + 3) & ~3
        raw = _descomprimir(data[8:], ncol * csz + stride * h + 16)
        pal = bytearray()
        for i in range(ncol):
            c = raw[i * csz:(i + 1) * csz]
            if len(c) < csz:
                c = bytes(csz)
            if alpha:   # the colour map is premultiplied
                r, g, b, a = c
                if a:
                    r, g, b = (min(255, r * 255 // a), min(255, g * 255 // a), min(255, b * 255 // a))
                pal += bytes((r, g, b, a))
            else:
                pal += bytes((c[0], c[1], c[2], 255))
        pal += bytes(4 * (256 - ncol))
        idx = raw[ncol * csz:ncol * csz + stride * h]
        if len(idx) < stride * h:
            return cid, None
        im = Image.frombytes("P", (w, h), bytes(idx), "raw", "P", stride)
        im.putpalette(bytes(pal), rawmode="RGBA")
        return cid, im.convert("RGBA")
    if fmt == 5:   # 32-bit ARGB, premultiplied when the tag has alpha
        raw = _descomprimir(data[7:], w * h * 4 + 16)
        if len(raw) < w * h * 4:
            return cid, None
        im = Image.frombytes("RGBA", (w, h), bytes(raw[:w * h * 4]), "raw", "ARGB")
        if alpha:
            im = Image.frombytes("RGBa", (w, h), im.tobytes()).convert("RGBA")
        else:
            im.putalpha(255)
        return cid, im
    return cid, None


def read_swf(origem, quer=None):
    b = origem if isinstance(origem, (bytes, bytearray)) else open(origem, "rb").read()
    sig = bytes(b[:3])
    if sig == b"CWS":
        b = b[:8] + _descomprimir(b[8:], LIM_ABERTO)
    elif sig != b"FWS":
        raise SwfInvalido("não é um arquivo .swf")
    try:
        bits = Bits(b, 8)
        nb = bits.read(5)
        bits.read(nb * 4)
        pos = bits.pos + (1 if bits.bit else 0) + 4
        brutos, binaries, names = {}, {}, {}
        while pos < len(b):
            hdr, = struct.unpack_from("<H", b, pos)
            pos += 2
            tag, ln = hdr >> 6, hdr & 0x3F
            if ln == 0x3F:
                ln, = struct.unpack_from("<I", b, pos)
                pos += 4
            data = b[pos:pos + ln]
            pos += ln
            if tag == 0:
                break
            if tag in (20, 36) and len(data) > 7:
                cid, = struct.unpack_from("<H", data, 0)
                brutos[cid] = (tag, data)
            elif tag == 87 and len(data) > 6:
                cid, = struct.unpack_from("<H", data, 0)
                binaries[cid] = data[6:]
            elif tag == 76:
                n, = struct.unpack_from("<H", data, 0)
                p = 2
                for _ in range(n):
                    cid, = struct.unpack_from("<H", data, p)
                    p += 2
                    e = data.index(b"\0", p)
                    # one picture can carry several names (Habbo reuses a frame's picture for other frames)
                    names.setdefault(cid, []).append(bytes(data[p:e]).decode("utf-8", "replace"))
                    p = e + 1
    except (struct.error, IndexError, ValueError) as e:
        raise SwfInvalido("arquivo .swf quebrado (%s)" % e)
    imgs = {}
    for cid, (tag, data) in brutos.items():
        nomes = [n for n in names.get(cid, []) if quer is None or quer(n)]
        if not nomes:
            continue
        try:
            _, im = _bitmap(tag, data)
        except (zlib.error, struct.error, ValueError, IndexError):
            im = None
        if im is not None:
            for nome in nomes:   # the same picture under each of its names (callers copy before changing it)
                imgs[nome] = im
    xml = {n: bytes(d).decode("utf-8", "replace") for c, d in binaries.items() for n in names.get(c, [])}
    return imgs, xml
