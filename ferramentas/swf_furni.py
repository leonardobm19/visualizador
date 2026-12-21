"""Reads Habbo furni .swf files: embedded bitmaps (by symbol name) and XML (assets, visualization, logic, index)."""
import struct, zlib
from PIL import Image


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
                self.bit = 0; self.pos += 1
        return v


def _bitmap(tag, data):
    cid, fmt, w, h = struct.unpack_from("<HBHH", data, 0)
    alpha = tag == 36
    if fmt == 3:
        ncol = data[7] + 1
        raw = zlib.decompress(data[8:])
        csz = 4 if alpha else 3
        pal = [raw[i * csz:(i + 1) * csz] for i in range(ncol)]
        stride = (w + 3) & ~3
        im = Image.new("RGBA", (w, h))
        px = im.load()
        base = ncol * csz
        for y in range(h):
            for x in range(w):
                c = pal[raw[base + y * stride + x]]
                if alpha:
                    r, g, b, a = c
                    if a: r, g, b = (min(255, r * 255 // a), min(255, g * 255 // a), min(255, b * 255 // a))
                    px[x, y] = (r, g, b, a)
                else:
                    px[x, y] = (c[0], c[1], c[2], 255)
        return cid, im
    if fmt == 5:
        raw = zlib.decompress(data[7:])
        im = Image.frombytes("RGBA", (w, h), raw, "raw", "ARGB")
        if alpha:
            r, g, b, a = im.split()
            # un-premultiply
            def un(ch):
                return Image.eval(Image.merge("LA", (ch, a)).convert("LA").getchannel(0), lambda v: v)
            px = im.load()
            for y in range(h):
                for x in range(w):
                    rr, gg, bb, aa = px[x, y]
                    if 0 < aa < 255:
                        px[x, y] = (min(255, rr * 255 // aa), min(255, gg * 255 // aa), min(255, bb * 255 // aa), aa)
        else:
            im.putalpha(255)
        return cid, im
    return cid, None


def read_swf(path):
    b = open(path, "rb").read()
    sig = b[:3]
    if sig == b"CWS":
        b = b[:8] + zlib.decompress(b[8:])
    elif sig != b"FWS":
        raise ValueError("unsupported swf %r" % sig)
    bits = Bits(b, 8)
    nb = bits.read(5)
    bits.read(nb * 4)
    pos = bits.pos + (1 if bits.bit else 0) + 4
    bitmaps, binaries, names = {}, {}, {}
    while pos < len(b):
        hdr, = struct.unpack_from("<H", b, pos); pos += 2
        tag, ln = hdr >> 6, hdr & 0x3F
        if ln == 0x3F:
            ln, = struct.unpack_from("<I", b, pos); pos += 4
        data = b[pos:pos + ln]; pos += ln
        if tag == 0:
            break
        if tag in (20, 36):
            cid, im = _bitmap(tag, data)
            if im is not None:
                bitmaps[cid] = im
        elif tag == 87:
            cid, = struct.unpack_from("<H", data, 0)
            binaries[cid] = data[6:]
        elif tag == 76:
            n, = struct.unpack_from("<H", data, 0)
            p = 2
            for _ in range(n):
                cid, = struct.unpack_from("<H", data, p); p += 2
                e = data.index(b"\0", p)
                names[cid] = data[p:e].decode("utf-8", "replace"); p = e + 1
    imgs = {names[c]: im for c, im in bitmaps.items() if c in names}
    xml = {names[c]: d.decode("utf-8", "replace") for c, d in binaries.items() if c in names}
    return imgs, xml
