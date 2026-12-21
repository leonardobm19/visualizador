"""Local server for the viewer (visualizador/web) that tells the browser to check every file again before using its
cached copy (Cache-Control: no-cache). With plain `python -m http.server` the browser kept an old index.html and
mixed it with the new script (2026-12-21). It also answers the two services the site has online, short links
(servidor/links.py) and furni pictures (servidor/mobis.py, which downloads from Habbo), under /api.

    python -I visualizador/ferramentas/servidor.py [port]      (default 8767, only on this computer: 127.0.0.1)
"""
import functools
import http.server
import os
import sys
import tempfile

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(RAIZ, "web")
sys.path.insert(0, os.path.join(RAIZ, "servidor"))
import links  # noqa: E402  (the short-link service, the same code that runs online)
import mobis  # noqa: E402  (the furni picture service, likewise)


# The same headers the site needs wherever it is published (README, "Segurança"), so what is tested here is what
# goes online. The policy lets the page load only its own files: a script slipped into a preset would not run.
CABECALHOS = {
    "Cache-Control": "no-cache",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                               "img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; "
                               "frame-ancestors 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}


class SemCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        for nome, valor in CABECALHOS.items():
            self.send_header(nome, valor)
        super().end_headers()

    def list_directory(self, path):   # no folder listings: only the files the page asks for by name
        self.send_error(404, "File not found")
        return None


def main():
    porta = int(sys.argv[1]) if len(sys.argv) > 1 else 8767
    # short links kept in a temporary folder: here they are only for trying the site out
    guardados = links.Links(os.path.join(tempfile.gettempdir(), "visualizador-links-local"))
    # furni pictures drawn here are kept between runs, like on the site
    desenhos = mobis.Mobis(os.path.join(tempfile.gettempdir(), "visualizador-mobis-local"))
    local = type("Local", (mobis.Api, links.Api, SemCache), {"links": guardados, "mobis": desenhos, "prefixo": "/api"})
    handler = functools.partial(local, directory=WEB)
    with http.server.ThreadingHTTPServer(("127.0.0.1", porta), handler) as srv:
        print("visualizador em http://localhost:%d/" % porta, flush=True)
        srv.serve_forever()


if __name__ == "__main__":
    main()
