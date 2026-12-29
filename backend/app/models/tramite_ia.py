from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, JSON, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


class TramiteIA(Base):
    """Trámite procesado con IA (piloto). Agrupa los documentos y los resultados de cada paso."""
    __tablename__ = "tramites_ia"

    id = Column(Integer, primary_key=True, autoincrement=True)
    tipo_tramite = Column(String(50), nullable=False)
    estado = Column(String(30), nullable=False, default="borrador", server_default="borrador")
    creado_por = Column(Integer, ForeignKey("system_users.id"), nullable=False, index=True)
    verificado_por = Column(Integer, ForeignKey("system_users.id", ondelete="SET NULL"), nullable=True)
    verificado_en = Column(DateTime(timezone=True), nullable=True)
    # Pasos 4 y 5: datos del protocolo que pide la matriz y borrador redactado por la IA
    datos_protocolo = Column(JSON, nullable=True)
    estado_redaccion = Column(String(20), nullable=True)
    borrador = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    archivos = relationship("TramiteArchivo", back_populates="tramite", cascade="all, delete-orphan",
                            order_by="TramiteArchivo.id")
    pasos = relationship("TramitePaso", back_populates="tramite", cascade="all, delete-orphan",
                         order_by="TramitePaso.id")
    comparecientes = relationship("TramiteCompareciente", back_populates="tramite", cascade="all, delete-orphan",
                                  order_by="TramiteCompareciente.id")
    decisiones = relationship("TramiteDecision", back_populates="tramite", cascade="all, delete-orphan",
                              order_by="TramiteDecision.id")


class TramiteArchivo(Base):
    __tablename__ = "tramite_archivos"

    id = Column(Integer, primary_key=True, autoincrement=True)
    tramite_id = Column(Integer, ForeignKey("tramites_ia.id", ondelete="CASCADE"), nullable=False, index=True)
    nombre_original = Column(String(255), nullable=False)
    ruta = Column(String(500), nullable=False)
    hash_sha256 = Column(String(64), nullable=False, index=True)
    bytes = Column(Integer, nullable=False)
    paginas = Column(Integer, nullable=False)
    tiene_texto = Column(Boolean, nullable=False)
    tipo_declarado = Column(String(40), nullable=True)
    tipo_detectado = Column(String(40), nullable=True)
    estado = Column(String(30), nullable=False, default="recibido", server_default="recibido")
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    tramite = relationship("TramiteIA", back_populates="archivos")


class TramitePaso(Base):
    """Cada llamada a la IA o verificación, con su salida, modelo, versión de prompt y costo (auditoría)."""
    __tablename__ = "tramite_pasos"

    id = Column(Integer, primary_key=True, autoincrement=True)
    tramite_id = Column(Integer, ForeignKey("tramites_ia.id", ondelete="CASCADE"), nullable=False, index=True)
    archivo_id = Column(Integer, ForeignKey("tramite_archivos.id", ondelete="CASCADE"), nullable=True, index=True)
    paso = Column(String(40), nullable=False)
    estado = Column(String(20), nullable=False)
    modelo = Column(String(120), nullable=True)
    version_prompt = Column(String(30), nullable=True)
    tokens_entrada = Column(Integer, nullable=True)
    tokens_salida = Column(Integer, nullable=True)
    costo_usd = Column(Numeric(10, 6), nullable=True)
    duracion_ms = Column(Integer, nullable=True)
    salida = Column(JSON, nullable=True)
    error = Column(Text, nullable=True)
    ejecutado_por = Column(String(100), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    tramite = relationship("TramiteIA", back_populates="pasos")


class TramiteCompareciente(Base):
    """Compareciente de la base que el matrizador asocia al trámite, con su rol."""
    __tablename__ = "tramite_comparecientes"
    __table_args__ = (UniqueConstraint("tramite_id", "party_id", name="uq_tramite_compareciente"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    tramite_id = Column(Integer, ForeignKey("tramites_ia.id", ondelete="CASCADE"), nullable=False, index=True)
    party_id = Column(Integer, ForeignKey("parties.id", ondelete="CASCADE"), nullable=False, index=True)
    rol = Column(String(20), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    tramite = relationship("TramiteIA", back_populates="comparecientes")
    party = relationship("Party")


class TramiteDecision(Base):
    """Decisión del matrizador sobre un dato que no coincide entre la base y los documentos."""
    __tablename__ = "tramite_decisiones"
    __table_args__ = (UniqueConstraint("tramite_id", "clave", name="uq_tramite_decision"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    tramite_id = Column(Integer, ForeignKey("tramites_ia.id", ondelete="CASCADE"), nullable=False, index=True)
    clave = Column(String(150), nullable=False)
    eleccion = Column(String(40), nullable=False)
    valor = Column(Text, nullable=True)
    nota = Column(Text, nullable=False)
    huella = Column(String(64), nullable=True)
    decidido_por = Column(String(100), nullable=False)
    decidido_en = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    tramite = relationship("TramiteIA", back_populates="decisiones")


class ConfiguracionIA(Base):
    """Cada cambio del proveedor de IA hecho por el admin. La fila más reciente es la vigente."""
    __tablename__ = "configuracion_ia"

    id = Column(Integer, primary_key=True, autoincrement=True)
    proveedor = Column(String(20), nullable=False)
    cambiado_por = Column(String(100), nullable=False)
    cambiado_en = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
