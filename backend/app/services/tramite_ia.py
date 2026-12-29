import logging
import re
from decimal import Decimal
from pathlib import Path

from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal
from app.ia.analizador import analizar
from app.ia.cliente import PROVEEDORES, ErrorIA, modelo_para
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
    # Un proveedor que ya no existe (por ejemplo, bedrock) cae al del .env.
    if ultimo and ultimo.proveedor in PROVEEDORES:
        return ultimo.proveedor
    return settings.IA_PROVEEDOR.strip().lower()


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


# --- Pasos 4 y 5: datos del protocolo y redacción ----------------------------------------

PLANTILLA_POR_TRAMITE = {"matriz_compraventa": "matriz_compraventa"}
SISTEMA_TRANSCRIBIR = (
    "Eres un asistente de una notaría de Ecuador. Transcribe literalmente el texto de la minuta "
    "de las imágenes: mismas palabras, números, tildes y puntuación, sin corregir ni resumir. "
    "Separa los párrafos con una línea en blanco. Omite sellos, firmas y numeración de páginas. "
    "Responde solo con la herramienta."
)
ESQUEMA_TRANSCRIPCION = {
    "type": "object",
    "properties": {"texto": {"type": "string", "description": "Texto completo de la minuta"}},
    "required": ["texto"],
}


def archivo_minuta(tramite: TramiteIA) -> TramiteArchivo | None:
    return next((a for a in tramite.archivos if (a.tipo_declarado or a.tipo_detectado) == "minuta"), None)


def ultima_verificacion(tramite: TramiteIA) -> dict:
    finales = [p for p in tramite.pasos if p.paso == "verificacion_final" and p.estado == "ok"]
    return finales[-1].salida if finales else {}


def _limpiar_texto(texto: str) -> str:
    """Une las líneas de cada párrafo y deja un salto doble entre párrafos."""
    parrafos = [" ".join(linea.strip() for linea in bloque.splitlines() if linea.strip())
                for bloque in texto.replace("\r", "").split("\n\n")]
    return "\n\n".join(p for p in parrafos if p)


def _unir_paginas(paginas: list[str]) -> str:
    """Une las páginas sin cortar un párrafo que sigue en la página siguiente."""
    texto = ""
    for pagina in (p.strip() for p in paginas):
        if not pagina:
            continue
        if texto and not re.search(r"[.:;]\s*$", texto):
            texto += "\n" + pagina
        else:
            texto += ("\n\n" if texto else "") + pagina
    return texto


def texto_minuta(db: Session, tramite: TramiteIA, usuario: str, proveedor: str) -> str:
    """Texto de la minuta: el del PDF si lo tiene; si es escaneada, la IA la transcribe una vez."""
    archivo = archivo_minuta(tramite)
    if archivo is None:
        raise ErrorIA("El trámite no tiene minuta.")
    pdf = leer_pdf(Path(archivo.ruta).read_bytes())
    if pdf.tiene_texto:
        return _limpiar_texto(_unir_paginas(pdf.paginas))
    previas = [p for p in tramite.pasos if p.archivo_id == archivo.id and p.paso == "transcripcion" and p.estado == "ok"]
    if previas:
        return previas[-1].salida["texto"]
    from app.ia.cliente import invocar_estructurado

    contenido = [{"image": {"format": "jpeg", "source": {"bytes": img}}} for img in pdf.imagenes_jpeg()]
    llamada = invocar_estructurado(
        modelo=modelo_para("extraer", proveedor), sistema=SISTEMA_TRANSCRIBIR, contenido=contenido,
        herramienta="transcribir_minuta", descripcion="Devuelve el texto literal de la minuta.",
        esquema=ESQUEMA_TRANSCRIPCION, max_tokens=8000,
    )
    llamada.datos["texto"] = _limpiar_texto(llamada.datos.get("texto") or "")
    _registrar_paso(db, tramite.id, archivo.id, "transcripcion", llamada, usuario)
    return llamada.datos["texto"]


def prellenar_datos(tramite: TramiteIA, iniciales: str | None) -> dict:
    """Primer borrador del formulario del paso 4 con lo que la IA encontró en la minuta."""
    from datetime import date

    from app.ia.consolidador import _documentos
    from app.ia.normalizar import numero

    minuta = next((d["datos"] for d in _documentos(tramite) if d["tipo"] == "minuta"), {})
    valor = lambda clave: ((minuta.get(clave) or {}).get("valor") or "").strip()  # noqa: E731
    cuantia = numero(valor("precio")) if valor("precio") else ""
    return {
        "numeroProtocolo": "",
        "fechaEscritura": date.today().isoformat(),
        "matrizador": iniciales or "",
        "cuantia": cuantia if cuantia.replace(".", "", 1).isdigit() else "",
        "notarioKey": "",
        "notario": None,
        "abogado": {"nombreAbogado": valor("abogado").upper(), "generoAbogado": "", "tipoMatricula": "cj",
                    "provinciaAbogado": "", "numeroMatricula": valor("matricula_abogado")},
        "especiales": {},
    }


def redactar_tramite(tramite_id: int, usuario: str) -> None:
    """Se ejecuta en segundo plano: arma el contexto, pide la redacción y la valida."""
    from datetime import datetime, timezone

    from app.ia import redaccion, revisor
    from app.ia.plantilla import cargar

    db = SessionLocal()
    try:
        tramite = db.get(TramiteIA, tramite_id)
        if tramite is None:
            return
        proveedor = proveedor_activo(db)
        plantilla = cargar(PLANTILLA_POR_TRAMITE[tramite.tipo_tramite])
        minuta = texto_minuta(db, tramite, usuario, proveedor)
        db.commit()
        contexto = redaccion.construir_contexto(tramite, tramite.datos_protocolo, ultima_verificacion(tramite), minuta)
        falta = redaccion.faltantes(contexto, plantilla)
        if falta:
            raise redaccion.ErrorDatos("Faltan datos: " + ", ".join(falta))
        llamada = redaccion.redactar(contexto, plantilla, modelo_para("redactar", proveedor))
        validacion = redaccion.validar(llamada.datos, contexto, plantilla)
        _registrar_paso(db, tramite.id, None, "redaccion", llamada, usuario)
        tramite.borrador = {
            "plantilla": plantilla.nombre,
            "version_plantilla": plantilla.version,
            "huella_plantilla": plantilla.huella,
            "modelo": llamada.modelo,
            "creado_en": datetime.now(timezone.utc).isoformat(),
            "creado_por": usuario,
            "documento": redaccion.armar_documento(llamada.datos, contexto),
            "marcadores": contexto.marcadores,
            "clausulas": [{"id": i, "compareciente": k} for i, k in contexto.clausulas],
            "ajustes": {c.clave: c.ajustes for c in contexto.comparecientes if c.ajustes},
            "notas": llamada.datos.get("notas") or "",
            "validacion": validacion,
            "minuta": minuta,
            "referencia": revisor.referencia(contexto),
            # Si la redacción no pasó la validación hay que volver a redactar: no se revisa.
            "revision_ia": {"estado": "procesando" if validacion["ok"] else "omitida"},
        }
        tramite.estado_redaccion = "lista" if validacion["ok"] else "con_observaciones"
        db.commit()
    except Exception as e:
        es_esperado = isinstance(e, (ErrorIA, ErrorPDF, redaccion.ErrorDatos))
        if not es_esperado:
            logger.exception("Error inesperado redactando el trámite %s", tramite_id)
        db.rollback()
        db.add(TramitePaso(tramite_id=tramite_id, paso="redaccion", estado="error", version_prompt=VERSION_PROMPTS,
                           error=str(e) if es_esperado else "Error inesperado al redactar. Intente de nuevo.",
                           ejecutado_por=usuario))
        tramite = db.get(TramiteIA, tramite_id)
        if tramite is not None:
            tramite.estado_redaccion = "error"
        db.commit()
        return
    finally:
        db.close()
    if validacion["ok"]:
        revisar_borrador(tramite_id, usuario)


def revisar_borrador(tramite_id: int, usuario: str) -> None:
    """Paso 6, en segundo plano: la IA revisa la matriz ya armada y deja sus observaciones."""
    from datetime import datetime, timezone

    from app.ia import revisor

    db = SessionLocal()
    try:
        tramite = db.get(TramiteIA, tramite_id)
        if tramite is None or not tramite.borrador:
            return
        borrador = tramite.borrador
        try:
            texto = revisor.documento_lleno(borrador["documento"], borrador["marcadores"])
            llamada = revisor.revisar(texto, borrador.get("referencia") or [],
                                      modelo_para("revisar", proveedor_activo(db)))
            _registrar_paso(db, tramite.id, None, "revision_ia", llamada, usuario)
            resultado = {
                "estado": "ok",
                "modelo": llamada.modelo,
                "revisado_en": datetime.now(timezone.utc).isoformat(),
                "resumen": (llamada.datos.get("resumen") or "").strip(),
                "observaciones": revisor.ubicar(llamada.datos.get("observaciones") or [], texto,
                                                borrador.get("minuta") or ""),
            }
        except ErrorIA as e:
            db.add(TramitePaso(tramite_id=tramite.id, paso="revision_ia", estado="error",
                               version_prompt=VERSION_PROMPTS, error=str(e), ejecutado_por=usuario))
            resultado = {"estado": "error", "error": str(e)}
        db.refresh(tramite)
        # El borrador pudo cambiar mientras se revisaba (otra redacción): solo se guarda si es el mismo.
        if tramite.borrador and tramite.borrador.get("creado_en") == borrador.get("creado_en"):
            tramite.borrador = {**tramite.borrador, "revision_ia": resultado}
        db.commit()
    except Exception:
        logger.exception("Error inesperado revisando el trámite %s", tramite_id)
        db.rollback()
        tramite = db.get(TramiteIA, tramite_id)
        if tramite is not None and tramite.borrador:
            tramite.borrador = {**tramite.borrador, "revision_ia": {
                "estado": "error", "error": "Error inesperado al revisar. Intente de nuevo."}}
            db.commit()
    finally:
        db.close()
