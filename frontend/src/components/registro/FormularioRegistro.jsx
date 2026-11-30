import { useState, useEffect, useRef } from "react";
import { ACTIVIDADES_ECONOMICAS } from "../../utils/actividadesEconomicas";
import PAISES from "../../utils/paises";
import {
  FORMAS_PAGO,
  NACIONALIDADES_FRECUENTES,
  PARENTESCOS,
  ROLES_GRATUITOS,
  ROLES_ONEROSOS,
  formaPagoDe,
  motivosEmpresa,
  motivosPersona,
  normalizarNacionalidad,
  useReglasRiesgo,
} from "../../utils/reglasRiesgo";
import {
  CONDICIONES_JURIDICAS,
  MODALIDADES_SOCIOS,
  ORIGENES_FONDOS,
  RAZONES_EXCLUSION_CONYUGUE,
  RELACIONES_PEP,
  TEXTO_ACEPTA_CONDICIONES,
  TEXTO_ACEPTA_PRIVACIDAD,
  TEXTO_ENCABEZADO,
  TIPOS_INMUEBLE_PATRIMONIO,
} from "./textosRegistro";

const PROVINCIAS_ECUADOR = [
  "Azuay",
  "Bolívar",
  "Cañar",
  "Carchi",
  "Chimborazo",
  "Cotopaxi",
  "El Oro",
  "Esmeraldas",
  "Galápagos",
  "Guayas",
  "Imbabura",
  "Loja",
  "Los Ríos",
  "Manabí",
  "Morona Santiago",
  "Napo",
  "Orellana",
  "Pastaza",
  "Pichincha",
  "Santa Elena",
  "Santo Domingo de los Tsáchilas",
  "Sucumbíos",
  "Tungurahua",
  "Zamora Chinchipe",
];

const inmuebleInicial = () => ({
  tipo: "",
  especificar: "",
  ciudad: "",
  valor: "",
});
const vehiculoInicial = () => ({ marca: "", modelo: "", placa: "", valor: "" });
const accionInicial = () => ({ entidad: "", monto: "" });
const inversionInicial = () => ({ descripcion: "" });

// Antes las inversiones eran un solo texto; ahora son filas
const inversionesComoLista = (v) =>
  Array.isArray(v) ? v : v ? [{ descripcion: String(v) }] : [];

// Cada inmueble, vehículo y participación en empresas es una fila con sus datos.
const patrimonioInicial = () => ({
  inmuebles: [],
  no_posee_inmuebles: false,
  vehiculos: [],
  no_posee_vehiculos: false,
  inversiones: [],
  no_posee_inversiones: false,
  acciones: [],
  no_posee_acciones: false,
});

// Total informativo: inmuebles + vehículos + acciones o participaciones
const totalPatrimonio = (pat) => {
  const suma = (lista, campo, excluido) =>
    excluido
      ? 0
      : (lista || []).reduce((t, f) => t + (parseFloat(f[campo]) || 0), 0);
  return (
    suma(pat.inmuebles, "valor", pat.no_posee_inmuebles) +
    suma(pat.vehiculos, "valor", pat.no_posee_vehiculos) +
    suma(pat.acciones, "monto", pat.no_posee_acciones)
  );
};

const formatoUSD = (n) =>
  n.toLocaleString("es-EC", { style: "currency", currency: "USD" });

// Casados y en unión de hecho tienen cónyuge o conviviente
const tienePareja = (estado) => estado === "casado" || estado === "union_hecho";
const parejaDe = (estado) =>
  estado === "union_hecho" ? "conviviente" : "cónyuge";

const personaDonacionInicial = () => ({
  nombres: "",
  documento: "",
  parentesco: "",
});

const socioInicial = () => ({
  nombres: "",
  tipo_documento: "cedula",
  numero_documento: "",
  porcentaje: "",
});

// Arma el texto legible del origen de fondos que se guarda en la base y se
// muestra en el sistema interno / endpoint UAFE.
const construirOrigenFondosTexto = (datos, prefijo = "") => {
  const lista = datos[`${prefijo}origen_fondos_lista`] || [];
  const detalle = datos[`${prefijo}origen_fondos_detalle`] || {};
  return ORIGENES_FONDOS.filter((o) => lista.includes(o.value))
    .map((o) => {
      if (!o.detalles) return o.label;
      if (o.value === "otro")
        return `Otro: ${detalle[`${o.value}_descripcion`] || ""}`;
      const partes = o.detalles
        .map((d) => {
          const v = (detalle[`${o.value}_${d.key}`] || "").trim();
          if (!v) return null;
          if (d.key === "tiempo") return `vendida hace ${v}`;
          if (d.key === "precio") return `precio de venta $${v}`;
          return v;
        })
        .filter(Boolean);
      return partes.length ? `${o.label} (${partes.join(", ")})` : o.label;
    })
    .join("; ");
};

// Limpia el patrimonio: si marcó "no posee", vacía los campos relacionados.
const limpiarPatrimonio = (pat) => {
  if (!pat) return null;
  const p = { ...patrimonioInicial(), ...pat };
  const limpiar = (fila) =>
    Object.fromEntries(
      Object.entries(fila).map(([k, v]) => [k, String(v ?? "").trim()]),
    );
  const conDatos = (fila) => Object.values(fila).some((v) => v !== "");
  p.inmuebles = p.no_posee_inmuebles
    ? []
    : p.inmuebles
        .map(limpiar)
        .map((i) => (i.tipo === "otro" ? i : { ...i, especificar: "" }))
        .filter(conDatos);
  p.acciones = p.no_posee_acciones
    ? []
    : (p.acciones || []).map(limpiar).filter(conDatos);
  p.vehiculos = p.no_posee_vehiculos
    ? []
    : p.vehiculos
        .map(limpiar)
        .map((v) => ({ ...v, placa: v.placa.toUpperCase() }))
        .filter(conDatos);
  p.inversiones = p.no_posee_inversiones
    ? []
    : inversionesComoLista(p.inversiones).map(limpiar).filter(conDatos);
  const vacio =
    !p.inmuebles.length &&
    !p.vehiculos.length &&
    !p.acciones.length &&
    !p.inversiones.length &&
    !p.no_posee_inmuebles &&
    !p.no_posee_vehiculos &&
    !p.no_posee_inversiones &&
    !p.no_posee_acciones;
  return vacio ? null : p;
};

const personaInicial = () => ({
  document_type: "cedula",
  document_number: "",
  names: "",
  last_names: "",
  gender: "",
  marital_status: "",
  partner_document_number: "",
  nationality: "ecuatoriana",
  birth_date: "",
  email: "",
  phone: "",
  reside_extranjero: false,
  pais_residencia: "",
  ciudad_residencia: "",
  direccion_extranjero: "",
  province: "",
  canton: "",
  parroquia: "",
  sector: "",
  main_street: "",
  secondary_street: "",
  number_street: "",
  referencia: "",
  occupation: "",
  profession: "",
  actividad_economica: "",
  actividad_economica_otra: "",
  empresa_trabajo: "",
  ingreso_mensual: "",
  rol_tramite: "",
  rol_tramite_otro: "",
  origen_fondos: "",
  valor_bien: "",
  forma_pago_lista: [],
  forma_pago_montos: {},
  tercero_pago: { nombre: "", tipo_documento: "", numero_documento: "" },
  donacion: [],
  conyugue_comparece: true,
  razon_exclusion_conyugue: "",
  es_pep: "",
  es_pep_indirecto: "",
  pep_relacion_tipo: "",
  pep_nombre: "",
  pep_institucion: "",
  pep_fecha_inicio: "",
  pep_cargo: "",
  pep_anios_trabajo: "",
  pep_grado_relacion: "",
  pep_ya_no_ejerce: false,
  pep_fecha_fin: "",
  patrimonio: patrimonioInicial(),
  origen_fondos_lista: [],
  origen_fondos_detalle: {},
});

const empresaInicial = () => ({
  ruc: "",
  es_extranjera: false,
  pais_domicilio: "",
  ciudad_domicilio: "",
  direccion_extranjero: "",
  razon_social: "",
  patrimonio: patrimonioInicial(),
  email: "",
  phone: "",
  province: "",
  canton: "",
  parroquia: "",
  sector: "",
  main_street: "",
  secondary_street: "",
  number_street: "",
  referencia: "",
  ingreso_mensual: "",
  egreso_mensual: "",
  actividad_empresa: "",
  rol_tramite: "",
  rol_tramite_otro: "",
  valor_bien: "",
  forma_pago_lista: [],
  forma_pago_montos: {},
  tercero_pago: { nombre: "", tipo_documento: "", numero_documento: "" },
  donacion: [],
  origen_fondos_lista: [],
  origen_fondos_detalle: {},
  controlada_supercias: "",
  socios_modalidad: "",
  autoriza_consulta_supercias: false,
  socios: [socioInicial()],
  referencia_supercias: "",
  anexo_socios_base64: "",
  anexo_socios_nombre: "",
  rep_document_type: "cedula",
  rep_document_number: "",
  rep_names: "",
  rep_last_names: "",
  rep_gender: "",
  rep_nationality: "ecuatoriana",
  rep_birth_date: "",
  rep_email: "",
  rep_phone: "",
  rep_reside_extranjero: false,
  rep_pais_residencia: "",
  rep_ciudad_residencia: "",
  rep_direccion_extranjero: "",
  rep_province: "",
  rep_canton: "",
  rep_parroquia: "",
  rep_sector: "",
  rep_main_street: "",
  rep_secondary_street: "",
  rep_number_street: "",
  rep_referencia: "",
  rep_occupation: "",
  rep_profession: "",
  rep_position: "",
  rep_actividad_economica: "",
  rep_actividad_economica_otra: "",
  rep_empresa_trabajo: "",
  rep_ingreso_mensual: "",
  rep_rol_tramite: "",
  rep_origen_fondos: "",
  rep_es_pep: "",
  rep_es_pep_indirecto: "",
  rep_pep_relacion_tipo: "",
  rep_pep_nombre: "",
  rep_pep_institucion: "",
  rep_pep_fecha_inicio: "",
  rep_pep_cargo: "",
  rep_pep_anios_trabajo: "",
  rep_pep_grado_relacion: "",
  rep_pep_ya_no_ejerce: false,
  rep_pep_fecha_fin: "",
  rep_patrimonio: patrimonioInicial(),
  rep_origen_fondos_lista: [],
  rep_origen_fondos_detalle: {},
});

// ============================================
// HELPERS
// ============================================
// ─── Límites, etiquetas y formato (iguales a los de la base de datos) ─────────
// La clave es el nombre del campo sin prefijo (c_, r_, cr_, rep_) ni índice.
const LIMITES = {
  document_number: 13,
  names: 100,
  last_names: 100,
  nationality: 50,
  email: 100,
  phone: 20,
  pais_residencia: 80,
  ciudad_residencia: 100,
  pais_domicilio: 80,
  ciudad_domicilio: 100,
  direccion_extranjero: 300,
  canton: 50,
  parroquia: 50,
  sector: 100,
  main_street: 150,
  secondary_street: 150,
  number_street: 20,
  referencia: 200,
  occupation: 100,
  profession: 100,
  actividad_economica_otra: 200,
  empresa_trabajo: 200,
  ingreso_mensual: 15,
  egreso_mensual: 15,
  pep_nombre: 200,
  pep_institucion: 200,
  pep_cargo: 200,
  pep_grado_relacion: 200,
  pep_relacion_tipo: 100,
  ruc: 30,
  razon_social: 200,
  actividad_empresa: 200,
  position: 100,
  nombres: 200,
  numero_documento: 20,
  ciudad: 100,
  especificar: 100,
  marca: 50,
  modelo: 50,
  placa: 10,
  inversiones: 500,
  entidad: 200,
  valor: 15,
  monto: 15,
  valor_bien: 15,
};

const campoBase = (campo = "") =>
  String(campo)
    .replace(/^(cr\d*_|c_|r\d*_|rep_)/, "")
    .replace(/^pat_/, "")
    .replace(/^.*_\d+_/, "");

const largoMax = (campo) => LIMITES[campoBase(campo)];

// Campos que se marcan con * (obligatorios cuando se muestran)
const REQUERIDOS = new Set([
  "document_number",
  "names",
  "last_names",
  "gender",
  "marital_status",
  "birth_date",
  "email",
  "phone",
  "province",
  "canton",
  "main_street",
  "secondary_street",
  "pais_residencia",
  "ciudad_residencia",
  "direccion_extranjero",
  "pais_domicilio",
  "ciudad_domicilio",
  "occupation",
  "actividad_economica",
  "actividad_economica_otra",
  "ingreso_mensual",
  "egreso_mensual",
  "rol_tramite_otro",
  "razon_exclusion_conyugue",
  "pep_nombre",
  "pep_relacion_tipo",
  "pep_grado_relacion",
  "pep_institucion",
  "pep_cargo",
  "pep_fecha_inicio",
  "pep_fecha_fin",
  "ruc",
  "razon_social",
  "actividad_empresa",
  "position",
  "nombres",
  "tipo",
  "especificar",
  "ciudad",
  "valor",
  "marca",
  "descripcion",
  "entidad",
  "monto",
  "valor_bien",
  "forma_pago",
  "donacion",
  "parentesco",
  "sociedad_conyugal",
]);
const requerido = (campo) => REQUERIDOS.has(campoBase(campo)) || undefined;

const ETIQUETAS = {
  document_type: "Tipo de documento",
  document_number: "Número de documento",
  names: "Nombres",
  last_names: "Apellidos",
  gender: "Género",
  marital_status: "Estado civil",
  nationality: "Nacionalidad",
  birth_date: "Fecha de nacimiento",
  email: "Correo electrónico",
  phone: "Teléfono",
  reside_extranjero: "Lugar de domicilio",
  pais_residencia: "País de domicilio",
  ciudad_residencia: "Ciudad",
  direccion_extranjero: "Dirección en el extranjero",
  pais_domicilio: "País de domicilio",
  ciudad_domicilio: "Ciudad",
  province: "Provincia",
  canton: "Cantón",
  parroquia: "Parroquia",
  sector: "Sector / Urbanización",
  main_street: "Calle principal",
  secondary_street: "Calle secundaria",
  number_street: "Número",
  referencia: "Referencia",
  occupation: "Ocupación",
  profession: "Profesión",
  actividad_economica: "Actividad económica",
  actividad_economica_otra: "Especifique la actividad",
  empresa_trabajo: "Empresa o institución de trabajo",
  ingreso_mensual: "Ingreso mensual",
  egreso_mensual: "Egreso mensual",
  rol_tramite: "Calidad en el trámite",
  rol_tramite_otro: "Forma en la que participa",
  origen_fondos: "Origen de los fondos",
  valor_bien: "Valor del bien",
  forma_pago: "Forma de pago",
  forma_pago_efectivo: "Monto en efectivo",
  forma_pago_transferencia: "Monto por transferencia",
  forma_pago_cheque: "Monto en cheque",
  forma_pago_credito: "Monto del crédito",
  forma_pago_tercero: "Monto que paga el tercero",
  tercero_nombre: "Nombre de quien paga",
  tercero_tipo_documento: "Tipo de documento de quien paga",
  tercero_numero_documento: "Documento de quien paga",
  donacion: "Personas de la donación",
  sociedad_conyugal: "Sociedad conyugal",
  es_pep: "¿Es PEP?",
  es_pep_indirecto: "¿Es pariente o colaborador de un PEP?",
  pep_nombre: "Nombre del PEP",
  pep_institucion: "Institución",
  pep_cargo: "Cargo",
  pep_fecha_inicio: "Fecha de inicio del cargo",
  pep_fecha_fin: "Fecha de fin del cargo",
  pep_grado_relacion: "Grado de relación",
  pep_relacion_tipo: "Relación con el PEP",
  razon_exclusion_conyugue:
    "Razón de no comparecencia del cónyuge o conviviente",
  ruc: "RUC / identificación fiscal",
  razon_social: "Razón social",
  actividad_empresa: "Actividad económica principal",
  position: "Cargo",
  controlada_supercias: "Control de la Superintendencia",
  socios_modalidad: "Forma de informar los socios",
  socios: "Socios o accionistas",
  patrimonio: "Situación patrimonial",
};

const SECCIONES = {
  c_: "Cónyuge o conviviente",
  rep_: "Representante legal",
};

// c_, rep_, r0_ (Representado 1), cr0_ (Cónyuge del representado 1)
const PREFIJO_PERSONA = /^(cr\d+_|c_|r\d+_|rep_)/;
const seccionDe = (prefijo) => {
  const n = (prefijo.match(/\d+/) || [])[0];
  if (n === undefined) return SECCIONES[prefijo];
  return prefijo.startsWith("cr")
    ? `Cónyuge o conviviente del representado ${Number(n) + 1}`
    : `Representado ${Number(n) + 1}`;
};

// "Representante legal · Número" — para el resumen de errores
const PARTES_PATRIMONIO = {
  inmuebles: ["Inmuebles", "Inmueble"],
  vehiculos: ["Vehículos", "Vehículo"],
  acciones: ["Acciones y participaciones", "Participación"],
  inversiones: ["Inversiones, pólizas y fideicomisos", "Inversión"],
};
const CAMPOS_PATRIMONIO = {
  tipo: "Tipo",
  especificar: "Tipo de inmueble",
  ciudad: "Ciudad",
  valor: "Valor",
  marca: "Marca",
  modelo: "Modelo",
  placa: "Placa",
  entidad: "Entidad",
  monto: "Monto",
  descripcion: "Descripción",
};

// "Situación patrimonial · Vehículo 1 · Placa"
const etiquetaPatrimonio = (resto) => {
  const fila = resto.match(
    /^(inmuebles|vehiculos|acciones|inversiones)_(\d+)_(\w+)$/,
  );
  if (fila) {
    const [, parte, i, campo] = fila;
    return `Situación patrimonial · ${PARTES_PATRIMONIO[parte][1]} ${Number(i) + 1} · ${CAMPOS_PATRIMONIO[campo] || campo}`;
  }
  return `Situación patrimonial · ${PARTES_PATRIMONIO[resto]?.[0] || resto}`;
};

const nombreCampo = (campo, esEmpresa) => {
  const prefijo = (String(campo).match(PREFIJO_PERSONA) || [""])[0];
  const base = campoBase(campo);
  const sinPrefijo = String(campo).replace(prefijo, "");
  const etiqueta = sinPrefijo.startsWith("patrimonio_")
    ? etiquetaPatrimonio(sinPrefijo.replace("patrimonio_", ""))
    : ETIQUETAS[base] ||
      ETIQUETAS[String(campo).replace(prefijo, "").split("_")[0]] ||
      base.replace(/_/g, " ");
  const seccion = prefijo
    ? seccionDe(prefijo)
    : esEmpresa
      ? "Empresa"
      : "Sus datos";
  return `${seccion} · ${etiqueta}`;
};

// Número de casa: solo la numeración (E13-51, OE4-23, 333A, S/N)
const PATRON_NUMERO_CASA =
  /^(S\/N|SIN N[UÚ]MERO|(?=.*\d)[A-Z0-9]+(?:[- ][A-Z0-9]+)*)$/;

// Revisa formato y largo de los campos con valor (lo obligatorio va aparte)
const validarFormato = (datos, prefijo = "") => {
  const e = {};
  Object.entries(datos).forEach(([clave, valor]) => {
    if (!clave.startsWith(prefijo) || typeof valor !== "string") return;
    const max = largoMax(clave);
    if (max && valor.length > max)
      e[clave] = `Máximo ${max} caracteres (escribió ${valor.length}).`;
  });
  const p = prefijo;
  const numero = (datos[`${p}number_street`] || "").trim().toUpperCase();
  if (numero && !PATRON_NUMERO_CASA.test(numero))
    e[`${p}number_street`] =
      'Escriba solo la numeración, por ejemplo E13-51 o S/N. Las indicaciones como "atrás de..." van en Referencia.';
  const telefono = (datos[`${p}phone`] || "").replace(/[\s\-().]/g, "");
  const extranjero =
    datos[`${p}reside_extranjero`] === true ||
    (p === "" && datos.es_extranjera === true);
  if (telefono && extranjero && !/^\+?\d{6,15}$/.test(telefono))
    e[`${p}phone`] =
      "Escriba el teléfono con el código del país, por ejemplo +1 305 555 1234.";
  else if (
    telefono &&
    !extranjero &&
    !/^\d{9,10}$/.test(telefono) &&
    !/^\+?593\d{8,9}$/.test(telefono)
  )
    e[`${p}phone`] = "El teléfono debe tener 9 o 10 dígitos, solo números.";
  const correo = (datos[`${p}email`] || "").trim();
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo))
    e[`${p}email`] = "Correo electrónico no válido.";
  [`${p}names`, `${p}last_names`, `${p}nationality`, `${p}occupation`].forEach(
    (k) => {
      const v = (datos[k] || "").trim();
      if (v && v.length < 2) e[k] = "Debe tener al menos 2 caracteres.";
    },
  );
  return e;
};

const inputClass = (errors, field) =>
  `w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm ${
    errors[field] ? "border-red-400 bg-red-50" : "border-gray-300"
  }`;

// País, ciudad y dirección libre para quien vive fuera del Ecuador
const CAMPOS_EXTRANJERO = {
  pais_residencia: "pais_residencia",
  ciudad_residencia: "ciudad_residencia",
  direccion_extranjero: "direccion_extranjero",
};
// La empresa usa sus propios nombres de campo para el domicilio
const CAMPOS_EXTRANJERO_EMPRESA = {
  pais_residencia: "pais_domicilio",
  ciudad_residencia: "ciudad_domicilio",
  direccion_extranjero: "direccion_extranjero",
};

const DireccionExtranjero = ({
  datos,
  onChange,
  errors,
  prefijo = "",
  campos = CAMPOS_EXTRANJERO,
}) => {
  const campo = (c) => `${prefijo}${campos[c]}`;
  const error = (c) =>
    errors[campo(c)] && (
      <p className="text-red-500 text-xs mt-1">{errors[campo(c)]}</p>
    );
  return (
    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          País
        </label>
        <select
          value={datos[campo("pais_residencia")] || ""}
          onChange={(e) => onChange(campo("pais_residencia"), e.target.value)}
          className={inputClass(errors, campo("pais_residencia"))}
          data-campo={campo("pais_residencia")}
          data-requerido={requerido(campo("pais_residencia"))}
        >
          <option value="">Seleccione</option>
          <optgroup label="Más frecuentes">
            {PAISES_FRECUENTES.map((p) => (
              <option key={`f-${p}`} value={p}>
                {p}
              </option>
            ))}
          </optgroup>
          <optgroup label="Todos los países">
            {PAISES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </optgroup>
        </select>
        {error("pais_residencia")}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Ciudad
        </label>
        <input
          type="text"
          value={datos[campo("ciudad_residencia")] || ""}
          onChange={(e) => onChange(campo("ciudad_residencia"), e.target.value)}
          className={inputClass(errors, campo("ciudad_residencia"))}
          data-campo={campo("ciudad_residencia")}
          data-requerido={requerido(campo("ciudad_residencia"))}
          maxLength={largoMax(campo("ciudad_residencia"))}
          placeholder="Ej: Madrid"
        />
        {error("ciudad_residencia")}
      </div>
      <div className="col-span-2">
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Dirección
        </label>
        <textarea
          value={datos[campo("direccion_extranjero")] || ""}
          onChange={(e) =>
            onChange(campo("direccion_extranjero"), e.target.value)
          }
          className={inputClass(errors, campo("direccion_extranjero"))}
          data-campo={campo("direccion_extranjero")}
          data-requerido={requerido(campo("direccion_extranjero"))}
          maxLength={largoMax(campo("direccion_extranjero"))}
          rows={2}
          placeholder="Escriba su dirección como la usa en ese país. Ej: Calle Mayor 10, 3.º B, 28013"
        />
        {error("direccion_extranjero")}
      </div>
    </div>
  );
};

const PAISES_FRECUENTES = [
  "Estados Unidos",
  "España",
  "Italia",
  "Colombia",
  "Perú",
  "Venezuela",
  "Chile",
  "Argentina",
  "México",
  "Canadá",
];

const SeccionDireccion = ({
  datos,
  onChange,
  errors,
  prefijo = "",
  titulo = "Dirección",
  numeroObligatorio = false,
  permiteExtranjero = false, // personas: pueden vivir fuera del Ecuador
}) => {
  const extranjero =
    permiteExtranjero && datos[`${prefijo}reside_extranjero`] === true;
  return (
    <>
      <h3 className="font-medium text-gray-700 pt-2 border-t">{titulo}</h3>
      {permiteExtranjero && (
        <div>
          <label className="requerido block text-sm font-medium text-gray-700 mb-1">
            ¿Dónde tiene su domicilio?
          </label>
          <div className="flex gap-3">
            {[
              [false, "En Ecuador"],
              [true, "En el extranjero"],
            ].map(([valor, texto]) => (
              <button
                key={texto}
                type="button"
                onClick={() => onChange(`${prefijo}reside_extranjero`, valor)}
                data-campo={valor ? undefined : `${prefijo}reside_extranjero`}
                className={`px-4 py-2 rounded-lg text-sm font-medium ${
                  (datos[`${prefijo}reside_extranjero`] === true) === valor
                    ? "bg-blue-600 text-white"
                    : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                }`}
              >
                {texto}
              </button>
            ))}
          </div>
        </div>
      )}
      {extranjero ? (
        <DireccionExtranjero
          datos={datos}
          onChange={onChange}
          errors={errors}
          prefijo={prefijo}
        />
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Provincia
            </label>
            <select
              value={datos[`${prefijo}province`]}
              onChange={(e) => onChange(`${prefijo}province`, e.target.value)}
              className={inputClass(errors, `${prefijo}province`)}
              data-campo={`${prefijo}province`}
              data-requerido={requerido(`${prefijo}province`)}
            >
              <option value="">Seleccione</option>
              {PROVINCIAS_ECUADOR.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            {errors[`${prefijo}province`] && (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}province`]}
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Cantón
            </label>
            <input
              type="text"
              value={datos[`${prefijo}canton`]}
              onChange={(e) => onChange(`${prefijo}canton`, e.target.value)}
              className={inputClass(errors, `${prefijo}canton`)}
              data-campo={`${prefijo}canton`}
              data-requerido={requerido(`${prefijo}canton`)}
              maxLength={largoMax(`${prefijo}canton`)}
              placeholder="Ej: Quito"
            />
            {errors[`${prefijo}canton`] && (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}canton`]}
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Parroquia
            </label>
            <input
              type="text"
              value={datos[`${prefijo}parroquia`]}
              onChange={(e) => onChange(`${prefijo}parroquia`, e.target.value)}
              className={inputClass(errors, `${prefijo}parroquia`)}
              data-campo={`${prefijo}parroquia`}
              data-requerido={requerido(`${prefijo}parroquia`)}
              maxLength={largoMax(`${prefijo}parroquia`)}
              placeholder="Ej: Nayón"
            />
            {errors[`${prefijo}parroquia`] && (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}parroquia`]}
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Sector / Urbanización (opcional)
            </label>
            <input
              type="text"
              value={datos[`${prefijo}sector`]}
              onChange={(e) => onChange(`${prefijo}sector`, e.target.value)}
              className={inputClass(errors, `${prefijo}sector`)}
              data-campo={`${prefijo}sector`}
              data-requerido={requerido(`${prefijo}sector`)}
              maxLength={largoMax(`${prefijo}sector`)}
              placeholder="Ej: Valle Colores"
            />
            {errors[`${prefijo}sector`] && (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}sector`]}
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Calle Principal
            </label>
            <input
              type="text"
              value={datos[`${prefijo}main_street`]}
              onChange={(e) =>
                onChange(`${prefijo}main_street`, e.target.value)
              }
              className={inputClass(errors, `${prefijo}main_street`)}
              data-campo={`${prefijo}main_street`}
              data-requerido={requerido(`${prefijo}main_street`)}
              maxLength={largoMax(`${prefijo}main_street`)}
              placeholder="Ej: Av. Los Eucaliptos"
            />
            {errors[`${prefijo}main_street`] && (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}main_street`]}
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Calle Secundaria
            </label>
            <input
              type="text"
              value={datos[`${prefijo}secondary_street`]}
              onChange={(e) =>
                onChange(`${prefijo}secondary_street`, e.target.value)
              }
              className={inputClass(errors, `${prefijo}secondary_street`)}
              data-campo={`${prefijo}secondary_street`}
              data-requerido={requerido(`${prefijo}secondary_street`)}
              maxLength={largoMax(`${prefijo}secondary_street`)}
              placeholder="Ej: Calle Eugenio Espejo"
            />
            {errors[`${prefijo}secondary_street`] && (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}secondary_street`]}
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Número
            </label>
            <input
              type="text"
              value={datos[`${prefijo}number_street`]}
              onChange={(e) =>
                onChange(`${prefijo}number_street`, e.target.value)
              }
              className={inputClass(errors, `${prefijo}number_street`)}
              data-campo={`${prefijo}number_street`}
              data-requerido={numeroObligatorio || undefined}
              maxLength={largoMax(`${prefijo}number_street`)}
              placeholder="Ej: E13-51 o S/N"
            />
            {errors[`${prefijo}number_street`] ? (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}number_street`]}
              </p>
            ) : (
              <p className="text-gray-400 text-xs mt-1">
                Solo la numeración de la casa o edificio.
              </p>
            )}
          </div>
          <div className="col-span-2">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Referencia (opcional)
            </label>
            <input
              type="text"
              value={datos[`${prefijo}referencia`] || ""}
              onChange={(e) => onChange(`${prefijo}referencia`, e.target.value)}
              className={inputClass(errors, `${prefijo}referencia`)}
              data-campo={`${prefijo}referencia`}
              data-requerido={requerido(`${prefijo}referencia`)}
              maxLength={largoMax(`${prefijo}referencia`)}
              placeholder="Ej: atrás de SOLCA, edificio Torres del Norte, departamento 3B"
            />
            {errors[`${prefijo}referencia`] && (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}referencia`]}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
};

// Checkbox cónyuge no comparece
const SeccionConyugue = ({ datos, onChange, errors, prefijo = "" }) => {
  if (!tienePareja(datos[`${prefijo}marital_status`])) return null;
  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden">
      <div className="bg-gray-50 px-4 py-3 border-b border-gray-200">
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={!datos[`${prefijo}conyugue_comparece`]}
            onChange={(e) =>
              onChange(`${prefijo}conyugue_comparece`, !e.target.checked)
            }
            className="w-4 h-4 text-gray-600 rounded"
          />
          <span className="text-sm font-medium text-gray-700">
            El {parejaDe(datos[`${prefijo}marital_status`])} no comparece en
            este trámite.
          </span>
        </label>
      </div>
      {!datos[`${prefijo}conyugue_comparece`] && (
        <div className="p-4 bg-white">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Razón de no comparecencia
          </label>
          <select
            value={datos[`${prefijo}razon_exclusion_conyugue`] || ""}
            onChange={(e) =>
              onChange(`${prefijo}razon_exclusion_conyugue`, e.target.value)
            }
            className={inputClass(errors, `${prefijo}razon_exclusion_conyugue`)}
            data-campo={`${prefijo}razon_exclusion_conyugue`}
            data-requerido={requerido(`${prefijo}razon_exclusion_conyugue`)}
          >
            <option value="">Seleccione una razón</option>
            {RAZONES_EXCLUSION_CONYUGUE.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          {errors[`${prefijo}razon_exclusion_conyugue`] && (
            <p className="text-red-500 text-xs mt-1">
              {errors[`${prefijo}razon_exclusion_conyugue`]}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const FormularioPEP = ({
  datos,
  onChange,
  errors,
  prefijo = "",
  mostrarGrado = false,
  mostrarNombre = true,
}) => (
  <div className="grid grid-cols-2 gap-4">
    {mostrarNombre && (
      <div className="col-span-2">
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Nombre del PEP
        </label>
        <input
          type="text"
          value={datos[`${prefijo}pep_nombre`]}
          onChange={(e) =>
            onChange(`${prefijo}pep_nombre`, e.target.value.toUpperCase())
          }
          className={inputClass(errors, `${prefijo}pep_nombre`)}
          data-campo={`${prefijo}pep_nombre`}
          data-requerido={requerido(`${prefijo}pep_nombre`)}
          maxLength={largoMax(`${prefijo}pep_nombre`)}
          placeholder="Nombre completo"
        />
        {errors[`${prefijo}pep_nombre`] && (
          <p className="text-red-500 text-xs mt-1">
            {errors[`${prefijo}pep_nombre`]}
          </p>
        )}
      </div>
    )}
    <div className="col-span-2">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        ¿En qué institución?
      </label>
      <input
        type="text"
        value={datos[`${prefijo}pep_institucion`]}
        onChange={(e) => onChange(`${prefijo}pep_institucion`, e.target.value)}
        className={inputClass(errors, `${prefijo}pep_institucion`)}
        data-campo={`${prefijo}pep_institucion`}
        data-requerido={requerido(`${prefijo}pep_institucion`)}
        maxLength={largoMax(`${prefijo}pep_institucion`)}
        placeholder="Ej: Ministerio de Finanzas"
      />
      {errors[`${prefijo}pep_institucion`] && (
        <p className="text-red-500 text-xs mt-1">
          {errors[`${prefijo}pep_institucion`]}
        </p>
      )}
    </div>
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        ¿Desde qué fecha desempeña el cargo?
      </label>
      <input
        type="date"
        value={datos[`${prefijo}pep_fecha_inicio`]}
        onChange={(e) => onChange(`${prefijo}pep_fecha_inicio`, e.target.value)}
        className={inputClass(errors, `${prefijo}pep_fecha_inicio`)}
        data-campo={`${prefijo}pep_fecha_inicio`}
        data-requerido={requerido(`${prefijo}pep_fecha_inicio`)}
        maxLength={largoMax(`${prefijo}pep_fecha_inicio`)}
      />
      {errors[`${prefijo}pep_fecha_inicio`] && (
        <p className="text-red-500 text-xs mt-1">
          {errors[`${prefijo}pep_fecha_inicio`]}
        </p>
      )}
    </div>
    <div className="flex items-end pb-2">
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={!!datos[`${prefijo}pep_ya_no_ejerce`]}
          onChange={(e) => {
            onChange(`${prefijo}pep_ya_no_ejerce`, e.target.checked);
            if (!e.target.checked) onChange(`${prefijo}pep_fecha_fin`, "");
          }}
          className="w-4 h-4 rounded text-blue-600"
        />
        <span className="text-sm text-gray-700">Ya no ejerce el cargo</span>
      </label>
    </div>
    {datos[`${prefijo}pep_ya_no_ejerce`] && (
      <div className="col-span-2">
        <label className="block text-sm font-medium text-gray-700 mb-1">
          ¿Cuándo terminó sus funciones?
        </label>
        <input
          type="date"
          value={datos[`${prefijo}pep_fecha_fin`] || ""}
          onChange={(e) => onChange(`${prefijo}pep_fecha_fin`, e.target.value)}
          className={inputClass(errors, `${prefijo}pep_fecha_fin`)}
          data-campo={`${prefijo}pep_fecha_fin`}
          data-requerido={requerido(`${prefijo}pep_fecha_fin`)}
          maxLength={largoMax(`${prefijo}pep_fecha_fin`)}
        />
        {errors[`${prefijo}pep_fecha_fin`] && (
          <p className="text-red-500 text-xs mt-1">
            {errors[`${prefijo}pep_fecha_fin`]}
          </p>
        )}
      </div>
    )}
    <div className="col-span-2">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        ¿Qué cargo desempeña o desempeñó?
      </label>
      <input
        type="text"
        value={datos[`${prefijo}pep_cargo`]}
        onChange={(e) => onChange(`${prefijo}pep_cargo`, e.target.value)}
        className={inputClass(errors, `${prefijo}pep_cargo`)}
        data-campo={`${prefijo}pep_cargo`}
        data-requerido={requerido(`${prefijo}pep_cargo`)}
        maxLength={largoMax(`${prefijo}pep_cargo`)}
        placeholder="Ej: Director General"
      />
      {errors[`${prefijo}pep_cargo`] && (
        <p className="text-red-500 text-xs mt-1">
          {errors[`${prefijo}pep_cargo`]}
        </p>
      )}
    </div>
    {mostrarGrado && (
      <>
        <div className="col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Relación con el PEP
          </label>
          <select
            value={datos[`${prefijo}pep_relacion_tipo`] || ""}
            onChange={(e) =>
              onChange(`${prefijo}pep_relacion_tipo`, e.target.value)
            }
            className={inputClass(errors, `${prefijo}pep_relacion_tipo`)}
            data-campo={`${prefijo}pep_relacion_tipo`}
            data-requerido={requerido(`${prefijo}pep_relacion_tipo`)}
          >
            <option value="">Seleccione</option>
            {RELACIONES_PEP.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          {errors[`${prefijo}pep_relacion_tipo`] && (
            <p className="text-red-500 text-xs mt-1">
              {errors[`${prefijo}pep_relacion_tipo`]}
            </p>
          )}
        </div>
        <div className="col-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Grado de Consanguinidad, Afinidad o Relación de Colaboración que
            tiene con el PEP
          </label>
          <input
            type="text"
            value={datos[`${prefijo}pep_grado_relacion`]}
            onChange={(e) =>
              onChange(`${prefijo}pep_grado_relacion`, e.target.value)
            }
            className={inputClass(errors, `${prefijo}pep_grado_relacion`)}
            data-campo={`${prefijo}pep_grado_relacion`}
            data-requerido={requerido(`${prefijo}pep_grado_relacion`)}
            maxLength={largoMax(`${prefijo}pep_grado_relacion`)}
            placeholder="Ej: Primer grado de consanguinidad"
          />
          {errors[`${prefijo}pep_grado_relacion`] && (
            <p className="text-red-500 text-xs mt-1">
              {errors[`${prefijo}pep_grado_relacion`]}
            </p>
          )}
        </div>
      </>
    )}
  </div>
);

// ============================================
// ORIGEN DE FONDOS (checklist con detalles condicionales)
// ============================================
const SeccionOrigenFondos = ({
  datos,
  onChange,
  errors,
  prefijo = "",
  label,
}) => {
  const lista = datos[`${prefijo}origen_fondos_lista`] || [];
  const detalle = datos[`${prefijo}origen_fondos_detalle`] || {};

  const toggle = (valor) => {
    const nuevo = lista.includes(valor)
      ? lista.filter((v) => v !== valor)
      : [...lista, valor];
    onChange(`${prefijo}origen_fondos_lista`, nuevo);
  };

  const setDetalle = (clave, valor) => {
    onChange(`${prefijo}origen_fondos_detalle`, { ...detalle, [clave]: valor });
  };

  return (
    <div>
      <label className="requerido block text-sm font-medium text-gray-700 mb-2">
        {label}
      </label>
      <div
        className={`space-y-2 p-3 border rounded-lg ${errors[`${prefijo}origen_fondos`] ? "border-red-400 bg-red-50" : "border-gray-300"}`}
      >
        {ORIGENES_FONDOS.map((opcion) => {
          const checked = lista.includes(opcion.value);
          return (
            <div key={opcion.value}>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(opcion.value)}
                  className="w-4 h-4 rounded text-blue-600"
                />
                <span className="text-sm text-gray-700">{opcion.label}</span>
              </label>
              {checked && opcion.detalles && (
                <div className="ml-6 mt-2 mb-1 grid grid-cols-1 gap-2">
                  {opcion.detalles.map((d) => {
                    const clave = `${opcion.value}_${d.key}`;
                    const errKey = `${prefijo}origen_fondos_${clave}`;
                    return (
                      <div key={clave}>
                        <label className="block text-xs text-gray-600 mb-1">
                          {d.label}
                        </label>
                        <input
                          type={d.key === "precio" ? "number" : "text"}
                          min={d.key === "precio" ? "0" : undefined}
                          value={detalle[clave] || ""}
                          onChange={(e) => setDetalle(clave, e.target.value)}
                          className={inputClass(errors, errKey)}
                          data-campo={errKey}
                          data-requerido={requerido(errKey)}
                          maxLength={largoMax(errKey)}
                          placeholder={d.placeholder}
                        />
                        {errors[errKey] && (
                          <p className="text-red-500 text-xs mt-1">
                            {errors[errKey]}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {errors[`${prefijo}origen_fondos`] && (
        <p className="text-red-500 text-xs mt-1">
          {errors[`${prefijo}origen_fondos`]}
        </p>
      )}
    </div>
  );
};

// ============================================
// SITUACIÓN PATRIMONIAL
// ============================================
// Personas: opcional. Empresa y representante legal: obligatoria.
const SeccionPatrimonio = ({
  datos,
  onChange,
  errors,
  prefijo = "",
  esEmpresa = false,
  de = "DECLARANTE",
}) => {
  const pat = {
    ...patrimonioInicial(),
    ...(datos[`${prefijo}patrimonio`] || {}),
  };
  pat.inversiones = inversionesComoLista(pat.inversiones);
  const guardar = (cambios) =>
    onChange(`${prefijo}patrimonio`, { ...pat, ...cambios });
  const key = (campo) => `${prefijo}patrimonio_${campo}`;
  const errorMsg = (campo) =>
    errors[key(campo)] ? (
      <p className="text-red-500 text-xs mt-1">{errors[key(campo)]}</p>
    ) : null;

  // Edición de filas (inmuebles / vehículos)
  const setFila = (lista, i, campo, valor) =>
    guardar({
      [lista]: pat[lista].map((f, j) =>
        j === i ? { ...f, [campo]: valor } : f,
      ),
    });
  const agregarFila = (lista, nueva) =>
    guardar({ [lista]: [...pat[lista], nueva] });
  const quitarFila = (lista, i) =>
    guardar({ [lista]: pat[lista].filter((_, j) => j !== i) });
  const toggleNoPosee = (campoNoPosee, lista, nueva, marcado) =>
    guardar({
      [campoNoPosee]: marcado,
      [lista]: marcado ? [] : pat[lista],
    });

  const botonQuitar = (lista, i) => (
    <button
      type="button"
      onClick={() => quitarFila(lista, i)}
      className="text-xs text-red-600 hover:underline"
    >
      Quitar
    </button>
  );

  return (
    <div className="space-y-4 p-4 bg-gray-50 border border-gray-200 rounded-lg">
      <div>
        <p className="text-sm font-semibold text-gray-800">
          Situación patrimonial {esEmpresa ? "de la" : "del"}{" "}
          <strong className="font-extrabold">{de}</strong>
        </p>
        <p className="text-xs text-gray-600">
          Estimado usuario, por cumplimiento de la normativa UAFE, proporcione
          la siguiente información sobre{" "}
          {esEmpresa
            ? "la situación patrimonial de la empresa"
            : "su situación patrimonial"}
          .
        </p>
      </div>

      {/* Inmuebles */}
      <div className="space-y-2">
        <label
          data-campo={key("inmuebles")}
          data-requerido={requerido(key("inmuebles"))}
          className="requerido block text-sm font-medium text-gray-700"
        >
          Identifique las propiedades inmuebles de las que{" "}
          {esEmpresa ? "la empresa es propietaria" : "es propietario"}.
        </label>
        {!pat.no_posee_inmuebles && (
          <div className="space-y-3">
            {pat.inmuebles.map((inm, i) => (
              <div
                key={i}
                className="p-3 bg-white border border-gray-200 rounded-lg space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-500">
                    Inmueble {i + 1}
                  </span>
                  {botonQuitar("inmuebles", i)}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">
                      Tipo
                    </label>
                    <select
                      value={inm.tipo}
                      onChange={(e) =>
                        setFila("inmuebles", i, "tipo", e.target.value)
                      }
                      className={inputClass(errors, key(`inmuebles_${i}_tipo`))}
                      data-campo={key(`inmuebles_${i}_tipo`)}
                      data-requerido={requerido(key(`inmuebles_${i}_tipo`))}
                    >
                      <option value="">Seleccione</option>
                      {TIPOS_INMUEBLE_PATRIMONIO.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                    {errorMsg(`inmuebles_${i}_tipo`)}
                    {inm.tipo === "otro" && (
                      <>
                        <input
                          type="text"
                          value={inm.especificar || ""}
                          onChange={(e) =>
                            setFila(
                              "inmuebles",
                              i,
                              "especificar",
                              e.target.value,
                            )
                          }
                          className={`mt-2 ${inputClass(
                            errors,
                            key(`inmuebles_${i}_especificar`),
                          )}`}
                          placeholder="Especifique: Ej. bodega, local comercial"
                        />
                        {errorMsg(`inmuebles_${i}_especificar`)}
                      </>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">
                      Ciudad
                    </label>
                    <input
                      type="text"
                      value={inm.ciudad}
                      onChange={(e) =>
                        setFila("inmuebles", i, "ciudad", e.target.value)
                      }
                      className={inputClass(
                        errors,
                        key(`inmuebles_${i}_ciudad`),
                      )}
                      data-campo={key(`inmuebles_${i}_ciudad`)}
                      data-requerido={requerido(key(`inmuebles_${i}_ciudad`))}
                      maxLength={largoMax(key(`inmuebles_${i}_ciudad`))}
                      placeholder="Ej: Quito"
                    />
                    {errorMsg(`inmuebles_${i}_ciudad`)}
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">
                      Valoración aproximada (USD)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={inm.valor}
                      onChange={(e) =>
                        setFila("inmuebles", i, "valor", e.target.value)
                      }
                      className={inputClass(
                        errors,
                        key(`inmuebles_${i}_valor`),
                      )}
                      data-campo={key(`inmuebles_${i}_valor`)}
                      data-requerido={requerido(key(`inmuebles_${i}_valor`))}
                      maxLength={largoMax(key(`inmuebles_${i}_valor`))}
                      placeholder="Ej: 150000"
                    />
                    {errorMsg(`inmuebles_${i}_valor`)}
                  </div>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => agregarFila("inmuebles", inmuebleInicial())}
              className="text-sm font-medium text-blue-600 hover:underline"
            >
              {pat.inmuebles.length
                ? "+ Agregar otro inmueble"
                : "+ Agregar inmueble"}
            </button>
          </div>
        )}
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={pat.no_posee_inmuebles}
            onChange={(e) =>
              toggleNoPosee(
                "no_posee_inmuebles",
                "inmuebles",
                inmuebleInicial,
                e.target.checked,
              )
            }
            className="w-4 h-4 rounded text-gray-600"
          />
          <span className="text-sm text-gray-600">
            No posee bienes inmuebles.
          </span>
        </label>
        {errorMsg("inmuebles")}
      </div>

      {/* Vehículos */}
      <div className="space-y-2">
        <label
          data-campo={key("vehiculos")}
          data-requerido={requerido(key("vehiculos"))}
          className="requerido block text-sm font-medium text-gray-700"
        >
          Identifique los vehículos de los que{" "}
          {esEmpresa ? "la empresa es propietaria" : "es propietario"}.
        </label>
        {!pat.no_posee_vehiculos && (
          <div className="space-y-3">
            {pat.vehiculos.map((veh, i) => (
              <div
                key={i}
                className="p-3 bg-white border border-gray-200 rounded-lg space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-500">
                    Vehículo {i + 1}
                  </span>
                  {botonQuitar("vehiculos", i)}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">
                      Marca
                    </label>
                    <input
                      type="text"
                      value={veh.marca}
                      onChange={(e) =>
                        setFila("vehiculos", i, "marca", e.target.value)
                      }
                      className={inputClass(
                        errors,
                        key(`vehiculos_${i}_marca`),
                      )}
                      data-campo={key(`vehiculos_${i}_marca`)}
                      data-requerido={requerido(key(`vehiculos_${i}_marca`))}
                      maxLength={largoMax(key(`vehiculos_${i}_marca`))}
                      placeholder="Ej: Toyota"
                    />
                    {errorMsg(`vehiculos_${i}_marca`)}
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">
                      Valoración aproximada (USD)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={veh.valor}
                      onChange={(e) =>
                        setFila("vehiculos", i, "valor", e.target.value)
                      }
                      className={inputClass(
                        errors,
                        key(`vehiculos_${i}_valor`),
                      )}
                      data-campo={key(`vehiculos_${i}_valor`)}
                      data-requerido={requerido(key(`vehiculos_${i}_valor`))}
                      maxLength={largoMax(key(`vehiculos_${i}_valor`))}
                      placeholder="Ej: 30000"
                    />
                    {errorMsg(`vehiculos_${i}_valor`)}
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">
                      Modelo (opcional)
                    </label>
                    <input
                      type="text"
                      value={veh.modelo}
                      onChange={(e) =>
                        setFila("vehiculos", i, "modelo", e.target.value)
                      }
                      className={inputClass(
                        errors,
                        key(`vehiculos_${i}_modelo`),
                      )}
                      data-campo={key(`vehiculos_${i}_modelo`)}
                      data-requerido={requerido(key(`vehiculos_${i}_modelo`))}
                      maxLength={largoMax(key(`vehiculos_${i}_modelo`))}
                      placeholder="Ej: Hilux"
                    />
                    {errorMsg(`vehiculos_${i}_modelo`)}
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">
                      Placa (opcional)
                    </label>
                    <input
                      type="text"
                      value={veh.placa}
                      onChange={(e) =>
                        setFila(
                          "vehiculos",
                          i,
                          "placa",
                          e.target.value.toUpperCase(),
                        )
                      }
                      className={inputClass(
                        errors,
                        key(`vehiculos_${i}_placa`),
                      )}
                      data-campo={key(`vehiculos_${i}_placa`)}
                      data-requerido={requerido(key(`vehiculos_${i}_placa`))}
                      placeholder="Ej: PBC-1234"
                      maxLength={10}
                    />
                    {errorMsg(`vehiculos_${i}_placa`)}
                  </div>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => agregarFila("vehiculos", vehiculoInicial())}
              className="text-sm font-medium text-blue-600 hover:underline"
            >
              {pat.vehiculos.length
                ? "+ Agregar otro vehículo"
                : "+ Agregar vehículo"}
            </button>
          </div>
        )}
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={pat.no_posee_vehiculos}
            onChange={(e) =>
              toggleNoPosee(
                "no_posee_vehiculos",
                "vehiculos",
                vehiculoInicial,
                e.target.checked,
              )
            }
            className="w-4 h-4 rounded text-gray-600"
          />
          <span className="text-sm text-gray-600">No posee vehículos.</span>
        </label>
        {errorMsg("vehiculos")}
      </div>

      {/* Inversiones */}
      <div className="space-y-2">
        <label
          data-campo={key("inversiones")}
          data-requerido={requerido(key("inversiones"))}
          className="requerido block text-sm font-medium text-gray-700"
        >
          Si tiene inversiones, pólizas, fondos de acumulación o fideicomisos,
          indique las entidades donde los mantiene.
        </label>
        {!pat.no_posee_inversiones && (
          <div className="space-y-3">
            {pat.inversiones.map((inv, i) => (
              <div
                key={i}
                className="p-3 bg-white border border-gray-200 rounded-lg space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-500">
                    Inversión {i + 1}
                  </span>
                  {botonQuitar("inversiones", i)}
                </div>
                <label className="block text-xs text-gray-600 mb-1">
                  Tipo, entidad y valor aproximado
                </label>
                <input
                  type="text"
                  value={inv.descripcion}
                  onChange={(e) =>
                    setFila("inversiones", i, "descripcion", e.target.value)
                  }
                  className={inputClass(
                    errors,
                    key(`inversiones_${i}_descripcion`),
                  )}
                  data-campo={key(`inversiones_${i}_descripcion`)}
                  data-requerido={requerido(
                    key(`inversiones_${i}_descripcion`),
                  )}
                  maxLength={300}
                  placeholder="Ej: Póliza de vida en Seguros Equinoccial por USD 10.000"
                />
                {errorMsg(`inversiones_${i}_descripcion`)}
              </div>
            ))}
            <button
              type="button"
              onClick={() => agregarFila("inversiones", inversionInicial())}
              className="text-sm font-medium text-blue-600 hover:underline"
            >
              {pat.inversiones.length
                ? "+ Agregar otra inversión, póliza o fideicomiso"
                : "+ Agregar inversión, póliza o fideicomiso"}
            </button>
          </div>
        )}
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={pat.no_posee_inversiones}
            onChange={(e) =>
              toggleNoPosee(
                "no_posee_inversiones",
                "inversiones",
                inversionInicial,
                e.target.checked,
              )
            }
            className="w-4 h-4 rounded text-gray-600"
          />
          <span className="text-sm text-gray-600">
            No posee inversiones, pólizas, fondos ni fideicomisos.
          </span>
        </label>
        {errorMsg("inversiones")}
      </div>

      {/* Acciones o participaciones */}
      <div className="space-y-2">
        <label
          data-campo={key("acciones")}
          data-requerido={requerido(key("acciones"))}
          className="requerido block text-sm font-medium text-gray-700"
        >
          Si tiene acciones, participaciones o capital invertido en empresas
          nacionales o extranjeras, indique las entidades y el monto de sus
          inversiones.
        </label>
        {!pat.no_posee_acciones && (
          <div className="space-y-3">
            {(pat.acciones || []).map((acc, i) => (
              <div
                key={i}
                className="p-3 bg-white border border-gray-200 rounded-lg space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-500">
                    Inversión {i + 1}
                  </span>
                  {botonQuitar("acciones", i)}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-gray-600 mb-1">
                      Empresa o entidad
                    </label>
                    <input
                      type="text"
                      value={acc.entidad}
                      onChange={(e) =>
                        setFila("acciones", i, "entidad", e.target.value)
                      }
                      className={inputClass(
                        errors,
                        key(`acciones_${i}_entidad`),
                      )}
                      data-campo={key(`acciones_${i}_entidad`)}
                      data-requerido={requerido(key(`acciones_${i}_entidad`))}
                      maxLength={largoMax(key(`acciones_${i}_entidad`))}
                      placeholder="Ej: Constructora Andes S.A."
                    />
                    {errorMsg(`acciones_${i}_entidad`)}
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 mb-1">
                      Monto invertido (USD)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={acc.monto}
                      onChange={(e) =>
                        setFila("acciones", i, "monto", e.target.value)
                      }
                      className={inputClass(errors, key(`acciones_${i}_monto`))}
                      data-campo={key(`acciones_${i}_monto`)}
                      data-requerido={requerido(key(`acciones_${i}_monto`))}
                      maxLength={largoMax(key(`acciones_${i}_monto`))}
                      placeholder="Ej: 20000"
                    />
                    {errorMsg(`acciones_${i}_monto`)}
                  </div>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => agregarFila("acciones", accionInicial())}
              className="text-sm font-medium text-blue-600 hover:underline"
            >
              {pat.acciones.length
                ? "+ Agregar otra participación"
                : "+ Agregar acción o participación"}
            </button>
          </div>
        )}
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={pat.no_posee_acciones}
            onChange={(e) =>
              toggleNoPosee(
                "no_posee_acciones",
                "acciones",
                accionInicial,
                e.target.checked,
              )
            }
            className="w-4 h-4 rounded text-gray-600"
          />
          <span className="text-sm text-gray-600">
            No posee acciones, participaciones ni capital invertido en empresas.
          </span>
        </label>
        {errorMsg("acciones")}
      </div>

      {/* Total informativo */}
      <div className="flex items-center justify-between p-3 bg-gray-50 border border-gray-200 rounded-lg">
        <div>
          <p className="text-sm font-medium text-gray-800">
            Total de bienes declarados
          </p>
          <p className="text-xs text-gray-500">
            Suma informativa de inmuebles, vehículos y acciones o
            participaciones.
          </p>
        </div>
        <p className="text-lg font-semibold text-gray-900">
          {formatoUSD(totalPatrimonio(pat))}
        </p>
      </div>
    </div>
  );
};

// ============================================
// SOCIOS / ACCIONISTAS (persona jurídica)
// ============================================
const MAX_ANEXO_MB = 5;

const SeccionSocios = ({ datos, onChange, errors }) => {
  const [errorArchivo, setErrorArchivo] = useState("");
  const controlada = datos.controlada_supercias;
  const socios = datos.socios?.length ? datos.socios : [socioInicial()];

  const setSocio = (i, campo, valor) => {
    const nuevos = socios.map((s, idx) =>
      idx === i ? { ...s, [campo]: valor } : s,
    );
    onChange("socios", nuevos);
  };
  const agregar = () => onChange("socios", [...socios, socioInicial()]);
  const quitar = (i) =>
    onChange(
      "socios",
      socios.filter((_, idx) => idx !== i),
    );

  const handleArchivo = (e) => {
    const file = e.target.files?.[0];
    setErrorArchivo("");
    if (!file) return;
    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setErrorArchivo("El archivo debe ser PDF.");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_ANEXO_MB * 1024 * 1024) {
      setErrorArchivo(`El archivo supera ${MAX_ANEXO_MB} MB.`);
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      onChange("anexo_socios_base64", reader.result);
      onChange("anexo_socios_nombre", file.name);
    };
    reader.onerror = () => setErrorArchivo("No se pudo leer el archivo.");
    reader.readAsDataURL(file);
  };

  const quitarArchivo = () => {
    onChange("anexo_socios_base64", "");
    onChange("anexo_socios_nombre", "");
  };

  // Empresa controlada: elige UNA forma de informar los socios.
  // Extranjera o no controlada: siempre la lista con documento.
  const modalidad = controlada === "si" ? datos.socios_modalidad : "lista";
  const docObligatorio = controlada === "no";

  return (
    <div className="space-y-4">
      <h3 className="font-medium text-gray-700 pt-2 border-t">
        Socios o Accionistas
      </h3>
      <div className="space-y-2">
        <label className="requerido block text-sm font-medium text-gray-700">
          ¿La empresa está bajo el control de la Superintendencia de Compañías?
        </label>
        <div className="flex gap-3">
          {[
            { v: "si", l: "Sí" },
            { v: "no", l: "No (extranjera o no controlada)" },
          ].map(({ v, l }) => (
            <button
              key={v}
              type="button"
              onClick={() => onChange("controlada_supercias", v)}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${controlada === v ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
            >
              {l}
            </button>
          ))}
        </div>
        {errors.controlada_supercias && (
          <p className="text-red-500 text-xs mt-1">
            {errors.controlada_supercias}
          </p>
        )}
      </div>

      {controlada === "si" && (
        <div className="space-y-2">
          <p className="text-sm text-gray-700">
            Indique los nombres y apellidos de los socios o accionistas. O, si
            lo prefiere, adjunte la nómina correspondiente o autorice el acceso
            a la información disponible en la web de la Superintendencia de
            Compañías.
          </p>
          <div className="space-y-2">
            {MODALIDADES_SOCIOS.map(({ v, l }) => (
              <label
                key={v}
                className={`flex items-start gap-2 p-3 rounded-lg border cursor-pointer ${
                  modalidad === v
                    ? "border-blue-500 bg-blue-50"
                    : "border-gray-200 hover:border-gray-300"
                }`}
              >
                <input
                  type="radio"
                  name="socios_modalidad"
                  checked={modalidad === v}
                  onChange={() => onChange("socios_modalidad", v)}
                  className="mt-0.5"
                />
                <span className="text-sm text-gray-800">{l}</span>
              </label>
            ))}
          </div>
          {errors.socios_modalidad && (
            <p className="text-red-500 text-xs">{errors.socios_modalidad}</p>
          )}
        </div>
      )}

      {controlada === "no" && (
        <p className="text-sm text-gray-700">
          Indique los socios o accionistas con su número de cédula
          (ecuatorianos) o pasaporte (extranjeros).
        </p>
      )}

      {controlada && modalidad === "lista" && (
        <div className="space-y-3">
          {socios.map((socio, i) => (
            <div
              key={i}
              className="grid grid-cols-12 gap-2 p-3 bg-gray-50 rounded-lg border border-gray-200"
            >
              <div className="col-span-12 md:col-span-4">
                <label className="block text-xs text-gray-600 mb-1">
                  Nombres y apellidos
                </label>
                <input
                  type="text"
                  value={socio.nombres}
                  onChange={(e) =>
                    setSocio(i, "nombres", e.target.value.toUpperCase())
                  }
                  className={inputClass(errors, `socios_${i}_nombres`)}
                  data-campo={`socios_${i}_nombres`}
                  data-requerido={requerido(`socios_${i}_nombres`)}
                  maxLength={largoMax(`socios_${i}_nombres`)}
                  placeholder="NOMBRES Y APELLIDOS"
                />
                {errors[`socios_${i}_nombres`] && (
                  <p className="text-red-500 text-xs mt-1">
                    {errors[`socios_${i}_nombres`]}
                  </p>
                )}
              </div>
              <div className="col-span-4 md:col-span-2">
                <label className="block text-xs text-gray-600 mb-1">
                  Documento
                </label>
                <select
                  value={socio.tipo_documento}
                  onChange={(e) =>
                    setSocio(i, "tipo_documento", e.target.value)
                  }
                  className={inputClass(errors, `socios_${i}_tipo_documento`)}
                  data-campo={`socios_${i}_tipo_documento`}
                  data-requerido={requerido(`socios_${i}_tipo_documento`)}
                >
                  <option value="cedula">Cédula</option>
                  <option value="pasaporte">Pasaporte</option>
                </select>
                {errors[`socios_${i}_tipo_documento`] && (
                  <p className="text-red-500 text-xs mt-1">
                    {errors[`socios_${i}_tipo_documento`]}
                  </p>
                )}
              </div>
              <div className="col-span-8 md:col-span-3">
                <label className="block text-xs text-gray-600 mb-1">
                  Número{docObligatorio ? "" : " (opcional)"}
                </label>
                <input
                  type="text"
                  value={socio.numero_documento}
                  onChange={(e) =>
                    setSocio(
                      i,
                      "numero_documento",
                      e.target.value.toUpperCase(),
                    )
                  }
                  className={inputClass(errors, `socios_${i}_numero_documento`)}
                  data-campo={`socios_${i}_numero_documento`}
                  data-requerido={requerido(`socios_${i}_numero_documento`)}
                  maxLength={socio.tipo_documento === "cedula" ? 10 : 20}
                />
                {errors[`socios_${i}_numero_documento`] && (
                  <p className="text-red-500 text-xs mt-1">
                    {errors[`socios_${i}_numero_documento`]}
                  </p>
                )}
              </div>
              <div className="col-span-8 md:col-span-2">
                <label className="block text-xs text-gray-600 mb-1">%</label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={socio.porcentaje}
                  placeholder="0.00"
                  onChange={(e) => setSocio(i, "porcentaje", e.target.value)}
                  className={inputClass(errors, `socios_${i}_porcentaje`)}
                  data-campo={`socios_${i}_porcentaje`}
                  data-requerido={requerido(`socios_${i}_porcentaje`)}
                  maxLength={largoMax(`socios_${i}_porcentaje`)}
                />
                {errors[`socios_${i}_porcentaje`] && (
                  <p className="text-red-500 text-xs mt-1">
                    {errors[`socios_${i}_porcentaje`]}
                  </p>
                )}
              </div>
              <div className="col-span-4 md:col-span-1 flex items-end">
                {socios.length > 1 && (
                  <button
                    type="button"
                    onClick={() => quitar(i)}
                    className="text-red-600 hover:text-red-800 text-xs font-medium pb-2"
                  >
                    Quitar
                  </button>
                )}
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={agregar}
            className="text-sm px-3 py-2 bg-blue-50 text-blue-700 rounded-lg hover:bg-blue-100"
          >
            + Agregar socio o accionista
          </button>
        </div>
      )}

      {controlada === "si" && modalidad === "anexo" && (
        <div className="p-3 border border-gray-200 rounded-lg">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Nómina de socios o accionistas (PDF)
          </label>
          {datos.anexo_socios_nombre ? (
            <div className="flex items-center gap-3 text-sm">
              <span className="text-gray-700">{datos.anexo_socios_nombre}</span>
              <button
                type="button"
                onClick={quitarArchivo}
                className="text-red-600 hover:text-red-800 text-xs font-medium"
              >
                Quitar
              </button>
            </div>
          ) : (
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleArchivo}
              className="block text-sm text-gray-700 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
            />
          )}
          <p className="text-xs text-gray-500 mt-1">
            Máximo {MAX_ANEXO_MB} MB.
          </p>
          {errorArchivo && (
            <p className="text-red-500 text-xs mt-1">{errorArchivo}</p>
          )}
          {errors.anexo_socios && (
            <p className="text-red-500 text-xs mt-1">{errors.anexo_socios}</p>
          )}
        </div>
      )}

      {controlada === "si" && modalidad === "autorizacion" && (
        <label className="flex items-start gap-2 p-3 border border-gray-200 rounded-lg cursor-pointer">
          <input
            type="checkbox"
            checked={!!datos.autoriza_consulta_supercias}
            onChange={(e) =>
              onChange("autoriza_consulta_supercias", e.target.checked)
            }
            className="mt-0.5"
          />
          <span className="text-sm text-gray-800">
            Autorizo a la Notaría Vigésimo Segunda del cantón Quito a consultar
            la nómina de socios o accionistas de la empresa en la web de la
            Superintendencia de Compañías.
          </span>
        </label>
      )}
      {errors.autoriza_consulta_supercias && (
        <p className="text-red-500 text-xs">
          {errors.autoriza_consulta_supercias}
        </p>
      )}

      {errors.socios && <p className="text-red-500 text-xs">{errors.socios}</p>}
    </div>
  );
};

// Nacionalidad: lista con las más comunes primero (se guarda en minúsculas: "ecuatoriana")
const SelectNacionalidad = ({ value, onChange, campo, errors }) => {
  const reglas = useReglasRiesgo();
  const todas = [...reglas.nacionalidades].sort((a, b) =>
    a.nacionalidad.localeCompare(b.nacionalidad, "es"),
  );
  const frecuentes = NACIONALIDADES_FRECUENTES.filter((n) =>
    todas.some((x) => x.nacionalidad === n),
  );
  const actual = (value || "").trim();
  // Registros anteriores con la nacionalidad escrita a mano
  const escritaAntes =
    actual &&
    !todas.some(
      (x) =>
        normalizarNacionalidad(x.nacionalidad) ===
        normalizarNacionalidad(actual),
    );
  const elegido =
    todas.find(
      (x) =>
        normalizarNacionalidad(x.nacionalidad) ===
        normalizarNacionalidad(actual),
    )?.nacionalidad || actual;
  return (
    <select
      value={elegido}
      onChange={(e) => onChange(e.target.value)}
      className={inputClass(errors, campo)}
      data-campo={campo}
      data-requerido={requerido(campo)}
    >
      <option value="">Seleccione</option>
      {escritaAntes && <option value={actual}>{actual}</option>}
      <optgroup label="Más frecuentes">
        {frecuentes.map((n) => (
          <option key={`f-${n}`} value={n}>
            {n}
          </option>
        ))}
      </optgroup>
      <optgroup label="Todas">
        {todas.map((x) => (
          <option key={x.pais} value={x.nacionalidad}>
            {x.nacionalidad} ({x.pais})
          </option>
        ))}
      </optgroup>
    </select>
  );
};

const ROLES_PERSONA = [
  {
    v: "vendedor",
    l: "TRADENTE/S – VENDEDOR/ES – CEDENTE/S – ADJUDICANTE/S - ACREEDORES - OTORGANTES",
  },
  {
    v: "adquirente",
    l: "ADQUIRIENTE/S – COMPRADOR/ES – CESIONARIO/S – ADJUDICATARIO/S - DEUDORES - BENEFICIARIOS",
  },
  { v: "tradente_gratuito", l: "TRADENTE/S A TÍTULO GRATUITO – DONANTE/S" },
  {
    v: "adquirente_gratuito",
    l: "ADQUIRIENTE/S A TÍTULO GRATUITO – DONATARIO/S",
  },
  { v: "otro", l: "OTRA FORMA EN LA QUE PARTICIPA EN EL TRÁMITE" },
];
const ROLES_EMPRESA = [
  {
    v: "vendedor",
    l: "TRADENTE – VENDEDORA – CEDENTE – ADJUDICANTE - ACREEDORA - OTORGANTE",
  },
  {
    v: "adquirente",
    l: "ADQUIRIENTE – COMPRADORA – CESIONARIA – ADJUDICATARIA - DEUDORA - BENEFICIARIA",
  },
  { v: "tradente_gratuito", l: "TRADENTE A TÍTULO GRATUITO – DONANTE" },
  { v: "adquirente_gratuito", l: "ADQUIRIENTE A TÍTULO GRATUITO – DONATARIA" },
  { v: "otro", l: "OTRA FORMA EN LA QUE PARTICIPA EN EL TRÁMITE" },
];

const errorDe = (errors, campo) =>
  errors[campo] ? (
    <p className="text-red-500 text-xs mt-1">{errors[campo]}</p>
  ) : null;

// Quien paga por el compareciente (persona o empresa): nombre y documento
const DatosTercero = ({ datos, onChange, errors, prefijo = "" }) => {
  const p = prefijo;
  const t = datos[`${p}tercero_pago`] || {};
  const cambiar = (campo, valor) =>
    onChange(`${p}tercero_pago`, { ...t, [campo]: valor });
  return (
    <div className="ml-6 mt-1 p-3 border border-gray-200 rounded-lg bg-white grid grid-cols-2 gap-3">
      <div className="col-span-2">
        <label className="requerido block text-xs font-medium text-gray-700 mb-1">
          Nombres y apellidos o razón social de quien paga
        </label>
        <input
          type="text"
          value={t.nombre || ""}
          onChange={(e) => cambiar("nombre", e.target.value.toUpperCase())}
          className={inputClass(errors, `${p}tercero_nombre`)}
          data-campo={`${p}tercero_nombre`}
          maxLength={200}
        />
        {errorDe(errors, `${p}tercero_nombre`)}
      </div>
      <div>
        <label className="requerido block text-xs font-medium text-gray-700 mb-1">
          Tipo de documento
        </label>
        <select
          value={t.tipo_documento || ""}
          onChange={(e) => cambiar("tipo_documento", e.target.value)}
          className={inputClass(errors, `${p}tercero_tipo_documento`)}
          data-campo={`${p}tercero_tipo_documento`}
        >
          <option value="">Seleccione</option>
          <option value="cedula">Cédula</option>
          <option value="pasaporte">Pasaporte</option>
          <option value="ruc">RUC</option>
        </select>
        {errorDe(errors, `${p}tercero_tipo_documento`)}
      </div>
      <div>
        <label className="requerido block text-xs font-medium text-gray-700 mb-1">
          Número de documento
        </label>
        <input
          type="text"
          value={t.numero_documento || ""}
          onChange={(e) =>
            cambiar("numero_documento", e.target.value.toUpperCase().trim())
          }
          className={inputClass(errors, `${p}tercero_numero_documento`)}
          data-campo={`${p}tercero_numero_documento`}
          maxLength={13}
        />
        {errorDe(errors, `${p}tercero_numero_documento`)}
      </div>
    </div>
  );
};

// Compraventa: valor del bien y cómo se paga (comprador) o cómo se pagó (vendedor)
const SeccionPago = ({ datos, onChange, errors, prefijo = "", esEmpresa }) => {
  const p = prefijo;
  const compra = datos[`${p}rol_tramite`] === "adquirente";
  const lista = datos[`${p}forma_pago_lista`] || [];
  const montos = datos[`${p}forma_pago_montos`] || {};
  const quien = esEmpresa ? "la empresa " : "";
  const alternar = (f) =>
    onChange(
      `${p}forma_pago_lista`,
      lista.includes(f) ? lista.filter((x) => x !== f) : [...lista, f],
    );
  return (
    <div className="space-y-3">
      <div>
        <label className="requerido block text-sm font-medium text-gray-700 mb-1">
          {compra
            ? `Valor del bien que ${quien}va a adquirir (USD)`
            : `¿Cuánto pagó ${quien}por el bien que va a transferir? (USD)`}
        </label>
        <input
          type="number"
          min="0"
          step="0.01"
          value={datos[`${p}valor_bien`] || ""}
          onChange={(e) => onChange(`${p}valor_bien`, e.target.value)}
          className={inputClass(errors, `${p}valor_bien`)}
          data-campo={`${p}valor_bien`}
          data-requerido={requerido(`${p}valor_bien`)}
          maxLength={largoMax(`${p}valor_bien`)}
          placeholder="Ej: 120000"
        />
        {errorDe(errors, `${p}valor_bien`)}
      </div>
      <div>
        <label
          className="requerido block text-sm font-medium text-gray-700 mb-1"
          data-campo={`${p}forma_pago`}
          data-requerido={requerido(`${p}forma_pago`)}
        >
          {compra
            ? `¿Cómo ${esEmpresa ? "va a pagar la empresa" : "va a pagar"} el bien?`
            : `¿Cómo ${esEmpresa ? "pagó la empresa" : "pagó"} el bien cuando lo adquirió?`}
        </label>
        <p className="text-xs text-gray-500 mb-2">Puede elegir más de una.</p>
        <div
          className={`space-y-2 p-3 border rounded-lg ${errors[`${p}forma_pago`] ? "border-red-400 bg-red-50" : "border-gray-300"}`}
        >
          {FORMAS_PAGO.map((f) => (
            <div key={f.valor} className="space-y-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={lista.includes(f.valor)}
                  onChange={() => alternar(f.valor)}
                  className="w-4 h-4 rounded text-blue-600"
                />
                <span className="text-sm text-gray-700">{f.etiqueta}</span>
              </label>
              {lista.length > 1 && lista.includes(f.valor) && (
                <div className="ml-6">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={montos[f.valor] || ""}
                    onChange={(e) =>
                      onChange(`${p}forma_pago_montos`, {
                        ...montos,
                        [f.valor]: e.target.value,
                      })
                    }
                    className={inputClass(errors, `${p}forma_pago_${f.valor}`)}
                    data-campo={`${p}forma_pago_${f.valor}`}
                    placeholder="Monto en USD"
                  />
                  {errorDe(errors, `${p}forma_pago_${f.valor}`)}
                </div>
              )}
              {f.valor === "tercero" && lista.includes("tercero") && (
                <DatosTercero
                  datos={datos}
                  onChange={onChange}
                  errors={errors}
                  prefijo={p}
                />
              )}
            </div>
          ))}
        </div>
        {errorDe(errors, `${p}forma_pago`)}
      </div>
    </div>
  );
};

// Donación: a quién dona o quién le dona, y su parentesco
const SeccionDonacion = ({ datos, onChange, errors, prefijo = "" }) => {
  const p = prefijo;
  const personas = datos[`${p}donacion`] || [];
  const dona = datos[`${p}rol_tramite`] === "tradente_gratuito";
  const guardar = (lista) => onChange(`${p}donacion`, lista);
  const cambiar = (i, campo, valor) =>
    guardar(personas.map((x, j) => (j === i ? { ...x, [campo]: valor } : x)));
  return (
    <div className="space-y-2">
      <label
        className="requerido block text-sm font-medium text-gray-700"
        data-campo={`${p}donacion`}
        data-requerido={requerido(`${p}donacion`)}
      >
        {dona ? "¿A quién dona el bien?" : "¿Quién le dona el bien?"}
      </label>
      {personas.map((x, i) => (
        <div
          key={i}
          className="p-3 border border-gray-200 rounded-lg space-y-3 bg-white"
        >
          <div className="flex justify-between items-center">
            <span className="text-xs font-medium text-gray-500">
              Persona {i + 1}
            </span>
            <button
              type="button"
              onClick={() => guardar(personas.filter((_, j) => j !== i))}
              className="text-xs text-red-600 hover:underline"
            >
              Quitar
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="requerido block text-xs font-medium text-gray-700 mb-1">
                Nombres y apellidos
              </label>
              <input
                type="text"
                value={x.nombres}
                onChange={(e) =>
                  cambiar(i, "nombres", e.target.value.toUpperCase())
                }
                className={inputClass(errors, `${p}donacion_${i}_nombres`)}
                data-campo={`${p}donacion_${i}_nombres`}
                maxLength={200}
              />
              {errorDe(errors, `${p}donacion_${i}_nombres`)}
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Cédula o pasaporte (opcional)
              </label>
              <input
                type="text"
                value={x.documento}
                onChange={(e) => cambiar(i, "documento", e.target.value)}
                className={inputClass(errors, `${p}donacion_${i}_documento`)}
                maxLength={20}
              />
            </div>
            <div>
              <label className="requerido block text-xs font-medium text-gray-700 mb-1">
                Parentesco
              </label>
              <select
                value={x.parentesco}
                onChange={(e) => cambiar(i, "parentesco", e.target.value)}
                className={inputClass(errors, `${p}donacion_${i}_parentesco`)}
                data-campo={`${p}donacion_${i}_parentesco`}
              >
                <option value="">Seleccione</option>
                {PARENTESCOS.map((o) => (
                  <option key={o.valor} value={o.valor}>
                    {o.etiqueta}
                  </option>
                ))}
              </select>
              {errorDe(errors, `${p}donacion_${i}_parentesco`)}
            </div>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() => guardar([...personas, personaDonacionInicial()])}
        className="px-3 py-1.5 text-sm border border-dashed border-blue-400 text-blue-700 rounded-lg hover:bg-blue-50"
      >
        + Agregar persona
      </button>
      {errorDe(errors, `${p}donacion`)}
    </div>
  );
};

// ¿En qué calidad participa? y lo que pide cada calidad
const SeccionRol = ({
  datos,
  onChange,
  errors,
  prefijo = "",
  esEmpresa = false,
}) => {
  const p = prefijo;
  const rol = datos[`${p}rol_tramite`];
  const labelOrigenFondos = esEmpresa
    ? rol === "adquirente"
      ? "Origen de los fondos con los que la empresa pagará el bien que adquiere"
      : "Origen de los fondos con los que la empresa adquirió el bien que transfiere"
    : rol === "adquirente"
      ? "Origen de los fondos con los que pagará el bien que adquiere"
      : "Origen de los fondos con los que adquirió el bien que transfiere";
  return (
    <div className="space-y-3">
      <label className="requerido block text-sm font-medium text-gray-700">
        {esEmpresa
          ? "¿En qué calidad participa la empresa en el trámite?"
          : "¿En qué calidad participa en el trámite?"}
      </label>
      <div className="flex flex-col gap-2" data-campo={`${p}rol_tramite`}>
        {(esEmpresa ? ROLES_EMPRESA : ROLES_PERSONA).map(({ v, l }) => (
          <button
            key={v}
            type="button"
            onClick={() => onChange(`${p}rol_tramite`, v)}
            className={`px-3 py-2 rounded-lg text-xs font-medium text-left ${rol === v ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
          >
            {l}
          </button>
        ))}
      </div>
      {errorDe(errors, `${p}rol_tramite`)}
      {rol === "otro" && (
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Describa la forma en la que participa
          </label>
          <input
            type="text"
            value={datos[`${p}rol_tramite_otro`] || ""}
            onChange={(e) => onChange(`${p}rol_tramite_otro`, e.target.value)}
            className={inputClass(errors, `${p}rol_tramite_otro`)}
            data-campo={`${p}rol_tramite_otro`}
            data-requerido={requerido(`${p}rol_tramite_otro`)}
            maxLength={200}
            placeholder="Ej: Poderdante, mandante, fiador"
          />
          {errorDe(errors, `${p}rol_tramite_otro`)}
        </div>
      )}
      {ROLES_ONEROSOS.includes(rol) && (
        <>
          <SeccionPago
            datos={datos}
            onChange={onChange}
            errors={errors}
            prefijo={p}
            esEmpresa={esEmpresa}
          />
          <SeccionOrigenFondos
            datos={datos}
            onChange={onChange}
            errors={errors}
            prefijo={p}
            label={labelOrigenFondos}
          />
        </>
      )}
      {ROLES_GRATUITOS.includes(rol) && (
        <SeccionDonacion
          datos={datos}
          onChange={onChange}
          errors={errors}
          prefijo={p}
        />
      )}
    </div>
  );
};

// Sociedad conyugal entre los cónyuges o convivientes (comparten la situación patrimonial)
const PreguntaSociedadConyugal = ({ valor, onElegir, conyugeDe, error }) => (
  <div className="space-y-2 pt-2 border-t" data-campo="sociedad_conyugal">
    <label className="requerido block text-sm font-medium text-gray-700">
      ¿Tiene sociedad conyugal con su cónyuge o conviviente
      {conyugeDe ? ` (${conyugeDe})` : ""}?
    </label>
    <div className="flex gap-3">
      {[
        [true, "Sí"],
        [false, "No"],
      ].map(([v, texto]) => (
        <button
          key={texto}
          type="button"
          onClick={() => onElegir(v)}
          className={`px-4 py-2 rounded-lg text-sm font-medium ${valor === v ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
        >
          {texto}
        </button>
      ))}
    </div>
    {error && <p className="text-red-500 text-xs">{error}</p>}
  </div>
);

const AvisoPatrimonioObligatorio = () => (
  <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-sm text-amber-900">
    La notaría calificó a este compareciente con riesgo medio alto o mayor: la
    situación patrimonial es <strong>obligatoria</strong>.
  </div>
);

const SeccionUAFE = ({
  datos,
  onChange,
  errors,
  prefijo = "",
  mostrarOrigenFondos = false,
  esRepresentado = false,
  tituloFinanciero = "Información Financiera",
  patrimonioDe = "DECLARANTE",
  mostrarPatrimonio = false,
  avisoPatrimonio = false,
  sociedadConyugal = null, // solo cónyuges: true usa la situación patrimonial del otro
  onSociedadConyugal,
  conyugeDe = "",
}) => {
  const esPepDirecto = datos[`${prefijo}es_pep`] === "si";
  const noesPep = datos[`${prefijo}es_pep`] === "no";
  const esPepIndirecto =
    noesPep && datos[`${prefijo}es_pep_indirecto`] === "si";
  const noEsPepIndirecto =
    noesPep && datos[`${prefijo}es_pep_indirecto`] === "no";
  const actEco = datos[`${prefijo}actividad_economica`];
  // El representante legal de una empresa no ve las opciones solo de personas
  const esRepresentanteEmpresa = prefijo === "rep_";

  return (
    <>
      <h3 className="font-medium text-gray-700 pt-2 border-t">
        {tituloFinanciero}
      </h3>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Actividad Económica
          </label>
          <select
            value={datos[`${prefijo}actividad_economica`]}
            onChange={(e) =>
              onChange(`${prefijo}actividad_economica`, e.target.value)
            }
            className={inputClass(errors, `${prefijo}actividad_economica`)}
            data-campo={`${prefijo}actividad_economica`}
            data-requerido={requerido(`${prefijo}actividad_economica`)}
          >
            <option value="">Seleccione</option>
            {ACTIVIDADES_ECONOMICAS.filter(
              (a) => !(esRepresentanteEmpresa && a.soloPersona),
            ).map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
          {errors[`${prefijo}actividad_economica`] && (
            <p className="text-red-500 text-xs mt-1">
              {errors[`${prefijo}actividad_economica`]}
            </p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Ingreso Mensual (USD)
          </label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={datos[`${prefijo}ingreso_mensual`]}
            onChange={(e) =>
              onChange(`${prefijo}ingreso_mensual`, e.target.value)
            }
            className={inputClass(errors, `${prefijo}ingreso_mensual`)}
            data-campo={`${prefijo}ingreso_mensual`}
            data-requerido={requerido(`${prefijo}ingreso_mensual`)}
            maxLength={largoMax(`${prefijo}ingreso_mensual`)}
            placeholder="Ej: 1500"
          />
          {errors[`${prefijo}ingreso_mensual`] && (
            <p className="text-red-500 text-xs mt-1">
              {errors[`${prefijo}ingreso_mensual`]}
            </p>
          )}
        </div>
        {actEco === "otro" && (
          <div className="col-span-2">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Especifique su actividad económica
            </label>
            <input
              type="text"
              value={datos[`${prefijo}actividad_economica_otra`] || ""}
              onChange={(e) =>
                onChange(`${prefijo}actividad_economica_otra`, e.target.value)
              }
              className={inputClass(
                errors,
                `${prefijo}actividad_economica_otra`,
              )}
              data-campo={`${prefijo}actividad_economica_otra`}
              data-requerido={requerido(`${prefijo}actividad_economica_otra`)}
              placeholder="Ej: Agricultor"
              maxLength={200}
            />
            {errors[`${prefijo}actividad_economica_otra`] && (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}actividad_economica_otra`]}
              </p>
            )}
          </div>
        )}
        {(actEco === "empleado" || actEco === "independiente") && (
          <div className="col-span-2">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Empresa o Institución de Trabajo
            </label>
            <input
              type="text"
              value={datos[`${prefijo}empresa_trabajo`]}
              onChange={(e) =>
                onChange(`${prefijo}empresa_trabajo`, e.target.value)
              }
              className={inputClass(errors, `${prefijo}empresa_trabajo`)}
              data-campo={`${prefijo}empresa_trabajo`}
              data-requerido={requerido(`${prefijo}empresa_trabajo`)}
              maxLength={largoMax(`${prefijo}empresa_trabajo`)}
              placeholder="Ej: Empresa XYZ S.A."
            />
            {errors[`${prefijo}empresa_trabajo`] && (
              <p className="text-red-500 text-xs mt-1">
                {errors[`${prefijo}empresa_trabajo`]}
              </p>
            )}
          </div>
        )}
      </div>

      {mostrarOrigenFondos && (
        <SeccionRol
          datos={datos}
          onChange={onChange}
          errors={errors}
          prefijo={prefijo}
        />
      )}

      {esRepresentanteEmpresa && (
        <div className="space-y-3">
          <label className="block text-sm font-medium text-gray-700">
            ¿En qué calidad participa en el trámite?
          </label>
          <div
            aria-disabled="true"
            className="px-3 py-2 rounded-lg text-xs font-medium bg-blue-600 text-white opacity-80 cursor-not-allowed select-none"
          >
            REPRESENTANTE LEGAL DE LA EMPRESA
          </div>
        </div>
      )}

      <div className="space-y-3">
        <label className="requerido block text-sm font-medium text-gray-700">
          {esRepresentado
            ? "¿Es su Mandante una Persona Políticamente Expuesta (PEP)?"
            : "¿Es usted una Persona Políticamente Expuesta (PEP)?"}
        </label>
        <div className="p-3 bg-blue-50 border border-blue-100 rounded-lg">
          <p className="text-xs text-blue-800 leading-relaxed">
            Una <strong>Persona Políticamente Expuesta (PEP)</strong> es alguien
            que desempeña o ha desempeñado funciones públicas de alto perfil
            (Presidente, Ministros, Alcaldes, Asambleístas, entre otros), o sus
            familiares cercanos. Esta consulta es{" "}
            <strong>únicamente informativa</strong> y de cumplimiento legal — el
            ser PEP o tener un familiar PEP{" "}
            <strong>no afecta de ninguna manera</strong> el trámite notarial.
          </p>
        </div>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => {
              onChange(`${prefijo}es_pep`, "si");
              onChange(`${prefijo}es_pep_indirecto`, "");
            }}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${esPepDirecto ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
          >
            Sí
          </button>
          <button
            type="button"
            onClick={() => onChange(`${prefijo}es_pep`, "no")}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${noesPep ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
          >
            No
          </button>
        </div>
        {errors[`${prefijo}es_pep`] && (
          <p className="text-red-500 text-xs mt-1">
            {errors[`${prefijo}es_pep`]}
          </p>
        )}
      </div>

      {esPepDirecto && (
        <div className="p-4 bg-amber-50 border-2 border-amber-200 rounded-lg space-y-4">
          <p className="text-sm text-amber-800 font-medium">
            (SI USTED ES UNA PERSONA EXPUESTA POLÍTICAMENTE) Complete la
            siguiente información:
          </p>
          <FormularioPEP
            datos={datos}
            onChange={onChange}
            errors={errors}
            prefijo={prefijo}
            mostrarGrado={false}
            mostrarNombre={false}
          />
        </div>
      )}

      {noesPep && (
        <div className="space-y-3">
          <label className="requerido block text-sm font-medium text-gray-700">
            ¿Es pariente, amigo o colaborador de una Persona Políticamente
            Expuesta?
          </label>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => onChange(`${prefijo}es_pep_indirecto`, "si")}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${esPepIndirecto ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
            >
              Sí
            </button>
            <button
              type="button"
              onClick={() => onChange(`${prefijo}es_pep_indirecto`, "no")}
              className={`px-4 py-2 rounded-lg text-sm font-medium ${noEsPepIndirecto ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
            >
              No
            </button>
          </div>
          {errors[`${prefijo}es_pep_indirecto`] && (
            <p className="text-red-500 text-xs mt-1">
              {errors[`${prefijo}es_pep_indirecto`]}
            </p>
          )}
        </div>
      )}

      {esPepIndirecto && (
        <div className="p-4 bg-orange-50 border-2 border-orange-200 rounded-lg space-y-4">
          <p className="text-sm text-orange-800 font-medium">
            Complete los datos de la Persona Políticamente Expuesta (PEP) con
            quien tiene relación:
          </p>
          <FormularioPEP
            datos={datos}
            onChange={onChange}
            errors={errors}
            prefijo={prefijo}
            mostrarGrado={true}
            mostrarNombre={true}
          />
        </div>
      )}

      {mostrarPatrimonio && avisoPatrimonio && <AvisoPatrimonioObligatorio />}
      {mostrarPatrimonio && onSociedadConyugal !== undefined && (
        <PreguntaSociedadConyugal
          valor={sociedadConyugal}
          onElegir={onSociedadConyugal}
          conyugeDe={conyugeDe}
          error={errors.sociedad_conyugal}
        />
      )}
      {mostrarPatrimonio &&
        (onSociedadConyugal !== undefined && sociedadConyugal === true ? (
          <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg">
            <p className="text-sm text-gray-500">
              ✓ Usando la misma situación patrimonial
              {conyugeDe ? ` de ${conyugeDe}` : " de su cónyuge o conviviente"}
            </p>
          </div>
        ) : (
          (onSociedadConyugal === undefined || sociedadConyugal === false) && (
            <SeccionPatrimonio
              datos={datos}
              onChange={onChange}
              errors={errors}
              prefijo={prefijo}
              de={esRepresentanteEmpresa ? "REPRESENTANTE LEGAL" : patrimonioDe}
            />
          )
        ))}
    </>
  );
};

// ============================================
// FORMULARIO PERSONA NATURAL
// ============================================
const FormularioPersona = ({
  titulo,
  datos,
  onChange,
  errors,
  mostrarEstadoCivil = true,
  mostrarRolTramite = true,
  esRepresentado = false,
  mismaDir,
  onToggleMismaDir,
  documentoFijo = false,
  patrimonioDe = "DECLARANTE",
  prefijoErrores = "", // c_, r0_, cr0_: para ubicar el campo desde el resumen de errores
  encabezado = null,
  mostrarPatrimonio = false,
  avisoPatrimonio = false,
  sociedadConyugal = null,
  onSociedadConyugal,
  conyugeDe = "",
}) => (
  <div
    className="bg-white rounded-xl shadow-sm p-6 space-y-4"
    data-prefijo={prefijoErrores || undefined}
  >
    <h2 className="font-semibold text-gray-800 text-lg border-b pb-2 flex items-center justify-between gap-3">
      <span>{titulo}</span>
      {encabezado}
    </h2>

    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Tipo de Documento
        </label>
        <select
          value={datos.document_type}
          onChange={(e) => onChange("document_type", e.target.value)}
          className={inputClass(errors, "document_type")}
          data-campo={"document_type"}
          data-requerido={requerido("document_type")}
          disabled={documentoFijo}
        >
          <option value="cedula">Cédula</option>
          <option value="pasaporte">Pasaporte</option>
        </select>
        {errors["document_type"] && (
          <p className="text-red-500 text-xs mt-1">{errors["document_type"]}</p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          {datos.document_type === "cedula"
            ? "Número de Cédula"
            : "Número de Pasaporte"}
        </label>
        <input
          type="text"
          value={datos.document_number}
          onChange={(e) => onChange("document_number", e.target.value)}
          className={inputClass(errors, "document_number")}
          data-campo={"document_number"}
          data-requerido={requerido("document_number")}
          placeholder={
            datos.document_type === "cedula" ? "0000000000" : "AB123456"
          }
          maxLength={datos.document_type === "cedula" ? 10 : 13}
          readOnly={documentoFijo}
        />
        {documentoFijo && (
          <p className="text-xs text-gray-500 mt-1">
            Este número de documento no se puede cambiar.
          </p>
        )}
        {errors.document_number && (
          <p className="text-red-500 text-xs mt-1">{errors.document_number}</p>
        )}
      </div>
    </div>

    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Nombres
        </label>
        <input
          type="text"
          value={datos.names}
          onChange={(e) => onChange("names", e.target.value.toUpperCase())}
          className={inputClass(errors, "names")}
          data-campo={"names"}
          data-requerido={requerido("names")}
          maxLength={largoMax("names")}
          placeholder="NOMBRES"
        />
        {errors.names && (
          <p className="text-red-500 text-xs mt-1">{errors.names}</p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Apellidos
        </label>
        <input
          type="text"
          value={datos.last_names}
          onChange={(e) => onChange("last_names", e.target.value.toUpperCase())}
          className={inputClass(errors, "last_names")}
          data-campo={"last_names"}
          data-requerido={requerido("last_names")}
          maxLength={largoMax("last_names")}
          placeholder="APELLIDOS"
        />
        {errors.last_names && (
          <p className="text-red-500 text-xs mt-1">{errors.last_names}</p>
        )}
      </div>
    </div>

    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Género
        </label>
        <select
          value={datos.gender}
          onChange={(e) => onChange("gender", e.target.value)}
          className={inputClass(errors, "gender")}
          data-campo={"gender"}
          data-requerido={requerido("gender")}
        >
          <option value="">Seleccione</option>
          <option value="masculino">Masculino</option>
          <option value="femenino">Femenino</option>
        </select>
        {errors.gender && (
          <p className="text-red-500 text-xs mt-1">{errors.gender}</p>
        )}
      </div>
      {mostrarEstadoCivil && (
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Estado Civil
          </label>
          <select
            value={datos.marital_status}
            onChange={(e) => onChange("marital_status", e.target.value)}
            className={inputClass(errors, "marital_status")}
            data-campo={"marital_status"}
            data-requerido={requerido("marital_status")}
          >
            <option value="">Seleccione</option>
            <option value="soltero">Soltero/a</option>
            <option value="casado">Casado/a</option>
            <option value="divorciado">Divorciado/a</option>
            <option value="viudo">Viudo/a</option>
            <option value="union_hecho">Unión de hecho</option>
          </select>
          {errors.marital_status && (
            <p className="text-red-500 text-xs mt-1">{errors.marital_status}</p>
          )}
        </div>
      )}
    </div>

    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Nacionalidad
        </label>
        <SelectNacionalidad
          value={datos.nationality}
          onChange={(v) => onChange("nationality", v)}
          campo="nationality"
          errors={errors}
        />
        {errors["nationality"] && (
          <p className="text-red-500 text-xs mt-1">{errors["nationality"]}</p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Fecha de Nacimiento
        </label>
        <input
          type="date"
          value={datos.birth_date}
          onChange={(e) => onChange("birth_date", e.target.value)}
          className={inputClass(errors, "birth_date")}
          data-campo={"birth_date"}
          data-requerido={requerido("birth_date")}
          maxLength={largoMax("birth_date")}
        />
        {errors.birth_date && (
          <p className="text-red-500 text-xs mt-1">{errors.birth_date}</p>
        )}
      </div>
    </div>

    <h3 className="font-medium text-gray-700 pt-2 border-t">Contacto</h3>
    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Correo Electrónico
        </label>
        <input
          type="email"
          value={datos.email}
          onChange={(e) => onChange("email", e.target.value)}
          className={inputClass(errors, "email")}
          data-campo={"email"}
          data-requerido={requerido("email")}
          maxLength={largoMax("email")}
          placeholder="correo@ejemplo.com"
        />
        {errors.email && (
          <p className="text-red-500 text-xs mt-1">{errors.email}</p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Teléfono Celular
        </label>
        <input
          type="text"
          value={datos.phone}
          onChange={(e) => onChange("phone", e.target.value)}
          className={inputClass(errors, "phone")}
          data-campo={"phone"}
          data-requerido={requerido("phone")}
          placeholder={
            datos.reside_extranjero === true ? "+1 305 555 1234" : "0987654321"
          }
          maxLength={largoMax("phone")}
        />
        {errors.phone ? (
          <p className="text-red-500 text-xs mt-1">{errors.phone}</p>
        ) : (
          <p className="text-gray-400 text-xs mt-1">
            Si vive fuera del Ecuador, incluya el código del país.
          </p>
        )}
      </div>
    </div>

    {onToggleMismaDir !== undefined && (
      <label className="flex items-center gap-2 cursor-pointer pt-2 border-t">
        <input
          type="checkbox"
          checked={mismaDir}
          onChange={onToggleMismaDir}
          className="w-4 h-4 rounded text-blue-600"
        />
        <span className="text-sm text-gray-700">
          Misma dirección que el titular
        </span>
      </label>
    )}

    {!onToggleMismaDir || !mismaDir ? (
      <SeccionDireccion
        datos={datos}
        onChange={onChange}
        errors={errors}
        permiteExtranjero
      />
    ) : (
      <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg">
        <p className="text-sm text-gray-500">
          ✓ Usando la misma dirección del titular
        </p>
      </div>
    )}

    <h3 className="font-medium text-gray-700 pt-2 border-t">Ocupación</h3>
    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Ocupación
        </label>
        <input
          type="text"
          value={datos.occupation}
          onChange={(e) => onChange("occupation", e.target.value)}
          className={inputClass(errors, "occupation")}
          data-campo={"occupation"}
          data-requerido={requerido("occupation")}
          maxLength={largoMax("occupation")}
          placeholder="Ej: comerciante"
        />
        {errors.occupation && (
          <p className="text-red-500 text-xs mt-1">{errors.occupation}</p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Profesión (opcional)
        </label>
        <input
          type="text"
          value={datos.profession}
          onChange={(e) => onChange("profession", e.target.value)}
          className={inputClass(errors, "profession")}
          data-campo={"profession"}
          data-requerido={requerido("profession")}
          maxLength={largoMax("profession")}
          placeholder="Ej: Ingeniero Civil"
        />
        {errors["profession"] && (
          <p className="text-red-500 text-xs mt-1">{errors["profession"]}</p>
        )}
      </div>
    </div>

    <SeccionUAFE
      datos={datos}
      onChange={onChange}
      errors={errors}
      mostrarOrigenFondos={mostrarRolTramite}
      esRepresentado={esRepresentado}
      patrimonioDe={patrimonioDe}
      mostrarPatrimonio={mostrarPatrimonio}
      avisoPatrimonio={avisoPatrimonio}
      sociedadConyugal={sociedadConyugal}
      onSociedadConyugal={onSociedadConyugal}
      conyugeDe={conyugeDe}
    />
  </div>
);

// ============================================
// FORMULARIO EMPRESA
// ============================================
const FormularioEmpresa = ({
  datos,
  onChange,
  errors,
  documentoFijo = false,
  mostrarPatrimonio = false,
  avisoPatrimonio = false,
}) => (
  <div className="bg-white rounded-xl shadow-sm p-6 space-y-4">
    <h2 className="font-semibold text-gray-800 text-lg border-b pb-2">
      Datos de la Empresa
    </h2>
    <div>
      <label className="requerido block text-sm font-medium text-gray-700 mb-1">
        ¿Dónde está domiciliada la empresa?
      </label>
      <div className="flex gap-3">
        {[
          [false, "En Ecuador"],
          [true, "En el extranjero"],
        ].map(([valor, texto]) => (
          <button
            key={texto}
            type="button"
            disabled={documentoFijo}
            onClick={() => onChange("es_extranjera", valor)}
            className={`px-4 py-2 rounded-lg text-sm font-medium disabled:cursor-not-allowed ${
              (datos.es_extranjera === true) === valor
                ? "bg-blue-600 text-white"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200 disabled:opacity-50"
            }`}
          >
            {texto}
          </button>
        ))}
      </div>
    </div>
    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          {datos.es_extranjera
            ? "Número de identificación fiscal o tributaria del país de domicilio"
            : "RUC"}
        </label>
        <input
          type="text"
          value={datos.ruc}
          onChange={(e) =>
            onChange(
              "ruc",
              datos.es_extranjera
                ? e.target.value.toUpperCase()
                : e.target.value,
            )
          }
          className={inputClass(errors, "ruc")}
          data-campo={"ruc"}
          data-requerido={requerido("ruc")}
          placeholder={
            datos.es_extranjera ? "Ej: 900.123.456-7" : "0000000000001"
          }
          maxLength={datos.es_extranjera ? 30 : 13}
          readOnly={documentoFijo}
        />
        {documentoFijo && (
          <p className="text-xs text-gray-500 mt-1">
            {datos.es_extranjera
              ? "Esta identificación no se puede cambiar."
              : "Este RUC no se puede cambiar."}
          </p>
        )}

        {errors.ruc && (
          <p className="text-red-500 text-xs mt-1">{errors.ruc}</p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Razón Social
        </label>
        <input
          type="text"
          value={datos.razon_social}
          onChange={(e) =>
            onChange("razon_social", e.target.value.toUpperCase())
          }
          className={inputClass(errors, "razon_social")}
          data-campo={"razon_social"}
          data-requerido={requerido("razon_social")}
          maxLength={largoMax("razon_social")}
          placeholder="EMPRESA XYZ S.A."
        />
        {errors.razon_social && (
          <p className="text-red-500 text-xs mt-1">{errors.razon_social}</p>
        )}
      </div>
    </div>
    <h3 className="font-medium text-gray-700 pt-2 border-t">
      Contacto de la Empresa
    </h3>
    <div className="grid grid-cols-2 gap-4">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Correo Electrónico
        </label>
        <input
          type="email"
          value={datos.email}
          onChange={(e) => onChange("email", e.target.value)}
          className={inputClass(errors, "email")}
          data-campo={"email"}
          data-requerido={requerido("email")}
          maxLength={largoMax("email")}
          placeholder="empresa@ejemplo.com"
        />
        {errors.email && (
          <p className="text-red-500 text-xs mt-1">{errors.email}</p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Teléfono
        </label>
        <input
          type="text"
          value={datos.phone}
          onChange={(e) => onChange("phone", e.target.value)}
          className={inputClass(errors, "phone")}
          data-campo={"phone"}
          data-requerido={requerido("phone")}
          placeholder={datos.es_extranjera ? "+57 601 555 1234" : "0987654321"}
          maxLength={datos.es_extranjera ? 20 : 10}
        />
        {errors.phone && (
          <p className="text-red-500 text-xs mt-1">{errors.phone}</p>
        )}
      </div>
    </div>
    {datos.es_extranjera ? (
      <>
        <h3 className="font-medium text-gray-700 pt-2 border-t">
          Dirección de la Empresa
        </h3>
        <DireccionExtranjero
          datos={datos}
          onChange={onChange}
          errors={errors}
          campos={CAMPOS_EXTRANJERO_EMPRESA}
        />
      </>
    ) : (
      <SeccionDireccion
        datos={datos}
        onChange={onChange}
        errors={errors}
        titulo="Dirección de la Empresa"
        numeroObligatorio
      />
    )}
    <h3 className="font-medium text-gray-700 pt-2 border-t">
      Información Financiera de la Empresa
    </h3>
    <div className="grid grid-cols-2 gap-4">
      <div className="col-span-2">
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Actividad Económica Principal
        </label>
        <input
          type="text"
          value={datos.actividad_empresa}
          onChange={(e) => onChange("actividad_empresa", e.target.value)}
          className={inputClass(errors, "actividad_empresa")}
          data-campo={"actividad_empresa"}
          data-requerido={requerido("actividad_empresa")}
          maxLength={largoMax("actividad_empresa")}
          placeholder="Ej: Comercialización de materiales de construcción"
        />
        {errors.actividad_empresa && (
          <p className="text-red-500 text-xs mt-1">
            {errors.actividad_empresa}
          </p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Ingreso Mensual (USD)
        </label>
        <input
          type="number"
          min="0"
          step="0.01"
          value={datos.ingreso_mensual}
          onChange={(e) => onChange("ingreso_mensual", e.target.value)}
          className={inputClass(errors, "ingreso_mensual")}
          data-campo={"ingreso_mensual"}
          data-requerido={requerido("ingreso_mensual")}
          maxLength={largoMax("ingreso_mensual")}
          placeholder="Ej: 50000"
        />
        {errors.ingreso_mensual && (
          <p className="text-red-500 text-xs mt-1">{errors.ingreso_mensual}</p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          Egreso Mensual (USD)
        </label>
        <input
          type="number"
          min="0"
          step="0.01"
          value={datos.egreso_mensual}
          onChange={(e) => onChange("egreso_mensual", e.target.value)}
          className={inputClass(errors, "egreso_mensual")}
          data-campo={"egreso_mensual"}
          data-requerido={requerido("egreso_mensual")}
          maxLength={largoMax("egreso_mensual")}
          placeholder="Ej: 35000"
        />
        {errors.egreso_mensual && (
          <p className="text-red-500 text-xs mt-1">{errors.egreso_mensual}</p>
        )}
      </div>
    </div>
    <SeccionRol datos={datos} onChange={onChange} errors={errors} esEmpresa />
    {mostrarPatrimonio && avisoPatrimonio && <AvisoPatrimonioObligatorio />}
    {mostrarPatrimonio && (
      <SeccionPatrimonio
        datos={datos}
        onChange={onChange}
        errors={errors}
        esEmpresa
        de="EMPRESA"
      />
    )}
    <SeccionSocios datos={datos} onChange={onChange} errors={errors} />
    <div className="border-t-2 border-blue-200 pt-4">
      <h2 className="font-semibold text-blue-900 text-lg mb-4">
        Representante Legal
      </h2>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Tipo de Documento
          </label>
          <select
            value={datos.rep_document_type}
            onChange={(e) => onChange("rep_document_type", e.target.value)}
            className={inputClass(errors, "rep_document_type")}
            data-campo={"rep_document_type"}
            data-requerido={requerido("rep_document_type")}
          >
            <option value="cedula">Cédula</option>
            <option value="pasaporte">Pasaporte</option>
          </select>
          {errors["rep_document_type"] && (
            <p className="text-red-500 text-xs mt-1">
              {errors["rep_document_type"]}
            </p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            {datos.rep_document_type === "cedula"
              ? "Número de Cédula"
              : "Número de Pasaporte"}
          </label>
          <input
            type="text"
            value={datos.rep_document_number}
            onChange={(e) => onChange("rep_document_number", e.target.value)}
            className={inputClass(errors, "rep_document_number")}
            data-campo={"rep_document_number"}
            data-requerido={requerido("rep_document_number")}
            placeholder="0000000000"
            maxLength={datos.rep_document_type === "cedula" ? 10 : 13}
          />
          {errors.rep_document_number && (
            <p className="text-red-500 text-xs mt-1">
              {errors.rep_document_number}
            </p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Nombres
          </label>
          <input
            type="text"
            value={datos.rep_names}
            onChange={(e) =>
              onChange("rep_names", e.target.value.toUpperCase())
            }
            className={inputClass(errors, "rep_names")}
            data-campo={"rep_names"}
            data-requerido={requerido("rep_names")}
            maxLength={largoMax("rep_names")}
            placeholder="NOMBRES"
          />
          {errors.rep_names && (
            <p className="text-red-500 text-xs mt-1">{errors.rep_names}</p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Apellidos
          </label>
          <input
            type="text"
            value={datos.rep_last_names}
            onChange={(e) =>
              onChange("rep_last_names", e.target.value.toUpperCase())
            }
            className={inputClass(errors, "rep_last_names")}
            data-campo={"rep_last_names"}
            data-requerido={requerido("rep_last_names")}
            maxLength={largoMax("rep_last_names")}
            placeholder="APELLIDOS"
          />
          {errors.rep_last_names && (
            <p className="text-red-500 text-xs mt-1">{errors.rep_last_names}</p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Género
          </label>
          <select
            value={datos.rep_gender}
            onChange={(e) => onChange("rep_gender", e.target.value)}
            className={inputClass(errors, "rep_gender")}
            data-campo={"rep_gender"}
            data-requerido={requerido("rep_gender")}
          >
            <option value="">Seleccione</option>
            <option value="masculino">Masculino</option>
            <option value="femenino">Femenino</option>
          </select>
          {errors.rep_gender && (
            <p className="text-red-500 text-xs mt-1">{errors.rep_gender}</p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Cargo
          </label>
          <input
            type="text"
            value={datos.rep_position}
            onChange={(e) => onChange("rep_position", e.target.value)}
            className={inputClass(errors, "rep_position")}
            data-campo={"rep_position"}
            data-requerido={requerido("rep_position")}
            maxLength={largoMax("rep_position")}
            placeholder="Ej: Gerente General"
          />
          {errors.rep_position && (
            <p className="text-red-500 text-xs mt-1">{errors.rep_position}</p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Nacionalidad
          </label>
          <SelectNacionalidad
            value={datos.rep_nationality}
            onChange={(v) => onChange("rep_nationality", v)}
            campo="rep_nationality"
            errors={errors}
          />
          {errors["rep_nationality"] && (
            <p className="text-red-500 text-xs mt-1">
              {errors["rep_nationality"]}
            </p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Fecha de Nacimiento
          </label>
          <input
            type="date"
            value={datos.rep_birth_date}
            onChange={(e) => onChange("rep_birth_date", e.target.value)}
            className={inputClass(errors, "rep_birth_date")}
            data-campo={"rep_birth_date"}
            data-requerido={requerido("rep_birth_date")}
            maxLength={largoMax("rep_birth_date")}
          />
          {errors.rep_birth_date && (
            <p className="text-red-500 text-xs mt-1">{errors.rep_birth_date}</p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Correo Electrónico
          </label>
          <input
            type="email"
            value={datos.rep_email}
            onChange={(e) => onChange("rep_email", e.target.value)}
            className={inputClass(errors, "rep_email")}
            data-campo={"rep_email"}
            data-requerido={requerido("rep_email")}
            maxLength={largoMax("rep_email")}
            placeholder="rep@empresa.com"
          />
          {errors.rep_email && (
            <p className="text-red-500 text-xs mt-1">{errors.rep_email}</p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Teléfono
          </label>
          <input
            type="text"
            value={datos.rep_phone}
            onChange={(e) => onChange("rep_phone", e.target.value)}
            className={inputClass(errors, "rep_phone")}
            data-campo={"rep_phone"}
            data-requerido={requerido("rep_phone")}
            placeholder={
              datos.rep_reside_extranjero === true
                ? "+1 305 555 1234"
                : "0987654321"
            }
            maxLength={largoMax("rep_phone")}
          />
          {errors.rep_phone ? (
            <p className="text-red-500 text-xs mt-1">{errors.rep_phone}</p>
          ) : (
            <p className="text-gray-400 text-xs mt-1">
              Si vive fuera del Ecuador, incluya el código del país.
            </p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Ocupación
          </label>
          <input
            type="text"
            value={datos.rep_occupation}
            onChange={(e) => onChange("rep_occupation", e.target.value)}
            className={inputClass(errors, "rep_occupation")}
            data-campo={"rep_occupation"}
            data-requerido={requerido("rep_occupation")}
            maxLength={largoMax("rep_occupation")}
            placeholder="Ej: empresario"
          />
          {errors.rep_occupation && (
            <p className="text-red-500 text-xs mt-1">{errors.rep_occupation}</p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Profesión (opcional)
          </label>
          <input
            type="text"
            value={datos.rep_profession}
            onChange={(e) => onChange("rep_profession", e.target.value)}
            className={inputClass(errors, "rep_profession")}
            data-campo={"rep_profession"}
            data-requerido={requerido("rep_profession")}
            maxLength={largoMax("rep_profession")}
            placeholder="Ej: Ingeniero"
          />
          {errors["rep_profession"] && (
            <p className="text-red-500 text-xs mt-1">
              {errors["rep_profession"]}
            </p>
          )}
        </div>
      </div>
      <SeccionDireccion
        datos={datos}
        onChange={onChange}
        errors={errors}
        prefijo="rep_"
        titulo="Dirección del Representante Legal"
        numeroObligatorio={datos.rep_reside_extranjero !== true}
        permiteExtranjero
      />
      <SeccionUAFE
        datos={datos}
        onChange={onChange}
        errors={errors}
        prefijo="rep_"
        mostrarOrigenFondos={false}
        tituloFinanciero="Información Financiera del Representante Legal"
        mostrarPatrimonio={mostrarPatrimonio}
      />
    </div>
  </div>
);

// ============================================
// PREPARACIÓN DEL PAYLOAD
// ============================================
// El backend rechaza "" en fechas, números y campos con opciones fijas.
const vaciosANull = (obj) =>
  Object.fromEntries(
    Object.entries(obj).map(([k, v]) => [k, v === "" ? null : v]),
  );

// Campos que solo existen en el formulario (no en la base de datos)
const quitarCamposTemporales = (obj, p = "") => {
  const copia = { ...obj };
  delete copia[`${p}origen_fondos_lista`];
  delete copia[`${p}origen_fondos_detalle`];
  delete copia[`${p}origen_fondos_otros_check`];
  delete copia[`${p}origen_fondos_otros`];
  delete copia[`${p}forma_pago_lista`];
  delete copia[`${p}forma_pago_montos`];
  return copia;
};

// Normaliza los datos UAFE (origen de fondos, PEP, patrimonio) con un prefijo
// ("" para personas, "rep_" para el representante legal de una empresa).
const prepararUAFE = (datos, p = "") => {
  const esPep = datos[`${p}es_pep`] === "si";
  const esIndirecto = !esPep && datos[`${p}es_pep_indirecto`] === "si";
  const tienePep = esPep || esIndirecto;
  const yaNoEjerce = tienePep && !!datos[`${p}pep_ya_no_ejerce`];
  const val = (campo) => datos[`${p}${campo}`] || null;

  const rol = datos[`${p}rol_tramite`];
  const oneroso = ROLES_ONEROSOS.includes(rol);
  const gratuito = ROLES_GRATUITOS.includes(rol);
  return {
    [`${p}origen_fondos`]: oneroso
      ? construirOrigenFondosTexto(datos, p) || null
      : null,
    [`${p}valor_bien`]: oneroso ? datos[`${p}valor_bien`] || null : null,
    [`${p}forma_pago`]: oneroso ? formaPagoDe(datos, p) : null,
    [`${p}tercero_pago`]:
      oneroso && (datos[`${p}forma_pago_lista`] || []).includes("tercero")
        ? datos[`${p}tercero_pago`]
        : null,
    [`${p}donacion`]: gratuito
      ? (datos[`${p}donacion`] || [])
          .map((x) => ({
            nombres: (x.nombres || "").trim(),
            documento: (x.documento || "").trim() || null,
            parentesco: x.parentesco || null,
          }))
          .filter((x) => x.nombres || x.documento || x.parentesco)
      : null,
    [`${p}rol_tramite_otro`]:
      datos[`${p}rol_tramite`] === "otro"
        ? (datos[`${p}rol_tramite_otro`] || "").trim() || null
        : null,
    [`${p}actividad_economica_otra`]:
      datos[`${p}actividad_economica`] === "otro"
        ? (datos[`${p}actividad_economica_otra`] || "").trim() || null
        : null,
    [`${p}es_pep`]: esPep,
    [`${p}es_pep_indirecto`]: datos[`${p}es_pep`] === "no" ? esIndirecto : null,
    [`${p}pep_nombre`]: esIndirecto ? val("pep_nombre") : null,
    [`${p}pep_institucion`]: tienePep ? val("pep_institucion") : null,
    [`${p}pep_cargo`]: tienePep ? val("pep_cargo") : null,
    [`${p}pep_fecha_inicio`]: tienePep ? val("pep_fecha_inicio") : null,
    [`${p}pep_ya_no_ejerce`]: tienePep ? yaNoEjerce : null,
    [`${p}pep_fecha_fin`]: yaNoEjerce ? val("pep_fecha_fin") : null,
    [`${p}pep_relacion_tipo`]: esIndirecto ? val("pep_relacion_tipo") : null,
    [`${p}pep_grado_relacion`]: esIndirecto ? val("pep_grado_relacion") : null,
    [`${p}pep_anios_trabajo`]: null,
    [`${p}patrimonio`]: limpiarPatrimonio(datos[`${p}patrimonio`]),
  };
};

// ============================================
// VALIDACIONES
// ============================================
// El cónyuge, el representado y su cónyuge guardan sus datos SIN prefijo
// (names, email...), pero sus errores se muestran con prefijo (c_, r_, cr_)
// para no mezclarse con los del titular: se valida sin prefijo y luego se agrega.
const conPrefijo = (errores, prefijo) =>
  Object.fromEntries(
    Object.entries(errores).map(([campo, msg]) => [prefijo + campo, msg]),
  );

const CAMPOS_DIRECCION = [
  "reside_extranjero",
  "pais_residencia",
  "ciudad_residencia",
  "direccion_extranjero",
  "province",
  "canton",
  "parroquia",
  "sector",
  "main_street",
  "secondary_street",
  "number_street",
  "referencia",
];

// Copia la dirección de una persona a otra (cónyuge con la misma dirección)
const direccionDe = (datos) =>
  Object.fromEntries(CAMPOS_DIRECCION.map((c) => [c, datos[c]]));

const validarResidencia = (datos, p = "") => {
  const e = {};
  const vacio = (c) => !String(datos[`${p}${c}`] || "").trim();
  if (datos[`${p}reside_extranjero`] === true) {
    if (vacio("pais_residencia")) e[`${p}pais_residencia`] = "Requerido";
    if (vacio("ciudad_residencia")) e[`${p}ciudad_residencia`] = "Requerido";
    if (String(datos[`${p}direccion_extranjero`] || "").trim().length < 5)
      e[`${p}direccion_extranjero`] = "Escriba la dirección completa.";
  } else {
    ["province", "canton", "main_street", "secondary_street"].forEach((c) => {
      if (vacio(c)) e[`${p}${c}`] = "Requerido";
    });
  }
  return e;
};

const validarPersona = (datos, prefijo = "") => {
  const e = {};
  const p = prefijo;
  if (!datos[`${p}document_number`]) e[`${p}document_number`] = "Requerido";
  else if (
    datos[`${p}document_type`] === "cedula" &&
    !/^\d{10}$/.test(datos[`${p}document_number`])
  )
    e[`${p}document_number`] = "La cédula debe tener 10 dígitos.";
  if (!datos[`${p}names`]?.trim()) e[`${p}names`] = "Requerido";
  if (!datos[`${p}last_names`]?.trim()) e[`${p}last_names`] = "Requerido";
  if (!datos[`${p}gender`]) e[`${p}gender`] = "Requerido";
  if (!datos[`${p}birth_date`]) e[`${p}birth_date`] = "Requerido";
  if (!datos[`${p}email`]) e[`${p}email`] = "Requerido";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos[`${p}email`]))
    e[`${p}email`] = "Correo electrónico inválido.";
  if (!datos[`${p}phone`]) e[`${p}phone`] = "Requerido";
  Object.assign(e, validarResidencia(datos, p));
  if (!datos[`${p}occupation`]) e[`${p}occupation`] = "Requerido";
  return { ...validarFormato(datos, p), ...e };
};

const validarOrigenFondos = (datos, p = "") => {
  const e = {};
  const lista = datos[`${p}origen_fondos_lista`] || [];
  const detalle = datos[`${p}origen_fondos_detalle`] || {};
  if (lista.length === 0) {
    e[`${p}origen_fondos`] = "Seleccione al menos una opción.";
    return e;
  }
  ORIGENES_FONDOS.filter((o) => lista.includes(o.value) && o.detalles).forEach(
    (o) => {
      o.detalles.forEach((d) => {
        const clave = `${o.value}_${d.key}`;
        if (!(detalle[clave] || "").toString().trim())
          e[`${p}origen_fondos_${clave}`] = "Requerido";
      });
    },
  );
  return e;
};

const validarPatrimonio = (datos, p = "", obligatoria = false) => {
  const e = {};
  const pat = { ...patrimonioInicial(), ...(datos[`${p}patrimonio`] || {}) };
  const k = (c) => `${p}patrimonio_${c}`;
  const vacio = (v) => !String(v ?? "").trim();
  const empezada = (fila) => Object.values(fila).some((v) => !vacio(v));
  const faltan = (lista, mensaje) => {
    if (obligatoria && !lista.some(empezada)) e[k(mensaje[0])] = mensaje[1];
  };

  if (!pat.no_posee_inmuebles) {
    faltan(pat.inmuebles, [
      "inmuebles",
      "Agregue los inmuebles o marque que no posee.",
    ]);
    pat.inmuebles.forEach((inm, i) => {
      if (!empezada(inm)) return;
      if (vacio(inm.tipo)) e[k(`inmuebles_${i}_tipo`)] = "Requerido";
      else if (inm.tipo === "otro" && vacio(inm.especificar))
        e[k(`inmuebles_${i}_especificar`)] = "Especifique el tipo de inmueble.";
      if (vacio(inm.ciudad)) e[k(`inmuebles_${i}_ciudad`)] = "Requerido";
      if (vacio(inm.valor)) e[k(`inmuebles_${i}_valor`)] = "Requerido";
    });
  }

  if (!pat.no_posee_vehiculos) {
    faltan(pat.vehiculos, [
      "vehiculos",
      "Agregue los vehículos o marque que no posee.",
    ]);
    pat.vehiculos.forEach((veh, i) => {
      if (!empezada(veh)) return;
      if (vacio(veh.marca)) e[k(`vehiculos_${i}_marca`)] = "Requerido";
      if (!vacio(veh.placa) && !/^[A-Z0-9-]{5,10}$/i.test(veh.placa.trim()))
        e[k(`vehiculos_${i}_placa`)] = "Placa inválida.";
      if (vacio(veh.valor)) e[k(`vehiculos_${i}_valor`)] = "Requerido";
    });
  }

  if (!pat.no_posee_inversiones) {
    const inversiones = inversionesComoLista(pat.inversiones);
    faltan(inversiones, [
      "inversiones",
      "Agregue las inversiones, pólizas o fideicomisos o marque que no posee.",
    ]);
    inversiones.forEach((inv, i) => {
      if (!empezada(inv)) return;
      if (vacio(inv.descripcion))
        e[k(`inversiones_${i}_descripcion`)] = "Requerido";
    });
  }

  if (!pat.no_posee_acciones) {
    const acciones = pat.acciones || [];
    faltan(acciones, [
      "acciones",
      "Agregue las inversiones o marque que no posee.",
    ]);
    acciones.forEach((acc, i) => {
      if (!empezada(acc)) return;
      if (vacio(acc.entidad)) e[k(`acciones_${i}_entidad`)] = "Requerido";
      if (vacio(acc.monto)) e[k(`acciones_${i}_monto`)] = "Requerido";
    });
  }
  return e;
};

const validarDatosPEP = (datos, p = "", esIndirecto = false) => {
  const e = {};
  if (!datos[`${p}pep_cargo`]) e[`${p}pep_cargo`] = "Requerido";
  if (!datos[`${p}pep_institucion`]) e[`${p}pep_institucion`] = "Requerido";
  if (!datos[`${p}pep_fecha_inicio`]) e[`${p}pep_fecha_inicio`] = "Requerido";
  if (datos[`${p}pep_ya_no_ejerce`]) {
    if (!datos[`${p}pep_fecha_fin`]) e[`${p}pep_fecha_fin`] = "Requerido";
    else if (
      datos[`${p}pep_fecha_inicio`] &&
      datos[`${p}pep_fecha_fin`] < datos[`${p}pep_fecha_inicio`]
    )
      e[`${p}pep_fecha_fin`] = "No puede ser anterior a la fecha de inicio.";
  }
  if (esIndirecto) {
    if (!datos[`${p}pep_nombre`]) e[`${p}pep_nombre`] = "Requerido";
    if (!datos[`${p}pep_relacion_tipo`])
      e[`${p}pep_relacion_tipo`] = "Requerido";
    if (!datos[`${p}pep_grado_relacion`])
      e[`${p}pep_grado_relacion`] = "Requerido";
  }
  return e;
};

const validarPago = (datos, p = "") => {
  const e = {};
  const valor = parseFloat(datos[`${p}valor_bien`]);
  if (!(valor > 0)) e[`${p}valor_bien`] = "Escriba el valor del bien.";
  const lista = datos[`${p}forma_pago_lista`] || [];
  if (lista.length === 0) {
    e[`${p}forma_pago`] = "Seleccione cómo se paga el bien.";
    return e;
  }
  if (lista.includes("tercero")) {
    const t = datos[`${p}tercero_pago`] || {};
    const numero = (t.numero_documento || "").trim().toUpperCase();
    if ((t.nombre || "").trim().length < 3)
      e[`${p}tercero_nombre`] =
        "Escriba el nombre o la razón social de quien paga.";
    if (!t.tipo_documento)
      e[`${p}tercero_tipo_documento`] = "Seleccione el tipo de documento.";
    else if (t.tipo_documento === "cedula" && !/^\d{10}$/.test(numero))
      e[`${p}tercero_numero_documento`] = "La cédula debe tener 10 dígitos.";
    else if (t.tipo_documento === "ruc" && !/^\d{13}$/.test(numero))
      e[`${p}tercero_numero_documento`] = "El RUC debe tener 13 dígitos.";
    else if (
      t.tipo_documento === "pasaporte" &&
      !/^[A-Z0-9]{6,13}$/.test(numero)
    )
      e[`${p}tercero_numero_documento`] =
        "El pasaporte debe tener entre 6 y 13 letras o números.";
  }
  if (lista.length > 1) {
    const montos = datos[`${p}forma_pago_montos`] || {};
    lista.forEach((f) => {
      if (!(parseFloat(montos[f]) > 0))
        e[`${p}forma_pago_${f}`] = "Escriba el monto.";
    });
    const suma = lista.reduce((t, f) => t + (parseFloat(montos[f]) || 0), 0);
    if (valor > 0 && !Object.keys(e).length && Math.abs(suma - valor) > 1)
      e[`${p}forma_pago`] =
        "Los montos de la forma de pago deben sumar el valor del bien.";
  }
  return e;
};

const validarDonacion = (datos, p = "") => {
  const e = {};
  const personas = datos[`${p}donacion`] || [];
  if (personas.length === 0) {
    e[`${p}donacion`] = "Agregue al menos una persona.";
    return e;
  }
  personas.forEach((x, i) => {
    if ((x.nombres || "").trim().length < 3)
      e[`${p}donacion_${i}_nombres`] = "Requerido";
    if (!x.parentesco) e[`${p}donacion_${i}_parentesco`] = "Requerido";
  });
  return e;
};

// Calidad en el trámite: compraventa (pago y origen de fondos), donación u otra
const validarRol = (datos, p = "") => {
  const rol = datos[`${p}rol_tramite`];
  if (!rol) return { [`${p}rol_tramite`]: "Requerido" };
  if (rol === "otro")
    return (datos[`${p}rol_tramite_otro`] || "").trim()
      ? {}
      : { [`${p}rol_tramite_otro`]: "Describa la forma en la que participa." };
  if (ROLES_GRATUITOS.includes(rol)) return validarDonacion(datos, p);
  return { ...validarOrigenFondos(datos, p), ...validarPago(datos, p) };
};

const validarUAFE = (
  datos,
  prefijo = "",
  validarOrigen = false,
  patrimonioObligatorio = false,
) => {
  let e = {};
  const p = prefijo;
  if (!datos[`${p}actividad_economica`])
    e[`${p}actividad_economica`] = "Requerido";
  else if (
    datos[`${p}actividad_economica`] === "otro" &&
    !(datos[`${p}actividad_economica_otra`] || "").trim()
  )
    e[`${p}actividad_economica_otra`] = "Especifique su actividad.";
  if (!datos[`${p}ingreso_mensual`]) e[`${p}ingreso_mensual`] = "Requerido";
  if (validarOrigen) e = { ...e, ...validarRol(datos, p) };
  if (!datos[`${p}es_pep`]) e[`${p}es_pep`] = "Requerido";
  if (datos[`${p}es_pep`] === "si")
    e = { ...e, ...validarDatosPEP(datos, p, false) };
  if (datos[`${p}es_pep`] === "no") {
    if (!datos[`${p}es_pep_indirecto`]) e[`${p}es_pep_indirecto`] = "Requerido";
    if (datos[`${p}es_pep_indirecto`] === "si")
      e = { ...e, ...validarDatosPEP(datos, p, true) };
  }
  return {
    ...e,
    ...(patrimonioObligatorio ? validarPatrimonio(datos, p, true) : {}),
  };
};

const validarSocios = (datos) => {
  const e = {};
  if (!datos.controlada_supercias) {
    e.controlada_supercias = "Requerido";
    return e;
  }
  const controlada = datos.controlada_supercias === "si";
  const modalidad = controlada ? datos.socios_modalidad : "lista";

  if (!modalidad) {
    e.socios_modalidad = "Elija cómo va a informar los socios o accionistas.";
    return e;
  }
  if (modalidad === "anexo") {
    if (!datos.anexo_socios_base64)
      e.anexo_socios = "Adjunte la nómina en PDF.";
    return e;
  }
  if (modalidad === "autorizacion") {
    if (!datos.autoriza_consulta_supercias)
      e.autoriza_consulta_supercias = "Debe marcar la autorización.";
    return e;
  }

  const socios = (datos.socios || []).filter(
    (s) => s.nombres.trim() || s.numero_documento.trim(),
  );
  (datos.socios || []).forEach((s, i) => {
    const tieneAlgo = s.nombres.trim() || s.numero_documento.trim();
    if (!tieneAlgo) return;
    if (!s.nombres.trim()) e[`socios_${i}_nombres`] = "Requerido";
    const num = s.numero_documento.trim();
    if (!controlada && !num) e[`socios_${i}_numero_documento`] = "Requerido";
    if (num && s.tipo_documento === "cedula" && !/^\d{10}$/.test(num))
      e[`socios_${i}_numero_documento`] = "La cédula debe tener 10 dígitos.";
  });
  if (socios.length === 0) e.socios = "Ingrese al menos un socio o accionista.";
  return e;
};

// NIT, EIN, CIF...: letras, números, puntos y guiones
const PATRON_ID_EXTRANJERA = /^[A-Z0-9][A-Z0-9.-]{1,28}[A-Z0-9]$/;

const validarEmpresa = (datos, patrimonioObligatorio = false) => {
  const e = {};
  const extranjera = datos.es_extranjera === true;
  if (!datos.ruc) e.ruc = "Requerido";
  else if (extranjera) {
    if (!PATRON_ID_EXTRANJERA.test(datos.ruc.trim().toUpperCase()))
      e.ruc =
        "Escriba la identificación fiscal con letras, números, puntos o guiones (de 3 a 30).";
  } else if (!/^\d{13}$/.test(datos.ruc))
    e.ruc = "El RUC debe tener 13 dígitos.";
  if (!datos.razon_social?.trim()) e.razon_social = "Requerido";
  if (!datos.email) e.email = "Requerido";
  if (!datos.phone) e.phone = "Requerido";
  if (extranjera) {
    if (!datos.pais_domicilio) e.pais_domicilio = "Requerido";
    if (!(datos.ciudad_domicilio || "").trim())
      e.ciudad_domicilio = "Requerido";
    if ((datos.direccion_extranjero || "").trim().length < 5)
      e.direccion_extranjero = "Escriba la dirección completa.";
  } else {
    if (!datos.province) e.province = "Requerido";
    if (!datos.canton) e.canton = "Requerido";
    if (!datos.main_street) e.main_street = "Requerido";
    if (!datos.secondary_street) e.secondary_street = "Requerido";
    if (!datos.number_street) e.number_street = "Requerido";
  }
  if (!datos.actividad_empresa?.trim()) e.actividad_empresa = "Requerido";
  if (!datos.ingreso_mensual) e.ingreso_mensual = "Requerido";
  if (!datos.egreso_mensual) e.egreso_mensual = "Requerido";
  const errorsOrigen = validarRol(datos, "");
  if (errorsOrigen.rol_tramite_otro)
    errorsOrigen.rol_tramite_otro =
      "Describa la forma en la que participa la empresa.";
  const errorsSocios = validarSocios(datos);
  const errorsPatrimonio = patrimonioObligatorio
    ? validarPatrimonio(datos, "", true)
    : {};
  const errorsRep = validarPersona(datos, "rep_");
  // La empresa exige número en la dirección del representante (backend)
  if (datos.rep_reside_extranjero !== true && !datos.rep_number_street)
    errorsRep.rep_number_street = "Requerido";
  if (!datos.rep_position) errorsRep.rep_position = "Requerido";
  const errorsRepUAFE = validarUAFE(
    datos,
    "rep_",
    false,
    patrimonioObligatorio,
  );
  const formatoEmpresa = Object.fromEntries(
    Object.entries(validarFormato(datos, "")).filter(
      ([k]) => !k.startsWith("rep_"),
    ),
  );
  return {
    ...formatoEmpresa,
    ...e,
    ...errorsOrigen,
    ...errorsPatrimonio,
    ...errorsSocios,
    ...errorsRep,
    ...errorsRepUAFE,
  };
};

// ============================================
// PÁGINA PRINCIPAL
// ============================================
// Campos de identidad que se precargan al "Actualizar" (la parte UAFE va vacía)
const IDENTIDAD_PERSONA = [
  "document_type",
  "document_number",
  "names",
  "last_names",
  "gender",
  "marital_status",
  "nationality",
  "birth_date",
  "email",
  "phone",
  "reside_extranjero",
  "pais_residencia",
  "ciudad_residencia",
  "direccion_extranjero",
  "province",
  "canton",
  "parroquia",
  "sector",
  "main_street",
  "secondary_street",
  "number_street",
  "referencia",
  "occupation",
  "profession",
];
const IDENTIDAD_EMPRESA = [
  "ruc",
  "es_extranjera",
  "pais_domicilio",
  "ciudad_domicilio",
  "direccion_extranjero",
  "razon_social",
  "email",
  "phone",
  "province",
  "canton",
  "parroquia",
  "sector",
  "main_street",
  "secondary_street",
  "number_street",
  "referencia",
  "rep_position",
  ...IDENTIDAD_PERSONA.filter((c) => c !== "marital_status").map(
    (c) => `rep_${c}`,
  ),
];

// Lo que también se precarga de la última declaración (el resto del trámite va vacío)
const PRECARGA_UAFE = [
  "actividad_economica",
  "actividad_economica_otra",
  "empresa_trabajo",
  "ingreso_mensual",
  "es_pep",
  "es_pep_indirecto",
  "pep_nombre",
  "pep_institucion",
  "pep_fecha_inicio",
  "pep_cargo",
  "pep_grado_relacion",
  "pep_relacion_tipo",
  "pep_ya_no_ejerce",
  "pep_fecha_fin",
];
const PRECARGA_PERSONA = [...IDENTIDAD_PERSONA, ...PRECARGA_UAFE];
const PRECARGA_EMPRESA = [
  ...IDENTIDAD_EMPRESA,
  "actividad_empresa",
  "ingreso_mensual",
  "egreso_mensual",
  ...PRECARGA_UAFE.map((c) => `rep_${c}`),
];

const precargar = (base, datos, campos) => {
  if (!datos) return base;
  const r = { ...base };
  campos.forEach((c) => {
    if (datos[c] === undefined || datos[c] === null) return;
    r[c] = typeof datos[c] === "boolean" ? datos[c] : String(datos[c]);
  });
  return r;
};

const MAX_REPRESENTADOS = 20;

// El cónyuge que comparte la situación patrimonial recibe una copia, marcada
const patrimonioCompartido = (pat) => {
  const limpio = limpiarPatrimonio(pat);
  return limpio ? { ...limpio, compartida_con_conyuge: true } : null;
};
const nombreDe = (d) =>
  [d.names, d.last_names].filter((x) => (x || "").trim()).join(" ");

let siguienteClave = 0;
const representadoInicial = () => ({
  clave: (siguienteClave += 1),
  datos: personaInicial(),
  conyugue: personaInicial(),
  mismaDir: true,
  sociedadConyugal: null,
});

const representadoVacio = (r) =>
  !r.datos.document_number.trim() &&
  !r.datos.names.trim() &&
  !r.datos.last_names.trim();

// Errores de una persona sin su prefijo (c_names -> names)
const erroresDe = (errors, prefijo) =>
  Object.fromEntries(
    Object.entries(errors)
      .filter(([k]) => k.startsWith(prefijo))
      .map(([k, v]) => [k.slice(prefijo.length), v]),
  );

const tipoDocumento = (doc) =>
  /^\d{10}$/.test(doc || "") ? "cedula" : "pasaporte";

const FormularioRegistro = ({
  tipo = null, // "persona" | "empresa"; null = el usuario elige
  documento = "", // cédula/pasaporte del titular o RUC de la empresa
  documentoFijo = false,
  datosIniciales = null, // identidad para precargar: {titular, conyugue} o {empresa}
  tipoDocumento: tipoDocumentoFijo = null, // cedula o pasaporte (viene del link)
  onEnviar, // async (payload) => void; lanza Error(mensaje) si falla
  encabezado = true, // logo y título de la notaría
  textoBoton = "Enviar mis datos",
  onCancelar = null,
  patrimonioObligatorio = false, // calificado con riesgo medio alto o mayor
  // Solo el personal de la notaría ve por qué es obligatoria; el cliente nunca
  // debe enterarse de su calificación
  mostrarAvisoRiesgo = false,
}) => {
  const inicioRef = useRef(null);
  const [tipoRegistro, setTipoRegistro] = useState(tipo || "persona");
  const [calidadParticipacion, setCalidadParticipacion] = useState("");
  const [representadoEsConyugue, setRepresentadoEsConyugue] = useState(null);
  const [titular, setTitular] = useState(() => {
    const base = precargar(
      personaInicial(),
      datosIniciales?.titular,
      PRECARGA_PERSONA,
    );
    if (documento && tipo !== "empresa") {
      base.document_number = documento;
      base.document_type =
        tipoDocumentoFijo ||
        datosIniciales?.titular?.document_type ||
        tipoDocumento(documento);
    }
    return base;
  });
  const [conyugue, setConyugue] = useState(() =>
    precargar(personaInicial(), datosIniciales?.conyugue, PRECARGA_PERSONA),
  );
  const [representados, setRepresentados] = useState(() => [
    representadoInicial(),
  ]);
  const [empresa, setEmpresa] = useState(() => {
    const base = precargar(
      empresaInicial(),
      datosIniciales?.empresa,
      PRECARGA_EMPRESA,
    );
    if (documento && tipo === "empresa") {
      base.ruc = documento;
      if (tipoDocumentoFijo)
        base.es_extranjera = tipoDocumentoFijo === "extranjera";
    }
    return base;
  });
  const [mismaDir, setMismaDir] = useState(!datosIniciales?.conyugue);
  const [sociedadConyugal, setSociedadConyugal] = useState(null);
  const reglas = useReglasRiesgo();
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [aceptaPrivacidad, setAceptaPrivacidad] = useState(false);
  const [aceptaCondiciones, setAceptaCondiciones] = useState(false);
  const [modalCondiciones, setModalCondiciones] = useState(false);

  const subir = () =>
    inicioRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  // Lleva al campo con error (desde el resumen de errores)
  const irAlCampo = (campo) => {
    // c_, r0_, cr0_: los campos de esas personas están dentro de su bloque
    const prefijo = (campo.match(/^(cr\d+_|c_|r\d+_)/) || [""])[0];
    const selector = prefijo
      ? `[data-prefijo="${prefijo}"] [data-campo="${CSS.escape(campo.slice(prefijo.length))}"]`
      : `[data-campo="${CSS.escape(campo)}"]`;
    const el =
      inicioRef.current?.querySelector(selector) ||
      inicioRef.current?.querySelector(`[data-campo="${CSS.escape(campo)}"]`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus?.({ preventScroll: true });
    }
  };

  const esCasadoTitular = tienePareja(titular.marital_status);
  const titularConyugueComparece = titular.conyugue_comparece !== false;

  // Sincronizar dirección del cónyuge del titular
  const direccionTitular = JSON.stringify(direccionDe(titular));
  useEffect(() => {
    if (
      mismaDir &&
      esCasadoTitular &&
      calidadParticipacion &&
      calidadParticipacion !== "representando"
    ) {
      setConyugue((prev) => ({ ...prev, ...JSON.parse(direccionTitular) }));
    }
  }, [mismaDir, esCasadoTitular, calidadParticipacion, direccionTitular]);

  const handleTitularChange = (field, value) => {
    setTitular((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: "" }));
  };
  const handleConyugueChange = (field, value) => {
    setConyugue((prev) => ({ ...prev, [field]: value }));
    if (errors[`c_${field}`])
      setErrors((prev) => ({ ...prev, [`c_${field}`]: "" }));
  };
  // Representados: cada uno con sus datos y los de su cónyuge
  const cambiarRepresentado = (i, parte, field, value) => {
    setRepresentados((prev) =>
      prev.map((r, j) =>
        j === i ? { ...r, [parte]: { ...r[parte], [field]: value } } : r,
      ),
    );
    const clave = `${parte === "datos" ? "r" : "cr"}${i}_${field}`;
    if (errors[clave]) setErrors((prev) => ({ ...prev, [clave]: "" }));
  };
  const toggleMismaDirRepresentado = (i) =>
    setRepresentados((prev) =>
      prev.map((r, j) => (j === i ? { ...r, mismaDir: !r.mismaDir } : r)),
    );
  const elegirSociedadRepresentado = (i, valor) => {
    setRepresentados((prev) =>
      prev.map((r, j) => (j === i ? { ...r, sociedadConyugal: valor } : r)),
    );
    setErrors((prev) => ({ ...prev, [`cr${i}_sociedad_conyugal`]: "" }));
  };
  const elegirSociedadConyugal = (valor) => {
    setSociedadConyugal(valor);
    setErrors((prev) => ({ ...prev, c_sociedad_conyugal: "" }));
  };
  const agregarRepresentado = () =>
    setRepresentados((prev) =>
      prev.length >= MAX_REPRESENTADOS
        ? prev
        : [...prev, representadoInicial()],
    );
  const quitarRepresentado = (i) => {
    setRepresentados((prev) => prev.filter((_, j) => j !== i));
    // Los errores van por posición: se limpian para no mostrarlos en otro
    setErrors((prev) =>
      Object.fromEntries(
        Object.entries(prev).filter(([k]) => !/^(cr|r)\d+_/.test(k)),
      ),
    );
  };
  // ¿Uno de los representados es su cónyuge? (solo si el titular está casado)
  const representaConyuge =
    calidadParticipacion === "propios_y_representando" &&
    esCasadoTitular &&
    representadoEsConyugue === true;
  // Si representa a su cónyuge, puede no haber más representados
  const minimoRepresentados = representaConyuge ? 0 : 1;
  const conyugeDelRepresentado = (r) =>
    r.mismaDir ? { ...r.conyugue, ...direccionDe(r.datos) } : r.conyugue;
  // Situación patrimonial: solo en los casos de riesgo (o si el backend la pidió)
  const conErrorPatrimonio = (p) =>
    Object.keys(errors).some(
      (k) => k.startsWith(`${p}patrimonio_`) && errors[k],
    );
  const pidePatrimonio = (motivos, p) =>
    motivos.length > 0 || conErrorPatrimonio(p);
  const patTitular = pidePatrimonio(
    motivosPersona(titular, titular, reglas, patrimonioObligatorio),
    "",
  );
  const patConyuge = pidePatrimonio(
    motivosPersona(conyugue, representaConyuge ? conyugue : titular, reglas),
    "c_",
  );
  const patRepresentado = (r) => motivosPersona(r.datos, r.datos, reglas);
  const patDe = representados.map((r, i) => ({
    r: pidePatrimonio(patRepresentado(r), `r${i}_`),
    cr: pidePatrimonio(
      motivosPersona(conyugeDelRepresentado(r), r.datos, reglas),
      `cr${i}_`,
    ),
  }));
  const patEmpresa = pidePatrimonio(
    motivosEmpresa(empresa, reglas, patrimonioObligatorio),
    "",
  );
  // La sociedad conyugal solo se pregunta si el otro también declara su patrimonio
  const preguntaSociedad = patConyuge && patTitular;
  const usaSociedad = preguntaSociedad && sociedadConyugal === true;

  const handleEmpresaChange = (field, value) => {
    setEmpresa((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: "" }));
  };

  const validar = () => {
    let e = {};
    if (tipoRegistro === "empresa") {
      e = { ...e, ...validarEmpresa(empresa, patEmpresa) };
    } else {
      if (!calidadParticipacion) e.calidadParticipacion = "Requerido";

      // Validar titular siempre
      e = { ...e, ...validarPersona(titular) };
      e = {
        ...e,
        ...validarUAFE(titular, "", true, patTitular),
      };
      if (
        calidadParticipacion === "propios_derechos" ||
        calidadParticipacion === "propios_y_representando"
      ) {
        if (!titular.marital_status) e.marital_status = "Requerido";
      }

      // Cónyuge del titular
      if (
        (calidadParticipacion === "propios_derechos" ||
          calidadParticipacion === "propios_y_representando") &&
        esCasadoTitular &&
        titularConyugueComparece
      ) {
        {
          // Si es uno de los representados, también declara su rol en el trámite
          const errC = {
            ...conPrefijo(validarPersona(conyugue), "c_"),
            ...conPrefijo(
              validarUAFE(
                conyugue,
                "",
                representaConyuge,
                patConyuge &&
                  (preguntaSociedad ? sociedadConyugal === false : true),
              ),
              "c_",
            ),
          };
          if (mismaDir) CAMPOS_DIRECCION.forEach((c) => delete errC[`c_${c}`]);
          if (preguntaSociedad && sociedadConyugal === null)
            errC.c_sociedad_conyugal = "Requerido";
          e = { ...e, ...errC };
        }
      }

      // Validar representado
      if (
        calidadParticipacion === "representando" ||
        calidadParticipacion === "propios_y_representando"
      ) {
        if (
          calidadParticipacion === "propios_y_representando" &&
          esCasadoTitular &&
          representadoEsConyugue === null
        )
          e.representadoEsConyugue = "Requerido";
        if (representados.length < minimoRepresentados)
          e.representados = "Agregue los datos de al menos un representado.";

        representados.forEach((r, n) => {
          e = {
            ...e,
            ...conPrefijo(validarPersona(r.datos), `r${n}_`),
            ...conPrefijo(validarUAFE(r.datos, "", true, patDe[n].r), `r${n}_`),
          };
          if (!r.datos.marital_status) e[`r${n}_marital_status`] = "Requerido";
          if (
            tienePareja(r.datos.marital_status) &&
            r.datos.conyugue_comparece !== false
          ) {
            const pregunta = patDe[n].cr && patDe[n].r;
            const errCR = conPrefijo(
              {
                ...validarPersona(conyugeDelRepresentado(r)),
                ...validarUAFE(
                  r.conyugue,
                  "",
                  false,
                  patDe[n].cr &&
                    (pregunta ? r.sociedadConyugal === false : true),
                ),
              },
              `cr${n}_`,
            );
            if (pregunta && r.sociedadConyugal === null)
              errCR[`cr${n}_sociedad_conyugal`] = "Requerido";
            e = { ...e, ...errCR };
          }
        });
        const docs = [
          titular.document_number,
          ...representados.map((r) => r.datos.document_number),
        ].map((d) =>
          String(d || "")
            .trim()
            .toUpperCase(),
        );
        representados.forEach((r, n) => {
          const d = docs[n + 1];
          if (d && docs.indexOf(d) !== n + 1)
            e[`r${n}_document_number`] =
              "Este documento ya está en el formulario.";
        });
      }
    }
    if (!aceptaPrivacidad)
      e.privacidad = "Debe aceptar el tratamiento de sus datos.";
    if (!aceptaCondiciones)
      e.condiciones = "Debe aceptar las condiciones jurídicas.";
    return e;
  };

  const prepararPersona = (datos) => {
    const base = { ...vaciosANull(datos), ...prepararUAFE(datos, "") };
    if (datos.conyugue_comparece !== false)
      base.razon_exclusion_conyugue = null;
    return quitarCamposTemporales(base, "");
  };

  // Campos con error, en el orden en que aparecen en el formulario
  const camposConError = Object.entries(errors).filter(
    ([k, v]) => v && k !== "general",
  );

  const handleSubmit = async () => {
    const e = validar();
    if (Object.keys(e).length > 0) {
      setErrors(e);
      subir();
      return;
    }
    setLoading(true);
    try {
      let payload;
      if (tipoRegistro === "empresa") {
        const esControlada = empresa.controlada_supercias === "si";
        const modalidad = esControlada ? empresa.socios_modalidad : "lista";
        const sociosValidos =
          modalidad === "lista"
            ? (empresa.socios || [])
                .filter((x) => x.nombres.trim() || x.numero_documento.trim())
                .map((x) => ({
                  nombres: x.nombres.trim(),
                  tipo_documento: x.tipo_documento,
                  numero_documento: x.numero_documento.trim() || null,
                  porcentaje: x.porcentaje === "" ? null : x.porcentaje,
                }))
            : [];

        let empresaPrep = {
          ...vaciosANull(empresa),
          ...prepararUAFE(empresa, "rep_"),
          ...prepararUAFE(empresa, ""),
          rep_rol_tramite: null,
          rep_origen_fondos: null,
          rep_patrimonio: patEmpresa
            ? limpiarPatrimonio(empresa.rep_patrimonio)
            : null,
          patrimonio: patEmpresa ? limpiarPatrimonio(empresa.patrimonio) : null,
          controlada_supercias: esControlada,
          socios_modalidad: modalidad,
          socios: sociosValidos,
          autoriza_consulta_supercias:
            modalidad === "autorizacion" &&
            !!empresa.autoriza_consulta_supercias,
          referencia_supercias: null,
          anexo_socios_base64:
            modalidad === "anexo" ? empresa.anexo_socios_base64 || null : null,
          anexo_socios_nombre:
            modalidad === "anexo" ? empresa.anexo_socios_nombre || null : null,
        };
        empresaPrep = quitarCamposTemporales(empresaPrep, "rep_");
        empresaPrep = quitarCamposTemporales(empresaPrep, "");

        payload = {
          tipo: "empresa",
          empresa: empresaPrep,
          acepta_condiciones: aceptaCondiciones,
          acepta_privacidad: aceptaPrivacidad,
        };
      } else {
        const titularPrep = prepararPersona(titular, titular.es_pep);
        if (!patTitular) titularPrep.patrimonio = null;
        let conyuguePrep = null;
        const prepararConyuge = () => {
          const c = {
            ...prepararPersona(conyugue, conyugue.es_pep),
            marital_status: titular.marital_status,
            partner_document_number: titular.document_number,
            sociedad_conyugal: preguntaSociedad ? sociedadConyugal : null,
          };
          if (!patConyuge) c.patrimonio = null;
          else if (usaSociedad)
            c.patrimonio = patrimonioCompartido(titular.patrimonio);
          return c;
        };

        if (
          (calidadParticipacion === "propios_derechos" ||
            calidadParticipacion === "propios_y_representando") &&
          esCasadoTitular &&
          titularConyugueComparece
        ) {
          if (!representaConyuge) {
            conyuguePrep = prepararConyuge();
            titularPrep.partner_document_number = conyugue.document_number;
          }
        }

        let representadosPrep = [];
        if (
          calidadParticipacion === "representando" ||
          calidadParticipacion === "propios_y_representando"
        ) {
          if (representaConyuge) {
            // El cónyuge del titular es uno de los representados
            conyuguePrep = prepararConyuge();
            titularPrep.partner_document_number = conyugue.document_number;
          }
          representadosPrep = representados.map((r, i) => {
            const representadoPrep = prepararPersona(r.datos, r.datos.es_pep);
            if (!patDe[i].r) representadoPrep.patrimonio = null;
            let conyugueRepresentadoPrep = null;
            if (
              tienePareja(r.datos.marital_status) &&
              r.datos.conyugue_comparece !== false
            ) {
              const conyugeR = conyugeDelRepresentado(r);
              const pregunta = patDe[i].cr && patDe[i].r;
              conyugueRepresentadoPrep = {
                ...prepararPersona(conyugeR, conyugeR.es_pep),
                marital_status: r.datos.marital_status,
                partner_document_number: r.datos.document_number,
                sociedad_conyugal: pregunta ? r.sociedadConyugal : null,
              };
              if (!patDe[i].cr) conyugueRepresentadoPrep.patrimonio = null;
              else if (pregunta && r.sociedadConyugal === true)
                conyugueRepresentadoPrep.patrimonio = patrimonioCompartido(
                  r.datos.patrimonio,
                );
              representadoPrep.partner_document_number =
                conyugeR.document_number;
            }
            return {
              representado: representadoPrep,
              conyugue_representado: conyugueRepresentadoPrep,
            };
          });
        }

        payload = {
          tipo: "persona",
          calidad_participacion: calidadParticipacion,
          representado_es_conyugue:
            calidadParticipacion === "propios_y_representando"
              ? representaConyuge
              : null,
          titular: titularPrep,
          conyugue: conyuguePrep,
          representados: representadosPrep,
          acepta_condiciones: aceptaCondiciones,
          acepta_privacidad: aceptaPrivacidad,
        };
      }

      await onEnviar(payload);
    } catch (err) {
      const porCampo = {};
      (err?.errores || []).forEach(({ campo, mensaje }) => {
        if (campo) porCampo[campo] = mensaje;
      });
      setErrors({
        ...porCampo,
        general:
          err?.message || "Error al guardar los datos. Intente nuevamente.",
      });
      subir();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div ref={inicioRef} className="form-registro scroll-mt-4">
      <div className="max-w-2xl mx-auto">
        {/* ENCABEZADO */}
        {encabezado && (
          <div className="text-center mb-8">
            <img
              src="/logo.svg"
              alt="Notaría Vigésimo Segunda"
              className="h-20 mx-auto mb-4 object-contain"
              onError={(e) => {
                e.target.style.display = "none";
              }}
            />
            <h1 className="text-xl font-bold text-gray-900 uppercase">
              Notaría Vigésimo Segunda del Cantón Quito
            </h1>
            <p className="text-sm text-gray-700 mt-2 font-medium leading-relaxed">
              {TEXTO_ENCABEZADO}
            </p>
          </div>
        )}

        {(errors.general || camposConError.length > 0) && (
          <div
            role="alert"
            className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm"
          >
            <p className="font-medium">
              {errors.general ||
                (camposConError.length === 1
                  ? "Revise el campo marcado en rojo:"
                  : `Revise los ${camposConError.length} campos marcados en rojo:`)}
            </p>
            {camposConError.length > 0 && (
              <ul className="mt-2 space-y-1 list-disc ml-5">
                {camposConError.map(([campo, mensaje]) => (
                  <li key={campo}>
                    <button
                      type="button"
                      onClick={() => irAlCampo(campo)}
                      className="text-left hover:underline"
                    >
                      <strong>
                        {campo === "condiciones"
                          ? "Condiciones jurídicas"
                          : campo === "privacidad"
                            ? "Protección de datos personales"
                            : nombreCampo(campo, tipoRegistro === "empresa")}
                        :
                      </strong>{" "}
                      {mensaje === "Requerido"
                        ? "Este campo es obligatorio."
                        : mensaje}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="space-y-6">
          {/* MODAL CONDICIONES */}
          {modalCondiciones && (
            <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4">
              <div className="bg-white rounded-xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
                <div className="p-6">
                  <div className="flex justify-between items-center mb-4">
                    <h2 className="text-lg font-bold text-gray-900">
                      Condiciones jurídicas, declaraciones y autorización
                    </h2>
                    <button
                      onClick={() => setModalCondiciones(false)}
                      className="text-gray-400 hover:text-gray-600 text-2xl font-bold"
                    >
                      ×
                    </button>
                  </div>
                  <div className="text-sm text-gray-700 space-y-4 leading-relaxed">
                    {CONDICIONES_JURIDICAS.map((c) => (
                      <div key={c.numero}>
                        <p className="font-semibold text-gray-900">
                          {c.numero}.- {c.titulo}
                        </p>
                        <p className="text-justify">{c.texto}</p>
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={() => {
                      setAceptaCondiciones(true);
                      setModalCondiciones(false);
                    }}
                    className="mt-6 w-full py-2 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-lg transition-colors"
                  >
                    He leído y acepto estas condiciones
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TOGGLE PERSONA / EMPRESA (solo si quien abre el formulario no lo fijó) */}
          {!tipo && (
            <div className="bg-white rounded-xl shadow-sm p-6">
              <label className="block text-sm font-medium text-gray-700 mb-3">
                ¿Cómo va a participar en el trámite?
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setTipoRegistro("persona");
                    setErrors({});
                  }}
                  className={`p-4 rounded-lg border-2 text-left transition-colors ${tipoRegistro === "persona" ? "border-blue-500 bg-blue-50" : "border-gray-200 hover:border-gray-300"}`}
                >
                  <div className="text-2xl mb-1"></div>
                  <div className="font-semibold text-gray-900 text-sm">
                    Persona Natural
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    Como individuo
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTipoRegistro("empresa");
                    setErrors({});
                  }}
                  className={`p-4 rounded-lg border-2 text-left transition-colors ${tipoRegistro === "empresa" ? "border-blue-500 bg-blue-50" : "border-gray-200 hover:border-gray-300"}`}
                >
                  <div className="text-2xl mb-1"></div>
                  <div className="font-semibold text-gray-900 text-sm">
                    Persona Jurídica
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    En representación de una empresa
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* PERSONA NATURAL */}
          {tipoRegistro === "persona" && (
            <>
              {/* CALIDAD DE PARTICIPACIÓN */}
              <div className="bg-white rounded-xl shadow-sm p-6 space-y-3">
                <label className="requerido block text-sm font-medium text-gray-700">
                  Calidad en la que participa en el trámite
                </label>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCalidadParticipacion("propios_derechos");
                      setErrors({});
                    }}
                    className={`p-4 rounded-lg border-2 text-left transition-colors ${calidadParticipacion === "propios_derechos" ? "border-blue-500 bg-blue-50" : "border-gray-200 hover:border-gray-300"}`}
                  >
                    <div className="font-semibold text-gray-900 text-sm">
                      Por sus propios derechos
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCalidadParticipacion("representando");
                      setErrors({});
                    }}
                    className={`p-4 rounded-lg border-2 text-left transition-colors ${calidadParticipacion === "representando" ? "border-blue-500 bg-blue-50" : "border-gray-200 hover:border-gray-300"}`}
                  >
                    <div className="font-semibold text-gray-900 text-sm">
                      Representando a:
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      Mandatario, apoderado, representante
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCalidadParticipacion("propios_y_representando");
                      setErrors({});
                    }}
                    className={`p-4 rounded-lg border-2 text-left transition-colors ${calidadParticipacion === "propios_y_representando" ? "border-blue-500 bg-blue-50" : "border-gray-200 hover:border-gray-300"}`}
                  >
                    <div className="font-semibold text-gray-900 text-sm">
                      Por sus propios derechos y representando a:
                    </div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      Comparece en doble calidad
                    </div>
                  </button>
                </div>
                {errors.calidadParticipacion && (
                  <p className="text-red-500 text-xs">
                    {errors.calidadParticipacion}
                  </p>
                )}
              </div>

              {/* DATOS DEL COMPARECIENTE */}
              {calidadParticipacion && (
                <FormularioPersona
                  titulo={
                    calidadParticipacion === "propios_derechos"
                      ? "Sus datos personales"
                      : "Datos del Apoderado, Mandatario, Representante (quien firma)"
                  }
                  datos={titular}
                  onChange={handleTitularChange}
                  errors={errors}
                  documentoFijo={documentoFijo}
                  mostrarEstadoCivil={true}
                  mostrarRolTramite={true}
                  mostrarPatrimonio={patTitular}
                  avisoPatrimonio={mostrarAvisoRiesgo && patrimonioObligatorio}
                />
              )}

              {/* CÓNYUGE NO COMPARECE — titular por propios derechos o propios+representando */}
              {calidadParticipacion &&
                calidadParticipacion !== "representando" &&
                esCasadoTitular && (
                  <SeccionConyugue
                    datos={titular}
                    onChange={handleTitularChange}
                    errors={errors}
                  />
                )}

              {/* CÓNYUGE DEL TITULAR */}
              {calidadParticipacion &&
                calidadParticipacion !== "representando" &&
                esCasadoTitular &&
                titularConyugueComparece &&
                !representaConyuge && (
                  <div className="border-2 border-blue-200 rounded-xl overflow-hidden">
                    <div className="bg-blue-50 px-6 py-3 border-b border-blue-200">
                      <p className="text-sm font-medium text-blue-800">
                        {titular.marital_status === "union_hecho"
                          ? "Como vive en unión de hecho, necesitamos también los datos de su conviviente."
                          : "Como está casado/a, necesitamos también los datos de su cónyuge."}
                      </p>
                    </div>
                    <FormularioPersona
                      titulo={`Datos del ${parejaDe(titular.marital_status)}`}
                      datos={conyugue}
                      patrimonioDe={`${parejaDe(titular.marital_status).toUpperCase()} DEL DECLARANTE`}
                      onChange={handleConyugueChange}
                      errors={erroresDe(errors, "c_")}
                      prefijoErrores="c_"
                      mostrarEstadoCivil={false}
                      mostrarRolTramite={false}
                      mismaDir={mismaDir}
                      onToggleMismaDir={() => setMismaDir((prev) => !prev)}
                      mostrarPatrimonio={patConyuge}
                      sociedadConyugal={sociedadConyugal}
                      onSociedadConyugal={
                        preguntaSociedad ? elegirSociedadConyugal : undefined
                      }
                      conyugeDe={nombreDe(titular)}
                    />
                  </div>
                )}

              {/* ¿UNO DE SUS REPRESENTADOS ES SU CÓNYUGE? — propios_y_representando y casado */}
              {calidadParticipacion === "propios_y_representando" &&
                esCasadoTitular && (
                  <div className="bg-white rounded-xl shadow-sm p-6 space-y-3">
                    <label className="requerido block text-sm font-medium text-gray-700">
                      ¿Uno de sus representados es su{" "}
                      {parejaDe(titular.marital_status)}?
                    </label>
                    <div
                      className="flex gap-3"
                      data-campo="representadoEsConyugue"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setRepresentadoEsConyugue(true);
                          // El primer representado vacío ya no hace falta
                          setRepresentados((prev) =>
                            prev.length === 1 && representadoVacio(prev[0])
                              ? []
                              : prev,
                          );
                        }}
                        className={`px-4 py-2 rounded-lg text-sm font-medium ${representadoEsConyugue === true ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
                      >
                        Sí
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRepresentadoEsConyugue(false);
                          setRepresentados((prev) =>
                            prev.length ? prev : [representadoInicial()],
                          );
                        }}
                        className={`px-4 py-2 rounded-lg text-sm font-medium ${representadoEsConyugue === false ? "bg-blue-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
                      >
                        No
                      </button>
                    </div>
                    {errors.representadoEsConyugue && (
                      <p className="text-red-500 text-xs">
                        {errors.representadoEsConyugue}
                      </p>
                    )}

                    {/* El cónyuge como representado: su formulario con rol en el trámite */}
                    {representaConyuge && (
                      <div className="border-2 border-purple-200 rounded-xl overflow-hidden mt-4">
                        <FormularioPersona
                          titulo={`Datos del Poderdante, Mandante, Representado (${parejaDe(titular.marital_status)})`}
                          datos={conyugue}
                          patrimonioDe="REPRESENTADO"
                          onChange={handleConyugueChange}
                          errors={erroresDe(errors, "c_")}
                          prefijoErrores="c_"
                          mostrarEstadoCivil={false}
                          mostrarRolTramite={true}
                          esRepresentado={true}
                          mismaDir={mismaDir}
                          onToggleMismaDir={() => setMismaDir((prev) => !prev)}
                          mostrarPatrimonio={patConyuge}
                          sociedadConyugal={sociedadConyugal}
                          onSociedadConyugal={
                            preguntaSociedad
                              ? elegirSociedadConyugal
                              : undefined
                          }
                          conyugeDe={nombreDe(titular)}
                        />
                      </div>
                    )}
                  </div>
                )}

              {/* REPRESENTADOS (uno o varios) */}
              {(calidadParticipacion === "representando" ||
                (calidadParticipacion === "propios_y_representando" &&
                  (!esCasadoTitular || representadoEsConyugue !== null))) && (
                <div className="space-y-4" data-campo="representados">
                  {representaConyuge && (
                    <p className="text-sm text-gray-600">
                      Si también representa a otras personas, agréguelas aquí.
                    </p>
                  )}
                  {representados.map((r, i) => {
                    const casado = tienePareja(r.datos.marital_status);
                    const pareja = parejaDe(r.datos.marital_status);
                    const numero =
                      representados.length > 1 || representaConyuge
                        ? ` ${i + 1 + (representaConyuge ? 1 : 0)}`
                        : "";
                    return (
                      <div
                        key={r.clave}
                        className="border-2 border-purple-200 rounded-xl overflow-hidden"
                      >
                        <FormularioPersona
                          titulo={`Datos del Poderdante, Mandante, Representado${numero}`}
                          datos={r.datos}
                          patrimonioDe={`REPRESENTADO${numero}`}
                          onChange={(f, v) =>
                            cambiarRepresentado(i, "datos", f, v)
                          }
                          errors={erroresDe(errors, `r${i}_`)}
                          prefijoErrores={`r${i}_`}
                          mostrarEstadoCivil={true}
                          mostrarRolTramite={true}
                          esRepresentado={true}
                          mostrarPatrimonio={patDe[i].r}
                          encabezado={
                            representados.length > minimoRepresentados && (
                              <button
                                type="button"
                                onClick={() => quitarRepresentado(i)}
                                className="text-sm font-normal text-red-600 hover:underline"
                              >
                                Quitar
                              </button>
                            )
                          }
                        />

                        {/* Cónyuge no comparece — representado */}
                        {casado && (
                          <div className="px-6 pb-4" data-prefijo={`r${i}_`}>
                            <SeccionConyugue
                              datos={r.datos}
                              onChange={(f, v) =>
                                cambiarRepresentado(i, "datos", f, v)
                              }
                              errors={erroresDe(errors, `r${i}_`)}
                            />
                          </div>
                        )}

                        {/* Cónyuge del representado */}
                        {casado && r.datos.conyugue_comparece !== false && (
                          <div className="border-t-2 border-purple-200">
                            <FormularioPersona
                              titulo={`Datos del ${pareja} del Representado${numero}`}
                              datos={conyugeDelRepresentado(r)}
                              patrimonioDe={`${pareja.toUpperCase()} DEL REPRESENTADO${numero}`}
                              onChange={(f, v) =>
                                cambiarRepresentado(i, "conyugue", f, v)
                              }
                              errors={erroresDe(errors, `cr${i}_`)}
                              prefijoErrores={`cr${i}_`}
                              mostrarEstadoCivil={false}
                              mostrarRolTramite={false}
                              mismaDir={r.mismaDir}
                              onToggleMismaDir={() =>
                                toggleMismaDirRepresentado(i)
                              }
                              mostrarPatrimonio={patDe[i].cr}
                              sociedadConyugal={r.sociedadConyugal}
                              onSociedadConyugal={
                                patDe[i].cr && patDe[i].r
                                  ? (v) => elegirSociedadRepresentado(i, v)
                                  : undefined
                              }
                              conyugeDe={nombreDe(r.datos)}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {errors.representados && (
                    <p className="text-red-500 text-sm">
                      {errors.representados}
                    </p>
                  )}
                  {representados.length < MAX_REPRESENTADOS ? (
                    <button
                      type="button"
                      onClick={agregarRepresentado}
                      className="w-full px-4 py-3 border-2 border-dashed border-purple-300 text-purple-700 rounded-xl font-medium hover:bg-purple-50"
                    >
                      + Agregar {representados.length === 0 ? "un" : "otro"}{" "}
                      representado
                    </button>
                  ) : (
                    <p className="text-sm text-gray-500 text-center">
                      Máximo {MAX_REPRESENTADOS} representados por formulario.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {/* EMPRESA */}
          {tipoRegistro === "empresa" && (
            <FormularioEmpresa
              datos={empresa}
              onChange={handleEmpresaChange}
              errors={errors}
              documentoFijo={documentoFijo}
              mostrarPatrimonio={patEmpresa}
              avisoPatrimonio={mostrarAvisoRiesgo && patrimonioObligatorio}
            />
          )}

          {/* CONDICIONES JURÍDICAS */}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-6">
            <h2 className="font-semibold text-amber-900 mb-3">
              Condiciones jurídicas, declaraciones y autorización
            </h2>
            <button
              type="button"
              onClick={() => setModalCondiciones(true)}
              className="text-sm text-amber-700 underline hover:text-amber-900 mb-3 block"
            >
              Ver condiciones jurídicas completas
            </button>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                data-campo="condiciones"
                checked={aceptaCondiciones}
                onChange={(e) => {
                  setAceptaCondiciones(e.target.checked);
                  if (errors.condiciones)
                    setErrors((prev) => ({ ...prev, condiciones: "" }));
                }}
                className="w-4 h-4 mt-0.5 rounded text-amber-600"
              />
              <span className="text-sm text-amber-800">
                {TEXTO_ACEPTA_CONDICIONES}
              </span>
            </label>
            {errors.condiciones && (
              <p className="text-red-500 text-xs mt-2">{errors.condiciones}</p>
            )}
          </div>

          {/* PRIVACIDAD */}
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-6">
            <h2 className="font-semibold text-blue-900 mb-3">
              Protección de Datos Personales
            </h2>
            <p className="text-sm text-blue-800 mb-4">
              Sus datos personales serán tratados por la notaría exclusivamente
              para la celebración del instrumento público solicitado, en
              cumplimiento de la{" "}
              <strong>
                Ley Orgánica de Protección de Datos Personales del Ecuador
                (LOPDP)
              </strong>
              . Usted tiene derecho a acceder, rectificar, cancelar u oponerse
              al tratamiento de sus datos contactando directamente a la notaría.
            </p>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                data-campo="privacidad"
                checked={aceptaPrivacidad}
                onChange={(e) => {
                  setAceptaPrivacidad(e.target.checked);
                  if (errors.privacidad)
                    setErrors((prev) => ({ ...prev, privacidad: "" }));
                }}
                className="w-4 h-4 mt-0.5 rounded text-blue-600"
              />
              <span className="text-sm text-blue-800">
                {TEXTO_ACEPTA_PRIVACIDAD}
              </span>
            </label>
            {errors.privacidad && (
              <p className="text-red-500 text-xs mt-2">{errors.privacidad}</p>
            )}
          </div>

          {/* BOTÓN */}
          <div className="flex gap-3">
            {onCancelar && (
              <button
                type="button"
                onClick={onCancelar}
                disabled={loading}
                className="px-6 py-3 border border-gray-300 text-gray-700 font-semibold rounded-xl hover:bg-gray-50 disabled:opacity-50"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              onClick={handleSubmit}
              disabled={loading}
              className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {loading ? (
                <>
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Guardando...
                </>
              ) : (
                textoBoton
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FormularioRegistro;
