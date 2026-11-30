import { useEffect, useState } from "react";
import { apiFetch } from "../config/api";

// Mismo cálculo que backend/app/services/riesgo.py: decide si se muestra (y
// exige) la situación patrimonial. El backend vuelve a calcularlo al guardar.

export const ROLES_ONEROSOS = ["vendedor", "adquirente"];
export const ROLES_GRATUITOS = ["tradente_gratuito", "adquirente_gratuito"];

export const FORMAS_PAGO = [
  { valor: "efectivo", etiqueta: "Efectivo" },
  { valor: "transferencia", etiqueta: "Transferencia o depósito bancario" },
  { valor: "cheque", etiqueta: "Cheque" },
  { valor: "credito", etiqueta: "Crédito hipotecario o bancario" },
  { valor: "tercero", etiqueta: "A través de un tercero" },
];

export const PARENTESCOS = [
  { valor: "padre_madre", etiqueta: "Padre o madre" },
  { valor: "hijo", etiqueta: "Hijo o hija" },
  { valor: "hermano", etiqueta: "Hermano o hermana" },
  { valor: "conyuge", etiqueta: "Cónyuge o conviviente" },
  { valor: "abuelo", etiqueta: "Abuelo o abuela" },
  { valor: "nieto", etiqueta: "Nieto o nieta" },
  { valor: "tio", etiqueta: "Tío o tía" },
  { valor: "sobrino", etiqueta: "Sobrino o sobrina" },
  { valor: "primo", etiqueta: "Primo o prima" },
  { valor: "otro_familiar", etiqueta: "Otro familiar" },
  { valor: "amigo", etiqueta: "Amigo o amiga" },
  {
    valor: "colaborador",
    etiqueta: "Colaborador, socio o compañero de trabajo",
  },
  { valor: "otro_no_familiar", etiqueta: "Otra persona (no es familiar)" },
];

// Nacionalidades que se muestran primero
export const NACIONALIDADES_FRECUENTES = [
  "ecuatoriana",
  "colombiana",
  "venezolana",
  "peruana",
  "cubana",
  "estadounidense",
  "española",
  "italiana",
  "argentina",
  "chilena",
  "mexicana",
  "china",
];

const REGLAS_VACIAS = {
  paises: [],
  ciudades: [],
  nacionalidades: [],
  umbral_efectivo: 10000,
  meses_ingreso: 60,
  familiares: [],
};

let cache = null;
let pendiente = null;

const cargarReglas = () => {
  if (cache) return Promise.resolve(cache);
  if (!pendiente) {
    pendiente = apiFetch("/api/public/riesgo/reglas")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) cache = { ...REGLAS_VACIAS, ...data };
        return cache || REGLAS_VACIAS;
      })
      .catch(() => REGLAS_VACIAS)
      .finally(() => {
        pendiente = null;
      });
  }
  return pendiente;
};

export const useReglasRiesgo = () => {
  const [reglas, setReglas] = useState(cache || REGLAS_VACIAS);
  useEffect(() => {
    let vigente = true;
    cargarReglas().then((r) => vigente && setReglas(r));
    return () => {
      vigente = false;
    };
  }, []);
  return reglas;
};

const sinTildes = (t) =>
  String(t || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");

// "Colombiano" -> "colombiana"
export const normalizarNacionalidad = (t) => {
  const n = sinTildes(t);
  return n.endsWith("o") ? `${n.slice(0, -1)}a` : n;
};

const paisDeNacionalidad = (nacionalidad, reglas) => {
  const n = normalizarNacionalidad(nacionalidad);
  if (!n) return null;
  const fila = reglas.nacionalidades.find(
    (x) =>
      normalizarNacionalidad(x.nacionalidad) === n || sinTildes(x.pais) === n,
  );
  return fila ? fila.pais : null;
};

const enLista = (valor, lista) =>
  !!valor && lista.some((x) => sinTildes(x) === sinTildes(valor));

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};

// {efectivo: 5000, credito: 180000}: con una sola forma de pago, es todo el valor
export const formaPagoDe = (datos, p = "") => {
  const lista = datos[`${p}forma_pago_lista`] || [];
  const montos = datos[`${p}forma_pago_montos`] || {};
  if (lista.length === 1) return { [lista[0]]: num(datos[`${p}valor_bien`]) };
  return Object.fromEntries(lista.map((f) => [f, num(montos[f])]));
};

const verdadero = (v) => v === true || v === "si";

const motivosTramite = (tramite, reglas, p = "") => {
  if (!tramite) return [];
  const rol = tramite[`${p}rol_tramite`];
  const motivos = [];
  if (ROLES_ONEROSOS.includes(rol)) {
    const pago = formaPagoDe(tramite, p);
    if (num(pago.efectivo) >= reglas.umbral_efectivo) motivos.push("efectivo");
    if (num(pago.tercero) > 0) motivos.push("tercero");
    if (rol === "adquirente") {
      const sinCredito = num(tramite[`${p}valor_bien`]) - num(pago.credito);
      const ingreso = num(tramite[`${p}ingreso_mensual`]);
      if (sinCredito > ingreso * reglas.meses_ingreso) motivos.push("ingresos");
    }
  } else if (ROLES_GRATUITOS.includes(rol)) {
    const personas = tramite[`${p}donacion`] || [];
    if (
      personas.some(
        (x) => x.parentesco && !reglas.familiares.includes(x.parentesco),
      )
    )
      motivos.push("donacion");
  }
  return motivos;
};

const motivosPersonales = (datos, reglas, p = "") => {
  const motivos = [];
  if (
    verdadero(datos[`${p}es_pep`]) ||
    verdadero(datos[`${p}es_pep_indirecto`])
  )
    motivos.push("pep");
  const pais = paisDeNacionalidad(datos[`${p}nationality`], reglas);
  if (pais && pais !== "Ecuador" && enLista(pais, reglas.paises))
    motivos.push("nacionalidad");
  if (
    datos[`${p}reside_extranjero`] !== true &&
    enLista(datos[`${p}canton`], reglas.ciudades)
  )
    motivos.push("ciudad");
  return motivos;
};

const unicos = (lista) => [...new Set(lista)];

// tramite: quien tiene el rol (la misma persona, o el titular para su cónyuge)
export const motivosPersona = (datos, tramite, reglas, riesgoAlto = false) =>
  unicos([
    ...motivosTramite(tramite || datos, reglas),
    ...motivosPersonales(datos, reglas),
    ...(riesgoAlto ? ["calificacion"] : []),
  ]);

export const motivosEmpresa = (empresa, reglas, riesgoAlto = false) => {
  const motivos = [
    ...motivosTramite(empresa, reglas),
    ...motivosPersonales(empresa, reglas, "rep_"),
  ];
  if (empresa.es_extranjera === true) {
    if (enLista(empresa.pais_domicilio, reglas.paises)) motivos.push("pais");
  } else if (enLista(empresa.canton, reglas.ciudades)) motivos.push("ciudad");
  if (riesgoAlto) motivos.push("calificacion");
  return unicos(motivos);
};

export const NIVELES_RIESGO = [
  { valor: "bajo", etiqueta: "Bajo", clase: "bg-green-100 text-green-800" },
  {
    valor: "medio_bajo",
    etiqueta: "Medio bajo",
    clase: "bg-lime-100 text-lime-800",
  },
  { valor: "medio", etiqueta: "Medio", clase: "bg-yellow-100 text-yellow-800" },
  {
    valor: "medio_alto",
    etiqueta: "Medio alto",
    clase: "bg-orange-100 text-orange-800",
  },
  { valor: "alto", etiqueta: "Alto", clase: "bg-red-100 text-red-800" },
  { valor: "muy_alto", etiqueta: "Muy alto", clase: "bg-red-600 text-white" },
];

export const nivelDe = (valor) => NIVELES_RIESGO.find((n) => n.valor === valor);
