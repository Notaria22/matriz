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

    # IA. IA_PROVEEDOR elige "openai" o "anthropic"; cada proveedor tiene sus modelos.
    IA_PROVEEDOR: str = "openai"
    # OpenAI
    OPENAI_API_KEY: str = ""
    OPENAI_RAZONAMIENTO: str = "low"
    OPENAI_MODELO_CLASIFICAR: str = "gpt-6-luna"
    OPENAI_MODELO_EXTRAER: str = "gpt-6.1-terra"
    OPENAI_MODELO_REDACTAR: str = "gpt-6.2-sol"
    OPENAI_MODELO_REVISAR: str = "gpt-6.2-sol"
    ANTHROPIC_API_KEY: str = ""
    ANTHROPIC_MODELO_CLASIFICAR: str = "claude-haiku-5-5"
    ANTHROPIC_MODELO_EXTRAER: str = "claude-sonnet-5-6"
    ANTHROPIC_MODELO_REDACTAR: str = "claude-sonnet-5-6"
    ANTHROPIC_MODELO_REVISAR: str = "claude-sonnet-5-6"
    IA_MAX_MB: int = 20
    IA_MAX_PAGINAS: int = 60

    class Config:
        env_file = ".env"


settings = Settings()