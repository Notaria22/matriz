"""Pasos 4 y 5: datos del protocolo, condiciones, marcadores y redacción con IA.

El código decide qué cláusulas aplican (con los datos verificados) y calcula el valor de cada
marcador. La IA solo redacta el texto siguiendo la plantilla y deja los marcadores: no recibe
nombres, cédulas ni la minuta. Después el código valida que la redacción trae todas las
secciones y cláusulas que corresponden y ningún marcador inventado.
"""
import json
import re
import unicodedata
from dataclasses import dataclass, field

from app.ia.cliente import ResultadoIA, invocar_estructurado
from app.ia.normalizar import estado_civil as normalizar_estado_civil
from app.ia.normalizar import fecha as normalizar_fecha
from app.ia.normalizar import nacionalidad as normalizar_nacionalidad
from app.ia.plantilla import Plantilla
from app.ia.prompts import SISTEMA_REDACTAR
from app.services.document_generator import procesar_compareciente
from app.utils.number_to_words import codigo_a_letras, formatear_fecha_notarial

MARCADOR = re.compile(r"\{\{\s*([a-z0-9_.]+)\s*\}\}")
MARCADOR_PLANTILLA = re.compile(r"\{\{\s*([A-Za-z0-9_.]+)\s*\}\}")
OPCIONAL = re.compile(r"\[\[.*?\]\]", re.S)
ROLES = ("vendedor", "comprador")
ESPECIALES = ("needsInterpreter", "nombreInterprete", "generoInterprete", "cedulaInterprete", "idiomaInterprete",
              "isNoVidente", "personaConfianzaNoVidente", "isAnalfabeta", "personaConfianzaAnalfabeta",
              "hasDiscapacidadIntelectual", "tipoDiscapacidad")
CAMPOS_DECIDIBLES = ("nombre", "identificacion", "fecha_nacimiento", "nacionalidad", "estado_civil")


class ErrorDatos(Exception):
    """Faltan datos para redactar; el mensaje se muestra al matrizador."""


@dataclass
class Compareciente:
    clave: str          # c1, c2, ...
    rol: str            # vendedor / comprador
    party_id: int
    datos: dict         # salida de procesar_compareciente
    ajustes: list[str] = field(default_factory=list)  # campos tomados de los documentos


@dataclass
class Contexto:
    comparecientes: list[Compareciente]
    marcadores: dict[str, str]
    clausulas: list[tuple[str, str]]  # (id, "cN" o "")


# --- Datos verificados -----------------------------------------------------------------

def _valor_decidido(fila: dict) -> str | None:
    """Valor elegido en el paso 3 cuando no fue el de la base de datos."""
    decision = fila.get("decision") or {}
    eleccion = decision.get("eleccion") or ""
    if eleccion == "manual":
        return (decision.get("valor") or "").strip() or None
    if eleccion.startswith("doc:"):
        archivo_id = eleccion.split(":", 1)[1]
        for fuente in fila.get("fuentes", []):
            if str(fuente.get("archivo_id")) == archivo_id and fuente.get("valor"):
                return fuente["valor"].strip()
    return None


def ajustes_verificados(verificacion: dict) -> dict[int, dict[str, str]]:
    """Por compareciente, los campos donde el matrizador eligió el valor de un documento u otro."""
    ajustes: dict[int, dict[str, str]] = {}
    for fila in (verificacion or {}).get("filas", []):
        partes = (fila.get("clave") or "").split(":")
        if len(partes) != 3 or partes[0] != "compareciente" or partes[2] not in CAMPOS_DECIDIBLES:
            continue
        valor = _valor_decidido(fila)
        if valor:
            ajustes.setdefault(int(partes[1]), {})[partes[2]] = valor
    return ajustes


def _datos_persona(party, ajustes: dict[str, str], especiales: dict) -> tuple[dict, list[str]]:
    nombres, apellidos = party.names, party.last_names
    aplicados = []
    if "nombre" in ajustes:
        # El nombre elegido reemplaza al completo: se conserva como nombres y apellidos vacíos.
        nombres, apellidos = ajustes["nombre"], ""
        aplicados.append("nombre")
    cedula = ajustes.get("identificacion") or party.document_number
    nacimiento = normalizar_fecha(ajustes["fecha_nacimiento"]) if "fecha_nacimiento" in ajustes else None
    if nacimiento and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", nacimiento):
        raise ErrorDatos(f"La fecha de nacimiento elegida para {party.names} {party.last_names} no es una fecha válida.")
    estado = party.marital_status.value if party.marital_status else ""
    if "estado_civil" in ajustes:
        estado = normalizar_estado_civil(ajustes["estado_civil"])
        aplicados.append("estado_civil")
    nacionalidad = party.nationality
    if "nacionalidad" in ajustes:
        nacionalidad = ajustes["nacionalidad"].strip().lower()
        aplicados.append("nacionalidad")
    if "identificacion" in ajustes:
        aplicados.append("identificacion")
    if nacimiento:
        aplicados.append("fecha_nacimiento")
    comp = {
        "nombres": nombres, "apellidos": apellidos, "cedula": cedula,
        "fechaNacimiento": nacimiento or party.birth_date.isoformat(),
        "genero": party.gender.value, "estadoCivil": estado, "nacionalidad": nacionalidad,
        "profesion": party.profession or "", "ocupacion": party.occupation or "",
        "telefono": party.phone or "", "email": party.email or "",
        "callePrincipal": party.main_street, "numeroCalle": party.number_street,
        "calleSecundaria": party.secondary_street, "sector": party.sector,
        "parroquia": party.parroquia, "canton": party.canton, "provincia": party.province,
        **{k: especiales.get(k) for k in ESPECIALES if especiales.get(k) not in (None, "")},
    }
    return comp, aplicados


def comparecientes_ordenados(tramite) -> list:
    """Vendedores primero y luego compradores, como numera la matriz."""
    return sorted(tramite.comparecientes, key=lambda tc: (ROLES.index(tc.rol) if tc.rol in ROLES else 9, tc.id))


# --- Condiciones y marcadores ------------------------------------------------------------

def _poner(marcadores: dict, clave: str, valor) -> None:
    if valor not in (None, ""):
        marcadores[clave] = str(valor).strip()


def construir_contexto(tramite, datos_protocolo: dict, verificacion: dict, texto_minuta: str) -> Contexto:
    dp = datos_protocolo or {}
    especiales = dp.get("especiales") or {}
    ajustes = ajustes_verificados(verificacion)

    comparecientes = []
    for i, tc in enumerate(comparecientes_ordenados(tramite), start=1):
        comp, aplicados = _datos_persona(tc.party, ajustes.get(tc.party_id, {}), especiales.get(str(tc.party_id), {}))
        comparecientes.append(Compareciente(f"c{i}", tc.rol, tc.party_id, procesar_compareciente(comp, i), aplicados))

    notario = dp.get("notario") or {}
    abogado = dp.get("abogado") or {}
    marcadores: dict[str, str] = {}
    _poner(marcadores, "numero_protocolo", dp.get("numeroProtocolo"))
    _poner(marcadores, "fecha_notarial", formatear_fecha_notarial(dp.get("fechaEscritura")) if dp.get("fechaEscritura") else None)
    _poner(marcadores, "notario", notario.get("nombre"))
    _poner(marcadores, "titulo_notario", notario.get("titulo"))
    if notario.get("accionPersonal"):
        _poner(marcadores, "accion_personal_letras", codigo_a_letras(notario["accionPersonal"]))
    _poner(marcadores, "tipo_contrato", "COMPRAVENTA")
    _poner(marcadores, "cuantia", dp.get("cuantia"))
    _poner(marcadores, "matrizador", dp.get("matrizador"))
    _poner(marcadores, "minuta", texto_minuta)
    _poner(marcadores, "abogado_articulo", "la abogada" if (abogado.get("generoAbogado") or "").lower() == "femenino"
           else "el abogado")
    _poner(marcadores, "abogado_nombre", abogado.get("nombreAbogado"))
    if abogado.get("numeroMatricula"):
        _poner(marcadores, "abogado_matricula_letras", codigo_a_letras(abogado["numeroMatricula"]))
    _poner(marcadores, "abogado_provincia", abogado.get("provinciaAbogado"))

    for c in comparecientes:
        d, k = c.datos, c.clave
        for nombre, valor in (
            ("numero", d["numero"]), ("articulo", d["articulo"]), ("nombre_completo", d["nombreCompleto"].strip()),
            ("nacionalidad", d["nacionalidad"]), ("cedula", d["cedula"]), ("cedula_letras", d["cedulaEnLetras"]),
            ("edad", d["edad"]), ("edad_letras", d["edadEnLetras"]), ("profesion_ocupacion", d["profesionOcupacion"]),
            ("telefono", d["telefono"]), ("telefono_letras", d["telefonoEnLetras"]), ("email", d["email"]),
            ("estado_civil_texto", d["estadoCivilTexto"]), ("direccion", d["direccion"]),
            ("tipo_discapacidad", d["tipoDiscapacidad"]),
            ("confianza_analfabeta", d["personaConfianzaAnalfabeta"]),
            ("confianza_no_vidente", d["personaConfianzaNoVidente"]),
        ):
            _poner(marcadores, f"{k}.{nombre}", valor)
        if d["needsInterpreter"]:
            _poner(marcadores, f"{k}.interprete_nombre", d["nombreInterprete"])
            _poner(marcadores, f"{k}.interprete_idioma", d["idiomaInterprete"])
            _poner(marcadores, f"{k}.interprete_cedula", d["cedulaInterprete"])
            _poner(marcadores, f"{k}.interprete_articulo",
                   "a la señora" if (d["generoInterprete"] or "").lower() == "femenino" else "al señor")

    return Contexto(comparecientes, marcadores, clausulas_aplicables(comparecientes, dp))


def clausulas_aplicables(comparecientes: list[Compareciente], dp: dict) -> list[tuple[str, str]]:
    """Las condiciones de la plantilla, evaluadas con los datos. Este es el único lugar que decide."""
    d = {c.clave: c.datos for c in comparecientes}
    notario = dp.get("notario") or {}
    abogado = dp.get("abogado") or {}
    aplican: list[tuple[str, str]] = []
    if notario.get("suplente") and notario.get("accionPersonal"):
        aplican.append(("accion_personal", ""))
    if any(x["esTerceraEdad"] for x in d.values()):
        aplican.append(("tercera_edad", ""))
    for k, x in d.items():
        if x["needsInterpreter"]:
            aplican.append(("interprete", k))
    for k, x in d.items():
        if x["hasDiscapacidadIntelectual"]:
            aplican.append(("discapacidad_intelectual", k))
    for k, x in d.items():
        if x["isNoVidente"] and not x["hasDiscapacidadIntelectual"]:
            aplican.append(("no_vidente_capacidad", k))
    aplican.append(("abogado_judicatura", "") if (abogado.get("tipoMatricula") or "cj") == "cj"
                   else ("abogado_colegio", ""))
    for k, x in d.items():
        if x["isAnalfabeta"]:
            aplican.append(("analfabeta", k))
    for k, x in d.items():
        if x["isNoVidente"]:
            aplican.append(("no_vidente_lectura", k))
    hay = lambda campo: any(x[campo] for x in d.values())  # noqa: E731
    if hay("isNoVidente"):
        aplican.append(("lectura_no_vidente", ""))
    elif hay("hasDiscapacidadIntelectual") or hay("esTerceraEdad") or hay("isAnalfabeta"):
        aplican.append(("lectura_notario", ""))
    else:
        aplican.append(("lectura_comparecientes", ""))
    return aplican


def _requeridos(texto: str) -> list[str]:
    """Marcadores obligatorios de un bloque: los que no están dentro de un fragmento opcional."""
    return MARCADOR_PLANTILLA.findall(OPCIONAL.sub("", texto))


def faltantes(contexto: Contexto, plantilla: Plantilla) -> list[str]:
    """Datos que la matriz necesita y no están: se piden antes de redactar."""
    personas = {c.clave: c.datos["nombreCompleto"].strip() for c in contexto.comparecientes}
    necesarios: list[tuple[str, str]] = []  # (marcador real, clave del compareciente)
    for texto in plantilla.textos_seccion.values():
        necesarios += [(m, "") for m in _requeridos(texto) if not m.startswith("cN.")]
    for modelo in plantilla.modelos.values():
        for c in contexto.comparecientes:
            necesarios += [(m.replace("cN.", f"{c.clave}."), c.clave) for m in _requeridos(modelo)]
    for ident, k in contexto.clausulas:
        clausula = plantilla.clausulas.get(ident)
        if clausula:
            necesarios += [(m.replace("cN.", f"{k}.") if k else m, k) for m in _requeridos(clausula.texto)]
    falta = []
    for marcador, k in necesarios:
        if marcador not in contexto.marcadores:
            falta.append(f"{_etiqueta(marcador)}{f' de {personas[k]}' if k in personas else ''}")
    return list(dict.fromkeys(falta))


def _etiqueta(marcador: str) -> str:
    base = marcador.split(".")[-1]
    return {
        "numero_protocolo": "Número de protocolo", "fecha_notarial": "Fecha de la escritura", "notario": "Notario",
        "titulo_notario": "Título del notario", "tipo_contrato": "Tipo de contrato", "cuantia": "Cuantía",
        "matrizador": "Matrizador", "minuta": "Texto de la minuta", "abogado_articulo": "Género del abogado",
        "abogado_nombre": "Nombre del abogado", "abogado_matricula_letras": "Matrícula del abogado",
        "nombre_completo": "Nombre", "nacionalidad": "Nacionalidad", "cedula": "Cédula",
        "cedula_letras": "Cédula", "edad": "Edad", "edad_letras": "Edad", "profesion_ocupacion": "Profesión u ocupación",
        "estado_civil_texto": "Estado civil", "direccion": "Dirección domiciliaria", "articulo": "Género",
        "interprete_nombre": "Nombre del intérprete", "interprete_idioma": "Idioma del intérprete",
        "interprete_articulo": "Género del intérprete", "tipo_discapacidad": "Tipo de discapacidad",
        "confianza_analfabeta": "Persona de confianza (no sabe leer ni escribir)",
        "confianza_no_vidente": "Persona de confianza (no vidente)",
        "accion_personal_letras": "Acción de personal del notario", "abogado_provincia": "Provincia del colegio de abogados",
    }.get(base, base.replace("_", " ").capitalize())


# --- Llamada a la IA ---------------------------------------------------------------------

ESQUEMA_REDACCION = {
    "type": "object",
    "properties": {
        "secciones": {
            "type": "array",
            "description": "Cada sección de la plantilla, en el mismo orden, ya redactada.",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string", "description": "Id de la sección, igual que en la plantilla"},
                    "texto": {"type": "string", "description": "Texto final de la sección, con los marcadores {{...}}"},
                },
                "required": ["id", "texto"],
            },
        },
        "clausulas_incluidas": {
            "type": "array",
            "description": "Cada cláusula que incluyó, con el compareciente al que corresponde ('' si es general).",
            "items": {
                "type": "object",
                "properties": {"id": {"type": "string"}, "compareciente": {"type": "string"}},
                "required": ["id", "compareciente"],
            },
        },
        "notas": {"type": "string", "description": "Ajustes de redacción que hizo (concordancias, plurales). Vacío si ninguno."},
    },
    "required": ["secciones", "clausulas_incluidas", "notas"],
}


def datos_para_ia(contexto: Contexto, plantilla: Plantilla) -> dict:
    """Lo único que ve la IA de este trámite: estructura, sin datos personales."""
    return {
        "comparecientes": [
            {
                "clave": c.clave,
                "parte": c.rol,
                "genero": c.datos["genero"],
                "es_ecuatoriano": normalizar_nacionalidad(c.datos["nacionalidad"]) == "ecuador",
                "marcadores_disponibles": sorted(m.split(".", 1)[1] for m in contexto.marcadores
                                                 if m.startswith(f"{c.clave}.")),
            }
            for c in contexto.comparecientes
        ],
        "clausulas_que_aplican": [{"id": i, "compareciente": k} for i, k in contexto.clausulas],
        "clausulas_que_no_aplican": sorted(set(plantilla.clausulas) - {i for i, _ in contexto.clausulas}),
        "marcadores_generales": sorted(m for m in contexto.marcadores if "." not in m),
        "secciones_en_orden": plantilla.secciones,
    }


def redactar(contexto: Contexto, plantilla: Plantilla, modelo: str) -> ResultadoIA:
    contenido = [
        {"text": f"PLANTILLA MAESTRA (versión {plantilla.version}):\n\n{plantilla.texto}"},
        {"text": "DATOS DEL TRÁMITE (sin datos personales):\n\n"
                 + json.dumps(datos_para_ia(contexto, plantilla), ensure_ascii=False, indent=2)},
    ]
    return invocar_estructurado(
        modelo=modelo, sistema=SISTEMA_REDACTAR, contenido=contenido,
        herramienta="redactar_matriz",
        descripcion="Devuelve la matriz redactada por secciones, con los marcadores sin reemplazar.",
        esquema=ESQUEMA_REDACCION, max_tokens=8000,
    )


# --- Validación ----------------------------------------------------------------------------

def _plano(texto: str) -> str:
    texto = unicodedata.normalize("NFD", texto.lower())
    texto = "".join(ch for ch in texto if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", MARCADOR.sub(" ", texto)).strip()


def _cobertura(fijo: str, redactado: str) -> float:
    """Qué parte de las palabras importantes del texto aprobado aparece en lo redactado."""
    palabras = [p for p in re.findall(r"[a-z0-9]+", _plano(fijo)) if len(p) > 4]
    if not palabras:
        return 1.0
    presentes = set(re.findall(r"[a-z0-9]+", _plano(redactado)))
    return sum(p in presentes for p in palabras) / len(palabras)


def validar(salida: dict, contexto: Contexto, plantilla: Plantilla) -> dict:
    errores: list[str] = []
    advertencias: list[str] = []
    secciones = salida.get("secciones") or []
    ids = [s.get("id") for s in secciones]
    if ids != plantilla.secciones:
        errores.append(f"Las secciones no coinciden con la plantilla: se esperaba {plantilla.secciones} y llegó {ids}.")
    texto_total = "\n".join(s.get("texto") or "" for s in secciones)

    esperadas = {(i, k) for i, k in contexto.clausulas}
    incluidas = {(c.get("id"), c.get("compareciente") or "") for c in salida.get("clausulas_incluidas") or []}
    for i, k in sorted(esperadas - incluidas):
        errores.append(f"Falta la cláusula '{i}'{f' para {k}' if k else ''}.")
    for i, k in sorted(incluidas - esperadas):
        errores.append(f"Se incluyó la cláusula '{i}'{f' para {k}' if k else ''}, que no aplica.")

    usados = MARCADOR.findall(texto_total)
    for m in sorted(set(usados) - set(contexto.marcadores)):
        errores.append(f"El marcador {{{{{m}}}}} no existe en los datos del trámite.")
    if usados.count("minuta") != 1:
        errores.append("La minuta debe aparecer exactamente una vez.")
    for c in contexto.comparecientes:
        for m in ("nombre_completo", "cedula", "cedula_letras"):
            if f"{c.clave}.{m}" not in usados:
                errores.append(f"Falta {{{{{c.clave}.{m}}}}} en la comparecencia.")
    for resto in ("[CLÁUSULA", "[VENDEDORES]", "[COMPRADORES]", "[[", "]]", "cN."):
        if resto in texto_total:
            errores.append(f"Quedó texto de la plantilla sin resolver: '{resto}'.")

    for i, k in sorted(esperadas & incluidas):
        clausula = plantilla.clausulas.get(i)
        if clausula and _cobertura(clausula.texto, texto_total) < 0.9:
            advertencias.append(f"La cláusula '{i}'{f' de {k}' if k else ''} parece cambiada respecto de la plantilla.")
    return {"ok": not errores, "errores": errores, "advertencias": advertencias}


# --- Documento ---------------------------------------------------------------------------

def _caratula(contexto: Contexto) -> str:
    def portada(rol):
        nombres = [f"{{{{{c.clave}.nombre_completo}}}}" for c in contexto.comparecientes if c.rol == rol]
        return f"{nombres[0]} Y OTROS" if len(nombres) > 2 else " Y ".join(nombres)
    return "\n\n".join([
        "{{numero_protocolo}}", "NOTARÍA VIGÉSIMO SEGUNDA DEL CANTÓN QUITO", "CONTRATO", "{{tipo_contrato}}",
        "OTORGADO POR:", portada("vendedor"), "A FAVOR DE:", portada("comprador"),
        "CUANTÍA:", "{{cuantia}} USD", "DI 2 COPIAS", "{{matrizador}}",
    ])


def _firmas(contexto: Contexto) -> str:
    bloques = [f"{{{{{c.clave}.nombre_completo}}}}  \nC.C. {{{{{c.clave}.cedula}}}}" for c in contexto.comparecientes]
    for c in contexto.comparecientes:
        if c.datos["needsInterpreter"]:
            bloques.append(f"{{{{{c.clave}.interprete_nombre}}}}  \nC.C. {{{{{c.clave}.interprete_cedula}}}}  \nINTÉRPRETE")
    bloques.append("{{notario}}  \n{{titulo_notario}}")
    return "\n\n".join(bloques)


def armar_documento(salida: dict, contexto: Contexto) -> str:
    """Matriz completa en Markdown, todavía con marcadores: carátula, cuerpo redactado y firmas."""
    cuerpo = " ".join((s.get("texto") or "").strip() for s in salida.get("secciones") or [])
    return f"{_caratula(contexto)}\n\n---\n\n{cuerpo}\n\n---\n\n{_firmas(contexto)}\n"


def rellenar(texto: str, marcadores: dict[str, str]) -> str:
    return MARCADOR.sub(lambda m: marcadores.get(m[1], m[0]), texto)

