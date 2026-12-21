"""Sends the site (web/) to the server and, when it changed, the short-link service (servidor/links.py).

    python ferramentas/publicar.py [--simular] [--sem-testes]

Where to send is read from publicar.local.json, next to the README (it is not in the repository; copy
publicar.exemplo.json and fill it in):

    {"ssh": "user@host", "site": "/var/www/visualizador", "servico": "/opt/visualizador-links",
     "unidade": "visualizador-links"}

"servico" and "unidade" may be left out on a site without short links. The site's folder is replaced in one go and
the previous one stays next to it as "<site>.anterior". The web server and the systemd unit are set up once, by hand
(servidor/nginx.exemplo.conf, servidor/visualizador-links.service): this script never touches them.
"""
import argparse
import io
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tarfile

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(RAIZ, "web")

REMOTO = r"""set -e
SITE=%(site)s
SERV=%(servico)s
UNI=%(unidade)s
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
tar xzf - -C "$T" --no-same-owner
chmod -R a+rX "$T/site"
rm -rf "$SITE.novo"
mkdir -p "$(dirname "$SITE")"
mv "$T/site" "$SITE.novo"
if [ -d "$SITE" ]; then rm -rf "$SITE.anterior"; mv "$SITE" "$SITE.anterior"; fi
mv "$SITE.novo" "$SITE"
echo "site: $(find "$SITE" -type f | wc -l) arquivos em $SITE"
if [ -n "$SERV" ]; then
  mkdir -p "$SERV"
  if cmp -s "$T/links.py" "$SERV/links.py"; then
    echo "links curtos: sem mudança"
  else
    install -m 644 "$T/links.py" "$SERV/links.py"
    if [ -n "$UNI" ] && systemctl is-enabled "$UNI" >/dev/null 2>&1; then
      systemctl restart "$UNI"
      sleep 1
      systemctl is-active "$UNI" >/dev/null && echo "links curtos: atualizado, serviço reiniciado" || { echo "links curtos: o serviço NÃO subiu"; exit 1; }
    else
      echo "links curtos: links.py copiado; o serviço ainda não está instalado"
    fi
  fi
fi
"""


def configuracao():
    caminho = os.path.join(RAIZ, "publicar.local.json")
    if not os.path.exists(caminho):
        sys.exit("Falta o publicar.local.json: copie o publicar.exemplo.json e preencha.")
    cfg = json.load(open(caminho, encoding="utf-8"))
    if not re.match(r"^[\w.\-]+@[\w.\-:]+$", cfg.get("ssh", "")):
        sys.exit('publicar.local.json: "ssh" deve ser usuario@servidor.')
    for campo in ("site", "servico"):
        v = cfg.get(campo, "")
        if campo == "site" and not v:
            sys.exit('publicar.local.json: falta "site".')
        if v and (not v.startswith("/") or v.rstrip("/") in ("", "/var/www", "/home", "/opt", "/etc", "/usr", "/var")):
            sys.exit('publicar.local.json: "%s" deve ser uma pasta só do visualizador, com o caminho inteiro.' % campo)
    if not re.match(r"^[\w.\-@]*$", cfg.get("unidade", "")):
        sys.exit('publicar.local.json: "unidade" tem caracteres que não servem.')
    return cfg


def testar():
    subprocess.run([sys.executable, "-I", os.path.join(RAIZ, "ferramentas", "versao.py")], check=True)
    if shutil.which("node"):
        r = subprocess.run(["node", os.path.join(RAIZ, "ferramentas", "testar_validacao.js")])
        if r.returncode:
            sys.exit("A validação falhou: nada foi enviado.")
    else:
        print("aviso: sem o node aqui, o teste da validação não rodou")
    r = subprocess.run([sys.executable, "-I", os.path.join(RAIZ, "ferramentas", "testar_links.py")])
    if r.returncode:
        sys.exit("O teste dos links curtos falhou: nada foi enviado.")


def pacote():
    """(tar.gz bytes, file count, bytes) of the site plus links.py. Test files (names starting with "_") stop it."""
    buf = io.BytesIO()
    n = total = 0
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for pasta, pastas, nomes in os.walk(WEB):
            pastas[:] = sorted(p for p in pastas if p != "__pycache__")
            for nome in sorted(nomes):
                caminho = os.path.join(pasta, nome)
                rel = os.path.relpath(caminho, WEB).replace(os.sep, "/")
                if any(parte.startswith(("_", ".")) for parte in rel.split("/")):
                    sys.exit("Há um arquivo de teste ou escondido em web/: %s. Tire antes de publicar." % rel)
                tar.add(caminho, arcname="site/" + rel)
                n += 1
                total += os.path.getsize(caminho)
        tar.add(os.path.join(RAIZ, "servidor", "links.py"), arcname="links.py")
    return buf.getvalue(), n, total


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--simular", action="store_true", help="show what would be sent, without connecting")
    ap.add_argument("--sem-testes", action="store_true", help="skip the tests (not recommended)")
    args = ap.parse_args()
    cfg = configuracao()
    if not args.sem_testes:
        testar()
    dados, n, total = pacote()
    remoto = REMOTO % {"site": shlex.quote(cfg["site"].rstrip("/")), "servico": shlex.quote(cfg.get("servico", "").rstrip("/")),
                       "unidade": shlex.quote(cfg.get("unidade", ""))}
    print("%d arquivos do site (%.1f MB, %.1f MB compactado) para %s:%s" % (n, total / 1e6, len(dados) / 1e6, cfg["ssh"], cfg["site"]))
    if args.simular:
        print("--simular: nada foi enviado. O servidor rodaria:\n" + remoto)
        return
    r = subprocess.run(["ssh", "-o", "BatchMode=yes", cfg["ssh"], remoto], input=dados)
    if r.returncode:
        sys.exit("A publicação falhou (ssh saiu com %d)." % r.returncode)
    print("publicado.")


if __name__ == "__main__":
    main()
