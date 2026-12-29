import os
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.document import Document
from app.models.minute import Minute
from app.models.system_user import SystemUser
from app.services.revision import APROBADO, DEVUELTO, EN_REVISION, resolver, verificar_revisor

router = APIRouter(prefix="/api/revision", tags=["revision"])

DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

NOMBRES_MATRIZ = {
    "compraventa": "Matriz de compraventa",
    "promesa_compraventa": "Matriz de promesa de compraventa",
    "cesion": "Matriz de cesión",
    "donacion": "Matriz de donación",
}
NOMBRES_MINUTA = {
    "compraventa_inmueble": "Minuta de compraventa",
    "promesa_compraventa": "Minuta de promesa de compraventa",
    "poderes": "Poder",
}
CLASES = {"matriz": Document, "minuta": Minute}


class Resolucion(BaseModel):
    observaciones: Optional[str] = None


def _creador(objeto) -> int:
    return objeto.generated_by if isinstance(objeto, Document) else objeto.created_by


def _fila(clase: str, objeto, nombres: dict) -> dict:
    if clase == "matriz":
        partes = objeto.parties_data or {}
        comparecientes = ", ".join((partes.get("nombres1") or []) + (partes.get("nombres2") or []))
        tipo = NOMBRES_MATRIZ.get(objeto.document_type, objeto.document_type)
    else:
        comparecientes = objeto.texto_busqueda or ""
        tipo = NOMBRES_MINUTA.get(objeto.minute_type.value, objeto.minute_type.value)
    creador = _creador(objeto)
    return {
        "clase": clase,
        "id": objeto.id,
        "codigo": objeto.codigo,
        "tipo": tipo,
        "comparecientes": comparecientes,
        "generado_por": nombres.get(creador, ""),
        "generado_por_id": creador,
        "generado_en": objeto.created_at,
        "estado_revision": objeto.estado_revision,
        "revisado_por": nombres.get(objeto.revisado_por) if objeto.revisado_por else None,
        "revisado_en": objeto.revisado_en,
        "observaciones": objeto.observaciones_revision,
    }


def _listar(db: Session, estados: list[str], limite: int, orden_revision: bool) -> list[dict]:
    nombres = {u.id: u.nombre for u in db.query(SystemUser.id, SystemUser.nombre)}
    filas = []
    for clase, modelo in CLASES.items():
        consulta = db.query(modelo).filter(modelo.estado_revision.in_(estados))
        if orden_revision:
            # Los documentos anteriores a la revisión quedaron aprobados sin revisor: no se listan.
            consulta = consulta.filter(modelo.revisado_en.isnot(None))
        orden = modelo.revisado_en.desc() if orden_revision else modelo.created_at.asc()
        filas += [_fila(clase, o, nombres) for o in consulta.order_by(orden).limit(limite)]
    clave = (lambda f: f["revisado_en"]) if orden_revision else (lambda f: f["generado_en"])
    filas.sort(key=clave, reverse=orden_revision)
    return filas[:limite]


def _obtener(db: Session, clase: str, objeto_id: int):
    modelo = CLASES.get(clase)
    objeto = db.get(modelo, objeto_id) if modelo else None
    if objeto is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Documento no encontrado")
    return objeto


@router.get("/pendientes")
def pendientes(db: Session = Depends(get_db), usuario: SystemUser = Depends(get_current_user)):
    """Documentos en revisión, del más antiguo al más nuevo."""
    verificar_revisor(usuario)
    return _listar(db, [EN_REVISION], 200, orden_revision=False)


@router.get("/revisados")
def revisados(db: Session = Depends(get_db), usuario: SystemUser = Depends(get_current_user)):
    """Últimos documentos aprobados o devueltos."""
    verificar_revisor(usuario)
    return _listar(db, [APROBADO, DEVUELTO], 30, orden_revision=True)


@router.get("/{clase}/{objeto_id}/archivo")
def descargar_para_revisar(clase: str, objeto_id: int, db: Session = Depends(get_db),
                           usuario: SystemUser = Depends(get_current_user)):
    verificar_revisor(usuario)
    objeto = _obtener(db, clase, objeto_id)
    if not objeto.file_path or not os.path.exists(objeto.file_path):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Archivo no encontrado en el servidor")
    return FileResponse(objeto.file_path, media_type=DOCX, filename=f"{objeto.codigo}.docx")


@router.post("/{clase}/{objeto_id}/aprobar")
def aprobar(clase: str, objeto_id: int, datos: Resolucion, db: Session = Depends(get_db),
            usuario: SystemUser = Depends(get_current_user)):
    objeto = _obtener(db, clase, objeto_id)
    resolver(objeto, _creador(objeto), usuario, aprobar=True, observaciones=datos.observaciones)
    db.commit()
    return {"estado_revision": objeto.estado_revision}


@router.post("/{clase}/{objeto_id}/devolver")
def devolver(clase: str, objeto_id: int, datos: Resolucion, db: Session = Depends(get_db),
             usuario: SystemUser = Depends(get_current_user)):
    objeto = _obtener(db, clase, objeto_id)
    resolver(objeto, _creador(objeto), usuario, aprobar=False, observaciones=datos.observaciones)
    db.commit()
    return {"estado_revision": objeto.estado_revision}
