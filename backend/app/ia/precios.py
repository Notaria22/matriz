# Precios en USD por millón de tokens: (entrada, salida, entrada en caché).
# La entrada en caché es None cuando no la usamos o el proveedor no la cobra aparte.
PRECIOS_POR_MILLON = {
    # Anthropic (diciembre 2026)
    "claude-haiku-5-5": (0.10, 0.50, None),
    "claude-sonnet-5-5": (2.00, 10.00, None),
    "claude-sonnet-5-6": (2.00, 10.00, None),
    "claude-opus-5-5": (4.00, 20.00, None),
    "claude-opus-5-6": (4.00, 20.00, None),
    # OpenAI (tarifa estándar, contexto corto, diciembre 2026)
    "gpt-6-luna": (0.10, 0.50, 0.01),
    "gpt-6.1-terra": (1.00, 5.00, 0.05),
    "gpt-6.2-sol": (2.00, 10.00, 0.10),
    "gpt-6.3-astra": (8.00, 40.00, 0.40),
}

# Modelos que cobran más cuando la entrada pasa de cierto tamaño: (umbral, entrada, salida).
PRECIOS_CONTEXTO_LARGO = {
    "claude-haiku-5-5": (100_000, 0.50, 2.50),
}


def costo_usd(modelo: str, tokens_entrada: int, tokens_salida: int, tokens_cacheados: int = 0) -> float:
    """Costo de una llamada. tokens_entrada incluye los cacheados, que se cobran a su propio precio."""
    precio = PRECIOS_POR_MILLON.get(modelo)
    if not precio:
        return 0.0
    entrada, salida, cacheada = precio
    largo = PRECIOS_CONTEXTO_LARGO.get(modelo)
    if largo and tokens_entrada > largo[0]:
        entrada, salida = largo[1], largo[2]
    if cacheada is None:
        cacheada, tokens_cacheados = entrada, 0
    normales = max(tokens_entrada - tokens_cacheados, 0)
    total = normales * entrada + tokens_cacheados * cacheada + tokens_salida * salida
    return round(total / 1_000_000, 6)
