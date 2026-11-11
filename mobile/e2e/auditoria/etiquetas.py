"""Auditoria aproximada de etiquetas de accesibilidad en los .tsx de la app.

Uso: python3 auditar_etiquetas.py <carpeta src>
"""

import glob
import re
import sys

src = sys.argv[1]


def bloques(s, tag):
    """Cada <Tag ...> ... </Tag> (o autocerrado), con su linea de inicio."""
    for m in re.finditer(rf"<{tag}\b", s):
        i = m.start()
        # Fin de la etiqueta de apertura, respetando llaves de JSX
        j, prof = i, 0
        while j < len(s):
            ch = s[j]
            if ch == "{":
                prof += 1
            elif ch == "}":
                prof -= 1
            elif ch == ">" and prof == 0:
                break
            j += 1
        apertura = s[i : j + 1]
        if apertura.endswith("/>"):
            yield s.count("\n", 0, i) + 1, apertura, ""
            continue
        # Cuerpo hasta el cierre que corresponde
        k, nivel = j + 1, 1
        patron = re.compile(rf"<{tag}\b|</{tag}>")
        cuerpo_fin = len(s)
        for mm in patron.finditer(s, j + 1):
            if mm.group().startswith("</"):
                nivel -= 1
                if nivel == 0:
                    cuerpo_fin = mm.start()
                    break
            else:
                nivel += 1
        yield s.count("\n", 0, i) + 1, apertura, s[j + 1 : cuerpo_fin]


solo_icono, sin_rol, campos = [], [], []
for p in sorted(glob.glob(f"{src}/**/*.tsx", recursive=True)):
    s = open(p).read()
    corto = p.replace(src + "/", "")
    for linea, apertura, cuerpo in bloques(s, "Pressable"):
        etiqueta = "accessibilityLabel" in apertura
        tiene_texto = "<Text" in cuerpo or "{children" in cuerpo or "label}" in cuerpo
        # El fondo de una hoja (cerrar al tocar afuera) no necesita rol de boton
        es_fondo = "bg-ink/40" in apertura
        if not etiqueta and not tiene_texto and not es_fondo:
            solo_icono.append(f"{corto}:{linea}")
        if "accessibilityRole" not in apertura and not es_fondo:
            sin_rol.append(f"{corto}:{linea}")
    for linea, apertura, _ in bloques(s, "TextInput"):
        if "accessibilityLabel" not in apertura:
            campos.append(f"{corto}:{linea}")

print(f"Botones solo con icono y sin etiqueta: {len(solo_icono)}")
for x in solo_icono:
    print("  ", x)
print(f"\nCampos de texto sin etiqueta: {len(campos)}")
for x in campos:
    print("  ", x)
print(f"\nBotones sin accessibilityRole: {len(sin_rol)}")
