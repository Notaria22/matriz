from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.ia.cliente import PROVEEDORES, modelo_para, proveedor_configurado
from app.ia.consolidador import consolidar
from app.ia.esquemas import TIPOS_DOCUMENTO
from app.ia.pdf import ErrorPDF
from app.ia.prompts import VERSION_PROMPTS
from app.middleware.auth import get_current_user
from app.models.declaracion_uafe import DeclaracionUAFE
from app.models.system_user import SystemUser
from app.models.tramite_ia import (
    ConfiguracionIA, TramiteArchivo, TramiteCompareciente, TramiteDecision, TramiteIA, TramitePaso,
)
from app.services.comparecientes import buscar_party
from app.services.tramite_ia import (
    analizar_tramite, eliminar_archivo_disco, guardar_archivo, proveedor_activo, resumen_costos,
)
from app.utils.access_log import registrar_acceso

router = APIRouter(prefix="/api/tramites-ia", tags=["tramites-ia"])

TIPOS_TRAMITE = {"matriz_compraventa"}
ROLES_PERMITIDOS = {"admin", "notaria", "lexdata"}
ROLES_COMPARECIENTE = {"vendedor", "comprador"}
ROL_DESDE_DECLARACION = {"vendedor": "vendedor", "adquirente": "comprador"}
MAX_ARCHIVOS = 10


class CrearTramite(BaseModel):
    tipo_tramite: str = "matriz_compraventa"


class AgregarCompareciente(BaseModel):
    documento: str
    rol: Optional[str] = None


class CambiarTipoArchivo(BaseModel):
    tipo: str


class CambiarProveedor(BaseModel):
    proveedor: str


NOMBRES_PROVEEDOR = {"openai": "OpenAI", "bedrock": "AWS Bedrock"}


class GuardarDecision(BaseModel):
    clave: str
    eleccion: str
    valor: Optional[str] = None
    nota: str


def _ip(request: Request) -> Optional[str]:
    ip_raw = request.headers.get("X-Forwarded-For", request.client.host if request.client else None)
    return ip_raw.split(",")[0].strip() if ip_raw else None


def _verificar_acceso(usuario: SystemUser) -> None:
    if usuario.rol.value not in ROLES_PERMITIDOS:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No tiene acceso a los trámites con IA.")


def _obtener(db: Session, tramite_id: int) -> TramiteIA:
    tramite = db.get(TramiteIA, tramite_id)
    if tramite is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="El trámite no existe.")
    return tramite


def _editable(tramite: TramiteIA) -> None:
    if tramite.estado == "verificado":
        raise HTTPException(status_code=409, detail="El trámite ya fue verificado y no se puede modificar.")
    if tramite.estado == "procesando":
        raise HTTPException(status_code=409, detail="El trámite se está analizando. Espere a que termine.")


def _serializar(tramite: TramiteIA, usuario: SystemUser, con_pasos: bool = True) -> dict:
    es_admin = usuario.rol.value == "admin"
    datos = {
        "id": tramite.id,
        "tipo_tramite": tramite.tipo_tramite,
        "estado": tramite.estado,
        "creado_por": tramite.creado_por,
        "created_at": tramite.created_at,
        "verificado_en": tramite.verificado_en,
        "archivos": [{
            "id": a.id,
            "nombre": a.nombre_original,
            "paginas": a.paginas,
            "tiene_texto": a.tiene_texto,
            "tipo_declarado": a.tipo_declarado,
            "tipo_detectado": a.tipo_detectado,
            "estado": a.estado,
        } for a in tramite.archivos],
        "comparecientes": [{
            "id": tc.id,
            "party_id": tc.party_id,
            "rol": tc.rol,
            "documento": tc.party.document_number,
            "nombre": f"{tc.party.names} {tc.party.last_names}",
        } for tc in tramite.comparecientes],
    }
    if es_admin:
        datos["costos"] = resumen_costos(tramite)
    if con_pasos:
        datos["pasos"] = [{
            "id": p.id,
            "archivo_id": p.archivo_id,
            "paso": p.paso,
            "estado": p.estado,
            "modelo": p.modelo,
            "version_prompt": p.version_prompt,
            "salida": p.salida,
            "error": p.error,
            "created_at": p.created_at,
            **({
                "tokens_entrada": p.tokens_entrada,
                "tokens_salida": p.tokens_salida,
                "costo_usd": float(p.costo_usd) if p.costo_usd is not None else None,
                "duracion_ms": p.duracion_ms,
            } if es_admin else {}),
        } for p in tramite.pasos]
    return datos


@router.post("", status_code=status.HTTP_201_CREATED)
def crear_tramite(
    datos: CrearTramite,
    request: Request,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    if datos.tipo_tramite not in TIPOS_TRAMITE:
        raise HTTPException(status_code=400, detail="Por ahora solo se puede crear un trámite de matriz de compraventa.")
    tramite = TramiteIA(tipo_tramite=datos.tipo_tramite, creado_por=usuario.id)
    db.add(tramite)
    db.flush()
    registrar_acceso(db, usuario.username, "crear", "tramites_ia", str(tramite.id), _ip(request))
    db.commit()
    db.refresh(tramite)
    return _serializar(tramite, usuario)


@router.get("")
def listar_tramites(db: Session = Depends(get_db), usuario: SystemUser = Depends(get_current_user)):
    _verificar_acceso(usuario)
    tramites = db.query(TramiteIA).order_by(TramiteIA.id.desc()).limit(50).all()
    return [_serializar(t, usuario, con_pasos=False) for t in tramites]


def _solo_admin(usuario: SystemUser) -> None:
    if usuario.rol.value != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Solo el administrador puede cambiar la IA.")


def _configuracion(db: Session) -> dict:
    def modelo(tarea: str, proveedor: str) -> str | None:
        try:
            return modelo_para(tarea, proveedor)
        except Exception:
            return None

    cambios = db.query(ConfiguracionIA).order_by(ConfiguracionIA.id.desc()).limit(10).all()
    return {
        "proveedor": proveedor_activo(db),
        "proveedores": [{
            "id": p,
            "nombre": NOMBRES_PROVEEDOR[p],
            "configurado": proveedor_configurado(p),
            "modelos": {"clasificar": modelo("clasificar", p), "extraer": modelo("extraer", p)},
        } for p in PROVEEDORES],
        "historial": [{"proveedor": c.proveedor, "cambiado_por": c.cambiado_por, "cambiado_en": c.cambiado_en}
                      for c in cambios],
    }


@router.get("/configuracion")
def ver_configuracion(db: Session = Depends(get_db), usuario: SystemUser = Depends(get_current_user)):
    _solo_admin(usuario)
    return _configuracion(db)


@router.put("/configuracion")
def cambiar_proveedor(datos: CambiarProveedor, db: Session = Depends(get_db),
                      usuario: SystemUser = Depends(get_current_user)):
    _solo_admin(usuario)
    proveedor = datos.proveedor.strip().lower()
    if proveedor not in PROVEEDORES:
        raise HTTPException(status_code=400, detail="Proveedor de IA no válido.")
    if not proveedor_configurado(proveedor):
        raise HTTPException(status_code=400, detail=f"{NOMBRES_PROVEEDOR[proveedor]} no tiene llave configurada en el servidor.")
    if proveedor != proveedor_activo(db):
        db.add(ConfiguracionIA(proveedor=proveedor, cambiado_por=usuario.username))
        db.commit()
    return _configuracion(db)


@router.get("/{tramite_id}")
def ver_tramite(
    tramite_id: int,
    request: Request,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    registrar_acceso(db, usuario.username, "ver", "tramites_ia", str(tramite.id), _ip(request))
    db.commit()
    return _serializar(tramite, usuario)


@router.post("/{tramite_id}/archivos")
async def subir_archivos(
    tramite_id: int,
    request: Request,
    archivos: List[UploadFile] = File(...),
    tipo: Optional[str] = Form(None),
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    _editable(tramite)
    if tipo is not None and tipo not in TIPOS_DOCUMENTO:
        raise HTTPException(status_code=400, detail="El tipo de documento no es válido.")
    if len(tramite.archivos) + len(archivos) > MAX_ARCHIVOS:
        raise HTTPException(status_code=400, detail=f"Un trámite puede tener como máximo {MAX_ARCHIVOS} archivos.")

    errores = []
    for subido in archivos:
        datos = await subido.read()
        try:
            archivo = guardar_archivo(db, tramite, subido.filename, datos, tipo)
            db.refresh(tramite)
            registrar_acceso(db, usuario.username, "crear", "tramite_archivos", str(archivo.id), _ip(request))
        except ErrorPDF as e:
            errores.append({"archivo": subido.filename, "error": str(e)})

    if tramite.estado in ("analizado", "con_errores") and any(a.estado == "recibido" for a in tramite.archivos):
        tramite.estado = "borrador"
    db.commit()
    db.refresh(tramite)
    return {"tramite": _serializar(tramite, usuario, con_pasos=False), "errores": errores}


@router.delete("/{tramite_id}/archivos/{archivo_id}")
def eliminar_archivo(
    tramite_id: int,
    archivo_id: int,
    request: Request,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    _editable(tramite)
    archivo = db.get(TramiteArchivo, archivo_id)
    if archivo is None or archivo.tramite_id != tramite.id:
        raise HTTPException(status_code=404, detail="El archivo no existe en este trámite.")
    eliminar_archivo_disco(archivo)
    db.delete(archivo)
    registrar_acceso(db, usuario.username, "eliminar", "tramite_archivos", str(archivo_id), _ip(request))
    db.commit()
    db.refresh(tramite)
    return _serializar(tramite, usuario, con_pasos=False)


@router.patch("/{tramite_id}/archivos/{archivo_id}")
def cambiar_tipo_archivo(
    tramite_id: int,
    archivo_id: int,
    datos: CambiarTipoArchivo,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    _editable(tramite)
    archivo = db.get(TramiteArchivo, archivo_id)
    if archivo is None or archivo.tramite_id != tramite.id:
        raise HTTPException(status_code=404, detail="El archivo no existe en este trámite.")
    if datos.tipo not in TIPOS_DOCUMENTO:
        raise HTTPException(status_code=400, detail="El tipo de documento no es válido.")
    if archivo.tipo_declarado != datos.tipo:
        archivo.tipo_declarado = datos.tipo
        if archivo.estado in ("analizado", "error"):
            archivo.estado = "recibido"
        if tramite.estado in ("analizado", "con_errores"):
            tramite.estado = "borrador"
    db.commit()
    db.refresh(tramite)
    return _serializar(tramite, usuario, con_pasos=False)


@router.post("/{tramite_id}/analizar", status_code=status.HTTP_202_ACCEPTED)
def analizar(
    tramite_id: int,
    request: Request,
    tareas: BackgroundTasks,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    _editable(tramite)
    if not any(a.tipo_declarado == "minuta" for a in tramite.archivos):
        raise HTTPException(status_code=400, detail="Falta la minuta del abogado, que es obligatoria.")
    if any(not a.tipo_declarado for a in tramite.archivos):
        raise HTTPException(status_code=400, detail="Indique qué tipo de documento es cada archivo.")
    if not tramite.comparecientes:
        raise HTTPException(status_code=400, detail="Agregue al menos un compareciente.")
    if not any(a.estado in ("recibido", "error") for a in tramite.archivos):
        raise HTTPException(status_code=400, detail="No hay archivos pendientes de analizar en este trámite.")

    tramite.estado = "procesando"
    registrar_acceso(db, usuario.username, "analizar_ia", "tramites_ia", str(tramite.id), _ip(request))
    db.commit()
    tareas.add_task(analizar_tramite, tramite.id, usuario.username)
    return {"id": tramite.id, "estado": tramite.estado}


def _rol_sugerido(db: Session, party_id: int) -> Optional[str]:
    declaracion = (
        db.query(DeclaracionUAFE)
        .filter(DeclaracionUAFE.party_id == party_id, DeclaracionUAFE.rol_tramite.isnot(None))
        .order_by(DeclaracionUAFE.fecha.desc(), DeclaracionUAFE.id.desc())
        .first()
    )
    if declaracion is None:
        return None
    return ROL_DESDE_DECLARACION.get(declaracion.rol_tramite.value)


def _buscar_o_404(db: Session, documento: str):
    documento = (documento or "").strip()
    if not documento:
        mensaje = "Ingrese la cédula o pasaporte."
        raise HTTPException(status_code=400, detail={"mensaje": mensaje, "errores": [{"campo": "documento", "mensaje": mensaje}]})
    party = buscar_party(db, documento)
    if party is None:
        mensaje = f"No hay un compareciente registrado con el documento {documento}. Regístrelo primero en Comparecientes."
        raise HTTPException(status_code=404, detail={"mensaje": mensaje, "errores": [{"campo": "documento", "mensaje": mensaje}]})
    return party


@router.get("/{tramite_id}/buscar-compareciente")
def buscar_compareciente(
    tramite_id: int,
    request: Request,
    documento: str = Query(""),
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    _obtener(db, tramite_id)
    party = _buscar_o_404(db, documento)
    registrar_acceso(db, usuario.username, "ver", "parties", party.document_number, _ip(request))
    db.commit()
    return {
        "party_id": party.id,
        "documento": party.document_number,
        "nombre": f"{party.names} {party.last_names}",
        "rol_sugerido": _rol_sugerido(db, party.id),
    }


@router.post("/{tramite_id}/comparecientes", status_code=status.HTTP_201_CREATED)
def agregar_compareciente(
    tramite_id: int,
    datos: AgregarCompareciente,
    request: Request,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    _editable(tramite)
    party = _buscar_o_404(db, datos.documento)
    rol = datos.rol or _rol_sugerido(db, party.id)
    if rol not in ROLES_COMPARECIENTE:
        raise HTTPException(status_code=400, detail={"mensaje": "Elija si es vendedor o comprador.",
                                                     "errores": [{"campo": "rol", "mensaje": "Elija vendedor o comprador."}]})
    if any(tc.party_id == party.id for tc in tramite.comparecientes):
        mensaje = "Este compareciente ya está en el trámite."
        raise HTTPException(status_code=409, detail={"mensaje": mensaje,
                                                     "errores": [{"campo": "documento", "mensaje": mensaje}]})
    db.add(TramiteCompareciente(tramite_id=tramite.id, party_id=party.id, rol=rol))
    registrar_acceso(db, usuario.username, "ver", "parties", party.document_number, _ip(request))
    db.commit()
    db.refresh(tramite)
    return _serializar(tramite, usuario, con_pasos=False)


@router.delete("/{tramite_id}/comparecientes/{compareciente_id}")
def quitar_compareciente(
    tramite_id: int,
    compareciente_id: int,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    _editable(tramite)
    tc = db.get(TramiteCompareciente, compareciente_id)
    if tc is None or tc.tramite_id != tramite.id:
        raise HTTPException(status_code=404, detail="El compareciente no está en este trámite.")
    db.delete(tc)
    db.commit()
    db.refresh(tramite)
    return _serializar(tramite, usuario, con_pasos=False)


def _verificacion_actual(tramite: TramiteIA) -> dict:
    if tramite.estado == "verificado":
        finales = [p for p in tramite.pasos if p.paso == "verificacion_final"]
        if finales:
            return {**finales[-1].salida, "congelada": True}
    return {**consolidar(tramite), "congelada": False}


@router.get("/{tramite_id}/verificacion")
def ver_verificacion(
    tramite_id: int,
    request: Request,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    registrar_acceso(db, usuario.username, "ver", "tramites_ia", str(tramite.id), _ip(request))
    db.commit()
    resultado = _verificacion_actual(tramite)
    verificador = None
    if tramite.verificado_por:
        u = db.get(SystemUser, tramite.verificado_por)
        verificador = u.nombre if u else None
    return {
        **resultado,
        "tramite": {"id": tramite.id, "tipo_tramite": tramite.tipo_tramite, "estado": tramite.estado,
                    "verificado_en": tramite.verificado_en, "verificado_por": verificador},
        "modelos": sorted({p.modelo for p in tramite.pasos if p.modelo}),
        "version_prompts": VERSION_PROMPTS,
        "documentos": [{"id": a.id, "nombre": a.nombre_original, "tipo": a.tipo_detectado,
                        "metodo": "texto" if a.tiene_texto else "imagen"} for a in tramite.archivos],
    }


@router.put("/{tramite_id}/decisiones")
def guardar_decision(
    tramite_id: int,
    datos: GuardarDecision,
    request: Request,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    _editable(tramite)
    fila = next((f for f in consolidar(tramite)["filas"] if f["clave"] == datos.clave), None)
    if fila is None or not fila["requiere_decision"]:
        raise HTTPException(status_code=400, detail="Ese dato no necesita una decisión.")

    errores = []
    nota = (datos.nota or "").strip()
    if not nota:
        errores.append({"campo": "nota", "mensaje": "Escriba una nota que explique la decisión."})

    permitidas = {o["id"] for o in fila["opciones"]}
    valor = None
    if datos.eleccion not in permitidas:
        errores.append({"campo": "eleccion", "mensaje": "Elija una de las opciones."})
    elif datos.eleccion == "confirmar":
        valor = "Confirmado"
    elif datos.eleccion == "base":
        valor = fila["base"]
    elif datos.eleccion == "manual":
        valor = (datos.valor or "").strip()
        if not valor:
            errores.append({"campo": "valor", "mensaje": "Escriba el valor correcto."})
    else:
        archivo_id = datos.eleccion.split(":", 1)[1]
        fuente = next((f for f in fila["fuentes"] if str(f.get("archivo_id")) == archivo_id), None)
        valor = fuente["valor"] if fuente else None
    if errores:
        raise HTTPException(status_code=400, detail={"mensaje": "Revise la decisión.", "errores": errores})

    decision = next((d for d in tramite.decisiones if d.clave == datos.clave), None)
    if decision is None:
        decision = TramiteDecision(tramite_id=tramite.id, clave=datos.clave)
        db.add(decision)
    decision.eleccion = datos.eleccion
    decision.valor = valor
    decision.nota = nota
    decision.huella = fila["huella"]
    decision.decidido_por = usuario.username
    registrar_acceso(db, usuario.username, "actualizar", "tramite_decisiones", datos.clave[:50], _ip(request))
    db.commit()
    db.refresh(tramite)
    return _verificacion_actual(tramite)


@router.post("/{tramite_id}/finalizar-verificacion")
def finalizar_verificacion(
    tramite_id: int,
    request: Request,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    _editable(tramite)
    if not tramite.comparecientes:
        raise HTTPException(status_code=400, detail="Agregue al menos un compareciente antes de verificar.")
    if any(a.estado not in ("analizado",) for a in tramite.archivos) or not tramite.archivos:
        raise HTTPException(status_code=400, detail="Todos los documentos deben estar analizados antes de verificar.")
    resultado = consolidar(tramite)
    if resultado["resumen"]["pendientes"]:
        raise HTTPException(status_code=400,
                            detail=f"Faltan {resultado['resumen']['pendientes']} datos por decidir.")

    tramite.estado = "verificado"
    tramite.verificado_por = usuario.id
    tramite.verificado_en = datetime.now(timezone.utc)
    db.add(TramitePaso(tramite_id=tramite.id, paso="verificacion_final", estado="ok",
                       version_prompt=VERSION_PROMPTS, salida=resultado, ejecutado_por=usuario.username))
    registrar_acceso(db, usuario.username, "verificar_ia", "tramites_ia", str(tramite.id), _ip(request))
    db.commit()
    db.refresh(tramite)
    return _serializar(tramite, usuario, con_pasos=False)


@router.post("/{tramite_id}/reabrir")
def reabrir_verificacion(
    tramite_id: int,
    request: Request,
    db: Session = Depends(get_db),
    usuario: SystemUser = Depends(get_current_user),
):
    """Mientras no existan los pasos 4 a 7, permite volver a corregir un trámite verificado."""
    _verificar_acceso(usuario)
    tramite = _obtener(db, tramite_id)
    if tramite.estado != "verificado":
        raise HTTPException(status_code=400, detail="El trámite no está verificado.")
    tramite.estado = "analizado"
    tramite.verificado_por = None
    tramite.verificado_en = None
    registrar_acceso(db, usuario.username, "reabrir_ia", "tramites_ia", str(tramite.id), _ip(request))
    db.commit()
    db.refresh(tramite)
    return _serializar(tramite, usuario, con_pasos=False)
