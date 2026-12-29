"""Paso 7: arma el DOCX de la matriz con el formato exacto de compraventa.docx.

Se abre la plantilla actual de la notaría (márgenes, Arial 14, interlineado, estilos) y se
reemplaza su contenido: la carátula línea por línea, el cuerpo en un solo párrafo justificado
(igual que la plantilla, con la minuta en línea) y las firmas al final.
"""
import re
import uuid
from copy import deepcopy

from docx import Document

from app.ia.redaccion import rellenar
from app.services.document_generator import OUTPUTS_DIR, TEMPLATES_DIR

PLANTILLA_DOCX = TEMPLATES_DIR / "compraventa.docx"
SEPARADOR = "\n\n---\n\n"

# Párrafos de la carátula en compraventa.docx, en el mismo orden que la carátula del borrador.
PARRAFOS_CARATULA = (0, 2, 4, 6, 8, 10, 12, 14, 16, 19, 21, 23)
PARRAFO_CUERPO = 25
PARRAFO_FIRMA = 37  # modelo para cada línea de las firmas
LINEAS_PARA_FIRMAR = 4


class ErrorDocumento(Exception):
    pass


def _poner_texto(parrafo, texto: str) -> None:
    """Cambia el texto de un párrafo conservando el formato de su primer fragmento."""
    if not parrafo.runs:
        parrafo.add_run(texto)
        return
    parrafo.runs[0].text = texto
    for run in parrafo.runs[1:]:
        run._r.getparent().remove(run._r)


def partes(documento: str, marcadores: dict[str, str]) -> tuple[list[str], str, list[list[str]]]:
    """Separa el borrador en carátula, cuerpo y firmas, ya con los datos reales."""
    secciones = documento.split(SEPARADOR)
    if len(secciones) != 3:
        raise ErrorDocumento("El borrador no tiene carátula, cuerpo y firmas.")
    caratula = [rellenar(linea.strip(), marcadores) for linea in secciones[0].split("\n\n")]
    if len(caratula) != len(PARRAFOS_CARATULA):
        raise ErrorDocumento("La carátula del borrador no coincide con la de la plantilla.")
    cuerpo = re.sub(r"\s+", " ", rellenar(secciones[1], marcadores)).strip()
    firmas = [[rellenar(linea.strip(), marcadores) for linea in bloque.split("  \n")]
              for bloque in secciones[2].strip().split("\n\n")]
    if any(re.search(r"\{\{.*?\}\}", texto) for texto in [cuerpo, *caratula, *sum(firmas, [])]):
        raise ErrorDocumento("Quedan datos sin completar en el borrador.")
    return caratula, cuerpo, firmas


def generar_docx(documento: str, marcadores: dict[str, str], protocolo: str) -> str:
    caratula, cuerpo, firmas = partes(documento, marcadores)
    doc = Document(str(PLANTILLA_DOCX))
    parrafos = doc.paragraphs

    for indice, texto in zip(PARRAFOS_CARATULA, caratula):
        _poner_texto(parrafos[indice], texto)
    _poner_texto(parrafos[PARRAFO_CUERPO], cuerpo)

    modelo_linea = deepcopy(parrafos[PARRAFO_FIRMA]._p)
    for parrafo in parrafos[PARRAFO_CUERPO + 1:]:
        parrafo._p.getparent().remove(parrafo._p)

    def agregar(despues, texto: str):
        nuevo = deepcopy(modelo_linea)
        despues.addnext(nuevo)
        for t in nuevo.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t"):
            t.text = ""
        textos = list(nuevo.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t"))
        if textos:
            textos[0].text = texto
        return nuevo

    ultimo = parrafos[PARRAFO_CUERPO]._p
    for _ in range(LINEAS_PARA_FIRMAR):
        ultimo = agregar(ultimo, "")
    for i, bloque in enumerate(firmas):
        if i:
            ultimo = agregar(ultimo, "")
        for linea in bloque:
            ultimo = agregar(ultimo, linea)

    seguro = re.sub(r"[^A-Za-z0-9_-]", "_", protocolo or "sin-protocolo")[:40]
    destino = OUTPUTS_DIR / f"matriz_ia_{seguro}_{uuid.uuid4().hex[:8]}.docx"
    doc.save(str(destino))
    return str(destino)
