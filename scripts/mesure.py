"""Mesure du volume de code pour le suivi de l allegement (voir docs/ALLEGEMENT.md).

Compte les caracteres des fichiers de src, sans les tests ni les dictionnaires anglais (« const en: Dict = { ... }; »),
en distinguant le total et le code hors commentaires et lignes vides. Mesure aussi styles.css et main.js s ils existent.
Utilisation : python3 scripts/mesure.py . [detail]
"""
import json, os, re, sys

root = sys.argv[1] if len(sys.argv) > 1 else "."


def sans_commentaires(s):
    s = re.sub(r"/\*.*?\*/", "", s, flags=re.S)
    return "\n".join(l for l in s.split("\n") if l.strip() and not l.strip().startswith("//"))


total = code = 0
rows = []
for d, _, fs in os.walk(os.path.join(root, "src")):
    for f in fs:
        if not f.endswith(".ts"):
            continue
        p = os.path.join(d, f)
        s = re.sub(r"const en: Dict = \{.*?\n\};\n", "", open(p, encoding="utf-8").read(), flags=re.S)
        a, c = len(s), len(sans_commentaires(s))
        rows.append((c, a, os.path.relpath(p, root)))
        total += a
        code += c
if len(sys.argv) > 2:
    for c, a, p in sorted(rows, reverse=True):
        print(f"{c:7d} {a:7d}  {p}")


def taille(p):
    p = os.path.join(root, p)
    return os.path.getsize(p) if os.path.exists(p) else None


print(json.dumps({"src_total_hors_EN": total, "src_hors_commentaires_hors_EN": code, "styles_css": taille("styles.css"), "main_js": taille("main.js")}))
