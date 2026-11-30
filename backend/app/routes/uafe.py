from fastapi import APIRouter, Depends, HTTPException, status, Security
from fastapi.security.api_key import APIKeyHeader
from sqlalchemy.orm import Session
from app.database import get_db
from app.services import comparecientes as svc
from app.config import settings
from app.models.representation import Representacion
from app.schemas.party import ESTADOS_CON_PAREJA
from datetime import datetime, timedelta, timezone
import logging

router = APIRouter(prefix="/api/public/uafe", tags=["uafe"])
logger = logging.getLogger(__name__)

API_KEY_HEADER = APIKeyHeader(name="X-API-Key", auto_error=False)


def verificar_api_key(api_key: str = Security(API_KEY_HEADER)):
    """Valida que el header X-API-Key sea correcto."""
    if not settings.UAFE_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Integración UAFE no configurada en este servidor."
        )
    if api_key != settings.UAFE_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="API Key inválida.",
            headers={"WWW-Authenticate": "ApiKey"},
        )
    return api_key


ECUADOR = timezone(timedelta(hours=-5))


def _hora_ecuador(valor):
    """Las fechas se guardan en UTC sin zona; hacia afuera van en hora de Ecuador (-05:00)."""
    if not valor:
        return valor
    fecha = datetime.fromisoformat(valor) if isinstance(valor, str) else valor
    if fecha.tzinfo is None:
        fecha = fecha.replace(tzinfo=timezone.utc)
    return fecha.astimezone(ECUADOR).isoformat()


def _declaracion(decl) -> dict:
    d = svc.serializar_declaracion(decl)
    d["fecha"] = _hora_ecuador(d.get("fecha"))
    return d


def _uafe_persona(decl, tiene_pareja: bool = True) -> dict:
    """Bloque "uafe" de una persona, con el mismo formato que antes del refactor."""
    d = _declaracion(decl) if decl else {}
    campos = [
        "actividad_economica", "actividad_economica_otra", "empresa_trabajo",
        "ingreso_mensual", "origen_fondos",
        "es_pep", "es_pep_indirecto", "pep_nombre", "pep_institucion", "pep_cargo",
        "pep_fecha_inicio", "pep_grado_relacion", "pep_relacion_tipo", "pep_ya_no_ejerce",
        "pep_fecha_fin", "situacion_patrimonial", "rol_tramite", "rol_tramite_otro", "calidad_participacion",
        "conyugue_comparece", "razon_exclusion_conyugue",
        "valor_bien", "forma_pago", "tercero_pago", "donacion", "requiere_patrimonio", "motivos_patrimonio",
    ]
    bloque = {c: d.get(c) for c in campos}
    if not tiene_pareja:
        # Sin cónyuge ni conviviente no hay nadie que comparezca con él
        bloque["conyugue_comparece"] = None
        bloque["razon_exclusion_conyugue"] = None
    bloque["pep_anios_trabajo"] = None  # campo retirado; se conserva la llave
    bloque["fecha_declaracion"] = d.get("fecha")
    return bloque


def _calificacion(sujeto) -> dict:
    return {
        "nivel": sujeto.riesgo_nivel.value if sujeto.riesgo_nivel else None,
        "fecha": _hora_ecuador(sujeto.riesgo_calificado_en),
    }


def _representados(db: Session, party) -> list[dict]:
    """A quiénes representa, según su formulario más reciente."""
    filas = (
        db.query(Representacion)
        .filter(Representacion.representante_id == party.id)
        .order_by(Representacion.id.desc())
        .all()
    )
    vistos, lista = set(), []
    for r in filas:
        p = r.representado
        if p is None or p.id in vistos:
            continue
        vistos.add(p.id)
        lista.append({
            "documento": p.document_number,
            "tipo_documento": p.document_type.value if p.document_type else None,
            "nombres": p.names,
            "apellidos": p.last_names,
            "es_conyugue": bool(r.es_conyugue),
        })
    return lista


@router.get("/consultar/{documento}")
def consultar_uafe(
    documento: str,
    db: Session = Depends(get_db),
    api_key: str = Depends(verificar_api_key),
):
    """
    Consulta datos UAFE de una persona natural o empresa por cédula o RUC.

    Busca primero una persona (cédula o pasaporte) y luego una empresa (RUC o
    identificación fiscal extranjera).

    El bloque "uafe" corresponde a la declaración más reciente; el historial
    completo va en "historial_declaraciones" (de la más reciente a la más antigua).

    Requiere header: X-API-Key
    """
    documento = documento.strip().upper()
    if not documento:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Indique el número de documento.")

    party = svc.buscar_party(db, documento)
    company = None if party else svc.buscar_company(db, documento)
    if party:

        tiene_pareja = bool(party.marital_status) and party.marital_status.value in ESTADOS_CON_PAREJA
        partner = party.partner if tiene_pareja else None
        conyugue = None
        if partner:
            conyugue = {
                "cedula": partner.document_number,
                "nombres": partner.names,
                "apellidos": partner.last_names,
                "genero": partner.gender.value if partner.gender else None,
                "nacionalidad": partner.nationality,
                "fecha_nacimiento": str(partner.birth_date) if partner.birth_date else None,
                "ocupacion": partner.occupation,
                "profesion": partner.profession,
            }

        return {
            "tipo": "persona_natural",
            "documento": party.document_number,
            "tipo_documento": party.document_type.value if party.document_type else "cedula",
            "nombres": party.names,
            "apellidos": party.last_names,
            "genero": party.gender.value if party.gender else None,
            "estado_civil": party.marital_status.value if party.marital_status else None,
            "nacionalidad": party.nationality,
            "fecha_nacimiento": str(party.birth_date) if party.birth_date else None,
            "email": party.email,
            "telefono": party.phone,
            "reside_extranjero": bool(party.reside_extranjero),
            "pais_residencia": party.pais_residencia,
            "ciudad_residencia": party.ciudad_residencia,
            "direccion_extranjero": party.direccion_extranjero,
            "provincia": party.province,
            "canton": party.canton,
            "parroquia": party.parroquia,
            "sector": party.sector,
            "calle_principal": party.main_street,
            "calle_secundaria": party.secondary_street,
            "numero_casa": party.number_street,
            "ocupacion": party.occupation,
            "profesion": party.profession,
            "conyugue": conyugue,
            "uafe": _uafe_persona(svc.declaracion_vigente_persona(party), tiene_pareja),
            "representados": _representados(db, party),
            "representante_legal_de": svc.empresas_representadas(party),
            "calificacion_riesgo": _calificacion(party),
            "historial_declaraciones": [_declaracion(d) for d in party.declaraciones],
        }

    elif company:

        decl = svc.ultima_declaracion(company)
        d = svc.serializar_declaracion(decl) if decl else {}
        rep = company.representante
        rep_decl = svc._decl_rep_de(company, decl)

        return {
            "tipo": "persona_juridica",
            "ruc": company.ruc,
            "tipo_identificacion": "extranjera" if company.es_extranjera else "ruc",
            "pais_domicilio": company.pais_domicilio if company.es_extranjera else "Ecuador",
            "ciudad_domicilio": company.ciudad_domicilio,
            "direccion_extranjero": company.direccion_extranjero,
            "razon_social": company.razon_social,
            "email": company.email,
            "telefono": company.phone,
            "provincia": company.province,
            "canton": company.canton,
            "parroquia": company.parroquia,
            "sector": company.sector,
            "calle_principal": company.main_street,
            "calle_secundaria": company.secondary_street,
            "numero": company.number_street,
            "uafe_empresa": {
                "ingreso_mensual": d.get("ingreso_mensual"),
                "egreso_mensual": d.get("egreso_mensual"),
                "actividad_economica": d.get("actividad_economica"),
                "rol_tramite": d.get("rol_tramite"),
                "rol_tramite_otro": d.get("rol_tramite_otro"),
                "origen_fondos": d.get("origen_fondos"),
                "situacion_patrimonial": d.get("situacion_patrimonial"),
                "valor_bien": d.get("valor_bien"),
                "forma_pago": d.get("forma_pago"),
                "tercero_pago": d.get("tercero_pago"),
                "donacion": d.get("donacion"),
                "requiere_patrimonio": d.get("requiere_patrimonio"),
                "motivos_patrimonio": d.get("motivos_patrimonio"),
                "fecha_declaracion": _hora_ecuador(d.get("fecha")),
            },
            "calificacion_riesgo": _calificacion(company),
            "socios": {
                "controlada_supercias": d.get("controlada_supercias"),
                "listado": d.get("socios", []),
                "referencia_supercias": d.get("referencia_supercias"),
                "tiene_anexo": bool(d.get("tiene_anexo")),
                # lista | anexo | autorizacion (consulta en la web de la Superintendencia)
                "modalidad": d.get("socios_modalidad"),
                "autoriza_consulta_supercias": d.get("autoriza_consulta_supercias"),
            },
            "representante_legal": {
                "cedula": rep.document_number,
                "nombres": rep.names,
                "apellidos": rep.last_names,
                "genero": rep.gender.value if rep.gender else None,
                "nacionalidad": rep.nationality,
                "fecha_nacimiento": str(rep.birth_date) if rep.birth_date else None,
                "cargo": company.cargo_representante,
                "ocupacion": rep.occupation,
                "profesion": rep.profession,
                "email": rep.email,
                "telefono": rep.phone,
                "reside_extranjero": bool(rep.reside_extranjero),
                "pais_residencia": rep.pais_residencia,
                "ciudad_residencia": rep.ciudad_residencia,
                "direccion_extranjero": rep.direccion_extranjero,
                "provincia": rep.province,
                "canton": rep.canton,
                "parroquia": rep.parroquia,
                "calle_principal": rep.main_street,
                "calle_secundaria": rep.secondary_street,
                "numero": rep.number_street,
                "uafe": _uafe_persona(rep_decl, False),
            },
            "historial_declaraciones": [_declaracion(x) for x in company.declaraciones],
        }

    else:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No se encontró ninguna persona ni empresa con el documento {documento}.",
        )