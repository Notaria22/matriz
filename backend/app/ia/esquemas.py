TIPOS_DOCUMENTO = {
    "certificado_gravamenes": "Certificado de gravámenes / certificado de historia de dominio del Registro de la Propiedad",
    "minuta": "Minuta del contrato redactada por el abogado",
    "avaluo": "Certificado de avalúo o ficha catastral municipal",
    "cedula": "Cédula de identidad o pasaporte",
    "otro": "Cualquier otro documento",
}

ESQUEMA_CLASIFICACION = {
    "type": "object",
    "properties": {
        "tipo": {"type": "string", "enum": list(TIPOS_DOCUMENTO)},
        "confianza": {"type": "string", "enum": ["alta", "media", "baja"]},
        "motivo": {"type": "string", "description": "Una frase que explique la clasificación."},
    },
    "required": ["tipo", "confianza", "motivo"],
}


def campo(descripcion: str) -> dict:
    return {
        "type": "object",
        "description": descripcion,
        "properties": {
            "valor": {"type": "string", "description": "Tal como aparece en el documento. Vacío si no aparece."},
            "pagina": {"type": "integer", "description": "Página donde aparece. 0 si no aparece."},
            "fragmento": {"type": "string", "description": "Texto literal copiado del documento que respalda el valor. Vacío si no aparece."},
        },
        "required": ["valor", "pagina", "fragmento"],
    }


def lista(descripcion: str, propiedades: dict) -> dict:
    return {
        "type": "array",
        "description": descripcion,
        "items": {"type": "object", "properties": propiedades, "required": list(propiedades)},
    }


PERSONA = {
    "nombre": campo("Nombres y apellidos completos"),
    "identificacion": campo("Número de cédula, pasaporte o RUC"),
    "nacionalidad": campo("Nacionalidad"),
    "estado_civil": campo("Estado civil"),
    "conyuge": campo("Nombre del cónyuge, si se menciona"),
    "representante": campo("Quien comparece en su nombre (apoderado, representante legal, curador), si aplica"),
}

UBICACION = {
    "direccion": campo("Dirección, calle o lote"),
    "parroquia": campo("Parroquia"),
    "canton": campo("Cantón"),
    "provincia": campo("Provincia"),
}

LINDEROS = lista("Linderos y dimensiones del inmueble", {
    "orientacion": campo("Norte, sur, este, oeste, arriba, abajo, etc."),
    "descripcion": campo("Con qué colinda"),
    "medida": campo("Medida del lindero, con su unidad"),
})

ESQUEMAS_EXTRACCION = {
    "certificado_gravamenes": {
        "type": "object",
        "properties": {
            "numero_certificado": campo("Número o código del certificado"),
            "fecha_emision": campo("Fecha de emisión del certificado"),
            "descripcion_inmueble": campo("Descripción del inmueble (tipo de bien, número de lote, departamento, etc.)"),
            "ubicacion": {"type": "object", "properties": UBICACION, "required": list(UBICACION)},
            "numero_predio": campo("Número de predio"),
            "clave_catastral": campo("Clave catastral"),
            "superficie": campo("Superficie o área del inmueble, con su unidad"),
            "alicuota": campo("Alícuota, si es propiedad horizontal"),
            "linderos": LINDEROS,
            "propietarios_actuales": lista("Propietarios actuales según el certificado", PERSONA),
            "historia_dominio": lista("Cada transferencia de dominio, de la más antigua a la más reciente", {
                "acto": campo("Tipo de acto (compraventa, donación, herencia, adjudicación, etc.)"),
                "otorgantes": campo("Quien transfiere"),
                "adquirientes": campo("Quien adquiere"),
                "fecha_escritura": campo("Fecha de la escritura"),
                "notaria": campo("Notaría y cantón donde se otorgó"),
                "fecha_inscripcion": campo("Fecha de inscripción en el Registro de la Propiedad"),
                "numero_inscripcion": campo("Número de repertorio o inscripción"),
            }),
            "gravamenes": lista("Hipotecas, prohibiciones, embargos u otros gravámenes mencionados", {
                "tipo": campo("Tipo de gravamen"),
                "detalle": campo("A favor de quién y demás detalles"),
                "vigente": campo("Si el certificado lo indica vigente o cancelado: 'vigente', 'cancelado' o vacío"),
            }),
            "observaciones": campo("Observaciones o notas del registrador"),
        },
        "required": [
            "numero_certificado", "fecha_emision", "descripcion_inmueble", "ubicacion", "numero_predio",
            "clave_catastral", "superficie", "alicuota", "linderos", "propietarios_actuales",
            "historia_dominio", "gravamenes", "observaciones",
        ],
    },
    "minuta": {
        "type": "object",
        "properties": {
            "tipo_contrato": campo("Tipo de contrato (compraventa, promesa de compraventa, donación, etc.)"),
            "vendedores": lista("Parte que vende o transfiere", PERSONA),
            "compradores": lista("Parte que compra o adquiere", PERSONA),
            "descripcion_inmueble": campo("Descripción del inmueble"),
            "ubicacion": {"type": "object", "properties": UBICACION, "required": list(UBICACION)},
            "numero_predio": campo("Número de predio"),
            "superficie": campo("Superficie del inmueble, con su unidad"),
            "linderos": LINDEROS,
            "precio": campo("Precio o cuantía, tal como está escrito"),
            "forma_pago": campo("Forma de pago del precio"),
            "clausulas_especiales": lista("Cláusulas o condiciones que no son las habituales de una compraventa", {
                "titulo": campo("Título o tema de la cláusula"),
                "contenido": campo("Contenido de la cláusula"),
            }),
            "abogado": campo("Nombre del abogado que patrocina la minuta"),
            "matricula_abogado": campo("Número de matrícula del abogado"),
        },
        "required": [
            "tipo_contrato", "vendedores", "compradores", "descripcion_inmueble", "ubicacion",
            "numero_predio", "superficie", "linderos", "precio", "forma_pago", "clausulas_especiales",
            "abogado", "matricula_abogado",
        ],
    },
    "avaluo": {
        "type": "object",
        "properties": {
            "numero_predio": campo("Número de predio"),
            "clave_catastral": campo("Clave catastral"),
            "propietario": campo("Propietario registrado"),
            "anio": campo("Año fiscal del avalúo"),
            "area_terreno": campo("Área de terreno, con su unidad"),
            "area_construccion": campo("Área de construcción, con su unidad"),
            "avaluo_terreno": campo("Avalúo del terreno"),
            "avaluo_construccion": campo("Avalúo de la construcción"),
            "avaluo_total": campo("Avalúo total"),
        },
        "required": [
            "numero_predio", "clave_catastral", "propietario", "anio", "area_terreno",
            "area_construccion", "avaluo_terreno", "avaluo_construccion", "avaluo_total",
        ],
    },
    "cedula": {
        "type": "object",
        "properties": {
            "nombres": campo("Nombres"),
            "apellidos": campo("Apellidos"),
            "numero": campo("Número de cédula o pasaporte"),
            "fecha_nacimiento": campo("Fecha de nacimiento"),
            "lugar_nacimiento": campo("Lugar de nacimiento"),
            "nacionalidad": campo("Nacionalidad"),
            "estado_civil": campo("Estado civil"),
            "conyuge": campo("Cónyuge, si aparece"),
            "fecha_expiracion": campo("Fecha de expiración"),
        },
        "required": [
            "nombres", "apellidos", "numero", "fecha_nacimiento", "lugar_nacimiento",
            "nacionalidad", "estado_civil", "conyuge", "fecha_expiracion",
        ],
    },
}
