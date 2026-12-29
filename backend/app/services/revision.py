"""Revisión de documentos por otra persona antes de poder descargarlos.

Todo documento generado (matrices y minutas) entra en revisión. Lo aprueba o lo devuelve
con observaciones un revisor (o el admin), que nunca puede ser quien lo generó. Solo un
documento aprobado se puede descargar para imprimir.
"""
from datetime import datetime, timezone

from fastapi import HTTPException, status

from app.models.system_user import SystemUser

EN_REVISION = "en_revision"
APROBADO = "aprobado"
DEVUELTO = "devuelto"

ROLES_REVISORES = {"admin", "revisor"}


def es_revisor(usuario: SystemUser) -> bool:
    return usuario.rol.value in ROLES_REVISORES


def verificar_revisor(usuario: SystemUser) -> None:
    if not es_revisor(usuario):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Solo un revisor puede revisar documentos.")


def puede_descargar(estado: str, creador_id: int, usuario: SystemUser) -> bool:
    """El autor descarga solo lo aprobado; el revisor descarga cualquiera para revisarlo."""
    if es_revisor(usuario):
        return True
    return creador_id == usuario.id and estado == APROBADO


def verificar_descarga(estado: str, creador_id: int, usuario: SystemUser) -> None:
    if puede_descargar(estado, creador_id, usuario):
        return
    if creador_id != usuario.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Documento no encontrado")
    if estado == DEVUELTO:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="El documento fue devuelto con observaciones. Corríjalo y vuelva a generarlo.")
    raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                        detail="El documento está en revisión. Podrá descargarlo cuando lo aprueben.")


def resolver(objeto, creador_id: int, usuario: SystemUser, aprobar: bool, observaciones: str | None) -> None:
    """Aprueba o devuelve un documento (Document o Minute) que está en revisión."""
    verificar_revisor(usuario)
    if objeto.estado_revision != EN_REVISION:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="El documento ya fue revisado.")
    if creador_id == usuario.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN,
                            detail="No puede revisar un documento que generó usted mismo.")
    observaciones = (observaciones or "").strip() or None
    if not aprobar and not observaciones:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST,
                            detail="Escriba las observaciones para devolver el documento.")
    objeto.estado_revision = APROBADO if aprobar else DEVUELTO
    objeto.revisado_por = usuario.id
    objeto.revisado_en = datetime.now(timezone.utc)
    objeto.observaciones_revision = observaciones
