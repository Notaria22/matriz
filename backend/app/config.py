from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    # Database
    DB_HOST: str
    DB_PORT: int
    DB_USER: str
    DB_PASSWORD: str
    DB_NAME: str

    # JWT
    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440

    # Frontend
    FRONTEND_URL: str = "http://localhost:5173"

    # CORS
    ALLOWED_ORIGINS: str = "*"

    # API Key para integración UAFE con sistemas externos
    UAFE_API_KEY: str = ""

    # "desarrollo" solo en el servidor de pruebas (habilita el script de datos falsos)
    ENTORNO: str = ""

    # IA. IA_PROVEEDOR elige "openai" o "bedrock"; cada uno tiene sus modelos por
    # defecto (app/ia/cliente.py), que se pueden reemplazar con IA_MODELO_*.
    IA_PROVEEDOR: str = "openai"
    IA_MODELO_CLASIFICAR: str = ""
    IA_MODELO_EXTRAER: str = ""
    # OpenAI
    OPENAI_API_KEY: str = ""
    OPENAI_RAZONAMIENTO: str = "low"
    # Amazon Bedrock. Las credenciales se leen de AWS_ACCESS_KEY_ID y
    # AWS_SECRET_ACCESS_KEY directamente por boto3.
    AWS_REGION: str = "us-east-1"
    IA_MAX_MB: int = 20
    IA_MAX_PAGINAS: int = 60

    class Config:
        env_file = ".env"


settings = Settings()