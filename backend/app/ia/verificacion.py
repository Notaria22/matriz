import re
import unicodedata


def _normalizar(texto: str) -> str:
    texto = unicodedata.normalize("NFC", texto or "").lower()
    texto = re.sub(r"[\u00ad\u200b-\u200d\u2060\ufeff]", "", texto)
    texto = re.sub(r"[\u2010-\u2015]", "-", texto)
    texto = re.sub(r"[“”«»]", '"', texto)
    return re.sub(r"\s+", " ", texto).strip()


def _es_campo(nodo) -> bool:
    return isinstance(nodo, dict) and {"valor", "pagina", "fragmento"} <= nodo.keys()


def _recorrer(nodo, ruta: str):
    if _es_campo(nodo):
        yield ruta, nodo
    elif isinstance(nodo, dict):
        for clave, hijo in nodo.items():
            yield from _recorrer(hijo, f"{ruta}.{clave}" if ruta else clave)
    elif isinstance(nodo, list):
        for i, hijo in enumerate(nodo):
            yield from _recorrer(hijo, f"{ruta}[{i}]")


def verificar_fuentes(datos: dict, paginas: list[str] | None) -> dict:
    """Comprueba que cada fragmento citado por el modelo exista de verdad en la página indicada.

    Sin texto (PDF escaneado) no se puede comprobar: cada campo queda para revisión visual.
    """
    if paginas is None:
        con_valor = sum(1 for _, c in _recorrer(datos, "") if (c.get("valor") or "").strip())
        return {"metodo": "imagen", "campos_con_valor": con_valor, "campos_verificados": 0, "observaciones": []}
    paginas_norm = [_normalizar(p) for p in paginas]
    documento_norm = " ".join(paginas_norm)
    observaciones = []
    con_valor = 0

    for ruta, campo in _recorrer(datos, ""):
        valor = (campo.get("valor") or "").strip()
        fragmento = _normalizar(campo.get("fragmento") or "")
        pagina = campo.get("pagina") or 0
        if not valor:
            continue
        con_valor += 1

        if not fragmento:
            observaciones.append({"campo": ruta, "problema": "sin_fragmento",
                                  "detalle": "El modelo dio un valor sin citar de dónde lo sacó."})
        elif 1 <= pagina <= len(paginas_norm) and fragmento in paginas_norm[pagina - 1]:
            pass
        elif fragmento in documento_norm:
            observaciones.append({"campo": ruta, "problema": "pagina_incorrecta",
                                  "detalle": f"El fragmento existe, pero no en la página {pagina}."})
        else:
            observaciones.append({"campo": ruta, "problema": "fragmento_no_encontrado",
                                  "detalle": "El fragmento citado no aparece en el documento."})

    return {
        "metodo": "texto",
        "campos_con_valor": con_valor,
        "campos_verificados": con_valor - len(observaciones),
        "observaciones": observaciones,
    }
