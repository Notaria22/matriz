export const TIPOS_DOCUMENTO = {
  certificado_gravamenes: "Certificado de gravámenes",
  minuta: "Minuta",
  avaluo: "Avalúo",
  cedula: "Cédula",
  otro: "Otro documento",
};

export const TIPOS_SUBIBLES = ["minuta", "cedula", "certificado_gravamenes", "avaluo", "otro"];

export const PASOS = [
  "Recepción",
  "Análisis",
  "Verificación",
  "Conocimiento",
  "Redacción",
  "Revisión",
  "Documento",
];

export const CLAUSULAS = {
  accion_personal: "Acción de personal del notario suplente",
  tercera_edad: "Intervención de adultos mayores (65 años o más)",
  interprete: "Intérprete para quien no habla castellano",
  discapacidad_intelectual: "Compareciente con discapacidad intelectual",
  no_vidente_capacidad: "Compareciente no vidente (capacidad)",
  abogado_judicatura: "Matrícula del abogado: Consejo de la Judicatura",
  abogado_colegio: "Matrícula del abogado: Colegio de Abogados",
  analfabeta: "No sabe leer ni escribir: huella y testigo",
  no_vidente_lectura: "No vidente: lectura por persona de confianza",
  lectura_no_vidente: "Cierre: conformidad después de la lectura al no vidente",
  lectura_notario: "Cierre: el notario lee y explica el contenido",
  lectura_comparecientes: "Cierre: los comparecientes leen el contenido",
};

export const ESTADOS_TRAMITE = {
  borrador: { texto: "Borrador", clase: "bg-gray-100 text-gray-700" },
  procesando: { texto: "Analizando…", clase: "bg-blue-100 text-blue-700" },
  analizado: { texto: "Analizado", clase: "bg-indigo-100 text-indigo-700" },
  con_errores: { texto: "Con errores", clase: "bg-red-100 text-red-700" },
  verificado: { texto: "Verificado", clase: "bg-green-100 text-green-700" },
};

export const ESTADOS_ARCHIVO = {
  recibido: { texto: "Pendiente de analizar", clase: "bg-gray-100 text-gray-700" },
  analizado: { texto: "Analizado", clase: "bg-green-100 text-green-700" },
  error: { texto: "Error al analizar", clase: "bg-red-100 text-red-700" },
};

const NOMBRES_CAMPO = {
  numero_certificado: "Número de certificado",
  fecha_emision: "Fecha de emisión",
  descripcion_inmueble: "Descripción del inmueble",
  ubicacion: "Ubicación",
  direccion: "Dirección",
  parroquia: "Parroquia",
  canton: "Cantón",
  provincia: "Provincia",
  numero_predio: "Número de predio",
  clave_catastral: "Clave catastral",
  superficie: "Superficie",
  alicuota: "Alícuota",
  linderos: "Lindero",
  orientacion: "Orientación",
  descripcion: "Colinda con",
  medida: "Medida",
  propietarios_actuales: "Propietario",
  historia_dominio: "Historia de dominio",
  acto: "Acto",
  otorgantes: "Otorgantes",
  adquirientes: "Adquirientes",
  fecha_escritura: "Fecha de la escritura",
  notaria: "Notaría",
  fecha_inscripcion: "Fecha de inscripción",
  numero_inscripcion: "Número de inscripción",
  gravamenes: "Gravamen",
  tipo: "Tipo",
  detalle: "Detalle",
  vigente: "Vigente",
  observaciones: "Observaciones",
  tipo_contrato: "Tipo de contrato",
  vendedores: "Vendedor",
  compradores: "Comprador",
  nombre: "Nombre",
  identificacion: "Identificación",
  nacionalidad: "Nacionalidad",
  estado_civil: "Estado civil",
  conyuge: "Cónyuge",
  representante: "Representante",
  precio: "Precio",
  forma_pago: "Forma de pago",
  clausulas_especiales: "Cláusula especial",
  titulo: "Título",
  contenido: "Contenido",
  abogado: "Abogado",
  matricula_abogado: "Matrícula del abogado",
  propietario: "Propietario",
  anio: "Año",
  area_terreno: "Área de terreno",
  area_construccion: "Área de construcción",
  avaluo_terreno: "Avalúo del terreno",
  avaluo_construccion: "Avalúo de la construcción",
  avaluo_total: "Avalúo total",
  nombres: "Nombres",
  apellidos: "Apellidos",
  numero: "Número",
  fecha_nacimiento: "Fecha de nacimiento",
  lugar_nacimiento: "Lugar de nacimiento",
  fecha_expiracion: "Fecha de expiración",
};

export const nombreCampo = (ruta) =>
  ruta
    .split(".")
    .map((parte) => {
      const m = parte.match(/^(\w+)\[(\d+)\]$/);
      if (m) return `${NOMBRES_CAMPO[m[1]] || m[1]} ${Number(m[2]) + 1}`;
      return NOMBRES_CAMPO[parte] || parte;
    })
    .join(" · ");

const esCampo = (nodo) =>
  nodo && typeof nodo === "object" && "valor" in nodo && "pagina" in nodo && "fragmento" in nodo;

export const camposExtraidos = (nodo, ruta = "") => {
  if (esCampo(nodo)) return [{ ruta, ...nodo }];
  if (Array.isArray(nodo)) return nodo.flatMap((h, i) => camposExtraidos(h, `${ruta}[${i}]`));
  if (nodo && typeof nodo === "object")
    return Object.entries(nodo).flatMap(([k, h]) => camposExtraidos(h, ruta ? `${ruta}.${k}` : k));
  return [];
};

export const estadoCita = (ruta, verificacion) => {
  if (!verificacion) return null;
  if (verificacion.metodo === "imagen") return "visual";
  const obs = (verificacion.observaciones || []).find((o) => o.campo === ruta);
  return obs ? obs.problema : "ok";
};

export const CITAS = {
  ok: { texto: "Cita verificada", clase: "text-green-700" },
  pagina_incorrecta: { texto: "La cita está en otra página", clase: "text-amber-700" },
  fragmento_no_encontrado: { texto: "La cita no aparece en el documento", clase: "text-red-700" },
  sin_fragmento: { texto: "Sin cita", clase: "text-red-700" },
  visual: { texto: "Escaneado: revisar a la vista", clase: "text-gray-600" },
};

export const formatoFecha = (valor) =>
  valor
    ? new Date(valor).toLocaleString("es-EC", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
