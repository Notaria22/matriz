// Socios o accionistas de una empresa. Si un socio es otra empresa, se piden
// también sus socios, hasta llegar a personas naturales.

export const MAX_NIVELES_SOCIOS = 10;

export const TIPOS_DOCUMENTO_SOCIO = [
  { valor: "cedula", etiqueta: "Cédula" },
  { valor: "pasaporte", etiqueta: "Pasaporte" },
  { valor: "ruc", etiqueta: "RUC" },
  { valor: "extranjera", etiqueta: "Empresa extranjera" },
];

export const esEmpresaSocia = (tipo) => tipo === "ruc" || tipo === "extranjera";

export const etiquetaDocumentoSocio = (tipo) =>
  TIPOS_DOCUMENTO_SOCIO.find((t) => t.valor === tipo)?.etiqueta || "";

export const socioVacio = () => ({
  nombres: "",
  tipo_documento: "cedula",
  numero_documento: "",
  porcentaje: "",
  socios: [],
});

const tieneAlgo = (s) =>
  !!(String(s.nombres || "").trim() || String(s.numero_documento || "").trim());

// Para mostrar el árbol en tablas: [{...socio, nivel}] en orden
export const aplanarSocios = (socios, nivel = 0) =>
  (socios || [])
    .filter((s) => s && tieneAlgo(s))
    .flatMap((s) => [{ ...s, nivel }, ...aplanarSocios(s.socios, nivel + 1)]);

// Lo que se envía: sin filas vacías y con los socios solo en las empresas
export const limpiarSocios = (socios) =>
  (socios || []).filter(tieneAlgo).map((s) => ({
    nombres: String(s.nombres || "").trim(),
    tipo_documento: s.tipo_documento,
    numero_documento: String(s.numero_documento || "").trim() || null,
    porcentaje: s.porcentaje === "" ? null : s.porcentaje,
    socios: esEmpresaSocia(s.tipo_documento) ? limpiarSocios(s.socios) : [],
  }));

/**
 * Errores de una lista de socios y de las empresas socias, con claves como
 * socios_0_nombres o socios_1_socios_0_porcentaje.
 * docObligatorio: el número de las personas naturales (empresas no controladas).
 */
export const validarListaSocios = (socios, ruta, docObligatorio, nivel = 1) => {
  const e = {};
  const filas = (socios || []).filter(tieneAlgo);
  if (filas.length === 0) {
    e[ruta] = "Ingrese al menos un socio o accionista.";
    return e;
  }
  let suma = 0;
  let porcentajesCompletos = true;
  (socios || []).forEach((s, i) => {
    if (!tieneAlgo(s)) return;
    const k = (c) => `${ruta}_${i}_${c}`;
    const num = String(s.numero_documento || "").trim();
    const empresa = esEmpresaSocia(s.tipo_documento);
    if (!String(s.nombres || "").trim())
      e[k("nombres")] = empresa ? "Escriba la razón social." : "Requerido";
    if (!num && (empresa || docObligatorio))
      e[k("numero_documento")] = "Requerido";
    else if (num && s.tipo_documento === "cedula" && !/^\d{10}$/.test(num))
      e[k("numero_documento")] = "La cédula debe tener 10 dígitos.";
    else if (num && s.tipo_documento === "ruc" && !/^\d{13}$/.test(num))
      e[k("numero_documento")] = "El RUC debe tener 13 dígitos.";
    const pct = parseFloat(s.porcentaje);
    if (!(pct > 0 && pct <= 100)) {
      e[k("porcentaje")] = "Escriba un porcentaje entre 0 y 100.";
      porcentajesCompletos = false;
    } else suma += pct;
    if (empresa) {
      if (nivel >= MAX_NIVELES_SOCIOS)
        e[k("tipo_documento")] =
          `Se pueden registrar hasta ${MAX_NIVELES_SOCIOS} niveles de empresas.`;
      else
        Object.assign(
          e,
          validarListaSocios(s.socios, `${ruta}_${i}_socios`, true, nivel + 1),
        );
    }
  });
  if (porcentajesCompletos && Math.abs(suma - 100) > 0.01)
    e[ruta] =
      `Los porcentajes deben sumar 100 % (ahora suman ${Math.round(suma * 100) / 100} %).`;
  return e;
};
