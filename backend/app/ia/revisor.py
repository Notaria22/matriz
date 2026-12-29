"""Paso 6: revisión automática de la matriz ya armada, con una segunda llamada a la IA.

La IA lee el documento con los datos reales y devuelve observaciones, cada una con un fragmento
literal. El código comprueba que el fragmento exista en el documento y marca si cae dentro de
la minuta del abogado (que se transcribe tal cual y no se corrige en la matriz). Las
observaciones no bloquean: el matrizador decide si corrige los datos y vuelve a redactar.
"""
from app.ia.cliente import ResultadoIA, invocar_estructurado
from app.ia.prompts import SISTEMA_REVISAR
from app.ia.redaccion import rellenar
from app.ia.verificacion import _normalizar

GRAVEDADES = ("alta", "media", "baja")

ESQUEMA_REVISION = {
    "type": "object",
    "properties": {
        "observaciones": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "fragmento": {"type": "string", "description": "Texto literal y corto del documento"},
                    "problema": {"type": "string", "description": "Qué está mal, en una frase"},
                    "sugerencia": {"type": "string", "description": "Cómo debería decir, o '' si no aplica"},
                    "gravedad": {"type": "string", "enum": list(GRAVEDADES)},
                },
                "required": ["fragmento", "problema", "sugerencia", "gravedad"],
            },
        },
        "resumen": {"type": "string", "description": "Una frase con el resultado general"},
    },
    "required": ["observaciones", "resumen"],
}


def referencia(contexto) -> list[dict]:
    """Lo que el revisor necesita saber de cada compareciente para revisar concordancias."""
    return [{
        "numero": c.datos["numero"],
        "rol": c.rol,
        "nombre": c.datos["nombreCompleto"].strip(),
        "genero": c.datos["genero"] or "no indicado",
        "estado_civil": c.datos["estadoCivilTexto"],
        "nacionalidad": c.datos["nacionalidad"],
    } for c in contexto.comparecientes]


def documento_lleno(documento: str, marcadores: dict[str, str]) -> str:
    return rellenar(documento, marcadores).replace("\n\n---\n\n", "\n\n")


def revisar(texto: str, comparecientes: list[dict], modelo: str) -> ResultadoIA:
    contenido = [{"text": (
        "Datos de referencia de los comparecientes:\n"
        + "\n".join(f"- Compareciente {c['numero']} ({c['rol']}): {c['nombre']}, género {c['genero']}, "
                    f"estado civil {c['estado_civil']}, nacionalidad {c['nacionalidad']}" for c in comparecientes)
        + "\n\nMatriz a revisar:\n\n" + texto
    )}]
    return invocar_estructurado(
        modelo=modelo, sistema=SISTEMA_REVISAR, contenido=contenido, herramienta="revisar_matriz",
        descripcion="Devuelve las observaciones de la revisión.", esquema=ESQUEMA_REVISION, max_tokens=4000,
    )


def ubicar(observaciones: list[dict], texto: str, minuta: str) -> list[dict]:
    """Marca si cada fragmento existe en el documento y si cae dentro de la minuta."""
    documento_norm = _normalizar(texto)
    minuta_norm = _normalizar(minuta)
    resultado = []
    for o in observaciones:
        fragmento = (o.get("fragmento") or "").strip()
        norm = _normalizar(fragmento)
        gravedad = o.get("gravedad") if o.get("gravedad") in GRAVEDADES else "media"
        resultado.append({
            "fragmento": fragmento,
            "problema": (o.get("problema") or "").strip(),
            "sugerencia": (o.get("sugerencia") or "").strip(),
            "gravedad": gravedad,
            "ubicado": bool(norm) and norm in documento_norm,
            "en_minuta": bool(norm) and bool(minuta_norm) and norm in minuta_norm,
        })
    orden = {g: i for i, g in enumerate(GRAVEDADES)}
    return sorted(resultado, key=lambda o: orden[o["gravedad"]])
