"""Plantillas maestras en Markdown (paso 4: base de conocimiento).

Una plantilla tiene secciones (`## SECCIÓN id`), cláusulas condicionales (`### CLÁUSULA id (...)`)
y modelos que se repiten por compareciente (`### MODELO id`). La IA recibe el archivo completo;
el código usa esta estructura para saber qué secciones y cláusulas debe traer la redacción.
"""
import hashlib
import re
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

CARPETA = Path(__file__).parent / "plantillas"

_SECCION = re.compile(r"^## SECCIÓN (\w+)\s*$")
_CLAUSULA = re.compile(r"^### CLÁUSULA (\w+)\s*\((.*)\)\s*$")
_MODELO = re.compile(r"^### MODELO (\w+)\s*$")
_VERSION = re.compile(r"^Versión:\s*(\S+)")


@dataclass
class Clausula:
    id: str
    texto: str
    condicion: str
    por_compareciente: bool


@dataclass
class Plantilla:
    nombre: str
    version: str
    texto: str
    huella: str
    secciones: list[str] = field(default_factory=list)
    textos_seccion: dict[str, str] = field(default_factory=dict)
    clausulas: dict[str, Clausula] = field(default_factory=dict)
    modelos: dict[str, str] = field(default_factory=dict)


def _cuerpo(lineas: list[str]) -> str:
    """Texto del bloque sin las reglas ni las líneas vacías del final."""
    texto = []
    for linea in lineas:
        if linea.startswith("Reglas "):
            break
        texto.append(linea)
    return "\n".join(texto).strip()


@lru_cache(maxsize=None)
def cargar(nombre: str) -> Plantilla:
    texto = (CARPETA / f"{nombre}.md").read_text(encoding="utf-8")
    plantilla = Plantilla(nombre=nombre, version="", texto=texto,
                          huella=hashlib.sha256(texto.encode("utf-8")).hexdigest()[:12])
    actual: tuple[str, str, str] | None = None  # (tipo, id, condición)
    lineas: list[str] = []

    def cerrar():
        if not actual:
            return
        tipo, ident, condicion = actual
        cuerpo = _cuerpo(lineas)
        if tipo == "clausula":
            plantilla.clausulas[ident] = Clausula(
                id=ident, texto=cuerpo, condicion=condicion,
                por_compareciente=condicion.lower().startswith("por compareciente"),
            )
        elif tipo == "modelo":
            plantilla.modelos[ident] = cuerpo
        elif tipo == "seccion":
            plantilla.textos_seccion[ident] = cuerpo

    for linea in texto.splitlines():
        if (m := _VERSION.match(linea)) and not plantilla.version:
            plantilla.version = m[1]
        if m := _SECCION.match(linea):
            cerrar()
            plantilla.secciones.append(m[1])
            actual, lineas = ("seccion", m[1], ""), []
        elif m := _CLAUSULA.match(linea):
            cerrar()
            actual, lineas = ("clausula", m[1], m[2]), []
        elif m := _MODELO.match(linea):
            cerrar()
            actual, lineas = ("modelo", m[1], ""), []
        else:
            lineas.append(linea)
    cerrar()
    if not plantilla.version:
        raise ValueError(f"La plantilla {nombre} no indica su versión.")
    return plantilla
