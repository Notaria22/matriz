import hashlib
import io
from dataclasses import dataclass

import pypdfium2 as pdfium
from pypdf import PdfReader
from pypdf.errors import PdfReadError

from app.config import settings

MIN_CARACTERES_POR_PAGINA = 40
MAX_PAGINAS_IMAGEN = 6
ESCALA_IMAGEN = 2.0


class ErrorPDF(Exception):
    pass


@dataclass
class PDFLeido:
    datos: bytes
    paginas: list[str]
    hash_sha256: str

    @property
    def bytes(self) -> int:
        return len(self.datos)

    @property
    def total_paginas(self) -> int:
        return len(self.paginas)

    @property
    def tiene_texto(self) -> bool:
        if not self.paginas:
            return False
        promedio = sum(len(p.strip()) for p in self.paginas) / len(self.paginas)
        return promedio >= MIN_CARACTERES_POR_PAGINA

    def texto_con_paginas(self, hasta_pagina: int | None = None) -> str:
        paginas = self.paginas[:hasta_pagina] if hasta_pagina else self.paginas
        return "\n\n".join(
            f"=== PÁGINA {i} ===\n{texto.strip()}" for i, texto in enumerate(paginas, start=1)
        )

    def imagenes_jpeg(self, hasta_pagina: int = MAX_PAGINAS_IMAGEN) -> list[bytes]:
        """Convierte las primeras páginas en imágenes JPEG, para PDFs escaneados."""
        documento = pdfium.PdfDocument(self.datos)
        try:
            imagenes = []
            for i in range(min(len(documento), hasta_pagina)):
                pagina = documento[i]
                imagen = pagina.render(scale=ESCALA_IMAGEN).to_pil()
                salida = io.BytesIO()
                imagen.convert("RGB").save(salida, format="JPEG", quality=85)
                imagenes.append(salida.getvalue())
            return imagenes
        finally:
            documento.close()


def leer_pdf(datos: bytes) -> PDFLeido:
    if len(datos) > settings.IA_MAX_MB * 1024 * 1024:
        raise ErrorPDF(f"El archivo supera el tamaño máximo de {settings.IA_MAX_MB} MB.")
    if not datos.startswith(b"%PDF"):
        raise ErrorPDF("El archivo no es un PDF válido.")
    try:
        lector = PdfReader(io.BytesIO(datos))
        if lector.is_encrypted:
            raise ErrorPDF("El PDF está protegido con contraseña. Súbalo sin protección.")
        if len(lector.pages) > settings.IA_MAX_PAGINAS:
            raise ErrorPDF(f"El PDF tiene más de {settings.IA_MAX_PAGINAS} páginas.")
        paginas = [(pagina.extract_text() or "") for pagina in lector.pages]
    except PdfReadError as e:
        raise ErrorPDF("El PDF está dañado o no se puede leer.") from e
    return PDFLeido(datos=datos, paginas=paginas, hash_sha256=hashlib.sha256(datos).hexdigest())
