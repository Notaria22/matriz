import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useSearchParams } from "react-router";
import API_CONFIG, { apiFetch } from "../../config/api";
import { Card, Button } from "../../components/shared";
import { useToast } from "../../hooks/useToast";
import { useAuth } from "../../context/AuthContext";
import {
  InsigniaRiesgo,
  ModalCalificacion,
} from "../../components/registro/CalificacionRiesgo";

const DIAS_VIGENCIA = 7;
const ETIQUETA_DOCUMENTO = {
  cedula: "Número de cédula",
  pasaporte: "Número de pasaporte",
  ruc: "RUC de la empresa",
  extranjera: "Identificación fiscal o tributaria del país de domicilio",
};
const EJEMPLO_DOCUMENTO = {
  cedula: "1712345678",
  pasaporte: "AB123456",
  ruc: "1790012345001",
  extranjera: "Ej: 900.123.456-7",
};
const POR_PAGINA = 20;
const PESTANAS = [
  { valor: "pendiente", etiqueta: "Pendientes" },
  { valor: "usado", etiqueta: "Usados" },
  { valor: "expirado", etiqueta: "Expirados" },
  { valor: "todos", etiqueta: "Todos" },
];

const fichaDe = (tipo, documento) =>
  `/comparecientes?tipo=${tipo}&doc=${encodeURIComponent(documento)}`;

const Paginacion = ({ datos, onCambiar }) =>
  datos?.paginas > 1 ? (
    <div className="flex items-center justify-between pt-2 text-sm">
      <button
        type="button"
        onClick={() => onCambiar((p) => Math.max(1, p - 1))}
        disabled={datos.pagina <= 1}
        className="px-3 py-1.5 border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50"
      >
        ← Anterior
      </button>
      <span className="text-gray-600">
        Página {datos.pagina} de {datos.paginas} · {datos.total}
      </span>
      <button
        type="button"
        onClick={() => onCambiar((p) => Math.min(datos.paginas, p + 1))}
        disabled={datos.pagina >= datos.paginas}
        className="px-3 py-1.5 border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50"
      >
        Siguiente →
      </button>
    </div>
  ) : null;

// Botón de texto para la columna Acciones; todos del mismo ancho para que las filas queden alineadas
// Ancho fijo por posición: 1 Formulario / Copiar link, 2 Compareciente / Eliminar, 3 Imprimir
const ANCHO_ACCION = { 1: "w-[5.5rem]", 2: "w-[6.5rem]", 3: "w-[4.75rem]" };

const claseAccion = (peligro, lugar) =>
  `inline-flex items-center justify-center ${ANCHO_ACCION[lugar]} px-2 py-1 rounded-md border text-xs font-medium transition-colors ${peligro ? "border-red-200 text-red-600 hover:bg-red-50" : "border-gray-200 text-gray-700 hover:bg-gray-50 hover:border-gray-300"}`;

const Accion = ({ etiqueta, titulo, onClick, href, to, peligro, lugar }) => {
  const props = {
    title: titulo || etiqueta,
    className: claseAccion(peligro, lugar),
  };
  if (to)
    return (
      <Link to={to} {...props}>
        {etiqueta}
      </Link>
    );
  if (href)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
        {etiqueta}
      </a>
    );
  return (
    <button type="button" onClick={onClick} {...props}>
      {etiqueta}
    </button>
  );
};

// Reserva el lugar de una acción que no aplica
const HuecoAccion = ({ lugar }) => (
  <span className={`inline-block ${ANCHO_ACCION[lugar]}`} />
);

const rutaCalificacion = (tipo, documento) =>
  `/comparecientes/calificacion/${tipo}/${encodeURIComponent(documento)}`;

// Si ya tiene un link vigente sin usar, se copia ese en vez de generar otro
const BotonLinkPatrimonio = ({ linkPendiente, onReenviar, onCopiar }) =>
  linkPendiente ? (
    <button
      type="button"
      onClick={() => onCopiar(linkPendiente)}
      title="Ya tiene un enlace vigente sin usar"
      className="block mt-1 text-amber-700 hover:text-amber-900 text-xs underline whitespace-nowrap"
    >
      Copiar link pendiente
    </button>
  ) : (
    <button
      type="button"
      onClick={onReenviar}
      title="Enlace nuevo para que complete la situación patrimonial"
      className="block mt-1 text-red-600 hover:text-red-800 text-xs underline font-medium whitespace-nowrap"
    >
      Reenviar link
    </button>
  );

// Calificados de medio alto para arriba a los que les falta la situación patrimonial
const FaltaPatrimonio = ({ recargar, onCalificar, onReenviar, onCopiar }) => {
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState(null);

  useEffect(() => {
    let vigente = true;
    apiFetch(
      `/api/riesgo/falta-patrimonio?pagina=${pagina}&por_pagina=${POR_PAGINA}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => vigente && setDatos(d))
      .catch(() => vigente && setDatos(null));
    return () => {
      vigente = false;
    };
  }, [pagina, recargar]);

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600">
        Comparecientes calificados de medio alto para arriba cuyo último
        formulario no tiene la situación patrimonial.
      </p>
      {!datos ? (
        <p className="text-sm text-gray-500 py-6 text-center">Cargando...</p>
      ) : datos.items.length === 0 ? (
        <p className="text-sm text-gray-500 py-6 text-center">
          No hay comparecientes con la situación patrimonial pendiente.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-gray-500">
                <th className="pb-3 pr-4">Cliente</th>
                <th className="pb-3 pr-4">Calificación</th>
                <th className="pb-3">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {datos.items.map((it) => (
                <tr
                  key={`${it.tipo}-${it.documento}`}
                  className="hover:bg-gray-50"
                >
                  <td className="py-3 pr-4">
                    <div className="font-medium text-gray-900">{it.nombre}</div>
                    <div className="text-xs text-gray-500">{it.documento}</div>
                  </td>
                  <td className="py-3 pr-4">
                    <button
                      type="button"
                      onClick={() =>
                        onCalificar(it.tipo, it.documento, it.nombre)
                      }
                      title="Ver o cambiar la calificación"
                    >
                      <InsigniaRiesgo nivel={it.nivel} />
                    </button>
                    {it.calificado_en && (
                      <div className="text-xs text-gray-400 mt-1">
                        {new Date(it.calificado_en).toLocaleDateString("es-EC")}
                      </div>
                    )}
                    <BotonLinkPatrimonio
                      linkPendiente={it.link_pendiente}
                      onCopiar={onCopiar}
                      onReenviar={() => onReenviar(it)}
                    />
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-1">
                      <Accion
                        etiqueta="Compareciente"
                        lugar={2}
                        titulo="Ver la ficha del compareciente"
                        to={fichaDe(it.tipo, it.documento)}
                      />
                      <Accion
                        etiqueta="Imprimir"
                        lugar={3}
                        titulo="Imprimir la calificación de riesgo"
                        href={rutaCalificacion(it.tipo, it.documento)}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Paginacion datos={datos} onCambiar={setPagina} />
    </div>
  );
};

// Formularios ya enviados que todavía no tienen calificación de riesgo
const PorCalificar = ({ onCalificar, recargar }) => {
  const [mios, setMios] = useState(true);
  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState(null);

  useEffect(() => {
    let vigente = true;
    apiFetch(
      `/api/riesgo/pendientes?mios=${mios}&pagina=${pagina}&por_pagina=${POR_PAGINA}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => vigente && setDatos(d))
      .catch(() => vigente && setDatos(null));
    return () => {
      vigente = false;
    };
  }, [mios, pagina, recargar]);

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
        <input
          type="checkbox"
          checked={mios}
          onChange={(e) => {
            setMios(e.target.checked);
            setPagina(1);
          }}
          className="w-4 h-4 rounded"
        />
        Solo los de mis enlaces o que registré yo
      </label>
      {!datos ? (
        <p className="text-sm text-gray-500 py-6 text-center">Cargando...</p>
      ) : datos.items.length === 0 ? (
        <p className="text-sm text-gray-500 py-6 text-center">
          No hay comparecientes pendientes de calificación.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-gray-500">
                <th className="pb-3 pr-4">Cliente</th>
                <th className="pb-3 pr-4">Formulario</th>
                <th className="pb-3 pr-4">Alertas</th>
                <th className="pb-3">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {datos.items.map((it) => (
                <tr
                  key={`${it.tipo}-${it.documento}`}
                  className="hover:bg-gray-50"
                >
                  <td className="py-3 pr-4">
                    <div className="font-medium text-gray-900">{it.nombre}</div>
                    <div className="text-xs text-gray-500">{it.documento}</div>
                  </td>
                  <td className="py-3 pr-4 text-gray-600">
                    {new Date(it.fecha).toLocaleDateString("es-EC")}
                    <div className="text-xs text-gray-400">
                      {it.origen === "formulario_publico"
                        ? "Enlace"
                        : "Registro interno"}
                      {it.responsable ? ` · ${it.responsable}` : ""}
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-xs text-orange-800">
                    {it.motivos.length ? it.motivos.join("; ") : "—"}
                  </td>
                  <td className="py-3">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          onCalificar(it.tipo, it.documento, it.nombre)
                        }
                        className="text-blue-600 hover:text-blue-800 text-xs underline"
                      >
                        Calificar
                      </button>
                      <Accion
                        etiqueta="Compareciente"
                        lugar={2}
                        titulo="Ver la ficha del compareciente"
                        to={fichaDe(it.tipo, it.documento)}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Paginacion datos={datos} onCambiar={setPagina} />
    </div>
  );
};

const GestionTokensPage = () => {
  const toast = useToast();
  const toastRef = useRef(toast);
  const { isColaborador } = useAuth();
  const [searchParams] = useSearchParams();
  const [calificando, setCalificando] = useState(null); // {tipo, documento, nombre}
  const [recargarPendientes, setRecargarPendientes] = useState(0);
  const [datos, setDatos] = useState({
    items: [],
    total: 0,
    pagina: 1,
    paginas: 1,
    conteos: { pendiente: 0, usado: 0, expirado: 0, todos: 0 },
  });
  const [estado, setEstado] = useState("pendiente");
  const [busqueda, setBusqueda] = useState("");
  const [pagina, setPagina] = useState(1);
  const [ahora, setAhora] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [generando, setGenerando] = useState(false);
  const [linkGenerado, setLinkGenerado] = useState(null);
  // Desde la ficha del compareciente ("Enviarle un link nuevo") llegan sus datos
  const tipoInicial =
    searchParams.get("tipo") === "empresa" ? "empresa" : "persona";
  const docInicial = searchParams.get("doc") || "";
  const [tipo, setTipo] = useState(tipoInicial);
  const [documento, setDocumento] = useState(docInicial);
  const [errorDocumento, setErrorDocumento] = useState("");
  const [nombre, setNombre] = useState(searchParams.get("nombre") || "");
  const [errorNombre, setErrorNombre] = useState("");
  const [tipoDocumento, setTipoDocumento] = useState(() => {
    if (tipoInicial === "empresa")
      return !docInicial || /^\d{13}$/.test(docInicial) ? "ruc" : "extranjera";
    return !docInicial || /^\d{10}$/.test(docInicial) ? "cedula" : "pasaporte";
  });

  const validarDocumento = () => {
    const doc = documento.trim().toUpperCase();
    if (tipoDocumento === "ruc") {
      if (!/^\d{13}$/.test(doc) || !doc.endsWith("001"))
        return "El RUC debe tener 13 dígitos y terminar en 001";
    } else if (tipoDocumento === "extranjera") {
      if (!/^[A-Z0-9][A-Z0-9.-]{1,28}[A-Z0-9]$/.test(doc))
        return "La identificación fiscal debe tener de 3 a 30 letras, números, puntos o guiones";
    } else if (tipoDocumento === "cedula" && !/^\d{10}$/.test(doc)) {
      return "La cédula debe tener 10 dígitos";
    } else if (tipoDocumento === "pasaporte" && !/^[A-Z0-9]{6,13}$/.test(doc)) {
      return "El pasaporte debe tener entre 6 y 13 letras o números, sin espacios ni guiones";
    }
    return "";
  };

  const cargarTokens = useCallback(async () => {
    if (estado === "calificar" || estado === "patrimonio") return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        estado,
        pagina: String(pagina),
        por_pagina: String(POR_PAGINA),
      });
      if (busqueda.trim()) params.set("q", busqueda.trim());
      const res = await apiFetch(`/api/registro/tokens?${params}`);
      if (res.ok) {
        setDatos(await res.json());
        setAhora(Date.now());
      }
    } catch {
      toastRef.current.error("Error al cargar los tokens");
    } finally {
      setLoading(false);
    }
  }, [estado, pagina, busqueda]);

  // Espera a que termine de escribir antes de buscar
  useEffect(() => {
    const t = setTimeout(cargarTokens, busqueda ? 300 : 0);
    return () => clearTimeout(t);
  }, [cargarTokens, busqueda]);

  // El tiempo restante se actualiza cada minuto
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  const cambiarBusqueda = (valor) => {
    setBusqueda(valor);
    setPagina(1);
    // La búsqueda mira todos los estados; las pestañas sirven para acotar
    setEstado(valor.trim() ? "todos" : "pendiente");
  };

  const cambiarEstado = (valor) => {
    setEstado(valor);
    setPagina(1);
  };

  const pestanas = isColaborador
    ? PESTANAS
    : [
        ...PESTANAS,
        { valor: "calificar", etiqueta: "Por calificar" },
        { valor: "patrimonio", etiqueta: "Falta patrimonio" },
      ];
  const enCalificar = estado === "calificar";
  const enLista = enCalificar || estado === "patrimonio";

  // Si el documento ya está registrado, se trae el nombre
  const buscarNombre = async () => {
    if (nombre.trim() || validarDocumento()) return;
    const doc = documento.trim().toUpperCase();
    const base =
      tipo === "empresa"
        ? API_CONFIG.ENDPOINTS.COMPANIES
        : API_CONFIG.ENDPOINTS.PARTIES;
    try {
      const res = await apiFetch(`${base}/${encodeURIComponent(doc)}`);
      if (!res.ok) return;
      const data = await res.json();
      const encontrado =
        tipo === "empresa"
          ? data.razon_social
          : [data.names, data.last_names].filter(Boolean).join(" ");
      if (tipo === "persona" && data.document_type)
        setTipoDocumento(data.document_type);
      if (tipo === "empresa")
        setTipoDocumento(data.es_extranjera ? "extranjera" : "ruc");
      if (encontrado) {
        setNombre((actual) => actual || encontrado.toUpperCase());
        setErrorNombre("");
      }
    } catch {
      // si no se encuentra, se escribe a mano
    }
  };

  const generarToken = () => {
    const error = validarDocumento();
    const faltaNombre =
      nombre.trim().length < 3 ? "Ingrese el nombre del compareciente" : "";
    setErrorDocumento(error);
    setErrorNombre(faltaNombre);
    if (error || faltaNombre) return;
    enviarToken({
      tipo,
      documento: documento.trim().toUpperCase(),
      nombre: nombre.trim(),
      tipo_documento: tipoDocumento,
    });
  };

  // Link nuevo para que complete la situación patrimonial; se muestra arriba
  const generarLinkPatrimonio = (sujeto) => {
    setCalificando(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
    enviarToken({
      tipo: sujeto.tipo,
      documento: sujeto.documento,
      nombre: sujeto.nombre,
      tipo_documento: sujeto.tipo_documento,
    });
  };

  const enviarToken = async (cuerpo) => {
    setGenerando(true);
    setLinkGenerado(null);
    try {
      const res = await apiFetch("/api/registro/generar-token", {
        method: "POST",
        body: JSON.stringify(cuerpo),
      });
      if (res.ok) {
        const data = await res.json();
        setLinkGenerado({ link: data.link, nombre: data.nombre });
        setDocumento("");
        setNombre("");
        toastRef.current.success("Enlace generado correctamente");
        cargarTokens();
        setRecargarPendientes((n) => n + 1);
      } else {
        const data = await res.json().catch(() => ({}));
        const detalle = Array.isArray(data.detail)
          ? data.detail[0]?.msg?.replace("Value error, ", "")
          : data.detail;
        toastRef.current.error(detalle || "Error al generar el enlace");
      }
    } catch {
      toastRef.current.error("Error al generar el enlace");
    } finally {
      setGenerando(false);
    }
  };

  const copiarLink = (link) => {
    if (!link) return;
    navigator.clipboard.writeText(link);
    toastRef.current.success("Enlace copiado al portapapeles");
  };

  const eliminarToken = async (tkn) => {
    if (!confirm("¿Eliminar este enlace?")) return;
    try {
      const res = await apiFetch(`/api/registro/tokens/${tkn}`, {
        method: "DELETE",
      });
      if (res.ok || res.status === 204) {
        toastRef.current.success("Enlace eliminado");
        cargarTokens();
      } else {
        const data = await res.json();
        toastRef.current.error(data.detail || "Error al eliminar");
      }
    } catch {
      toastRef.current.error("Error al eliminar el enlace");
    }
  };

  const formatearFecha = (fechaStr) => {
    if (!fechaStr) return "-";
    const fecha = new Date(fechaStr);
    return fecha.toLocaleDateString("es-EC", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const estaExpirado = (fechaStr) => {
    if (!fechaStr) return false;
    return new Date(fechaStr).getTime() < ahora;
  };

  const tiempoRestante = (tkn) => {
    if (tkn.usado) return { texto: "Usado", clase: "text-gray-500" };
    const minutos = Math.floor(
      (new Date(tkn.expira_en).getTime() - ahora) / 60000,
    );
    if (minutos < 0)
      return { texto: "Vencido", clase: "text-red-600 font-medium" };
    if (minutos < 1)
      return { texto: "menos de 1 min", clase: "text-red-600 font-medium" };
    const dias = Math.floor(minutos / 1440);
    const horas = Math.floor((minutos % 1440) / 60);
    const mins = minutos % 60;
    const texto =
      dias > 0
        ? `${dias} ${dias === 1 ? "día" : "días"} ${horas} h`
        : horas > 0
          ? `${horas} h ${mins} min`
          : `${mins} min`;
    return {
      texto,
      clase: minutos < 1440 ? "text-amber-600 font-medium" : "text-gray-700",
    };
  };

  const getEstado = (tkn) => {
    if (tkn.usado)
      return { texto: "Usado", color: "bg-green-100 text-green-700" };
    if (estaExpirado(tkn.expira_en))
      return { texto: "Expirado", color: "bg-red-100 text-red-700" };
    return { texto: "Pendiente", color: "bg-yellow-100 text-yellow-700" };
  };

  return (
    <div className="max-w-5xl mx-auto">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900">
          Registro de Clientes
        </h1>
        <p className="text-gray-600 mt-1">
          Genera enlaces únicos para que los clientes registren sus datos antes
          de su cita.
        </p>
      </div>

      <Card title="Generar nuevo enlace" className="mb-6">
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Al generar un enlace, el cliente podrá registrar sus datos
            personales sin necesidad de iniciar sesión. El enlace es válido por{" "}
            <strong>{DIAS_VIGENCIA} días</strong> y solo puede usarse{" "}
            <strong>una vez</strong>. Solo sirve para el documento que indique
            aquí: el cliente no podrá registrar otra cédula o RUC.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-2xl">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Tipo de cliente
              </label>
              <select
                value={tipo}
                onChange={(e) => {
                  setTipo(e.target.value);
                  setTipoDocumento(
                    e.target.value === "empresa" ? "ruc" : "cedula",
                  );
                  setErrorDocumento("");
                  setNombre("");
                  setErrorNombre("");
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              >
                <option value="persona">Persona natural</option>
                <option value="empresa">Empresa (persona jurídica)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tipo === "empresa"
                  ? "Domicilio de la empresa"
                  : "Tipo de documento"}
              </label>
              <select
                value={tipoDocumento}
                onChange={(e) => {
                  setTipoDocumento(e.target.value);
                  setErrorDocumento("");
                }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              >
                {tipo === "empresa" ? (
                  <>
                    <option value="ruc">Ecuatoriana (RUC)</option>
                    <option value="extranjera">
                      Extranjera (identificación fiscal)
                    </option>
                  </>
                ) : (
                  <>
                    <option value="cedula">Cédula</option>
                    <option value="pasaporte">Pasaporte</option>
                  </>
                )}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {ETIQUETA_DOCUMENTO[tipoDocumento]}
              </label>
              <input
                type="text"
                value={documento}
                onChange={(e) => {
                  setDocumento(e.target.value);
                  setErrorDocumento("");
                }}
                onBlur={buscarNombre}
                maxLength={tipoDocumento === "extranjera" ? 30 : 13}
                placeholder={EJEMPLO_DOCUMENTO[tipoDocumento]}
                className={`w-full px-3 py-2 border rounded-lg text-sm ${
                  errorDocumento
                    ? "border-red-400 bg-red-50"
                    : "border-gray-300"
                }`}
              />
              {errorDocumento && (
                <p className="text-red-500 text-xs mt-1">{errorDocumento}</p>
              )}
            </div>
            <div className="sm:col-span-3">
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {tipo === "empresa"
                  ? "Razón social de la empresa"
                  : "Nombre del compareciente"}
              </label>
              <input
                type="text"
                value={nombre}
                onChange={(e) => {
                  setNombre(e.target.value);
                  setErrorNombre("");
                }}
                maxLength={200}
                placeholder={
                  tipo === "empresa"
                    ? "CONSTRUCTORA ANDES S.A."
                    : "NOMBRES Y APELLIDOS"
                }
                className={`w-full px-3 py-2 border rounded-lg text-sm uppercase ${
                  errorNombre ? "border-red-400 bg-red-50" : "border-gray-300"
                }`}
              />
              {errorNombre ? (
                <p className="text-red-500 text-xs mt-1">{errorNombre}</p>
              ) : (
                <p className="text-gray-500 text-xs mt-1">
                  Si el documento ya está registrado, el nombre se llena solo.
                </p>
              )}
            </div>
          </div>

          <Button
            onClick={generarToken}
            loading={generando}
            variant="primary"
            size="lg"
          >
            🔗 Generar nuevo enlace
          </Button>

          {linkGenerado && (
            <div className="p-4 bg-green-50 border border-green-200 rounded-lg">
              <p className="text-sm font-medium text-green-800 mb-2">
                ✅ Enlace generado para{" "}
                <span className="font-semibold">{linkGenerado.nombre}</span> —
                compártelo con el cliente por WhatsApp o email:
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={linkGenerado.link}
                  className="flex-1 px-3 py-2 bg-white border border-green-300 rounded-lg text-sm text-gray-700 focus:outline-none"
                />
                <Button
                  onClick={() => copiarLink(linkGenerado.link)}
                  variant="outline"
                  size="sm"
                >
                  Copiar
                </Button>
              </div>
              <div className="mt-3">
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Estimado/a ${linkGenerado.nombre || "cliente"}, por favor complete sus datos antes de su cita en la notaría usando el siguiente enlace: ${linkGenerado.link}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-green-600 text-white text-sm rounded-lg hover:bg-green-700 transition-colors"
                >
                  📱 Enviar por WhatsApp
                </a>
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card title="Historial de enlaces">
        <div className="space-y-4">
          <div className="relative max-w-md">
            <input
              type="text"
              value={busqueda}
              onChange={(e) => cambiarBusqueda(e.target.value)}
              placeholder="Buscar por cédula, RUC o nombre..."
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => cambiarBusqueda("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-sm"
                aria-label="Limpiar búsqueda"
              >
                ✕
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-3">
            {pestanas.map(({ valor, etiqueta }) => (
              <button
                key={valor}
                type="button"
                onClick={() => cambiarEstado(valor)}
                className={`px-3 py-1.5 text-sm font-medium rounded-lg transition-colors ${
                  estado === valor
                    ? "bg-primary-600 text-white"
                    : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                {etiqueta}
                {valor in datos.conteos ? ` (${datos.conteos[valor]})` : ""}
              </button>
            ))}
          </div>

          {enCalificar ? (
            <PorCalificar
              recargar={recargarPendientes}
              onCalificar={(t, d, n) =>
                setCalificando({ tipo: t, documento: d, nombre: n })
              }
            />
          ) : estado === "patrimonio" ? (
            <FaltaPatrimonio
              recargar={recargarPendientes}
              onCalificar={(t, d, n) =>
                setCalificando({ tipo: t, documento: d, nombre: n })
              }
              onReenviar={generarLinkPatrimonio}
              onCopiar={copiarLink}
            />
          ) : loading && datos.items.length === 0 ? (
            <div className="flex items-center justify-center py-8">
              <div className="w-8 h-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : datos.items.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              {busqueda.trim()
                ? "No se encontraron enlaces con esa búsqueda."
                : "No hay enlaces en esta pestaña."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-gray-500">
                    <th className="pb-3 pr-4">Estado</th>
                    <th className="pb-3 pr-4">Cliente</th>
                    <th className="pb-3 pr-4">Vence en</th>
                    <th className="pb-3 pr-4">Creado</th>
                    <th className="pb-3 pr-4">Expira el</th>
                    {!isColaborador && <th className="pb-3 pr-4">Riesgo</th>}
                    <th className="pb-3">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {datos.items.map((tkn) => {
                    const estadoTkn = getEstado(tkn);
                    const restante = tiempoRestante(tkn);
                    return (
                      <tr key={tkn.id} className="hover:bg-gray-50">
                        <td className="py-3 pr-4">
                          <span
                            className={`px-2 py-1 rounded-full text-xs font-medium ${estadoTkn.color}`}
                          >
                            {estadoTkn.texto}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-gray-700">
                          {tkn.nombre_compareciente && (
                            <div className="font-medium text-gray-900">
                              {tkn.nombre_compareciente}
                            </div>
                          )}
                          <span className="text-xs text-gray-500 mr-1">
                            {tkn.tipo_esperado === "empresa"
                              ? tkn.documento_tipo_esperado === "extranjera"
                                ? "Id. fiscal"
                                : "RUC"
                              : tkn.documento_tipo_esperado === "pasaporte"
                                ? "Pasaporte"
                                : "Cédula"}
                          </span>
                          {tkn.documento_esperado || "-"}
                        </td>
                        <td
                          className={`py-3 pr-4 whitespace-nowrap ${restante.clase}`}
                        >
                          {restante.texto}
                        </td>
                        <td className="py-3 pr-4 text-gray-600">
                          {formatearFecha(tkn.creado_en)}
                          <div className="text-xs text-gray-400">
                            {tkn.creado_por || "-"}
                          </div>
                        </td>
                        <td
                          className={`py-3 pr-4 ${estaExpirado(tkn.expira_en) && !tkn.usado ? "text-red-500" : "text-gray-600"}`}
                        >
                          {formatearFecha(tkn.expira_en)}
                        </td>
                        {!isColaborador && (
                          <td className="py-3 pr-4">
                            {tkn.usado ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCalificando({
                                      tipo: tkn.tipo_esperado,
                                      documento: tkn.documento_esperado,
                                      nombre: tkn.nombre_compareciente,
                                    })
                                  }
                                  title={
                                    tkn.riesgo_nivel
                                      ? "Ver o cambiar la calificación"
                                      : "Calificar el riesgo"
                                  }
                                >
                                  {tkn.riesgo_nivel ? (
                                    <InsigniaRiesgo nivel={tkn.riesgo_nivel} />
                                  ) : (
                                    <span className="text-blue-600 hover:text-blue-800 text-xs underline">
                                      Calificar
                                    </span>
                                  )}
                                </button>
                                {tkn.falta_patrimonio && (
                                  <BotonLinkPatrimonio
                                    linkPendiente={tkn.link_pendiente}
                                    onCopiar={copiarLink}
                                    onReenviar={() =>
                                      generarLinkPatrimonio({
                                        tipo: tkn.tipo_esperado,
                                        documento: tkn.documento_esperado,
                                        nombre: tkn.nombre_compareciente,
                                        tipo_documento:
                                          tkn.documento_tipo_esperado,
                                      })
                                    }
                                  />
                                )}
                              </>
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                        )}
                        <td className="py-3">
                          <div className="flex items-center gap-1">
                            {tkn.usado ? (
                              <>
                                <Accion
                                  etiqueta="Formulario"
                                  lugar={1}
                                  titulo="Ver el formulario que llenó"
                                  href={`/registro/formulario/${tkn.token}`}
                                />
                                {!isColaborador && (
                                  <>
                                    <Accion
                                      etiqueta="Compareciente"
                                      lugar={2}
                                      titulo="Ver la ficha del compareciente"
                                      to={fichaDe(
                                        tkn.tipo_esperado,
                                        tkn.documento_esperado,
                                      )}
                                    />
                                    {tkn.riesgo_nivel ? (
                                      <Accion
                                        etiqueta="Imprimir"
                                        lugar={3}
                                        titulo="Imprimir la calificación de riesgo"
                                        href={rutaCalificacion(
                                          tkn.tipo_esperado,
                                          tkn.documento_esperado,
                                        )}
                                      />
                                    ) : (
                                      <HuecoAccion lugar={3} />
                                    )}
                                  </>
                                )}
                              </>
                            ) : (
                              <>
                                {!estaExpirado(tkn.expira_en) && tkn.link ? (
                                  <Accion
                                    etiqueta="Copiar link"
                                    lugar={1}
                                    onClick={() => copiarLink(tkn.link)}
                                  />
                                ) : (
                                  <HuecoAccion lugar={1} />
                                )}
                                <Accion
                                  etiqueta="Eliminar"
                                  lugar={2}
                                  peligro
                                  onClick={() => eliminarToken(tkn.token)}
                                />
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!enLista && datos.paginas > 1 && (
            <div className="flex items-center justify-between pt-2 text-sm">
              <button
                type="button"
                onClick={() => setPagina((p) => Math.max(1, p - 1))}
                disabled={datos.pagina <= 1 || loading}
                className="px-3 py-1.5 border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50"
              >
                ← Anterior
              </button>
              <span className="text-gray-600">
                Página {datos.pagina} de {datos.paginas} · {datos.total}{" "}
                {datos.total === 1 ? "enlace" : "enlaces"}
              </span>
              <button
                type="button"
                onClick={() => setPagina((p) => Math.min(datos.paginas, p + 1))}
                disabled={datos.pagina >= datos.paginas || loading}
                className="px-3 py-1.5 border border-gray-300 rounded-lg disabled:opacity-40 hover:bg-gray-50"
              >
                Siguiente →
              </button>
            </div>
          )}
        </div>
      </Card>

      <ModalCalificacion
        abierto={!!calificando}
        tipo={calificando?.tipo}
        documento={calificando?.documento}
        nombre={calificando?.nombre}
        onClose={() => setCalificando(null)}
        onGenerarLink={(d) =>
          generarLinkPatrimonio({
            tipo: calificando?.tipo,
            documento: calificando?.documento,
            nombre: d?.nombre || calificando?.nombre,
            tipo_documento: d?.tipo_documento,
          })
        }
        onGuardado={() => {
          cargarTokens();
          setRecargarPendientes((n) => n + 1);
        }}
      />
    </div>
  );
};

export default GestionTokensPage;
