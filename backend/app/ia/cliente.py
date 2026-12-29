"""Llamadas a los modelos de IA con salida estructurada.

El admin elige el proveedor ("openai" o "bedrock") en la pantalla de trámites con IA; si
nunca lo eligió, se usa IA_PROVEEDOR del .env. Cada proveedor tiene en el .env su llave y sus
modelos por tarea (OPENAI_MODELO_* y BEDROCK_MODELO_*). La llamada va
al proveedor que corresponde al nombre del modelo, así el script de evaluación puede
comparar modelos de los dos.

El contenido se arma en un formato neutro (el de Bedrock):
    {"text": "..."}  o  {"image": {"format": "jpeg", "source": {"bytes": b"..."}}}
"""
import base64
import copy
import json
import os
import re
import time
from dataclasses import dataclass

from app.config import settings
from app.ia.precios import costo_usd

PROVEEDORES = ("openai", "bedrock")

# Los modelos de OpenAI razonan antes de responder y esos tokens cuentan como salida.
MARGEN_RAZONAMIENTO = 4000


class ErrorIA(Exception):
    pass


@dataclass
class ResultadoIA:
    datos: dict
    modelo: str
    tokens_entrada: int
    tokens_salida: int
    costo_usd: float
    duracion_ms: int


def modelo_para(tarea: str, proveedor: str | None = None) -> str:
    """Modelo que se usa para una tarea ("clasificar", "extraer" o "redactar").

    El proveedor lo elige el admin en el sistema; si no se indica, se usa IA_PROVEEDOR del .env.
    """
    proveedor = (proveedor or settings.IA_PROVEEDOR).strip().lower()
    if proveedor not in PROVEEDORES:
        raise ErrorIA(f"El proveedor de IA '{proveedor}' no es válido. Use openai o bedrock.")
    variable = f"{proveedor.upper()}_MODELO_{tarea.upper()}"
    modelo = getattr(settings, variable, "").strip()
    if not modelo:
        raise ErrorIA(f"Falta {variable} en el .env del servidor.")
    return modelo


def proveedor_configurado(proveedor: str) -> bool:
    """Si el servidor tiene la llave del proveedor en el .env (sin revelarla)."""
    if proveedor == "openai":
        return bool(settings.OPENAI_API_KEY)
    if proveedor == "bedrock":
        return bool(os.environ.get("AWS_ACCESS_KEY_ID") and os.environ.get("AWS_SECRET_ACCESS_KEY"))
    return False


def proveedor_de(modelo: str) -> str:
    return "openai" if re.match(r"(gpt-|o\d)", modelo) else "bedrock"


def invocar_estructurado(
    modelo: str,
    sistema: str,
    contenido: list[dict],
    herramienta: str,
    descripcion: str,
    esquema: dict,
    max_tokens: int = 5000,
) -> ResultadoIA:
    """Llama al modelo obligándolo a responder con el esquema JSON indicado."""
    if proveedor_de(modelo) == "openai":
        return _invocar_openai(modelo, sistema, contenido, herramienta, descripcion, esquema, max_tokens)
    return _invocar_bedrock(modelo, sistema, contenido, herramienta, descripcion, esquema, max_tokens)


# --- Amazon Bedrock -------------------------------------------------------------------

_bedrock_cliente = None


def _bedrock():
    global _bedrock_cliente
    if _bedrock_cliente is None:
        import boto3
        from botocore.config import Config

        _bedrock_cliente = boto3.client(
            "bedrock-runtime",
            region_name=settings.AWS_REGION,
            config=Config(read_timeout=300, retries={"max_attempts": 3, "mode": "adaptive"}),
        )
    return _bedrock_cliente


def _invocar_bedrock(modelo, sistema, contenido, herramienta, descripcion, esquema, max_tokens) -> ResultadoIA:
    from botocore.exceptions import BotoCoreError, ClientError

    # AWS recomienda decodificación codiciosa (topK 1) para que Nova use bien las herramientas.
    extra = {"inferenceConfig": {"topK": 1}} if "nova" in modelo else {}
    inicio = time.monotonic()
    try:
        respuesta = _bedrock().converse(
            modelId=modelo,
            system=[{"text": sistema}],
            messages=[{"role": "user", "content": contenido}],
            inferenceConfig={"maxTokens": max_tokens, "temperature": 0.00001},
            additionalModelRequestFields=extra,
            toolConfig={
                "tools": [{"toolSpec": {
                    "name": herramienta,
                    "description": descripcion,
                    "inputSchema": {"json": esquema},
                }}],
                "toolChoice": {"tool": {"name": herramienta}},
            },
        )
    except ClientError as e:
        codigo = e.response.get("Error", {}).get("Code", "")
        mensaje = e.response.get("Error", {}).get("Message", str(e))
        raise ErrorIA(f"Bedrock respondió {codigo}: {mensaje}") from e
    except BotoCoreError as e:
        raise ErrorIA(f"No se pudo conectar con Bedrock: {e}") from e

    duracion_ms = int((time.monotonic() - inicio) * 1000)
    uso = respuesta.get("usage", {})
    entrada = uso.get("inputTokens", 0)
    salida = uso.get("outputTokens", 0)

    motivo = respuesta.get("stopReason")
    bloques = respuesta.get("output", {}).get("message", {}).get("content", [])
    datos = next((b["toolUse"]["input"] for b in bloques if "toolUse" in b), None)
    if datos is None:
        raise ErrorIA(f"El modelo no devolvió la estructura pedida (motivo: {motivo}).")
    if motivo == "max_tokens":
        raise ErrorIA("La respuesta del modelo quedó incompleta por exceder el máximo de tokens.")

    return ResultadoIA(
        datos=datos,
        modelo=modelo,
        tokens_entrada=entrada,
        tokens_salida=salida,
        costo_usd=costo_usd(modelo, entrada, salida),
        duracion_ms=duracion_ms,
    )


# --- OpenAI ---------------------------------------------------------------------------

_openai_cliente = None


def _openai():
    global _openai_cliente
    if _openai_cliente is None:
        if not settings.OPENAI_API_KEY:
            raise ErrorIA("Falta OPENAI_API_KEY en el .env del servidor.")
        from openai import OpenAI

        _openai_cliente = OpenAI(api_key=settings.OPENAI_API_KEY, timeout=300, max_retries=3)
    return _openai_cliente


def _contenido_openai(contenido: list[dict]) -> list[dict]:
    partes = []
    for bloque in contenido:
        if "text" in bloque:
            partes.append({"type": "input_text", "text": bloque["text"]})
        elif "image" in bloque:
            imagen = bloque["image"]
            datos = base64.b64encode(imagen["source"]["bytes"]).decode("ascii")
            partes.append({
                "type": "input_image",
                "image_url": f"data:image/{imagen.get('format', 'jpeg')};base64,{datos}",
                "detail": "high",
            })
    return partes


def esquema_estricto(esquema: dict) -> dict:
    """El modo estricto de OpenAI exige additionalProperties: false y todas las propiedades
    en required, en cada objeto del esquema."""
    def ajustar(nodo):
        if isinstance(nodo, list):
            return [ajustar(n) for n in nodo]
        if not isinstance(nodo, dict):
            return nodo
        nuevo = {clave: ajustar(valor) for clave, valor in nodo.items()}
        if nuevo.get("type") == "object":
            nuevo["additionalProperties"] = False
            nuevo["required"] = list(nuevo.get("properties", {}))
        return nuevo

    return ajustar(copy.deepcopy(esquema))


def _invocar_openai(modelo, sistema, contenido, herramienta, descripcion, esquema, max_tokens) -> ResultadoIA:
    import openai

    parametros = {
        "model": modelo,
        "instructions": sistema,
        "input": [{"role": "user", "content": _contenido_openai(contenido)}],
        "text": {"format": {
            "type": "json_schema",
            "name": herramienta,
            "description": descripcion,
            "schema": esquema_estricto(esquema),
            "strict": True,
        }},
        "max_output_tokens": max_tokens + MARGEN_RAZONAMIENTO,
        # No guardar la respuesta en OpenAI: los documentos tienen datos personales.
        "store": False,
    }
    if settings.OPENAI_RAZONAMIENTO:
        parametros["reasoning"] = {"effort": settings.OPENAI_RAZONAMIENTO}

    inicio = time.monotonic()
    try:
        respuesta = _openai().responses.create(**parametros)
    except openai.APIStatusError as e:
        detalle = e.body.get("message") if isinstance(e.body, dict) else None
        raise ErrorIA(f"OpenAI respondió {e.status_code}: {detalle or e.message}") from e
    except openai.APIConnectionError as e:
        raise ErrorIA(f"No se pudo conectar con OpenAI: {e}") from e
    duracion_ms = int((time.monotonic() - inicio) * 1000)

    if respuesta.status == "incomplete":
        motivo = getattr(respuesta.incomplete_details, "reason", None)
        if motivo == "max_output_tokens":
            raise ErrorIA("La respuesta del modelo quedó incompleta por exceder el máximo de tokens.")
        raise ErrorIA(f"La respuesta del modelo quedó incompleta (motivo: {motivo}).")

    texto = ""
    for item in respuesta.output or []:
        for parte in getattr(item, "content", None) or []:
            if getattr(parte, "type", "") == "refusal":
                raise ErrorIA(f"El modelo se negó a responder: {parte.refusal}")
            if getattr(parte, "type", "") == "output_text":
                texto += parte.text
    try:
        datos = json.loads(texto)
    except json.JSONDecodeError as e:
        raise ErrorIA("El modelo no devolvió la estructura pedida.") from e

    uso = respuesta.usage
    entrada = uso.input_tokens if uso else 0
    salida = uso.output_tokens if uso else 0
    detalles = getattr(uso, "input_tokens_details", None)
    cacheados = getattr(detalles, "cached_tokens", 0) or 0

    return ResultadoIA(
        datos=datos,
        modelo=modelo,
        tokens_entrada=entrada,
        tokens_salida=salida,
        costo_usd=costo_usd(modelo, entrada, salida, cacheados),
        duracion_ms=duracion_ms,
    )
