"""Writes web/dados/wired.json: the Portuguese name, category and window fields of every wired box, from the
wired catalog (wired-docs/dados_*.json), plus a clean G-Presets entry for each box (from the catalog exports in
impressora-wired/exports) so the viewer's editor can save real presets, and what each options slot means
(wired-docs/formatos.json, run wired-docs/formatos.py first).

    python -I visualizador/ferramentas/info_wired.py
"""
import glob
import json
import os
import re

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
DOCS = os.path.join(os.path.dirname(RAIZ), "wired-docs")
SAIDA = os.path.join(RAIZ, "web", "dados", "wired.json")

CATEGORIAS = [("ativadores", "Ativador"), ("efeitos", "Efeito"), ("condicoes", "Condição"),
              ("seletores", "Seletor"), ("extras", "Extra"), ("variaveis", "Variável"), ("baus", "Baú"),
              ("arquivo", "Arquivo"), ("interface", "Interface")]

# Boxes that came after the catalog (2026-12-16), seen in game since.
EXTRAS = {
    "wf_act_pet_move": {"pt": "Mascote anda até o Mobi", "cat": "Efeito"},
    "wf_xtra_var_web_api": {"pt": "Complemento Global de Variável: Web API", "cat": "Extra"},
}


EXPORTS = os.path.join(os.path.dirname(RAIZ), "impressora-wired", "exports")
ALTURA = {"triggers": 0.65, "conditions": 0.65, "effects": 0.65, "addons": 0.37, "selectors": 1.0, "variables": 1.2}
# The game's own height for each class (logic XML <dimensions z>, in sprites.json) wins over the table above, so a
# stack built in the editor sits the way the game stacks it, with no gaps.
try:
    _dims = json.load(open(os.path.join(RAIZ, "web", "dados", "sprites.json"), encoding="utf-8"))
    ALTURA_REAL = {c: v["dims"][2] for c, v in _dims.items() if isinstance(v, dict) and v.get("dims") and v["dims"][2] > 0}
except (OSError, ValueError):
    ALTURA_REAL = {}


def modelos():
    """A clean G-Presets entry for every box, from the catalog exports (one of each box, as it comes from the
    catalog) and the interface test: picked furni and variables emptied, so the editor can fill them."""
    out = {}
    arquivos = sorted(glob.glob(os.path.join(EXPORTS, "catalogo *.json"))) + [os.path.join(EXPORTS, "teste interface.json")]
    for arq in arquivos:
        if not os.path.exists(arq):
            continue
        d = json.load(open(arq, encoding="utf-8"))
        fur = {f["id"]: f["className"] for f in d["furni"]}
        for tipo, lista in d["wired"].items():
            if not isinstance(lista, list):
                continue
            for e in lista:
                cls = fur[e["wiredId"]]
                if cls in out:
                    continue
                m = {k: v for k, v in e.items() if k != "wiredId"}
                m["items"], m["secondItems"] = [], []
                m["variableIds"] = ["0"] * len(m.get("variableIds", []))
                if tipo == "variables":
                    m["variableId"] = ""
                    m["config"] = ""
                if tipo == "triggers" and cls == "wf_trg_ui_input":
                    m["config"] = ""
                out[cls] = {"tipo": tipo, "altura": ALTURA_REAL.get(cls, ALTURA[tipo]), "e": m}
    return out


def publico(texto):
    """The catalog's field notes without the author's private remarks ("JÁ USADO no ..."): this text goes online."""
    return re.sub(r"\s*JÁ USADO[^.;]*[.;]?", "", texto).strip()


def main():
    out = {}
    for arq, cat in CATEGORIAS:
        caminho = os.path.join(DOCS, "dados_%s.json" % arq)
        if not os.path.exists(caminho):
            continue
        for e in json.load(open(caminho, encoding="utf-8")):
            out[e["cls"]] = {"pt": e.get("pt", e["cls"]), "cat": cat, "campos": publico(e.get("campos", ""))}
    for cls, e in EXTRAS.items():
        out.setdefault(cls, {**e, "campos": ""})
    ms = modelos()
    for cls, m in ms.items():
        if cls in out:
            out[cls]["modelo"] = m
    # What each options slot means, from the decoding session (wired-docs/formatos.py): the editor names the fields.
    fmt = os.path.join(DOCS, "formatos.json")
    if os.path.exists(fmt):
        for cls, f in json.load(open(fmt, encoding="utf-8")).items():
            if cls in out:
                out[cls]["formato"] = f["status"]
                if f.get("campos"):
                    out[cls]["opcoes"] = f["campos"]
    json.dump(out, open(SAIDA, "w", encoding="utf-8", newline="\n"), ensure_ascii=False, indent=0, sort_keys=True)
    print("wired.json: %d caixas, %d com modelo de preset" % (len(out), sum(1 for e in out.values() if "modelo" in e)))


if __name__ == "__main__":
    main()
