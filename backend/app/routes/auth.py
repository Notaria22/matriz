from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session
from datetime import datetime, timedelta, timezone
from app.database import get_db
from app.models.system_user import SystemUser
from app.schemas.system_user import (
    LoginRequest, 
    LoginResponse, 
    VerifyResponse,
    UserData
)
from app.utils.auth import verify_password, create_access_token
from app.middleware.auth import get_current_user
from app.config import settings
from app.models.riesgo import AceptacionTerminos
from app.utils.access_log import registrar_acceso
from app.utils.terminos import CLAUSULAS_TERMINOS, TITULO_TERMINOS, VERSION_TERMINOS

router = APIRouter(prefix="/api/auth", tags=["auth"])

@router.post("/login", response_model=LoginResponse)
def login(login_data: LoginRequest, db: Session = Depends(get_db)):
    """
    POST /api/auth/login - Login de usuario
    Devuelve: { message, token, user: {id, nombre, username, rol, iniciales} }
    """
    
    # Validar que vengan los datos (FastAPI ya valida, pero por consistencia)
    if not login_data.username or not login_data.password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username y password son requeridos"
        )
    
    # Buscar el usuario
    user = db.query(SystemUser).filter(
        SystemUser.username == login_data.username
    ).first()
    
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciales inválidas"
        )
    
    # Verificar si el usuario está activo
    if not user.activo:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario inactivo"
        )
    
    # Verificar la contraseña
    if not verify_password(login_data.password, user.password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Credenciales inválidas"
        )
    
    # Crear el token JWT
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    token = create_access_token(
        data={
            "sub": user.username,
            "id": user.id,
            "username": user.username,
            "rol": user.rol.value
        },
        expires_delta=access_token_expires
    )
    
    # Retornar datos del usuario (sin password) y el token
    return {
        "message": "Login exitoso",
        "token": token,
        "user": {
            "id": user.id,
            "nombre": user.nombre,
            "username": user.username,
            "rol": user.rol.value,
            "iniciales": user.iniciales,
            "terminos_pendientes": user.terminos_version != VERSION_TERMINOS,
        }
    }

@router.get("/verify", response_model=VerifyResponse)
def verify_token(
    current_user: SystemUser = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    GET /api/auth/verify - Verificar token válido
    El usuario ya viene del middleware de autenticación
    """
    
    # Buscar usuario actualizado en BD
    user = db.query(SystemUser).filter(
        SystemUser.id == current_user.id
    ).first()
    
    if not user or not user.activo:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario no válido"
        )
    
    return {
        "user": {
            "id": user.id,
            "nombre": user.nombre,
            "username": user.username,
            "rol": user.rol.value,
            "iniciales": user.iniciales,
            "terminos_pendientes": user.terminos_version != VERSION_TERMINOS,
        }
    }


@router.get("/terminos")
def obtener_terminos(current_user: SystemUser = Depends(get_current_user)):
    return {
        "version": VERSION_TERMINOS,
        "titulo": TITULO_TERMINOS,
        "clausulas": [{"titulo": t, "texto": x} for t, x in CLAUSULAS_TERMINOS],
        "aceptado": current_user.terminos_version == VERSION_TERMINOS,
        "aceptado_en": current_user.terminos_aceptados_en.isoformat() if current_user.terminos_aceptados_en else None,
    }


@router.post("/terminos/aceptar")
def aceptar_terminos(
    request: Request,
    current_user: SystemUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ip_raw = request.headers.get("X-Forwarded-For", request.client.host if request.client else None)
    ip = ip_raw.split(",")[0].strip() if ip_raw else None
    ahora = datetime.now(timezone.utc)
    current_user.terminos_version = VERSION_TERMINOS
    current_user.terminos_aceptados_en = ahora
    db.add(AceptacionTerminos(usuario_id=current_user.id, version=VERSION_TERMINOS, ip_address=ip, fecha=ahora))
    registrar_acceso(db, current_user.username, "aceptar", "terminos", VERSION_TERMINOS, ip)
    db.commit()
    return {"message": "Términos aceptados", "version": VERSION_TERMINOS}

@router.post("/logout")
def logout():
    """
    POST /api/auth/logout - Logout (opcional)
    Principalmente para limpiar en el frontend
    """
    return {"message": "Logout exitoso"}