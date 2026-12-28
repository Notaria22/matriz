"""
Paso 3: compara los comparecientes de la base con lo que dicen los documentos,
y los documentos entre sí. Cada dato es una fila; si los valores no coinciden,
el matrizador decide cuál es el correcto.
"""
import hashlib
import json

from app.ia.normalizar import COMPARADORES, nombre as norm_nombre, identificador, orientacion
from app.models.tramite_ia import TramiteIA

ROLES = {"vendedor": "Vendedor", "comprador": "Comprador"}
NOMBRES_DOC = {
    "certificado_gravamenes": "Certificado de gravámenes",
    "minuta": "Minuta",
    "avaluo": "Avalúo",
    "cedula": "Cédula",
}
ESTADOS_CIVILES = {
    "soltero": "Soltero/a", "casado": "Casado/a", "divorciado": "Divorciado/a",
    "viudo": "Viudo/a", "union_hecho": "Unión de hecho",
}


def _campo(nodo, clave):
    c = (nodo or {}).get(clave) or {}
    return {"valor": (c.get("valor") or "").strip(), "pagina": c.get("pagina") or 0,
            "fragmento": c.get("fragmento") or ""}


def _documentos(tramite: TramiteIA) -> list[dict]:
    """Última extracción correcta de cada archivo, con las citas que no se pudieron verificar."""
    docs = []
    for archivo in tramite.archivos:
        extracciones = [p for p in tramite.pasos
                        if p.archivo_id == archivo.id and p.paso == "extraccion" and p.estado == "ok"]
        if not extracciones:
            continue
        ultima = extracciones[-1]
        verificaciones = [p for p in tramite.pasos
                          if p.archivo_id == archivo.id and p.paso == "verificacion_fuentes" and p.id > ultima.id]
        salida_verif = verificaciones[-1].salida if verificaciones else {}
        docs.append({
            "archivo_id": archivo.id,
            "archivo": archivo.nombre_original,
            "tipo": archivo.tipo_declarado or archivo.tipo_detectado,
            "datos": ultima.salida or {},
            "metodo": (salida_verif or {}).get("metodo", "texto"),
            "no_verificadas": {o["campo"] for o in (salida_verif or {}).get("observaciones", [])},
        })
    return docs


def _fuente(doc: dict, campo: dict, ruta: str) -> dict:
    if doc["metodo"] == "imagen":
        verificada = None
    else:
        verificada = ruta not in doc["no_verificadas"]
    return {
        "archivo_id": doc["archivo_id"],
        "archivo": doc["archivo"],
        "documento": NOMBRES_DOC.get(doc["tipo"], doc["tipo"]),
        "valor": campo["valor"],
        "pagina": campo["pagina"],
        "fragmento": campo["fragmento"],
        "verificada": verificada,
    }


def _huella(base, fuentes) -> str:
    contenido = json.dumps([base] + [[f.get("archivo_id"), f["valor"]] for f in fuentes], ensure_ascii=False)
    return hashlib.sha256(contenido.encode()).hexdigest()


def _decision_vigente(decisiones, clave, huella):
    decision = decisiones.get(clave)
    if decision and decision.get("huella") not in (None, huella):
        return None
    return decision


def _fila(clave, seccion, etiqueta, comparador, base, fuentes, decisiones) -> dict:
    normalizar = COMPARADORES[comparador]
    fuentes = [f for f in fuentes if f["valor"]]
    valores = ([normalizar(base)] if base else []) + [normalizar(f["valor"]) for f in fuentes]
    if not valores:
        estado = "sin_datos"
    elif len(valores) == 1:
        estado = "unico"
    elif len(set(valores)) == 1:
        estado = "coincide"
    else:
        estado = "difiere"
    huella = _huella(base, fuentes)
    opciones = []
    if estado == "difiere":
        if base:
            opciones.append({"id": "base", "texto": f"Base de datos: {base}"})
        opciones += [{"id": f"doc:{f['archivo_id']}", "texto": f"{f['documento']}: {f['valor']}"}
                     for f in fuentes if f.get("archivo_id")]
        opciones.append({"id": "manual", "texto": "Otro valor"})
    return {
        "clave": clave,
        "seccion": seccion,
        "etiqueta": etiqueta,
        "tipo": "comparacion",
        "base": base or None,
        "fuentes": fuentes,
        "estado": estado,
        "requiere_decision": estado == "difiere",
        "opciones": opciones,
        "mensaje": None,
        "huella": huella,
        "decision": _decision_vigente(decisiones, clave, huella) if estado == "difiere" else None,
    }


def _faltante(clave, seccion, etiqueta, esperado, encontrado, mensaje, decisiones, fuente=None) -> dict:
    """Algo que falta o no cuadra y que el matrizador solo puede confirmar con una nota."""
    fuentes = [fuente or {"archivo_id": None, "archivo": "", "documento": "Documentos del trámite",
                          "valor": encontrado, "pagina": 0, "fragmento": "", "verificada": None}]
    huella = _huella(esperado, fuentes)
    return {
        "clave": clave,
        "seccion": seccion,
        "etiqueta": etiqueta,
        "tipo": "faltante",
        "base": esperado,
        "fuentes": fuentes,
        "estado": "difiere",
        "requiere_decision": True,
        "opciones": [{"id": "confirmar", "texto": "Confirmo que es correcto y se puede continuar"}],
        "mensaje": mensaje,
        "huella": huella,
        "decision": _decision_vigente(decisiones, clave, huella),
    }


def _personas_en(doc: dict) -> list[tuple[str, dict, str]]:
    """(rol en el documento, persona, prefijo de ruta para las citas)."""
    datos = doc["datos"]
    if doc["tipo"] == "cedula":
        nombres, apellidos = _campo(datos, "nombres"), _campo(datos, "apellidos")
        persona = {
            "nombre": {**nombres, "valor": f"{nombres['valor']} {apellidos['valor']}".strip()},
            "identificacion": datos.get("numero"),
            "fecha_nacimiento": datos.get("fecha_nacimiento"),
            "nacionalidad": datos.get("nacionalidad"),
            "estado_civil": datos.get("estado_civil"),
            "conyuge": datos.get("conyuge"),
        }
        return [("cedula", persona, "")]
    if doc["tipo"] == "minuta":
        return ([("vendedor", p, f"vendedores[{i}]") for i, p in enumerate(datos.get("vendedores", []))]
                + [("comprador", p, f"compradores[{i}]") for i, p in enumerate(datos.get("compradores", []))])
    if doc["tipo"] == "certificado_gravamenes":
        return [("propietario", p, f"propietarios_actuales[{i}]")
                for i, p in enumerate(datos.get("propietarios_actuales", []))]
    return []


def _coincide_persona(persona: dict, cedula: str, nombre_completo: str) -> bool:
    ident = identificador(_campo(persona, "identificacion")["valor"])
    if ident:
        return ident == identificador(cedula)
    return norm_nombre(_campo(persona, "nombre")["valor"]) == norm_nombre(nombre_completo)


def _filas_comparecientes(tramite, docs, decisiones) -> list[dict]:
    filas = []
    for tc in tramite.comparecientes:
        p = tc.party
        nombre_completo = f"{p.names} {p.last_names}"
        seccion = f"{ROLES.get(tc.rol, tc.rol)}: {nombre_completo.upper()}"
        conyuge = f"{p.partner.names} {p.partner.last_names}" if getattr(p, "partner", None) else ""
        base = {
            "nombre": nombre_completo,
            "identificacion": p.document_number,
            "fecha_nacimiento": p.birth_date.isoformat() if p.birth_date else "",
            "nacionalidad": p.nationality,
            "estado_civil": ESTADOS_CIVILES.get(p.marital_status.value, p.marital_status.value) if p.marital_status else "",
            "conyuge": conyuge,
        }
        campos = [
            ("nombre", "Nombres y apellidos", "nombre"),
            ("identificacion", "Cédula / pasaporte", "id"),
            ("fecha_nacimiento", "Fecha de nacimiento", "fecha"),
            ("nacionalidad", "Nacionalidad", "nacionalidad"),
            ("estado_civil", "Estado civil", "estado_civil"),
            ("conyuge", "Cónyuge", "nombre"),
        ]
        fuentes = {c: [] for c, _, _ in campos}
        rol_en_minuta = None
        hay_minuta = any(d["tipo"] == "minuta" for d in docs)
        hay_certificado = any(d["tipo"] == "certificado_gravamenes" for d in docs)
        es_propietario = None
        tiene_cedula = False

        for doc in docs:
            for rol_doc, persona, prefijo in _personas_en(doc):
                if not _coincide_persona(persona, p.document_number, nombre_completo):
                    continue
                if rol_doc == "cedula":
                    tiene_cedula = True
                if rol_doc in ROLES:
                    rol_en_minuta = rol_doc
                if rol_doc == "propietario":
                    es_propietario = _fuente(doc, _campo(persona, "nombre"), f"{prefijo}.nombre")
                for c, _, _ in campos:
                    if doc["tipo"] == "cedula":
                        ruta = {"nombre": "nombres", "identificacion": "numero"}.get(c, c)
                    else:
                        ruta = f"{prefijo}.{c}"
                    fuentes[c].append(_fuente(doc, _campo(persona, c), ruta))

        for c, etiqueta, comparador in campos:
            filas.append(_fila(f"compareciente:{p.id}:{c}", seccion, etiqueta, comparador,
                               base[c], fuentes[c], decisiones))

        if not tiene_cedula:
            filas.append(_faltante(
                f"compareciente:{p.id}:cedula_entregada", seccion, "Copia de cédula",
                "Se esperaba la copia de su cédula", "No se entregó",
                "No se subió la cédula de esta persona, así que sus datos no se compararon contra ella.",
                decisiones))

        if hay_minuta:
            doc_minuta = next(d for d in docs if d["tipo"] == "minuta")
            valor = ROLES[rol_en_minuta] if rol_en_minuta else "No aparece en la minuta"
            filas.append(_fila(f"compareciente:{p.id}:rol_minuta", seccion, "Rol en la minuta", "texto",
                               ROLES.get(tc.rol, tc.rol),
                               [{**_fuente(doc_minuta, {"valor": valor, "pagina": 0, "fragmento": ""}, ""),
                                 "verificada": None}], decisiones))
        if tc.rol == "vendedor" and hay_certificado:
            doc_cert = next(d for d in docs if d["tipo"] == "certificado_gravamenes")
            fuente = es_propietario or {**_fuente(doc_cert, {"valor": "No", "pagina": 0, "fragmento": ""}, ""),
                                        "verificada": None}
            fuente = {**fuente, "valor": "Sí" if es_propietario else "No"}
            filas.append(_fila(f"compareciente:{p.id}:propietario", seccion,
                               "Es propietario según el certificado", "texto", "Sí", [fuente], decisiones))
    return filas


def _filas_sin_asociar(tramite, docs, decisiones) -> list[dict]:
    """Personas que aparecen en la minuta o el certificado pero no están asociadas al trámite."""
    filas = []
    asociados = [(tc.party.document_number, f"{tc.party.names} {tc.party.last_names}") for tc in tramite.comparecientes]
    vistos = set()
    for doc in docs:
        if doc["tipo"] not in ("minuta", "certificado_gravamenes"):
            continue
        for rol_doc, persona, prefijo in _personas_en(doc):
            if any(_coincide_persona(persona, ced, nom) for ced, nom in asociados):
                continue
            nombre_doc = _campo(persona, "nombre")["valor"]
            ident = _campo(persona, "identificacion")["valor"]
            llave = identificador(ident) or norm_nombre(nombre_doc)
            if not llave or llave in vistos:
                continue
            vistos.add(llave)
            etiqueta = {"vendedor": "Vendedor", "comprador": "Comprador", "propietario": "Propietario"}[rol_doc]
            texto = f"{nombre_doc} ({ident})" if ident else nombre_doc
            fuente = _fuente(doc, {**_campo(persona, "nombre"), "valor": texto}, f"{prefijo}.nombre")
            filas.append(_faltante(
                f"sin_asociar:{llave}", "Personas en los documentos sin compareciente asociado",
                f"{etiqueta} en {NOMBRES_DOC[doc['tipo']].lower()}", "No está asociado al trámite", texto,
                "Todos los comparecientes deben estar registrados en Matriz. Regístrelo y agréguelo en el paso 1, "
                "o confirme si es un error de lectura de la IA.",
                decisiones, fuente))
    return filas


def _filas_inmueble(docs, decisiones) -> list[dict]:
    filas = []
    seccion = "Inmueble"
    campos = [
        ("numero_predio", "Número de predio", "id", ("certificado_gravamenes", "minuta", "avaluo")),
        ("clave_catastral", "Clave catastral", "id", ("certificado_gravamenes", "avaluo")),
        ("superficie", "Superficie", "numero", ("certificado_gravamenes", "minuta")),
    ]
    for c, etiqueta, comparador, tipos in campos:
        fuentes = [_fuente(d, _campo(d["datos"], c), c) for d in docs if d["tipo"] in tipos]
        filas.append(_fila(f"inmueble:{c}", seccion, etiqueta, comparador, None, fuentes, decisiones))

    for c, etiqueta in (("parroquia", "Parroquia"), ("canton", "Cantón"), ("provincia", "Provincia")):
        fuentes = [_fuente(d, _campo(d["datos"].get("ubicacion"), c), f"ubicacion.{c}")
                   for d in docs if d["tipo"] in ("certificado_gravamenes", "minuta")]
        filas.append(_fila(f"inmueble:{c}", seccion, etiqueta, "texto", None, fuentes, decisiones))

    linderos = {}
    for d in docs:
        if d["tipo"] not in ("certificado_gravamenes", "minuta"):
            continue
        for i, lindero in enumerate(d["datos"].get("linderos", [])):
            lado = orientacion(_campo(lindero, "orientacion")["valor"])
            if lado:
                linderos.setdefault(lado, []).append((d, i, lindero))
    for lado, apariciones in linderos.items():
        for c, etiqueta, comparador in (("medida", "medida", "numero"), ("descripcion", "colinda con", "texto")):
            fuentes = [_fuente(d, _campo(l, c), f"linderos[{i}].{c}") for d, i, l in apariciones]
            filas.append(_fila(f"lindero:{lado}:{c}", "Linderos", f"{lado.capitalize()}: {etiqueta}",
                               comparador, None, fuentes, decisiones))
    return filas


def _filas_documentos(tramite, decisiones) -> list[dict]:
    filas = []
    for a in tramite.archivos:
        if a.tipo_declarado and a.tipo_detectado and a.tipo_declarado != a.tipo_detectado:
            declarado = NOMBRES_DOC.get(a.tipo_declarado, a.tipo_declarado)
            detectado = NOMBRES_DOC.get(a.tipo_detectado, "Otro documento")
            fuente = {"archivo_id": a.id, "archivo": a.nombre_original, "documento": "Clasificación de la IA",
                      "valor": detectado, "pagina": 0, "fragmento": "", "verificada": None}
            filas.append(_faltante(
                f"documento:{a.id}:tipo", "Documentos", a.nombre_original,
                f"{declarado} (elegido al subirlo)", detectado,
                "La IA cree que este documento es de otro tipo. Si se eligió mal, corríjalo en el paso 1 "
                "para que se vuelva a analizar.",
                decisiones, fuente))
    return filas


def consolidar(tramite: TramiteIA) -> dict:
    decisiones = {d.clave: {"eleccion": d.eleccion, "valor": d.valor, "nota": d.nota,
                            "decidido_por": d.decidido_por,
                            "decidido_en": d.decidido_en.isoformat() if d.decidido_en else None,
                            "huella": d.huella}
                  for d in tramite.decisiones}
    docs = _documentos(tramite)
    filas = (_filas_documentos(tramite, decisiones)
             + _filas_comparecientes(tramite, docs, decisiones)
             + _filas_sin_asociar(tramite, docs, decisiones)
             + _filas_inmueble(docs, decisiones))
    filas = [f for f in filas if f["estado"] != "sin_datos"]
    pendientes = [f for f in filas if f["requiere_decision"] and not f["decision"]]
    return {
        "filas": filas,
        "resumen": {
            "total": len(filas),
            "coinciden": sum(f["estado"] == "coincide" for f in filas),
            "difieren": sum(f["estado"] == "difiere" for f in filas),
            "pendientes": len(pendientes),
            "documentos_analizados": len(docs),
        },
    }
