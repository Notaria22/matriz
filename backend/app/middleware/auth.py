import re

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from typing import List
from app.database import get_db
from app.models.system_user import SystemUser
from app.utils.auth import decode_access_token
from app.utils.terminos import VERSION_TERMINOS

security = HTTPBearer()

# Lo único que puede usar un colaborador (abogado externo): crear, ver y
# eliminar sus links, y ver el formulario que llenó su cliente.
RUTAS_COLABORADOR = re.compile(
    r"^/api/(auth/.*|registro/generar-token|registro/tokens(/[^/]+(/registro)?)?)$"
)
# El revisor solo revisa: ve la cola de documentos, los descarga para revisar y los aprueba o devuelve.
RUTAS_REVISOR = re.compile(r"^/api/(auth/.*|revision/.*)$")
MENSAJE_TERMINOS = "Debe aceptar los términos y condiciones de uso para continuar."


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db)
) -> SystemUser:
    """
    Middleware para verificar que el usuario esté autenticado
    Obtiene el usuario actual desde el token
    """
    token = credentials.credentials
    
    # Verificar el token
    payload = decode_access_token(token)
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Token inválido o expirado"
        )
    
    username = payload.get("sub")
    if username is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Token inválido"
        )
    
    # Buscar usuario en BD
    user = db.query(SystemUser).filter(SystemUser.username == username).first()
    if user is None or not user.activo:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario no válido"
        )

    ruta = request.url.path
    if user.rol.value == "colaborador" and not RUTAS_COLABORADOR.match(ruta):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Su usuario solo puede crear y enviar enlaces de registro."
        )
    if user.rol.value == "revisor" and not RUTAS_REVISOR.match(ruta):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Su usuario solo puede revisar documentos."
        )
    if user.terminos_version != VERSION_TERMINOS and not ruta.startswith("/api/auth/"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=MENSAJE_TERMINOS)
    return user

def require_role(*allowed_roles: str):
    """
    Middleware para verificar roles específicos
    Uso: current_user = Depends(require_role("admin", "notaria"))
    """
    def role_checker(current_user: SystemUser = Depends(get_current_user)) -> SystemUser:
        if not current_user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Usuario no autenticado"
            )
        
        if current_user.rol.value not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="No tienes permisos para acceder a este recurso"
            )
        return current_user
    
    return role_checker

def is_admin(current_user: SystemUser = Depends(get_current_user)) -> SystemUser:
    """
    Middleware para verificar que solo admin pueda acceder
    Uso: current_user = Depends(is_admin)
    """
    if not current_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario no autenticado"
        )
    
    if current_user.rol.value != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Solo administradores pueden acceder a este recurso"
        )
    
    return current_user

def block_lexdata_access(current_user: SystemUser = Depends(get_current_user)) -> SystemUser:
    """
    Middleware para bloquear acceso a notaria en módulo Lexdata
    Lexdata: solo para admin y lexdata
    """
    if not current_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario no autenticado"
        )
    
    if current_user.rol.value == "notaria":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No tienes acceso al módulo Lexdata"
        )
    
    return current_user