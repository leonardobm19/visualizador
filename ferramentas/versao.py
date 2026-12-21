"""Puts a short content hash on the page's style and script links (estilo.css?v=..., visualizador.js?v=...), so a
browser that kept an old copy loads the new one, and copies the picture service's VERSAO_DESENHO onto the vw-mobis
tag, so furni pictures drawn before a drawing fix are asked for again. Run it after changing web/estilo.css,
web/visualizador.js or VERSAO_DESENHO in servidor/mobis.py:

    python -I visualizador/ferramentas/versao.py

On 2026-12-21 the user's browser loaded the new index.html with the old script and style from its cache, and the
panel looked unchanged."""
import hashlib
import os
import re

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(RAIZ, "web")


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
    with open(os.path.join(RAIZ, "servidor", "mobis.py"), encoding="utf-8") as f:
        desenho = re.search(r"^VERSAO_DESENHO = (\d+)", f.read(), re.M)
    if not desenho:
        raise SystemExit("servidor/mobis.py should set VERSAO_DESENHO")
    html, n = re.subn(r'(<meta name="vw-mobis" content="[^"]*")( data-v="\d*")?>', r'\1 data-v="%s">' % desenho.group(1), html)
    if n > 1:
        raise SystemExit(f"index.html should have one vw-mobis tag, found {n}")
    print("desenho dos mobis: v%s" % desenho.group(1) if n else "sem a tag vw-mobis: nada a marcar")
    with open(pagina, "w", encoding="utf-8", newline="") as f:
        f.write(html)


if __name__ == "__main__":
    main()
