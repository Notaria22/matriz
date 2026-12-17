"""
Calificación de riesgo de los comparecientes y listas de riesgo.

La calificación es una sola por persona o empresa y se puede editar; cada
calificación o cambio queda en el historial (calificaciones_riesgo).
"""
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.middleware.auth import get_current_user, is_admin
from app.models.company import Company
from app.models.enums import NivelRiesgo, TipoSujeto
from app.models.party import Party
from app.models.registration_token import RegistrationToken
from app.models.registro import Registro
from app.models.riesgo import CalificacionRiesgo, ListaRiesgo
from app.models.system_user import SystemUser
from app.services import comparecientes as svc
from app.services import riesgo
from app.utils.access_log import registrar_acceso
from app.utils.nacionalidades import PAISES_NACIONALIDADES

router = APIRouter(tags=["riesgo"])

ETIQUETAS_NIVEL = {
    "bajo": "Bajo",
    "medio_bajo": "Medio bajo",
    "medio": "Medio",
    "medio_alto": "Medio alto",
    "alto": "Alto",
    "muy_alto": "Muy alto",
}


def _ip(request: Request) -> Optional[str]:
    ip_raw = request.headers.get("X-Forwarded-For", request.client.host if request.client else None)
    return ip_raw.split(",")[0].strip() if ip_raw else None


def _utc(fecha: Optional[datetime]) -> Optional[str]:
    return fecha.replace(tzinfo=timezone.utc).isoformat() if fecha else None


def _sujeto(db: Session, tipo: str, documento: str):
    documento = documento.strip().upper()
    if tipo == "persona":
        sujeto = svc.buscar_party(db, documento)
    elif tipo == "empresa":
        sujeto = svc.buscar_company(db, documento)
    else:
        raise HTTPException(status_code=400, detail="Tipo inválido.")
    if sujeto is None:
        raise HTTPException(status_code=404, detail=f"No existe un compareciente con el documento {documento}.")
    return sujeto


def _nombre(sujeto) -> str:
    if isinstance(sujeto, Company):
        return sujeto.razon_social
    return f"{sujeto.names} {sujeto.last_names}"


def _historial(db: Session, sujeto) -> list[dict]:
    q = db.query(CalificacionRiesgo)
    q = q.filter(
        CalificacionRiesgo.company_id == sujeto.id if isinstance(sujeto, Company)
        else CalificacionRiesgo.party_id == sujeto.id
    )
    return [
        {
            "nivel": c.nivel.value,
            "nivel_anterior": c.nivel_anterior.value if c.nivel_anterior else None,
            "observacion": c.observacion,
            "usuario": c.usuario,
            "fecha": _utc(c.fecha),
        }
        for c in q.order_by(CalificacionRiesgo.fecha.desc(), CalificacionRiesgo.id.desc())
    ]


def _calificacion_json(db: Session, sujeto) -> dict:
    usuario = db.get(SystemUser, sujeto.riesgo_calificado_por) if sujeto.riesgo_calificado_por else None
    decl = svc.ultima_declaracion(sujeto) if isinstance(sujeto, Company) else svc.declaracion_vigente_persona(sujeto)
    empresa = isinstance(sujeto, Company)
    return {
        "nombre": _nombre(sujeto),
        "tipo_documento": ("extranjera" if sujeto.es_extranjera else "ruc") if empresa else (
            sujeto.document_type.value if sujeto.document_type else None
        ),
        "documento": sujeto.ruc if empresa else sujeto.document_number,
        "nivel": sujeto.riesgo_nivel.value if sujeto.riesgo_nivel else None,
        "observacion": sujeto.riesgo_observacion,
        "calificado_por": usuario.nombre if usuario else None,
        "calificado_por_iniciales": usuario.iniciales if usuario else None,
        "calificado_en": _utc(sujeto.riesgo_calificado_en),
        # Motivos de riesgo que detectó el formulario (ayudan a calificar)
        "motivos": [
            {"clave": m, "texto": riesgo.MOTIVOS_TEXTO.get(m, m)}
            for m in ((decl.motivos_patrimonio or []) if decl is not None else [])
        ],
        # Calificado de medio alto para arriba y su última declaración no tiene la situación patrimonial
        "falta_patrimonio": riesgo.falta_patrimonio(sujeto),
        "historial": _historial(db, sujeto),
    }


class CalificarRequest(BaseModel):
    nivel: str = Field(..., pattern="^(bajo|medio_bajo|medio|medio_alto|alto|muy_alto)$")
    observacion: Optional[str] = Field(None, max_length=2000)


@router.get("/api/riesgo/calificacion/{tipo}/{documento}")
def obtener_calificacion(
    tipo: str,
    documento: str,
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    return _calificacion_json(db, _sujeto(db, tipo, documento))


@router.put("/api/riesgo/calificacion/{tipo}/{documento}")
def calificar(
    tipo: str,
    documento: str,
    datos: CalificarRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    sujeto = _sujeto(db, tipo, documento)
    nivel = NivelRiesgo(datos.nivel)
    observacion = (datos.observacion or "").strip() or None
    anterior = sujeto.riesgo_nivel
    if anterior == nivel and observacion == sujeto.riesgo_observacion:
        return _calificacion_json(db, sujeto)

    ahora = datetime.now(timezone.utc)
    sujeto.riesgo_nivel = nivel
    sujeto.riesgo_observacion = observacion
    sujeto.riesgo_calificado_por = current_user.id
    sujeto.riesgo_calificado_en = ahora
    db.add(CalificacionRiesgo(
        tipo_sujeto=TipoSujeto(tipo),
        party_id=sujeto.id if tipo == "persona" else None,
        company_id=sujeto.id if tipo == "empresa" else None,
        nivel_anterior=anterior,
        nivel=nivel,
        observacion=observacion,
        usuario_id=current_user.id,
        usuario=current_user.username,
        ip_address=_ip(request),
        fecha=ahora,
    ))
    registrar_acceso(
        db, current_user.username, "calificar" if anterior is None else "recalificar",
        "parties" if tipo == "persona" else "companies",
        sujeto.document_number if tipo == "persona" else sujeto.ruc, _ip(request),
    )
    db.commit()
    db.refresh(sujeto)
    return _calificacion_json(db, sujeto)


@router.get("/api/riesgo/pendientes")
def pendientes_de_calificar(
    mios: bool = Query(True, description="Solo los formularios de mis links o que registré yo"),
    pagina: int = Query(1, ge=1),
    por_pagina: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    """Comparecientes que ya enviaron su formulario y todavía no tienen calificación."""
    def consulta(modelo, columna_doc, tipo):
        q = (
            db.query(Registro, modelo)
            .join(modelo, columna_doc == Registro.documento_titular)
            .outerjoin(RegistrationToken, RegistrationToken.id == Registro.registration_token_id)
            .filter(Registro.tipo == TipoSujeto(tipo), modelo.riesgo_nivel.is_(None))
        )
        if mios:
            q = q.filter(or_(
                Registro.registrado_por == current_user.id,
                RegistrationToken.creado_por == current_user.id,
            ))
        return q

    # Un compareciente por fila, con su último formulario
    ultimos: dict[tuple[str, str], tuple] = {}
    for tipo, modelo, columna in (
        ("persona", Party, Party.document_number),
        ("empresa", Company, Company.ruc),
    ):
        for registro, sujeto in consulta(modelo, columna, tipo).order_by(Registro.fecha.desc()):
            ultimos.setdefault((tipo, registro.documento_titular), (registro, sujeto))

    filas = sorted(ultimos.items(), key=lambda kv: kv[1][0].fecha, reverse=True)
    total = len(filas)
    paginas = max(1, -(-total // por_pagina))
    pagina = min(pagina, paginas)
    items = []
    for (tipo, documento), (registro, sujeto) in filas[(pagina - 1) * por_pagina: pagina * por_pagina]:
        token = db.get(RegistrationToken, registro.registration_token_id) if registro.registration_token_id else None
        responsable_id = token.creado_por if token is not None else registro.registrado_por
        responsable = db.get(SystemUser, responsable_id) if responsable_id else None
        decl = svc.ultima_declaracion(sujeto) if tipo == "empresa" else svc.declaracion_vigente_persona(sujeto)
        items.append({
            "tipo": tipo,
            "documento": documento,
            "nombre": _nombre(sujeto),
            "fecha": _utc(registro.fecha),
            "origen": registro.origen.value,
            "responsable": responsable.username if responsable else None,
            "motivos": [riesgo.MOTIVOS_TEXTO.get(m, m) for m in ((decl.motivos_patrimonio or []) if decl else [])],
        })
    return {"items": items, "total": total, "pagina": pagina, "paginas": paginas}


@router.get("/api/riesgo/falta-patrimonio")
def falta_patrimonio(
    pagina: int = Query(1, ge=1),
    por_pagina: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    """Calificados de medio alto para arriba cuyo último formulario no tiene la situación patrimonial."""
    if current_user.rol.value == "colaborador":
        raise HTTPException(status_code=403, detail="No tiene permiso para ver esta lista")
    altos = list(riesgo.NIVELES_ALTOS)
    sujetos = [
        ("persona", s) for s in db.query(Party).filter(Party.riesgo_nivel.in_(altos))
    ] + [
        ("empresa", s) for s in db.query(Company).filter(Company.riesgo_nivel.in_(altos))
    ]
    filas = [(t, s) for t, s in sujetos if riesgo.falta_patrimonio(s)]
    filas.sort(key=lambda f: f[1].riesgo_calificado_en or datetime.min, reverse=True)

    total = len(filas)
    paginas = max(1, -(-total // por_pagina))
    pagina = min(pagina, paginas)
    pagina_filas = filas[(pagina - 1) * por_pagina: pagina * por_pagina]
    docs = {(t, s.ruc if t == "empresa" else s.document_number) for t, s in pagina_filas}
    links = riesgo.links_pendientes(db, docs)
    items = []
    for tipo, s in pagina_filas:
        empresa = tipo == "empresa"
        documento = s.ruc if empresa else s.document_number
        items.append({
            "tipo": tipo,
            "documento": documento,
            "tipo_documento": ("extranjera" if s.es_extranjera else "ruc") if empresa else (
                s.document_type.value if s.document_type else None
            ),
            "nombre": _nombre(s),
            "nivel": s.riesgo_nivel.value,
            "calificado_en": _utc(s.riesgo_calificado_en),
            "link_pendiente": links.get((tipo, documento)),
        })
    return {"items": items, "total": total, "pagina": pagina, "paginas": paginas}


@router.get("/api/riesgo/niveles")
def niveles(current_user: SystemUser = Depends(get_current_user)):
    return [{"valor": v, "etiqueta": e} for v, e in ETIQUETAS_NIVEL.items()]


# ---- Listas de riesgo ----

class ListasRequest(BaseModel):
    paises: list[str] = Field(default_factory=list, max_length=300)
    ciudades: list[str] = Field(default_factory=list, max_length=300)


@router.get("/api/public/riesgo/reglas")
def reglas_publicas(db: Session = Depends(get_db)):
    """Lo que el formulario necesita para decidir si muestra la situación patrimonial."""
    return riesgo.reglas_publicas(db)


@router.put("/api/riesgo/listas")
def guardar_listas(
    datos: ListasRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(is_admin),
):
    validos = {p for p, _ in PAISES_NACIONALIDADES}
    paises = sorted({p.strip() for p in datos.paises if p.strip()})
    invalidos = [p for p in paises if p not in validos]
    if invalidos:
        raise HTTPException(status_code=400, detail=f"País no reconocido: {', '.join(invalidos)}.")
    ciudades = sorted({c.strip() for c in datos.ciudades if c.strip() and len(c.strip()) <= 100})

    db.query(ListaRiesgo).delete()
    db.add_all([ListaRiesgo(tipo="pais", valor=p) for p in paises]
               + [ListaRiesgo(tipo="ciudad", valor=c) for c in ciudades])
    registrar_acceso(db, current_user.username, "actualizar", "listas_riesgo",
                     f"{len(paises)} países, {len(ciudades)} ciudades", _ip(request))
    db.commit()
    return riesgo.listas(db)
