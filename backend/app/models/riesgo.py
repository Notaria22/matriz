"""
Prevención de lavado de activos: calificación de riesgo de los comparecientes,
listas de nacionalidades y ciudades de riesgo, y aceptación de los términos
de uso del sistema.
"""
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.sql import func

from app.database import Base
from app.models.enums import NivelRiesgo, TipoSujeto, enum_column_type


class CalificacionRiesgo(Base):
    """Historial de calificaciones: cada calificación o cambio agrega una fila, nunca se borra."""
    __tablename__ = "calificaciones_riesgo"

    id = Column(Integer, primary_key=True, autoincrement=True)
    tipo_sujeto = Column(enum_column_type(TipoSujeto, "tipo_sujeto_calificacion"), nullable=False)
    party_id = Column(Integer, ForeignKey("parties.id", ondelete="CASCADE"), nullable=True, index=True)
    company_id = Column(Integer, ForeignKey("companies.id", ondelete="CASCADE"), nullable=True, index=True)
    nivel_anterior = Column(enum_column_type(NivelRiesgo, "nivel_riesgo"), nullable=True)
    nivel = Column(enum_column_type(NivelRiesgo, "nivel_riesgo"), nullable=False)
    observacion = Column(Text, nullable=True)
    usuario_id = Column(Integer, ForeignKey("system_users.id", ondelete="SET NULL"), nullable=True)
    usuario = Column(String(100), nullable=False)
    ip_address = Column(String(45), nullable=True)
    fecha = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class ListaRiesgo(Base):
    """Países y ciudades que la notaría considera de riesgo (los edita el administrador)."""
    __tablename__ = "listas_riesgo"
    __table_args__ = (UniqueConstraint("tipo", "valor", name="uq_lista_riesgo"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    tipo = Column(String(20), nullable=False)  # pais | ciudad
    valor = Column(String(100), nullable=False)


class AceptacionTerminos(Base):
    """Cada vez que un usuario acepta los términos y condiciones de uso."""
    __tablename__ = "aceptaciones_terminos"

    id = Column(Integer, primary_key=True, autoincrement=True)
    usuario_id = Column(Integer, ForeignKey("system_users.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(String(20), nullable=False)
    ip_address = Column(String(45), nullable=True)
    fecha = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
