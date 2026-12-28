import re
import unicodedata

MESES = {
    "enero": 1, "ene": 1, "febrero": 2, "feb": 2, "marzo": 3, "mar": 3, "abril": 4, "abr": 4,
    "mayo": 5, "may": 5, "junio": 6, "jun": 6, "julio": 7, "jul": 7, "agosto": 8, "ago": 8,
    "septiembre": 9, "setiembre": 9, "sep": 9, "sept": 9, "set": 9, "octubre": 10, "oct": 10,
    "noviembre": 11, "nov": 11, "diciembre": 12, "dic": 12,
}

ORIENTACIONES = {
    "norte": "norte", "sur": "sur", "este": "este", "oriente": "este", "oeste": "oeste",
    "occidente": "oeste", "arriba": "arriba", "superior": "arriba", "abajo": "abajo", "inferior": "abajo",
}


def sin_tildes(texto: str) -> str:
    descompuesto = unicodedata.normalize("NFKD", texto)
    return "".join(c for c in descompuesto if not unicodedata.combining(c))


def texto(valor) -> str:
    limpio = sin_tildes(str(valor or "")).lower()
    limpio = re.sub(r"[^\w]+", " ", limpio)
    return re.sub(r"\s+", " ", limpio).strip()


def identificador(valor) -> str:
    return re.sub(r"[^0-9A-Za-z]", "", str(valor or "")).upper()


def nombre(valor) -> str:
    return " ".join(sorted(texto(valor).split()))


def fecha(valor) -> str:
    v = texto(valor)
    if not v:
        return ""
    m = re.fullmatch(r"(\d{4}) (\d{1,2}) (\d{1,2})", v)
    if m:
        return f"{int(m[1]):04d}-{int(m[2]):02d}-{int(m[3]):02d}"
    m = re.fullmatch(r"(\d{1,2}) (\d{1,2}) (\d{4})", v)
    if m:
        return f"{int(m[3]):04d}-{int(m[2]):02d}-{int(m[1]):02d}"
    m = re.fullmatch(r"(\d{1,2}) (?:de )?([a-z]+) (?:de |del )?(\d{4})", v)
    if m and m[2] in MESES:
        return f"{int(m[3]):04d}-{MESES[m[2]]:02d}-{int(m[1]):02d}"
    return v


def estado_civil(valor) -> str:
    v = texto(valor)
    for raiz, normal in (("solter", "soltero"), ("casad", "casado"), ("divorciad", "divorciado"),
                         ("viud", "viudo"), ("union", "union_hecho")):
        if v.startswith(raiz) or v == normal:
            return normal
    return v


def nacionalidad(valor) -> str:
    v = texto(valor)
    if v.startswith("ecuator") or v == "ecuador":
        return "ecuador"
    return v[:-1] if v.endswith(("a", "o")) else v


def numero(valor) -> str:
    v = str(valor or "")
    m = re.search(r"\d[\d.,]*", v)
    if not m:
        return texto(v)
    n = m.group(0).rstrip(".,")
    if "," in n and "." in n:
        n = n.replace(".", "").replace(",", ".") if n.rfind(",") > n.rfind(".") else n.replace(",", "")
    elif "," in n:
        n = n.replace(",", ".") if len(n.split(",")[-1]) != 3 else n.replace(",", "")
    elif n.count(".") > 1 or (n.count(".") == 1 and len(n.split(".")[-1]) == 3 and len(n) > 4):
        n = n.replace(".", "")
    try:
        return f"{float(n):.2f}"
    except ValueError:
        return texto(v)


def orientacion(valor) -> str:
    v = texto(valor)
    for palabra in v.split():
        if palabra in ORIENTACIONES:
            return ORIENTACIONES[palabra]
    return v


COMPARADORES = {
    "texto": texto,
    "id": identificador,
    "nombre": nombre,
    "fecha": fecha,
    "estado_civil": estado_civil,
    "nacionalidad": nacionalidad,
    "numero": numero,
}
