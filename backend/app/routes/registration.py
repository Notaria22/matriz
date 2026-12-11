import copy
import re
import unicodedata
import uuid
import logging
from dataclasses import dataclass
from decimal import Decimal
from typing import Optional
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import ValidationError
from sqlalchemy import and_
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.company import Company
from app.models.party import Party
from app.models.enums import OrigenDeclaracion, TipoSujeto
from app.models.registration_token import RegistrationToken
from app.models.registro import Registro
from app.models.representation import EstadoRepresentacion, Representacion
from app.models.system_user import SystemUser
from app.schemas.company import CompanyCreate
from app.schemas.party import PartyCreate
from app.schemas.registration_token import (
    GenerarTokenRequest,
    PaginaTokens,
    RegistrationTokenResponse,
    TokenGenerado,
    TokenInfo,
    VerificarPrecarga,
)
from app.schemas.party import ESTADOS_CON_PAREJA
from app.services import comparecientes as svc
from app.services import riesgo
from app.utils.access_log import registrar_acceso
from app.utils.anexos import guardar_anexo_pdf

logger = logging.getLogger(__name__)

router = APIRouter(tags=["registro"])

DIAS_VIGENCIA_LINK = 7

MENSAJE_LINK_INVALIDO = "El enlace no es válido o ya fue utilizado"
MENSAJE_LINK_BLOQUEADO = (
    "Este enlace se bloqueó por superar los intentos de verificación. "
    "Pida a la notaría o a su abogado un enlace nuevo."
)
INTENTOS_VERIFICACION = 3


def _es_colaborador(usuario: SystemUser) -> bool:
    return usuario.rol.value == "colaborador"


# ============================================
# ENDPOINTS PRIVADOS (requieren login)
# ============================================

@router.post("/api/registro/generar-token", response_model=TokenGenerado)
def generar_token(
    datos: GenerarTokenRequest,
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    """Genera un link para un documento concreto (cédula/pasaporte o RUC del titular)."""
    token_str = str(uuid.uuid4())
    ahora = datetime.now(timezone.utc)
    expira_en = ahora + timedelta(days=DIAS_VIGENCIA_LINK)
    link = f"{settings.FRONTEND_URL.rstrip('/')}/registro/{_slug(datos.nombre)}-{token_str}"

    token = RegistrationToken(
        token=token_str,
        link=link,
        tipo_esperado=TipoSujeto(datos.tipo),
        documento_esperado=datos.documento,
        documento_tipo_esperado=datos.tipo_documento,
        nombre_compareciente=datos.nombre,
        expira_en=expira_en,
        creado_en=ahora,
        creado_por=current_user.id,
    )
    db.add(token)
    db.commit()

    return TokenGenerado(
        token=token_str,
        link=link,
        expira_en=expira_en,
        creado_por=current_user.username,
        tipo=datos.tipo,
        documento=datos.documento,
        nombre=datos.nombre,
        tipo_documento=datos.tipo_documento,
    )


@router.get("/api/registro/tokens", response_model=PaginaTokens)
def listar_tokens(
    estado: str = Query("pendiente", pattern="^(pendiente|usado|expirado|todos)$"),
    q: Optional[str] = Query(None, max_length=200, description="Cédula, RUC o nombre"),
    pagina: int = Query(1, ge=1),
    por_pagina: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    # Las fechas se guardan en UTC sin zona
    ahora = datetime.now(timezone.utc).replace(tzinfo=None)
    condiciones = {
        "pendiente": and_(RegistrationToken.usado.is_(False), RegistrationToken.expira_en >= ahora),
        "usado": RegistrationToken.usado.is_(True),
        "expirado": and_(RegistrationToken.usado.is_(False), RegistrationToken.expira_en < ahora),
    }

    base = db.query(RegistrationToken)
    if _es_colaborador(current_user):
        base = base.filter(RegistrationToken.creado_por == current_user.id)
    if q and q.strip():
        termino = f"%{q.strip()}%"
        base = base.filter(
            RegistrationToken.documento_esperado.ilike(termino)
            | RegistrationToken.nombre_compareciente.ilike(termino)
        )

    conteos = {e: base.filter(c).count() for e, c in condiciones.items()}
    conteos["todos"] = sum(conteos.values())

    consulta = base if estado == "todos" else base.filter(condiciones[estado])
    total = conteos[estado]
    paginas = max(1, -(-total // por_pagina))
    pagina = min(pagina, paginas)

    filas = (
        consulta.add_columns(SystemUser.username)
        .outerjoin(SystemUser, SystemUser.id == RegistrationToken.creado_por)
        .order_by(RegistrationToken.creado_en.desc(), RegistrationToken.id.desc())
        .offset((pagina - 1) * por_pagina)
        .limit(por_pagina)
        .all()
    )
    niveles = _niveles_de(db, [t for t, _ in filas if t.usado])
    faltan = set() if _es_colaborador(current_user) else _faltan_patrimonio(db, niveles)
    links = riesgo.links_pendientes(db, faltan)
    items = [
        RegistrationTokenResponse(
            id=t.id,
            token=t.token,
            link=t.link,
            usado=t.usado,
            usado_en=t.usado_en,
            tipo_esperado=t.tipo_esperado.value,
            documento_esperado=t.documento_esperado,
            documento_tipo_esperado=t.documento_tipo_esperado,
            nombre_compareciente=t.nombre_compareciente,
            creado_en=t.creado_en,
            expira_en=t.expira_en,
            creado_por=username,
            riesgo_nivel=niveles.get((t.tipo_esperado.value, t.documento_esperado)),
            falta_patrimonio=t.usado and (t.tipo_esperado.value, t.documento_esperado) in faltan,
            link_pendiente=links.get((t.tipo_esperado.value, t.documento_esperado)) if t.usado else None,
        )
        for t, username in filas
    ]
    return PaginaTokens(items=items, total=total, pagina=pagina, paginas=paginas, conteos=conteos)


def _faltan_patrimonio(db: Session, niveles: dict) -> set:
    """Titulares con riesgo de medio alto para arriba a los que les falta la situación patrimonial."""
    faltan = set()
    for (tipo, doc), nivel in niveles.items():
        if not riesgo.es_riesgo_alto(nivel):
            continue
        sujeto = (
            db.query(Company).filter(Company.ruc == doc).first() if tipo == "empresa"
            else db.query(Party).filter(Party.document_number == doc).first()
        )
        if sujeto is not None and riesgo.falta_patrimonio(sujeto):
            faltan.add((tipo, doc))
    return faltan


def _niveles_de(db: Session, tokens: list) -> dict:
    """{(tipo, documento): nivel} de los titulares de estos links (solo los calificados)."""
    docs = {"persona": set(), "empresa": set()}
    for t in tokens:
        docs[t.tipo_esperado.value].add(t.documento_esperado)
    niveles = {}
    if docs["persona"]:
        for doc, nivel in db.query(Party.document_number, Party.riesgo_nivel).filter(
            Party.document_number.in_(docs["persona"]), Party.riesgo_nivel.isnot(None)
        ):
            niveles[("persona", doc)] = nivel.value
    if docs["empresa"]:
        for ruc, nivel in db.query(Company.ruc, Company.riesgo_nivel).filter(
            Company.ruc.in_(docs["empresa"]), Company.riesgo_nivel.isnot(None)
        ):
            niveles[("empresa", ruc)] = nivel.value
    return niveles


@router.get("/api/registro/tokens/{token}/registro")
def registro_de_token(
    token: str,
    request: Request,
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    """Formulario que envió el cliente con este link (el colaborador solo ve los de sus links)."""
    token_obj = db.query(RegistrationToken).filter(RegistrationToken.token == token).first()
    if token_obj is None or (_es_colaborador(current_user) and token_obj.creado_por != current_user.id):
        raise HTTPException(status_code=404, detail="Enlace no encontrado.")
    registro = (
        db.query(Registro)
        .filter(Registro.registration_token_id == token_obj.id)
        .order_by(Registro.fecha.desc())
        .first()
    )
    if registro is None:
        raise HTTPException(status_code=404, detail="Este enlace todavía no tiene un formulario enviado.")
    registrar_acceso(db, current_user.username, "ver", "registros", registro.id, _ip(request))
    db.commit()
    datos = _registro_json(db, registro)
    if _es_colaborador(current_user):
        datos["payload"] = _sin_alertas(datos["payload"])
        datos.pop("motivos_texto", None)
    return datos


def _sin_alertas(valor):
    """El colaborador (abogado del cliente) no ve las alertas de riesgo."""
    if isinstance(valor, dict):
        return {
            k: _sin_alertas(v) for k, v in valor.items()
            if not k.endswith(("requiere_patrimonio", "motivos_patrimonio"))
        }
    if isinstance(valor, list):
        return [_sin_alertas(v) for v in valor]
    return valor


@router.delete("/api/registro/tokens/{token}", status_code=status.HTTP_204_NO_CONTENT)
def eliminar_token(
    token: str,
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    token_obj = db.query(RegistrationToken).filter(RegistrationToken.token == token).first()
    if not token_obj or (_es_colaborador(current_user) and token_obj.creado_por != current_user.id):
        raise HTTPException(status_code=404, detail="Token no encontrado")
    if token_obj.usado:
        raise HTTPException(status_code=400, detail="No se puede eliminar un token ya usado")
    db.delete(token_obj)
    db.commit()


# ============================================
# ENDPOINTS PÚBLICOS (sin login)
# ============================================

def _slug(nombre: str) -> str:
    """'MARÍA JOSÉ PÉREZ' -> 'maria-jose-perez' (para que el link diga de quién es)."""
    sin_tildes = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", sin_tildes.lower()).strip("-")[:60].rstrip("-") or "cliente"


def _token_vigente(token: str, db: Session):
    """Devuelve el token si existe, no se usó y no expiró; si no, None."""
    # El link es <nombre>-<token>; los links anteriores son solo el token
    token = token[-36:]
    token_obj = db.query(RegistrationToken).filter(RegistrationToken.token == token).first()
    if not token_obj or token_obj.usado or token_obj.bloqueado:
        return None
    if token_obj.expira_en.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
        return None
    return token_obj


def _titular_del_token(db: Session, token_obj: RegistrationToken):
    """(party, company) ya registrados con el documento del link."""
    if token_obj.tipo_esperado == TipoSujeto.empresa:
        return None, svc.buscar_company(db, token_obj.documento_esperado)
    return svc.buscar_party(db, token_obj.documento_esperado), None


def _riesgo_alto(db: Session, tipo: str, documento: str) -> bool:
    sujeto = svc.buscar_company(db, documento) if tipo == "empresa" else svc.buscar_party(db, documento)
    return sujeto is not None and riesgo.es_riesgo_alto(sujeto.riesgo_nivel)


@router.get("/api/public/registro/verificar/{token}", response_model=TokenInfo)
def verificar_token(token: str, db: Session = Depends(get_db)):
    bloqueado = db.query(RegistrationToken).filter(
        RegistrationToken.token == token[-36:], RegistrationToken.bloqueado.is_(True)
    ).first()
    if bloqueado is not None:
        return TokenInfo(valido=False, mensaje=MENSAJE_LINK_BLOQUEADO)
    token_obj = _token_vigente(token, db)
    if token_obj is None:
        return TokenInfo(valido=False, mensaje=MENSAJE_LINK_INVALIDO)
    party, company = _titular_del_token(db, token_obj)
    sujeto = company or party
    return TokenInfo(
        valido=True,
        mensaje="Token válido",
        tipo=token_obj.tipo_esperado.value,
        documento=token_obj.documento_esperado,
        tipo_documento=token_obj.documento_tipo_esperado,
        precarga_disponible=sujeto is not None,
        pide_patrimonio=sujeto is not None and riesgo.es_riesgo_alto(sujeto.riesgo_nivel),
    )


@router.post("/api/public/registro/{token}/precarga")
def precarga_publica(token: str, datos: VerificarPrecarga, request: Request, db: Session = Depends(get_db)):
    """
    Datos que el cliente ya tenía, para que solo corrija lo que cambió. Antes se
    confirma la fecha de nacimiento (del titular, o del representante legal),
    por si el link llegó a otra persona. Al tercer intento fallido se bloquea.
    """
    token_obj = _token_vigente(token, db)
    if token_obj is None:
        raise HTTPException(status_code=400, detail=MENSAJE_LINK_INVALIDO)
    party, company = _titular_del_token(db, token_obj)
    persona = company.representante if company is not None else party
    if persona is None:
        raise HTTPException(status_code=404, detail="No hay datos anteriores para este documento.")

    if persona.birth_date != datos.fecha_nacimiento:
        token_obj.intentos_verificacion += 1
        restantes = INTENTOS_VERIFICACION - token_obj.intentos_verificacion
        if restantes <= 0:
            token_obj.bloqueado = True
        registrar_acceso(db, "registro_publico", "precarga_fallida", "registration_tokens", str(token_obj.id), _ip(request))
        db.commit()
        if restantes <= 0:
            raise HTTPException(status_code=403, detail=MENSAJE_LINK_BLOQUEADO)
        quien = "del representante legal" if company is not None else ""
        raise HTTPException(
            status_code=400,
            detail=f"La fecha de nacimiento {quien} no coincide. ".replace("  ", " ")
            + (f"Le queda {restantes} intento." if restantes == 1 else f"Le quedan {restantes} intentos."),
        )

    registrar_acceso(
        db, "registro_publico", "precarga",
        "companies" if company is not None else "parties",
        company.ruc if company is not None else party.document_number, _ip(request),
    )
    db.commit()
    return svc.precarga(party=party, company=company)
# ============================================
# LÓGICA COMPARTIDA: formulario público e interno
# ============================================
# El formulario es exactamente el mismo en los dos casos. Cambia solo la
# confianza:
#   - público: si la persona ya existe, lo que escribió queda como "datos
#     reportados" para que un empleado lo revise.
#   - interno (empleado con sesión): la identidad se guarda directamente.

def _sin_campos_ausentes(datos: dict, raw: dict, campos) -> dict:
    """
    Quita los datos de identidad que el formulario no envió (ej. "edificio",
    que solo se llena para minutas), para no borrar lo que ya estaba guardado.
    """
    for c in campos:
        if c not in raw:
            datos.pop(c, None)
    return datos


# ---- Errores de validación claros, en español y por campo ----

MAX_REPRESENTADOS = 20


def _representados(payload: dict) -> list[dict]:
    """
    Lista de representados: [{"representado": {...}, "conyugue_representado": {...} | None}].
    Los envíos anteriores traían un solo "representado".
    """
    lista = payload.get("representados")
    if isinstance(lista, list):
        return [r for r in lista if isinstance(r, dict) and r.get("representado")]
    if payload.get("representado"):
        return [{
            "representado": payload["representado"],
            "conyugue_representado": payload.get("conyugue_representado"),
        }]
    return []


def _personas_formulario(payload: dict) -> list[tuple[dict, str, str]]:
    """(datos, prefijo de los errores, sección) de cada persona del formulario."""
    personas = [
        (payload.get("titular"), "", "Sus datos"),
        (payload.get("conyugue"), "c_", "Datos del cónyuge"),
    ]
    for i, r in enumerate(_representados(payload)):
        personas.append((r.get("representado"), f"r{i}_", f"Representado {i + 1}"))
        personas.append((r.get("conyugue_representado"), f"cr{i}_", f"Cónyuge del representado {i + 1}"))
    return [(raw, prefijo, seccion) for raw, prefijo, seccion in personas if raw]


def _mensaje_es(err: dict) -> str:
    """Traduce un error de Pydantic a un mensaje claro en español."""
    tipo = err.get("type", "")
    ctx = err.get("ctx") or {}
    valor = err.get("input")
    vacio = valor is None or (isinstance(valor, str) and not valor.strip())
    if tipo == "missing" or (tipo == "string_too_short" and ctx.get("min_length") == 1) or (
        vacio and tipo.endswith("_type")
    ):
        return "Este campo es obligatorio."
    if tipo == "string_too_short":
        return f"Debe tener al menos {ctx.get('min_length')} caracteres."
    if tipo == "string_too_long":
        escribio = f" (escribió {len(valor)})" if isinstance(valor, str) else ""
        return f"Máximo {ctx.get('max_length')} caracteres{escribio}."
    if tipo == "string_pattern_mismatch":
        return "Seleccione una opción válida."
    if tipo.startswith("date") or tipo.startswith("datetime"):
        return "Fecha no válida."
    if tipo.startswith(("decimal", "float", "int")) or tipo in ("greater_than", "less_than"):
        return "Debe ser un número válido."
    if tipo.startswith("bool"):
        return "Seleccione Sí o No."
    if tipo == "value_error":
        msg = str(err.get("msg", "")).replace("Value error, ", "")
        if "email" in msg.lower():
            return "Correo electrónico no válido."
        return msg if msg.endswith(".") else msg + "."
    return "Valor no válido."


def _errores_de(e: ValidationError, prefijo: str, seccion: str) -> list[dict]:
    errores = []
    for err in e.errors():
        loc = [str(x) for x in err.get("loc", []) if not isinstance(x, int)]
        campo = loc[0] if loc else ""
        crudo = str(err.get("msg", "")).replace("Value error, ", "")
        # Errores de todo el modelo con su campo: "campo::mensaje||campo::mensaje"
        if not campo and "::" in crudo:
            for parte in crudo.split("||"):
                c, _, m = parte.partition("::")
                errores.append({"campo": f"{prefijo}{c}", "seccion": seccion, "mensaje": m})
            continue
        mensaje = _mensaje_es(err)
        # Errores de todo el modelo (sin campo): ubicarlos en el campo que corresponde
        if not campo and "forma en la que participa" in mensaje.lower():
            campo = "rol_tramite_otro"
        elif not campo and "actividad económica" in mensaje.lower():
            campo = "rep_actividad_economica_otra" if "representante" in mensaje.lower() else "actividad_economica_otra"
        errores.append({
            "campo": f"{prefijo}{campo}" if campo else "",
            "seccion": seccion,
            "mensaje": mensaje,
        })
    return errores


def _error_400(errores: list[dict]) -> HTTPException:
    n = len(errores)
    return HTTPException(
        status_code=400,
        detail={
            "mensaje": "Revise " + ("el campo marcado en rojo." if n == 1 else f"los {n} campos marcados en rojo."),
            "errores": errores,
        },
    )


_FILAS_PATRIMONIO = {
    "inmuebles": (("tipo", "ciudad", "valor"), "Agregue los inmuebles o marque que no posee."),
    "vehiculos": (("marca", "valor"), "Agregue los vehículos o marque que no posee."),
    "inversiones": (("descripcion",), "Agregue las inversiones, pólizas o fideicomisos o marque que no posee."),
    "acciones": (("entidad", "monto"), "Agregue las inversiones o marque que no posee."),
}


def _errores_patrimonio(pat, prefijo: str, seccion: str, obligatoria: bool) -> list[dict]:
    """Filas empezadas deben estar completas; si es obligatoria, cada parte se declara o se marca 'no posee'."""
    pat = dict(pat or {})
    if isinstance(pat.get("inversiones"), str):
        texto = pat["inversiones"].strip()
        pat["inversiones"] = [{"descripcion": texto}] if texto else []
    errores = []

    def error(campo, mensaje):
        errores.append({"campo": f"{prefijo}patrimonio_{campo}", "seccion": seccion, "mensaje": mensaje})

    for lista, (campos, mensaje) in _FILAS_PATRIMONIO.items():
        if pat.get(f"no_posee_{lista}"):
            continue
        todas = [f for f in (pat.get(lista) or []) if isinstance(f, dict)]
        filas = [f for f in todas if any(str(v or "").strip() for v in f.values())]
        if obligatoria and not filas:
            error(lista, mensaje)
        for i, fila in enumerate(todas):
            if fila not in filas:
                continue
            for c in campos:
                if not str(fila.get(c) or "").strip():
                    error(f"{lista}_{i}_{c}", "Este campo es obligatorio.")
    return errores


def _errores_representados(payload: dict) -> list[dict]:
    calidad = payload.get("calidad_participacion") or "propios_derechos"
    representados = _representados(payload)
    if calidad not in ("representando", "propios_y_representando"):
        return []

    def error(mensaje, campo=""):
        return {"campo": campo, "seccion": "Representados", "mensaje": mensaje}

    es_conyuge = calidad == "propios_y_representando" and payload.get("representado_es_conyugue")
    if not representados and not es_conyuge:
        return [error("Agregue los datos de al menos un representado.")]
    if len(representados) > MAX_REPRESENTADOS:
        return [error(f"Puede registrar hasta {MAX_REPRESENTADOS} representados en un formulario.")]

    errores = []
    vistos = {str((payload.get("titular") or {}).get("document_number") or "").strip().upper()}
    if es_conyuge:
        vistos.add(str((payload.get("conyugue") or {}).get("document_number") or "").strip().upper())
    for i, r in enumerate(representados):
        doc = str(r["representado"].get("document_number") or "").strip().upper()
        if doc and doc in vistos:
            errores.append(error("Este documento ya está en el formulario.", f"r{i}_document_number"))
        vistos.add(doc)
    return errores


def _tramite_de(payload: dict, prefijo: str) -> Optional[dict]:
    """Persona cuyo rol y forma de pago aplican: el cónyuge comparece en el trámite del titular."""
    if prefijo == "c_":
        conyuge = payload.get("conyugue") or {}
        return conyuge if conyuge.get("rol_tramite") else payload.get("titular")
    if prefijo.startswith("cr"):
        i = int(prefijo[2:-1])
        return _representados(payload)[i]["representado"]
    return None


def _aplicar_reglas_patrimonio(db: Session, payload: dict, tipo: str, riesgo_alto: bool) -> None:
    """
    Marca en cada persona si su situación patrimonial era obligatoria y por qué.
    Si no lo era, no se guarda (el formulario ni siquiera la muestra).
    """
    reglas = riesgo.Reglas(db)
    if tipo == "empresa":
        empresa = payload.get("empresa") or {}
        motivos = riesgo.motivos_empresa(empresa, reglas, riesgo_alto)
        for p in ("", "rep_"):
            empresa[f"{p}requiere_patrimonio"] = bool(motivos)
            empresa[f"{p}motivos_patrimonio"] = motivos
            if not motivos:
                empresa[f"{p}patrimonio"] = None
        return
    for raw, prefijo, _ in _personas_formulario(payload):
        tramite = _tramite_de(payload, prefijo) or raw
        motivos = riesgo.motivos_persona(raw, tramite, reglas, riesgo_alto and prefijo == "")
        raw["requiere_patrimonio"] = bool(motivos)
        raw["motivos_patrimonio"] = motivos
        if not motivos:
            raw["patrimonio"] = None


def _validar_envio(payload: dict, tipo: str) -> None:
    """Valida TODO el formulario antes de guardar y devuelve todos los errores juntos."""
    errores = []
    if tipo == "empresa":
        raw = {k: v for k, v in (payload.get("empresa") or {}).items()
               if k not in ("anexo_socios_base64", "anexo_socios_nombre", "anexo_socios_path")}
        try:
            CompanyCreate(**raw)
        except ValidationError as e:
            for err in _errores_de(e, "", "Empresa"):
                if err["campo"].startswith("rep_"):
                    err["seccion"] = "Representante legal"
                errores.append(err)
        obligatoria = bool(raw.get("requiere_patrimonio"))
        errores.extend(_errores_patrimonio(raw.get("patrimonio"), "", "Empresa", obligatoria))
        errores.extend(_errores_patrimonio(raw.get("rep_patrimonio"), "rep_", "Representante legal", obligatoria))
    else:
        errores.extend(_errores_representados(payload))
        for raw, prefijo, seccion in _personas_formulario(payload):
            try:
                PartyCreate(**raw)
            except ValidationError as e:
                errores.extend(_errores_de(e, prefijo, seccion))
            errores.extend(_errores_patrimonio(
                raw.get("patrimonio"), prefijo, seccion, bool(raw.get("requiere_patrimonio"))
            ))
    if errores:
        raise _error_400(errores)


@dataclass
class _Contexto:
    origen: OrigenDeclaracion
    registro_id: str
    token: Optional[RegistrationToken] = None
    usuario: Optional[SystemUser] = None
    ip: Optional[str] = None

    @property
    def interno(self) -> bool:
        return self.origen == OrigenDeclaracion.sistema_interno

    @property
    def token_id(self) -> Optional[int]:
        return self.token.id if self.token is not None else None

    @property
    def usuario_id(self) -> Optional[int]:
        return self.usuario.id if self.usuario is not None else None

    def log(self, db: Session, entidad: str, entidad_id: str, nueva: bool = False):
        if self.interno:
            registrar_acceso(db, self.usuario.username, "crear" if nueva else "actualizar",
                             entidad, entidad_id, self.ip)
        else:
            registrar_acceso(db, "registro_publico", "registro_publico", entidad, entidad_id, self.ip)


def _registrar_persona(db: Session, raw: dict, ctx: _Contexto, extra: dict | None = None):
    """
    Guarda a una persona del formulario y crea su declaración UAFE.

    - Cédula nueva: se crea la persona.
    - Ya existe y es el formulario público: NO se tocan sus datos personales;
      lo que escribió queda como "datos reportados" para revisión.
    - Ya existe y es interno: se actualiza su identidad directamente.

    Devuelve (party, era_nueva).
    """
    datos = _sin_campos_ausentes(PartyCreate(**raw).model_dump(), raw, svc.PARTY_IDENTIDAD)
    if extra:
        datos.update(extra)

    party = svc.buscar_party(db, datos["document_number"])
    nueva = party is None
    reportados = None
    if ctx.interno:
        party = svc.guardar_identidad_party(db, datos)
    elif nueva:
        party = svc.crear_party(db, datos)
    else:
        reportados = svc.reportados_party(party, datos)

    svc.crear_declaracion(
        db,
        party=party,
        datos=datos,
        origen=ctx.origen,
        usuario_id=ctx.usuario_id,
        token_id=ctx.token_id,
        datos_reportados=reportados,
        registro_id=ctx.registro_id,
    )
    ctx.log(db, "parties", party.document_number, nueva)
    return party, nueva


def _enlazar_conyuges(db: Session, ctx: _Contexto, a, a_nueva: bool, b, b_nueva: bool):
    """
    Interno: siempre se enlazan. Público: solo si los dos son registros nuevos;
    si alguno ya existía, el enlace queda en sus datos reportados.
    """
    if a is None or b is None:
        return
    if ctx.interno or (a_nueva and b_nueva):
        svc.vincular_conyuges(db, a, b)


MAX_NIVELES_SOCIOS = 10


def _socios_validos(socios) -> list:
    return [
        s for s in (socios or [])
        if isinstance(s, dict)
        and ((s.get("nombres") or "").strip() or (s.get("numero_documento") or "").strip())
    ]


def _error_socios(socios, doc_obligatorio: bool, nivel: int = 1) -> Optional[str]:
    """
    Cada empresa socia (RUC o extranjera) declara sus propios socios, hasta
    llegar a personas naturales; los porcentajes de cada empresa suman 100 %.
    """
    socios = _socios_validos(socios)
    if not socios:
        return "Ingrese al menos un socio o accionista." if nivel == 1 else (
            "Ingrese los socios o accionistas de cada empresa socia."
        )
    suma = Decimal(0)
    for s in socios:
        empresa = s.get("tipo_documento") in svc.EMPRESAS_SOCIAS
        if not (s.get("nombres") or "").strip():
            return "Escriba el nombre o la razón social de cada socio o accionista."
        if (empresa or doc_obligatorio) and not (s.get("numero_documento") or "").strip():
            return "Indique el documento de cada socio o accionista."
        try:
            porcentaje = Decimal(str(s.get("porcentaje")))
        except Exception:
            porcentaje = Decimal(0)
        if not porcentaje.is_finite() or not (0 < porcentaje <= 100):
            return "Indique el porcentaje de cada socio o accionista."
        suma += porcentaje
        if empresa:
            if nivel >= MAX_NIVELES_SOCIOS:
                return f"Se pueden registrar hasta {MAX_NIVELES_SOCIOS} niveles de empresas socias."
            error = _error_socios(s.get("socios"), True, nivel + 1)
            if error:
                return error
    if abs(suma - 100) > Decimal("0.01"):
        return "Los porcentajes de los socios de cada empresa deben sumar 100 %."
    return None


def _validar_socios(datos: dict, anexo_base64) -> tuple[str, list]:
    """
    Los socios se informan de UNA sola forma, obligatoria:
      - empresa controlada por la Supercias: lista, anexo (nómina en PDF) o
        autorización para consultar la web de la Superintendencia;
      - empresa extranjera o no controlada: siempre la lista, con documento.
    """
    socios = _socios_validos(datos.get("socios"))
    controlada = datos.get("controlada_supercias")
    if controlada is None:
        raise HTTPException(status_code=400, detail="Indique si la empresa está controlada por la Superintendencia de Compañías.")

    modalidad = datos.get("socios_modalidad") if controlada else "lista"
    if modalidad not in ("lista", "anexo", "autorizacion"):
        raise HTTPException(status_code=400, detail="Elija cómo va a informar los socios o accionistas.")

    if modalidad == "lista":
        error = _error_socios(socios, not controlada)
        if error:
            raise HTTPException(status_code=400, detail=error)
    elif modalidad == "anexo" and not anexo_base64:
        raise HTTPException(status_code=400, detail="Adjunte la nómina de socios o accionistas en PDF.")
    elif modalidad == "autorizacion" and not datos.get("autoriza_consulta_supercias"):
        raise HTTPException(status_code=400, detail="Debe autorizar la consulta en la web de la Superintendencia de Compañías.")
    return modalidad, socios


def _registrar_empresa(db: Session, empresa_raw: dict, ctx: _Contexto, documento_esperado: Optional[str]):
    anexo_base64 = empresa_raw.pop("anexo_socios_base64", None)
    anexo_nombre = empresa_raw.pop("anexo_socios_nombre", None)
    empresa_raw.pop("anexo_socios_path", None)  # nunca aceptar una ruta enviada por el cliente

    datos = _sin_campos_ausentes(
        CompanyCreate(**empresa_raw).model_dump(),
        empresa_raw,
        svc.COMPANY_IDENTIDAD + list(svc.REP_IDENTIDAD),
    )

    if documento_esperado and datos["ruc"] != documento_esperado:
        raise HTTPException(status_code=400, detail="Este formulario fue abierto para otro RUC.")

    modalidad, socios = _validar_socios(datos, anexo_base64)
    datos["socios_modalidad"] = modalidad
    datos["autoriza_consulta_supercias"] = modalidad == "autorizacion"
    datos["referencia_supercias"] = None

    rep_datos = svc.datos_rep(datos)
    # El representante legal participa por la empresa: su calidad es fija y el
    # origen de los fondos es el de la empresa.
    rep_datos.update(calidad_participacion="representando", rol_tramite=None, origen_fondos=None)
    company_nueva = svc.buscar_company(db, datos["ruc"]) is None
    rep_nuevo = svc.buscar_party(db, rep_datos["document_number"]) is None
    rep_reportados = company_reportados = None

    if ctx.interno:
        company = svc.guardar_empresa_interna(db, datos)
        rep = company.representante
    else:
        # Representante legal (persona)
        rep = svc.buscar_party(db, rep_datos["document_number"])
        if rep is None:
            rep = svc.crear_party(db, rep_datos)
        else:
            rep_reportados = svc.reportados_party(rep, rep_datos)

        company = svc.buscar_company(db, datos["ruc"])
        if company is None:
            company = Company()
            svc._asignar(company, svc._elegir(datos, svc.COMPANY_IDENTIDAD))
            company.representante = rep
            company.cargo_representante = datos["rep_position"]
            db.add(company)
            db.flush()
        else:
            company_reportados = svc.reportados_company(company, datos)

    decl_empresa = svc.crear_declaracion(
        db,
        company=company,
        datos=datos,
        origen=ctx.origen,
        usuario_id=ctx.usuario_id,
        token_id=ctx.token_id,
        datos_reportados=company_reportados,
        registro_id=ctx.registro_id,
    )
    if modalidad == "lista":
        svc.guardar_socios(decl_empresa, socios)
    elif modalidad == "anexo":
        ruta, nombre = guardar_anexo_pdf(anexo_base64, anexo_nombre, company.ruc)
        decl_empresa.anexo_socios_path = ruta
        decl_empresa.anexo_socios_nombre = nombre

    svc.crear_declaracion(
        db,
        party=rep,
        datos=rep_datos,
        origen=ctx.origen,
        usuario_id=ctx.usuario_id,
        token_id=ctx.token_id,
        declaracion_empresa=decl_empresa,
        datos_reportados=rep_reportados,
        registro_id=ctx.registro_id,
    )
    ctx.log(db, "companies", company.ruc, company_nueva)
    ctx.log(db, "parties", rep.document_number, rep_nuevo)
    return company


def _registrar_personas(db: Session, payload: dict, ctx: _Contexto, documento_esperado: Optional[str]):
    calidad = payload.get("calidad_participacion") or "propios_derechos"
    representado_es_conyugue = bool(payload.get("representado_es_conyugue"))

    titular_raw = dict(payload.get("titular") or {})
    doc_titular = str(titular_raw.get("document_number") or "").strip().upper()
    if documento_esperado and doc_titular != documento_esperado:
        raise HTTPException(status_code=400, detail="Este formulario fue abierto para otro número de documento.")

    extra = {"calidad_participacion": calidad}

    titular, titular_nuevo = _registrar_persona(db, titular_raw, ctx, extra)

    conyuge = conyuge_nuevo = None
    if payload.get("conyugue"):
        conyuge, conyuge_nuevo = _registrar_persona(db, dict(payload["conyugue"]), ctx)
        _enlazar_conyuges(db, ctx, titular, titular_nuevo, conyuge, conyuge_nuevo)
    elif ctx.interno and titular.marital_status is not None and titular.marital_status.value not in ESTADOS_CON_PAREJA:
        svc.vincular_conyuges(db, titular, None)

    representados = []
    for r in _representados(payload):
        representado, representado_nuevo = _registrar_persona(db, dict(r["representado"]), ctx, extra)
        if r.get("conyugue_representado"):
            cr, cr_nuevo = _registrar_persona(db, dict(r["conyugue_representado"]), ctx)
            _enlazar_conyuges(db, ctx, representado, representado_nuevo, cr, cr_nuevo)
        representados.append((representado, False))

    if calidad in ("representando", "propios_y_representando"):
        if calidad == "propios_y_representando" and representado_es_conyugue and conyuge is not None:
            representados.insert(0, (conyuge, True))
        for representado, es_conyugue in representados:
            db.add(Representacion(
                representante_id=titular.id,
                representado_id=representado.id,
                es_conyugue=es_conyugue,
                calidad_participacion=calidad,
                registration_token_id=ctx.token_id,
                estado=EstadoRepresentacion.pendiente,
            ))
    return titular


def _payload_para_guardar(payload: dict) -> dict:
    """Copia del envío sin el PDF de socios (se guarda aparte, en disco)."""
    copia = copy.deepcopy(payload)
    empresa = copia.get("empresa")
    if isinstance(empresa, dict):
        empresa.pop("anexo_socios_base64", None)
        empresa.pop("anexo_socios_path", None)
    return copia


def _validar_aceptacion(payload: dict):
    if not payload.get("acepta_condiciones"):
        raise HTTPException(status_code=400, detail="Debe aceptar las condiciones jurídicas, declaraciones y autorización.")
    if not payload.get("acepta_privacidad"):
        raise HTTPException(status_code=400, detail="Debe aceptar el tratamiento de sus datos personales.")


def _documento_titular(payload: dict, tipo: str) -> str:
    if tipo == "empresa":
        return str((payload.get("empresa") or {}).get("ruc") or "").strip().upper()
    return str((payload.get("titular") or {}).get("document_number") or "").strip().upper()


def _procesar(db: Session, payload: dict, ctx_base: dict, tipo: str, documento_esperado: Optional[str]):
    """Valida la aceptación, guarda el envío completo y registra a todos."""
    documento = _documento_titular(payload, tipo)
    _aplicar_reglas_patrimonio(db, payload, tipo, _riesgo_alto(db, tipo, documento))
    _validar_envio(payload, tipo)
    _validar_aceptacion(payload)
    registro = Registro(
        documento_titular=documento or None,
        tipo=TipoSujeto(tipo),
        origen=ctx_base["origen"],
        registration_token_id=ctx_base["token"].id if ctx_base.get("token") else None,
        registrado_por=ctx_base["usuario"].id if ctx_base.get("usuario") else None,
        payload=_payload_para_guardar(payload),
        acepta_condiciones=True,
        acepta_privacidad=True,
    )
    db.add(registro)
    db.flush()
    ctx = _Contexto(registro_id=registro.id, **ctx_base)

    if tipo == "empresa":
        return _registrar_empresa(db, dict(payload.get("empresa") or {}), ctx, documento_esperado)
    return _registrar_personas(db, payload, ctx, documento_esperado)


def _error_validacion(e: ValidationError) -> HTTPException:
    """Último recurso (la validación previa ya revisa todo el formulario)."""
    return _error_400(_errores_de(e, "", ""))


def _ip(request: Request) -> Optional[str]:
    ip_raw = request.headers.get("X-Forwarded-For", request.client.host if request.client else None)
    return ip_raw.split(",")[0].strip() if ip_raw else None


@router.post("/api/public/registro/{token}", status_code=status.HTTP_201_CREATED)
def registrar_cliente(
    token: str,
    request: Request,
    payload: dict,
    db: Session = Depends(get_db),
):
    token_obj = _token_vigente(token, db)
    if token_obj is None:
        raise HTTPException(status_code=400, detail=MENSAJE_LINK_INVALIDO)

    try:
        tipo = payload.get("tipo", "persona")
        if tipo != token_obj.tipo_esperado.value:
            raise HTTPException(
                status_code=400,
                detail="Este enlace es para registrar "
                + ("una empresa." if token_obj.tipo_esperado == TipoSujeto.empresa else "una persona natural."),
            )

        tipo_doc = token_obj.documento_tipo_esperado
        if tipo == "persona" and tipo_doc and (payload.get("titular") or {}).get("document_type") != tipo_doc:
            raise HTTPException(
                status_code=400,
                detail="Este enlace es para registrar un " + ("pasaporte." if tipo_doc == "pasaporte" else "número de cédula."),
            )
        if tipo == "empresa" and tipo_doc and bool((payload.get("empresa") or {}).get("es_extranjera")) != (tipo_doc == "extranjera"):
            raise HTTPException(
                status_code=400,
                detail="Este enlace es para una empresa " + ("extranjera." if tipo_doc == "extranjera" else "ecuatoriana (con RUC)."),
            )

        _procesar(
            db, payload,
            {"origen": OrigenDeclaracion.formulario_publico, "token": token_obj, "ip": _ip(request)},
            tipo, token_obj.documento_esperado,
        )

        token_obj.usado = True
        token_obj.usado_en = datetime.now(timezone.utc)
        db.commit()
        return {"message": "Datos registrados correctamente"}

    except HTTPException:
        db.rollback()
        raise
    except ValidationError as e:
        db.rollback()
        raise _error_validacion(e)
    except Exception as e:
        db.rollback()
        logger.error(f"Error en registro público: {e}", exc_info=True)
        raise HTTPException(
            status_code=500,
            detail="No se pudieron guardar los datos. Revise la información ingresada o contacte a la notaría.",
        )


# ============================================
# REGISTRO INTERNO (empleado con sesión)
# ============================================

@router.post("/api/registro/interno", status_code=status.HTTP_201_CREATED)
def registrar_interno(
    request: Request,
    payload: dict,
    modo: str = "nuevo",
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    """
    Mismo formulario que el público, llenado desde Comparecientes o desde una
    matriz.
      - modo=nuevo: la cédula/RUC del titular no debe existir.
      - modo=actualizar: debe existir; se actualiza su identidad y se crea una
        declaración UAFE nueva.
    """
    if modo not in ("nuevo", "actualizar"):
        raise HTTPException(status_code=400, detail="Modo inválido.")

    tipo = payload.get("tipo", "persona")
    if tipo not in ("persona", "empresa"):
        raise HTTPException(status_code=400, detail="Tipo inválido.")

    if tipo == "empresa":
        documento = str((payload.get("empresa") or {}).get("ruc") or "").strip()
        existe = svc.buscar_company(db, documento) is not None
    else:
        documento = str((payload.get("titular") or {}).get("document_number") or "").strip().upper()
        existe = svc.buscar_party(db, documento) is not None

    if not documento:
        raise HTTPException(status_code=400, detail="Ingrese el número de documento.")
    if modo == "nuevo" and existe:
        raise HTTPException(
            status_code=409,
            detail=f"El {'RUC' if tipo == 'empresa' else 'documento'} {documento} ya está registrado, use Actualizar.",
        )
    if modo == "actualizar" and not existe:
        raise HTTPException(status_code=404, detail=f"No existe un registro con el documento {documento}.")

    try:
        _procesar(
            db, payload,
            {"origen": OrigenDeclaracion.sistema_interno, "usuario": current_user, "ip": _ip(request)},
            tipo, documento,
        )
        db.commit()
        return {"message": "Datos registrados correctamente", "tipo": tipo, "documento": documento}

    except HTTPException:
        db.rollback()
        raise
    except ValidationError as e:
        db.rollback()
        raise _error_validacion(e)
    except Exception as e:
        db.rollback()
        logger.error(f"Error en registro interno: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="No se pudieron guardar los datos.")


# ============================================
# REGISTRO VIGENTE (para la ficha y la impresión)
# ============================================

def _registro_vigente(db: Session, documento: str, tipo: str) -> Optional[Registro]:
    """Último envío del formulario en el que aparece este documento."""
    from app.models.declaracion_uafe import DeclaracionUAFE  # import local: evita ciclo

    q = db.query(DeclaracionUAFE).filter(DeclaracionUAFE.registro_id.isnot(None))
    if tipo == "empresa":
        company = svc.buscar_company(db, documento)
        if company is None:
            return None
        q = q.filter(DeclaracionUAFE.company_id == company.id)
    else:
        party = svc.buscar_party(db, documento)
        if party is None:
            return None
        # Primero sus declaraciones propias; las de representante legal son de la empresa
        q = q.filter(DeclaracionUAFE.party_id == party.id).order_by(
            DeclaracionUAFE.declaracion_empresa_id.is_(None).desc()
        )
    decl = q.order_by(DeclaracionUAFE.fecha.desc(), DeclaracionUAFE.id.desc()).first()
    return db.get(Registro, decl.registro_id) if decl else None


@router.get("/api/registro/vigente/{tipo}/{documento}")
def obtener_registro_vigente(
    tipo: str,
    documento: str,
    request: Request,
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    if tipo not in ("persona", "empresa"):
        raise HTTPException(status_code=400, detail="Tipo inválido.")
    documento = documento.strip().upper()
    registro = _registro_vigente(db, documento, tipo)
    if registro is None:
        raise HTTPException(status_code=404, detail="Este compareciente no tiene un formulario registrado.")

    registrar_acceso(db, current_user.username, "ver", "registros", registro.id, _ip(request))
    db.commit()
    return _registro_json(db, registro)


def _registro_json(db: Session, registro: Registro) -> dict:
    usuario = db.get(SystemUser, registro.registrado_por) if registro.registrado_por else None
    return {
        "id": registro.id,
        "tipo": registro.tipo.value,
        "origen": registro.origen.value,
        # Se guarda en UTC sin zona: se marca para que el navegador la muestre en hora local
        "fecha": registro.fecha.replace(tzinfo=timezone.utc).isoformat() if registro.fecha else None,
        "registrado_por": usuario.nombre if usuario else None,
        "acepta_condiciones": registro.acepta_condiciones,
        "acepta_privacidad": registro.acepta_privacidad,
        "payload": registro.payload,
        "motivos_texto": riesgo.MOTIVOS_TEXTO,
    }


@router.get("/api/registro/precarga/{tipo}/{documento}")
def precarga_interna(
    tipo: str,
    documento: str,
    db: Session = Depends(get_db),
    current_user: SystemUser = Depends(get_current_user),
):
    """Datos para abrir "Editar" ya llenos (identidad, actividad y PEP)."""
    documento = documento.strip().upper()
    if tipo == "empresa":
        company = svc.buscar_company(db, documento)
        if company is None:
            raise HTTPException(status_code=404, detail=f"No existe una empresa con el RUC {documento}.")
        datos, sujeto = svc.precarga(company=company), company
    elif tipo == "persona":
        party = svc.buscar_party(db, documento)
        if party is None:
            raise HTTPException(status_code=404, detail=f"No existe un compareciente con el documento {documento}.")
        datos, sujeto = svc.precarga(party=party), party
    else:
        raise HTTPException(status_code=400, detail="Tipo inválido.")
    datos["patrimonio_obligatorio"] = riesgo.es_riesgo_alto(sujeto.riesgo_nivel)
    return datos