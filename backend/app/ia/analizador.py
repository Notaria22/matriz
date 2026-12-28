from dataclasses import dataclass, field

from app.ia.cliente import ResultadoIA, invocar_estructurado, modelo_para
from app.ia.esquemas import ESQUEMA_CLASIFICACION, ESQUEMAS_EXTRACCION
from app.ia.pdf import PDFLeido
from app.ia.prompts import SISTEMA_CLASIFICAR, SISTEMA_EXTRAER, VERSION_PROMPTS
from app.ia.verificacion import verificar_fuentes

PAGINAS_PARA_CLASIFICAR = 2
CARACTERES_PARA_CLASIFICAR = 6000

INSTRUCCION_IMAGENES = (
    "El documento está escaneado. Cada imagen va precedida de su separador de página. "
    "En 'fragmento' transcribe literalmente el texto que se ve en la imagen."
)


@dataclass
class ResultadoAnalisis:
    tipo: str
    clasificacion: dict
    metodo: str
    extraccion: dict | None = None
    verificacion: dict | None = None
    llamadas: list[tuple[str, ResultadoIA]] = field(default_factory=list)
    version_prompts: str = VERSION_PROMPTS


def _contenido(pdf: PDFLeido, hasta_pagina: int | None = None) -> list[dict]:
    if pdf.tiene_texto:
        texto = pdf.texto_con_paginas(hasta_pagina)
        if hasta_pagina:
            texto = texto[:CARACTERES_PARA_CLASIFICAR]
        return [{"text": texto}]
    bloques = [{"text": INSTRUCCION_IMAGENES}]
    imagenes = pdf.imagenes_jpeg(hasta_pagina) if hasta_pagina else pdf.imagenes_jpeg()
    for i, imagen in enumerate(imagenes, start=1):
        bloques.append({"text": f"=== PÁGINA {i} ==="})
        bloques.append({"image": {"format": "jpeg", "source": {"bytes": imagen}}})
    return bloques


def clasificar(pdf: PDFLeido, modelo: str | None = None) -> ResultadoIA:
    return invocar_estructurado(
        modelo=modelo or modelo_para("clasificar"),
        sistema=SISTEMA_CLASIFICAR,
        contenido=_contenido(pdf, PAGINAS_PARA_CLASIFICAR),
        herramienta="clasificar_documento",
        descripcion="Registra el tipo de documento.",
        esquema=ESQUEMA_CLASIFICACION,
        max_tokens=300,
    )


def extraer(pdf: PDFLeido, tipo: str, modelo: str | None = None) -> ResultadoIA:
    return invocar_estructurado(
        modelo=modelo or modelo_para("extraer"),
        sistema=SISTEMA_EXTRAER,
        contenido=_contenido(pdf),
        herramienta=f"registrar_{tipo}",
        descripcion=f"Registra los datos extraídos del documento de tipo {tipo}.",
        esquema=ESQUEMAS_EXTRACCION[tipo],
    )


def analizar(pdf: PDFLeido, modelo_clasificar: str | None = None, modelo_extraer: str | None = None,
             tipo_declarado: str | None = None) -> ResultadoAnalisis:
    """Clasifica el PDF y extrae sus datos y verifica las citas.

    La IA siempre clasifica, para detectar si el matrizador eligió mal el tipo; la
    extracción usa el tipo que eligió el matrizador, si lo eligió.
    """
    metodo = "texto" if pdf.tiene_texto else "imagen"
    llamada = clasificar(pdf, modelo_clasificar)
    resultado = ResultadoAnalisis(tipo=llamada.datos.get("tipo", "otro"), metodo=metodo,
                                  clasificacion=llamada.datos)
    resultado.llamadas.append(("clasificacion", llamada))

    tipo_extraccion = tipo_declarado or resultado.tipo
    if tipo_extraccion in ESQUEMAS_EXTRACCION:
        llamada = extraer(pdf, tipo_extraccion, modelo_extraer)
        resultado.extraccion = llamada.datos
        resultado.verificacion = verificar_fuentes(llamada.datos, pdf.paginas if pdf.tiene_texto else None)
        resultado.llamadas.append(("extraccion", llamada))

    return resultado
