"""Puts a short content hash on the page's style and script links (estilo.css?v=..., visualizador.js?v=...), so a
browser that kept an old copy loads the new one. Run it after changing web/estilo.css or web/visualizador.js:

    python -I visualizador/ferramentas/versao.py

On 2026-12-21 the user's browser loaded the new index.html with the old script and style from its cache, and the
panel looked unchanged."""
import hashlib
import os
import re

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")


def main():
    pagina = os.path.join(WEB, "index.html")
    with open(pagina, encoding="utf-8", newline="") as f:
        html = f.read()
    for nome in ("estilo.css", "visualizador.js"):
        with open(os.path.join(WEB, nome), "rb") as f:
            h = hashlib.sha1(f.read()).hexdigest()[:10]
        html, n = re.subn(re.escape(nome) + r'(\?v=[0-9a-f]*)?"', nome + "?v=" + h + '"', html)
        if n != 1:
            raise SystemExit(f"index.html should link {nome} once, found {n}")
        print(f"{nome}?v={h}")
    with open(pagina, "w", encoding="utf-8", newline="") as f:
        f.write(html)


if __name__ == "__main__":
    main()
