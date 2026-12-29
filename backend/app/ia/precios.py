# Precios en USD por millón de tokens: (entrada, salida, entrada en caché).
# La entrada en caché es None cuando el proveedor no la cobra aparte.
PRECIOS_POR_MILLON = {
    # Amazon Bedrock (perfil de inferencia us., con el recargo incluido)
    "amazon.nova-2-lite-v1:0": (0.33, 2.75, None),
    "amazon.nova-pro-v1:0": (0.80, 3.20, None),
    "anthropic.claude-haiku-5-5": (0.11, 0.55, None),
    "anthropic.claude-sonnet-5-5": (2.20, 11.00, None),
    # OpenAI (tarifa estándar, contexto corto, diciembre 2026)
    "gpt-6-luna": (0.10, 0.50, 0.01),
    "gpt-6.1-terra": (1.00, 5.00, 0.05),
    "gpt-6.2-sol": (2.00, 10.00, 0.10),
    "gpt-6.3-astra": (8.00, 40.00, 0.40),
}


def _id_base(modelo: str) -> str:
    partes = modelo.split(".", 1)
    if len(partes) == 2 and partes[0] in {"us", "eu", "global", "jp", "au", "apac"}:
        return partes[1]
    return modelo


def costo_usd(modelo: str, tokens_entrada: int, tokens_salida: int, tokens_cacheados: int = 0) -> float:
    """Costo de una llamada. tokens_entrada incluye los cacheados, que se cobran a su propio precio."""
    precio = PRECIOS_POR_MILLON.get(_id_base(modelo))
    if not precio:
        return 0.0
    entrada, salida, cacheada = precio
    if cacheada is None:
        cacheada, tokens_cacheados = entrada, 0
    normales = max(tokens_entrada - tokens_cacheados, 0)
    total = normales * entrada + tokens_cacheados * cacheada + tokens_salida * salida
    return round(total / 1_000_000, 6)
