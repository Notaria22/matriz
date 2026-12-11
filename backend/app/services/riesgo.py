"""
Reglas de riesgo de la notaría para pedir la situación patrimonial.

La situación patrimonial solo se pide (y es obligatoria) cuando el caso cumple
al menos una de estas condiciones; en los demás casos no se muestra:

  - efectivo:     paga, o pagó el bien que vende, con 1.000 USD o más en efectivo
                  (desde 1.000 USD la ley exige medios electrónicos)
  - tercero:      paga, o pagó el bien que vende, a través de un tercero
  - ingresos:     lo que el comprador paga sin crédito supera N meses de su ingreso
  - donacion:     dona a, o recibe de, alguien que no es su familiar
  - pep:          es PEP o tiene relación con un PEP
  - nacionalidad: es extranjero de un país de la lista de riesgo
  - ciudad:       tiene su domicilio en una ciudad de la lista de riesgo
  - pais:         empresa extranjera domiciliada en un país de la lista de riesgo
  - calificacion: la notaría lo calificó con riesgo medio alto o mayor

El formulario hace el mismo cálculo para mostrar u ocultar la sección; el que
vale es este.
"""
from __future__ import annotations

from decimal import Decimal
from typing import Optional

from sqlalchemy.orm import Session

from app.models.enums import NivelRiesgo
from app.models.riesgo import ListaRiesgo
from app.schemas.party import FORMAS_PAGO, PARENTESCOS, ROLES_GRATUITOS, ROLES_ONEROSOS
from app.utils.nacionalidades import PAISES_NACIONALIDADES, clave_pais, pais_de_nacionalidad

UMBRAL_EFECTIVO = 1000
MESES_INGRESO = 60

# Parientes: una donación entre ellos no es sospechosa
FAMILIARES = {
    "padre_madre", "hijo", "hermano", "conyuge", "abuelo", "nieto", "tio", "sobrino",
    "primo", "otro_familiar",
}

NIVELES_ALTOS = {NivelRiesgo.medio_alto, NivelRiesgo.alto, NivelRiesgo.muy_alto}

MOTIVOS_TEXTO = {
    "efectivo": f"Pago en efectivo de {UMBRAL_EFECTIVO:,} USD o más".replace(",", "."),
    "tercero": "Paga a través de un tercero",
    "ingresos": "El valor del bien no guarda relación con sus ingresos",
    "donacion": "Donación con una persona que no es su familiar",
    "pep": "Es PEP o tiene relación con un PEP",
    "nacionalidad": "Nacionalidad de un país de riesgo",
    "ciudad": "Domicilio en una ciudad de riesgo",
    "pais": "Empresa domiciliada en un país de riesgo",
    "calificacion": "Calificado por la notaría con riesgo medio alto o mayor",
}


def es_riesgo_alto(nivel) -> bool:
    if nivel is None:
        return False
    if not isinstance(nivel, NivelRiesgo):
        try:
            nivel = NivelRiesgo(nivel)
        except ValueError:
            return False
    return nivel in NIVELES_ALTOS


def listas(db: Session) -> dict[str, list[str]]:
    filas = db.query(ListaRiesgo).order_by(ListaRiesgo.valor).all()
    return {
        "paises": [f.valor for f in filas if f.tipo == "pais"],
        "ciudades": [f.valor for f in filas if f.tipo == "ciudad"],
    }


class Reglas:
    def __init__(self, db: Session):
        datos = listas(db)
        self.paises = {clave_pais(p) for p in datos["paises"]}
        self.ciudades = {clave_pais(c) for c in datos["ciudades"]}

    def pais_de_riesgo(self, pais) -> bool:
        return bool(pais) and clave_pais(pais) in self.paises

    def ciudad_de_riesgo(self, canton) -> bool:
        return bool(canton) and clave_pais(canton) in self.ciudades


def reglas_publicas(db: Session) -> dict:
    """Lo que necesita el formulario para hacer el mismo cálculo."""
    datos = listas(db)
    return {
        **datos,
        "nacionalidades": [{"pais": p, "nacionalidad": n} for p, n in PAISES_NACIONALIDADES],
        "umbral_efectivo": UMBRAL_EFECTIVO,
        "meses_ingreso": MESES_INGRESO,
        "familiares": sorted(FAMILIARES),
        "parentescos": list(PARENTESCOS),
        "formas_pago": list(FORMAS_PAGO),
    }


def _num(v) -> Decimal:
    try:
        return Decimal(str(v)) if v not in (None, "") else Decimal(0)
    except Exception:
        return Decimal(0)


def _verdadero(v) -> bool:
    return v is True or v in ("si", "true", 1)


def motivos_tramite(tramite: Optional[dict], p: str = "") -> list[str]:
    """Motivos que salen del trámite: forma de pago, ingresos y donación."""
    if not tramite:
        return []
    rol = tramite.get(f"{p}rol_tramite")
    motivos = []
    if rol in ROLES_ONEROSOS:
        pago = tramite.get(f"{p}forma_pago") or {}
        if isinstance(pago, dict) and _num(pago.get("efectivo")) >= UMBRAL_EFECTIVO:
            motivos.append("efectivo")
        if isinstance(pago, dict) and _num(pago.get("tercero")) > 0:
            motivos.append("tercero")
        if rol == "adquirente":
            valor = _num(tramite.get(f"{p}valor_bien"))
            credito = _num(pago.get("credito")) if isinstance(pago, dict) else Decimal(0)
            ingreso = _num(tramite.get(f"{p}ingreso_mensual"))
            if valor - credito > ingreso * MESES_INGRESO:
                motivos.append("ingresos")
    elif rol in ROLES_GRATUITOS:
        personas = tramite.get(f"{p}donacion") or []
        if any(isinstance(x, dict) and x.get("parentesco") not in FAMILIARES for x in personas):
            motivos.append("donacion")
    return motivos


def motivos_personales(datos: dict, reglas: Reglas, p: str = "") -> list[str]:
    """Motivos que salen de la persona: PEP, nacionalidad y domicilio."""
    motivos = []
    if _verdadero(datos.get(f"{p}es_pep")) or _verdadero(datos.get(f"{p}es_pep_indirecto")):
        motivos.append("pep")
    pais = pais_de_nacionalidad(datos.get(f"{p}nationality"))
    if pais and pais != "Ecuador" and reglas.pais_de_riesgo(pais):
        motivos.append("nacionalidad")
    if not datos.get(f"{p}reside_extranjero") and reglas.ciudad_de_riesgo(datos.get(f"{p}canton")):
        motivos.append("ciudad")
    return motivos


def _unicos(lista: list[str]) -> list[str]:
    return list(dict.fromkeys(lista))


def motivos_persona(datos: dict, tramite: Optional[dict], reglas: Reglas, riesgo_alto: bool = False) -> list[str]:
    """
    tramite: la persona cuyo rol y forma de pago aplican (ella misma, o el titular
    para su cónyuge, que comparece en el mismo trámite).
    """
    motivos = motivos_tramite(tramite) + motivos_personales(datos, reglas)
    if riesgo_alto:
        motivos.append("calificacion")
    return _unicos(motivos)


def motivos_empresa(empresa: dict, reglas: Reglas, riesgo_alto: bool = False) -> list[str]:
    """La empresa y su representante legal comparten el resultado."""
    motivos = motivos_tramite(empresa) + motivos_personales(empresa, reglas, "rep_")
    if empresa.get("es_extranjera"):
        if reglas.pais_de_riesgo(empresa.get("pais_domicilio")):
            motivos.append("pais")
    elif reglas.ciudad_de_riesgo(empresa.get("canton")):
        motivos.append("ciudad")
    if riesgo_alto:
        motivos.append("calificacion")
    return _unicos(motivos)


def falta_patrimonio(sujeto) -> bool:
    """Calificado de medio alto para arriba y su última declaración no tiene la situación patrimonial."""
    from app.models.company import Company
    from app.services import comparecientes as svc

    if not es_riesgo_alto(sujeto.riesgo_nivel):
        return False
    decl = svc.ultima_declaracion(sujeto) if isinstance(sujeto, Company) else svc.declaracion_vigente_persona(sujeto)
    return not (decl is not None and decl.patrimonio)


def links_pendientes(db: Session, claves: set[tuple[str, str]]) -> dict[tuple[str, str], str]:
    """{(tipo, documento): link} del último link sin usar y vigente de cada titular."""
    from datetime import datetime, timezone

    from app.models.enums import TipoSujeto
    from app.models.registration_token import RegistrationToken

    if not claves:
        return {}
    ahora = datetime.now(timezone.utc).replace(tzinfo=None)
    filas = (
        db.query(RegistrationToken)
        .filter(
            RegistrationToken.usado.is_(False),
            RegistrationToken.bloqueado.is_(False),
            RegistrationToken.expira_en >= ahora,
            RegistrationToken.documento_esperado.in_({d for _, d in claves}),
        )
        .order_by(RegistrationToken.creado_en.desc())
        .all()
    )
    links: dict[tuple[str, str], str] = {}
    for t in filas:
        clave = (t.tipo_esperado.value if isinstance(t.tipo_esperado, TipoSujeto) else t.tipo_esperado, t.documento_esperado)
        if clave in claves:
            links.setdefault(clave, t.link)
    return links
