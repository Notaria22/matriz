import logging
from decimal import Decimal
from pathlib import Path

from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal
from app.ia.analizador import analizar
from app.ia.cliente import ErrorIA, modelo_para
from app.ia.pdf import ErrorPDF, PDFLeido, leer_pdf
from app.ia.prompts import VERSION_PROMPTS
from app.models.tramite_ia import ConfiguracionIA, TramiteArchivo, TramiteIA, TramitePaso
from app.utils.anexos import UPLOADS_DIR

logger = logging.getLogger(__name__)

TRAMITES_IA_DIR = UPLOADS_DIR / "tramites_ia"


def guardar_archivo(db: Session, tramite: TramiteIA, nombre: str, datos: bytes,
                    tipo_declarado: str | None = None) -> TramiteArchivo:
    pdf = leer_pdf(datos)
    if any(a.hash_sha256 == pdf.hash_sha256 for a in tramite.archivos):
        raise ErrorPDF("Este archivo ya fue subido a este trámite.")

    carpeta = TRAMITES_IA_DIR / str(tramite.id)
    carpeta.mkdir(parents=True, exist_ok=True)
    destino = carpeta / f"{pdf.hash_sha256[:16]}.pdf"
    destino.write_bytes(datos)

    archivo = TramiteArchivo(
        tramite_id=tramite.id,
        nombre_original=Path(nombre or "documento.pdf").name[:255],
        ruta=str(destino),
        hash_sha256=pdf.hash_sha256,
        bytes=pdf.bytes,
        paginas=pdf.total_paginas,
        tiene_texto=pdf.tiene_texto,
        tipo_declarado=tipo_declarado,
        estado="recibido",
    )
    db.add(archivo)
    db.flush()
    return archivo


def _registrar_paso(db: Session, tramite_id: int, archivo_id: int, paso: str, llamada, usuario: str) -> None:
    db.add(TramitePaso(
        tramite_id=tramite_id,
        archivo_id=archivo_id,
        paso=paso,
        estado="ok",
        modelo=llamada.modelo,
        version_prompt=VERSION_PROMPTS,
        tokens_entrada=llamada.tokens_entrada,
        tokens_salida=llamada.tokens_salida,
        costo_usd=Decimal(str(llamada.costo_usd)),
        duracion_ms=llamada.duracion_ms,
        salida=llamada.datos,
        ejecutado_por=usuario,
    ))


def proveedor_activo(db: Session) -> str:
    """Proveedor de IA vigente: el último que eligió el admin o, si nunca eligió, el del .env."""
    ultimo = db.query(ConfiguracionIA).order_by(ConfiguracionIA.id.desc()).first()
    return ultimo.proveedor if ultimo else settings.IA_PROVEEDOR.strip().lower()


def _analizar_archivo(db: Session, archivo: TramiteArchivo, usuario: str, proveedor: str) -> None:
    try:
        pdf: PDFLeido = leer_pdf(Path(archivo.ruta).read_bytes())
        resultado = analizar(
            pdf,
            modelo_clasificar=modelo_para("clasificar", proveedor),
            modelo_extraer=modelo_para("extraer", proveedor),
            tipo_declarado=archivo.tipo_declarado,
        )
        for paso, llamada in resultado.llamadas:
            _registrar_paso(db, archivo.tramite_id, archivo.id, paso, llamada, usuario)
        if resultado.verificacion is not None:
            db.add(TramitePaso(
                tramite_id=archivo.tramite_id, archivo_id=archivo.id, paso="verificacion_fuentes",
                estado="ok", version_prompt=VERSION_PROMPTS, salida=resultado.verificacion,
                ejecutado_por="sistema",
            ))
        archivo.tipo_detectado = resultado.tipo
        archivo.estado = "analizado"
    except (ErrorIA, ErrorPDF, OSError) as e:
        logger.warning("Fallo el análisis del archivo %s: %s", archivo.id, e)
        _marcar_error(db, archivo, str(e), usuario)
    except Exception:
        logger.exception("Error inesperado analizando el archivo %s", archivo.id)
        _marcar_error(db, archivo, "Error inesperado al analizar el documento. Intente de nuevo.", usuario)


def _marcar_error(db: Session, archivo: TramiteArchivo, mensaje: str, usuario: str) -> None:
    db.rollback()
    archivo.estado = "error"
    db.add(TramitePaso(
        tramite_id=archivo.tramite_id, archivo_id=archivo.id, paso="analisis",
        estado="error", version_prompt=VERSION_PROMPTS, error=mensaje, ejecutado_por=usuario,
    ))


def analizar_tramite(tramite_id: int, usuario: str) -> None:
    """Se ejecuta en segundo plano: analiza cada PDF pendiente del trámite."""
    db = SessionLocal()
    try:
        tramite = db.get(TramiteIA, tramite_id)
        if tramite is None:
            return
        proveedor = proveedor_activo(db)
        for archivo in tramite.archivos:
            if archivo.estado in ("recibido", "error"):
                _analizar_archivo(db, archivo, usuario, proveedor)
                db.commit()
        hubo_error = any(a.estado == "error" for a in tramite.archivos)
        tramite.estado = "con_errores" if hubo_error else "analizado"
        db.commit()
    except Exception:
        logger.exception("Error inesperado analizando el trámite %s", tramite_id)
        db.rollback()
        tramite = db.get(TramiteIA, tramite_id)
        if tramite is not None:
            tramite.estado = "con_errores"
            db.commit()
    finally:
        db.close()


def resumen_costos(tramite: TramiteIA) -> dict:
    pasos = [p for p in tramite.pasos if p.costo_usd is not None]
    return {
        "llamadas": len(pasos),
        "tokens_entrada": sum(p.tokens_entrada or 0 for p in pasos),
        "tokens_salida": sum(p.tokens_salida or 0 for p in pasos),
        "costo_usd": float(sum((p.costo_usd for p in pasos), Decimal("0"))),
        "modelos": sorted({p.modelo for p in pasos if p.modelo}),
    }


def eliminar_archivo_disco(archivo: TramiteArchivo) -> None:
    try:
        Path(archivo.ruta).unlink(missing_ok=True)
    except OSError:
        logger.warning("No se pudo borrar el archivo %s del disco", archivo.ruta)
