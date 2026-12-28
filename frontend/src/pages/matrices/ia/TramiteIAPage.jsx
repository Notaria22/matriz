import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  FileText,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  XCircle,
} from "lucide-react";
import { apiFetch, apiUpload } from "../../../config/api";
import { Button, FormField } from "../../../components/shared";
import { useToast } from "../../../hooks/useToast";
import {
  CITAS,
  ESTADOS_TRAMITE,
  PASOS,
  TIPOS_DOCUMENTO,
  TIPOS_SUBIBLES,
  camposExtraidos,
  estadoCita,
  formatoFecha,
  nombreCampo,
} from "../../../utils/camposIA";

const INTERVALO_ACTUALIZACION = 3000;
const PENDIENTES = ["recibido", "error"];

const mensajeDeError = (data, porDefecto) => {
  const detalle = data?.detail;
  if (typeof detalle === "string") return { mensaje: detalle, errores: {} };
  if (detalle && typeof detalle === "object") {
    const errores = {};
    (detalle.errores || []).forEach((e) => {
      errores[e.campo] = e.mensaje;
    });
    return { mensaje: detalle.mensaje || porDefecto, errores };
  }
  return { mensaje: porDefecto, errores: {} };
};

const claseInput = (error) =>
  `w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 ${
    error ? "border-red-500 bg-red-50 focus:ring-red-200" : "border-gray-300 focus:ring-primary-200"
  }`;

const pasoInicial = (t) => {
  if (t.estado === "verificado") return 4;
  if (t.estado === "procesando" || t.estado === "con_errores") return 2;
  const pendientes = t.archivos.some((a) => PENDIENTES.includes(a.estado));
  if (t.estado === "analizado" && t.archivos.length && !pendientes) return 3;
  return 1;
};

const Indicador = ({ actual }) => (
  <ol className="flex flex-wrap items-center gap-y-2 bg-white rounded-lg shadow-md px-4 py-3">
    {PASOS.map((nombre, i) => {
      const numero = i + 1;
      const hecho = numero < actual;
      const activo = numero === actual;
      const futuro = numero > 3;
      return (
        <li key={nombre} className="flex items-center">
          <div className="flex items-center gap-2">
            <span
              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold ${
                hecho
                  ? "bg-green-600 text-white"
                  : activo
                    ? "bg-primary-600 text-white"
                    : "bg-gray-100 text-gray-400"
              }`}
            >
              {hecho ? <Check className="w-4 h-4" /> : numero}
            </span>
            <span
              className={`text-sm ${activo ? "font-semibold text-gray-900" : futuro ? "text-gray-400" : "text-gray-600"}`}
            >
              {nombre}
              {futuro && <span className="block text-[10px] leading-none">Próximamente</span>}
            </span>
          </div>
          {numero < PASOS.length && <ChevronRight className="w-4 h-4 text-gray-300 mx-2" />}
        </li>
      );
    })}
  </ol>
);

const Tarjeta = ({ titulo, descripcion, children }) => (
  <section className="bg-white rounded-lg shadow-md">
    <div className="border-b px-6 py-4">
      <h2 className="text-lg font-semibold text-gray-900">{titulo}</h2>
      {descripcion && <p className="text-sm text-gray-500 mt-0.5">{descripcion}</p>}
    </div>
    <div className="p-6">{children}</div>
  </section>
);

const Navegacion = ({ anterior, siguiente, textoSiguiente = "Siguiente", deshabilitado, cargando, motivo }) => (
  <div className="flex flex-wrap justify-between items-center gap-3 bg-white rounded-lg shadow-md px-6 py-4">
    <div>
      {anterior && (
        <Button variant="secondary" onClick={anterior} icon={<ChevronLeft className="w-4 h-4" />}>
          Anterior
        </Button>
      )}
    </div>
    <div className="flex items-center gap-3">
      {motivo && <span className="text-sm text-gray-500">{motivo}</span>}
      {siguiente && (
        <Button onClick={siguiente} disabled={deshabilitado} loading={cargando}>
          {textoSiguiente} <ChevronRight className="w-4 h-4 ml-1" />
        </Button>
      )}
    </div>
  </div>
);

const Requisito = ({ cumplido, obligatorio, children }) => (
  <li className="flex items-center gap-2 text-sm">
    {cumplido ? (
      <CheckCircle2 className="w-4 h-4 text-green-600" />
    ) : obligatorio ? (
      <XCircle className="w-4 h-4 text-red-500" />
    ) : (
      <Circle className="w-4 h-4 text-gray-300" />
    )}
    <span className={cumplido ? "text-gray-800" : obligatorio ? "text-red-700" : "text-gray-500"}>{children}</span>
  </li>
);

const PasoRecepcion = ({ tramite, id, recargar, actualizar, toast }) => {
  const inputArchivos = useRef(null);
  const [tipoSubida, setTipoSubida] = useState("");
  const [subiendo, setSubiendo] = useState(false);
  const [erroresSubida, setErroresSubida] = useState([]);
  const [documento, setDocumento] = useState("");
  const [encontrado, setEncontrado] = useState(null);
  const [rol, setRol] = useState("");
  const [erroresComp, setErroresComp] = useState({});
  const [buscando, setBuscando] = useState(false);
  const [agregando, setAgregando] = useState(false);

  const subir = async (archivos) => {
    if (!archivos?.length) return;
    setSubiendo(true);
    setErroresSubida([]);
    const errores = [];
    for (const archivo of Array.from(archivos)) {
      const datos = new FormData();
      datos.append("archivos", archivo);
      if (tipoSubida) datos.append("tipo", tipoSubida);
      try {
        const res = await apiUpload(`/api/tramites-ia/${id}/archivos`, datos);
        const data = await res.json().catch(() => ({}));
        if (res.status === 413) {
          errores.push({ archivo: archivo.name, error: "El archivo es demasiado grande para subirlo." });
        } else if (!res.ok) {
          errores.push({ archivo: archivo.name, error: mensajeDeError(data, "No se pudo subir el archivo.").mensaje });
        } else {
          errores.push(...(data.errores || []));
        }
      } catch {
        errores.push({ archivo: archivo.name, error: "Error de conexión al subir el archivo." });
      }
    }
    setErroresSubida(errores);
    await recargar();
    setSubiendo(false);
    if (inputArchivos.current) inputArchivos.current.value = "";
  };

  const cambiarTipo = async (archivo, tipo) => {
    const res = await apiFetch(`/api/tramites-ia/${id}/archivos/${archivo.id}`, {
      method: "PATCH",
      body: JSON.stringify({ tipo }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(mensajeDeError(data, "No se pudo cambiar el tipo.").mensaje);
      return;
    }
    actualizar(data);
  };

  const eliminarArchivo = async (archivo) => {
    const res = await apiFetch(`/api/tramites-ia/${id}/archivos/${archivo.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(mensajeDeError(data, "No se pudo quitar el documento.").mensaje);
      return;
    }
    actualizar(data);
  };

  const buscar = async (e) => {
    e.preventDefault();
    setEncontrado(null);
    if (!documento.trim()) {
      setErroresComp({ documento: "Ingrese la cédula o pasaporte." });
      return;
    }
    setBuscando(true);
    try {
      const res = await apiFetch(
        `/api/tramites-ia/${id}/buscar-compareciente?documento=${encodeURIComponent(documento.trim())}`,
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const { mensaje, errores } = mensajeDeError(data, "No se pudo buscar el compareciente.");
        setErroresComp(Object.keys(errores).length ? errores : { documento: mensaje });
        return;
      }
      setErroresComp({});
      setEncontrado(data);
      setRol(data.rol_sugerido || "");
    } finally {
      setBuscando(false);
    }
  };

  const agregar = async () => {
    if (!rol) {
      setErroresComp({ rol: "Elija si es vendedor o comprador." });
      return;
    }
    setAgregando(true);
    try {
      const res = await apiFetch(`/api/tramites-ia/${id}/comparecientes`, {
        method: "POST",
        body: JSON.stringify({ documento: encontrado.documento, rol }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const { mensaje, errores } = mensajeDeError(data, "No se pudo agregar el compareciente.");
        setErroresComp(Object.keys(errores).length ? errores : { documento: mensaje });
        return;
      }
      actualizar(data);
      setEncontrado(null);
      setDocumento("");
      setRol("");
      setErroresComp({});
    } finally {
      setAgregando(false);
    }
  };

  const quitar = async (c) => {
    const res = await apiFetch(`/api/tramites-ia/${id}/comparecientes/${c.id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(mensajeDeError(data, "No se pudo quitar el compareciente.").mensaje);
      return;
    }
    actualizar(data);
  };

  const tipos = tramite.archivos.map((a) => a.tipo_declarado);
  const cedulas = tipos.filter((t) => t === "cedula").length;

  return (
    <div className="space-y-6">
      <Tarjeta titulo="Documentos" descripcion="Suba los PDF e indique qué es cada uno. La minuta es obligatoria.">
        <div className="grid md:grid-cols-3 gap-6">
          <div className="md:col-span-2 space-y-4">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                subir(e.dataTransfer.files);
              }}
              className="border-2 border-dashed border-gray-300 rounded-lg p-5 hover:border-primary-400 transition"
            >
              <div className="flex flex-wrap items-end gap-3 justify-center">
                <FormField label="Tipo de los archivos que va a subir" className="w-64">
                  <select value={tipoSubida} onChange={(e) => setTipoSubida(e.target.value)} className={claseInput()}>
                    <option value="">Lo elijo después</option>
                    {TIPOS_SUBIBLES.map((t) => (
                      <option key={t} value={t}>
                        {TIPOS_DOCUMENTO[t]}
                      </option>
                    ))}
                  </select>
                </FormField>
                <input
                  ref={inputArchivos}
                  type="file"
                  accept="application/pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => subir(e.target.files)}
                />
                <Button
                  variant="secondary"
                  loading={subiendo}
                  onClick={() => inputArchivos.current?.click()}
                  icon={<Upload className="w-4 h-4" />}
                >
                  Elegir PDF
                </Button>
              </div>
              <p className="text-xs text-gray-500 text-center mt-2">También puede arrastrar los archivos aquí.</p>
            </div>

            {erroresSubida.length > 0 && (
              <div className="p-3 rounded-lg border border-red-300 bg-red-50 text-sm text-red-700 space-y-1">
                {erroresSubida.map((e, i) => (
                  <p key={i}>
                    {e.archivo && <span className="font-medium">{e.archivo}: </span>}
                    {e.error}
                  </p>
                ))}
              </div>
            )}

            {tramite.archivos.length === 0 ? (
              <p className="text-sm text-gray-500">Todavía no hay documentos.</p>
            ) : (
              <ul className="divide-y border rounded-lg">
                {tramite.archivos.map((a) => (
                  <li key={a.id} className="p-3 flex flex-wrap items-center gap-3">
                    <FileText className="w-5 h-5 text-gray-400" />
                    <div className="flex-1 min-w-40">
                      <p className="text-sm font-medium text-gray-900">{a.nombre}</p>
                      <p className="text-xs text-gray-500">
                        {a.paginas} pág. · {a.tiene_texto ? "Con texto" : "Escaneado"}
                        {a.estado === "analizado" && " · Analizado"}
                      </p>
                    </div>
                    <select
                      value={a.tipo_declarado || ""}
                      onChange={(e) => cambiarTipo(a, e.target.value)}
                      className={claseInput(!a.tipo_declarado).replace("w-full", "w-56")}
                    >
                      <option value="" disabled>
                        Elija qué documento es…
                      </option>
                      {TIPOS_SUBIBLES.map((t) => (
                        <option key={t} value={t}>
                          {TIPOS_DOCUMENTO[t]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => eliminarArchivo(a)}
                      className="text-gray-400 hover:text-red-600"
                      title="Quitar documento"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="bg-gray-50 rounded-lg p-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Documentos del trámite</h3>
            <ul className="space-y-2">
              <Requisito cumplido={tipos.includes("minuta")} obligatorio>
                Minuta del abogado (obligatoria)
              </Requisito>
              <Requisito cumplido={tramite.comparecientes.length > 0 && cedulas >= tramite.comparecientes.length}>
                {tramite.comparecientes.length
                  ? `Cédulas: ${cedulas} de ${tramite.comparecientes.length} comparecientes`
                  : "Cédulas de los comparecientes"}
              </Requisito>
              <Requisito cumplido={tipos.includes("certificado_gravamenes")}>Certificado de gravámenes</Requisito>
              <Requisito cumplido={tipos.includes("avaluo")}>Avalúo o pago del predial</Requisito>
            </ul>
            <p className="text-xs text-gray-500 mt-3">
              Lo opcional que falte se marcará en la verificación para que lo confirme.
            </p>
          </div>
        </div>
      </Tarjeta>

      <Tarjeta titulo="Comparecientes" descripcion="Busque por cédula a los comparecientes registrados en Matriz.">
        <form onSubmit={buscar} className="flex flex-wrap items-start gap-3 mb-3" noValidate>
          <FormField label="Cédula o pasaporte" required error={erroresComp.documento} className="flex-1 min-w-56">
            <input
              value={documento}
              onChange={(e) => {
                setDocumento(e.target.value);
                setEncontrado(null);
              }}
              className={claseInput(erroresComp.documento)}
            />
          </FormField>
          <Button type="submit" variant="secondary" loading={buscando} className="mt-7" icon={<Search className="w-4 h-4" />}>
            Buscar
          </Button>
        </form>

        {encontrado && (
          <div className="flex flex-wrap items-start gap-3 p-3 mb-4 rounded-lg bg-primary-50 border border-primary-200">
            <div className="flex-1 min-w-48 pt-7">
              <p className="text-sm font-medium text-gray-900">{encontrado.nombre}</p>
              <p className="text-xs text-gray-500">
                {encontrado.documento}
                {encontrado.rol_sugerido && " · Rol tomado de su último formulario"}
              </p>
            </div>
            <FormField label="Rol" required error={erroresComp.rol} className="w-48">
              <select value={rol} onChange={(e) => setRol(e.target.value)} className={claseInput(erroresComp.rol)}>
                <option value="">Elija…</option>
                <option value="vendedor">Vendedor</option>
                <option value="comprador">Comprador</option>
              </select>
            </FormField>
            <Button onClick={agregar} loading={agregando} className="mt-7" icon={<UserPlus className="w-4 h-4" />}>
              Agregar
            </Button>
          </div>
        )}

        {tramite.comparecientes.length === 0 ? (
          <p className="text-sm text-gray-500">Todavía no hay comparecientes.</p>
        ) : (
          <ul className="divide-y border rounded-lg">
            {tramite.comparecientes.map((c) => (
              <li key={c.id} className="p-3 flex items-center gap-3">
                <span className="text-xs font-medium bg-gray-100 text-gray-700 px-2 py-0.5 rounded-full capitalize w-24 text-center">
                  {c.rol}
                </span>
                <span className="flex-1 text-sm text-gray-900">{c.nombre}</span>
                <span className="text-sm text-gray-500">{c.documento}</span>
                <button
                  type="button"
                  onClick={() => quitar(c)}
                  className="text-gray-400 hover:text-red-600"
                  title="Quitar compareciente"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
};

const PasoAnalisis = ({ tramite, pasos }) => {
  const procesando = tramite.estado === "procesando";
  const errorDe = (archivoId) =>
    [...pasos].reverse().find((p) => p.archivo_id === archivoId && p.paso === "analisis" && p.estado === "error");
  return (
    <Tarjeta
      titulo="Análisis con IA"
      descripcion={
        procesando
          ? "La IA está leyendo los documentos. Al terminar pasará sola a la verificación."
          : "Algunos documentos no se pudieron analizar."
      }
    >
      <ul className="divide-y border rounded-lg">
        {tramite.archivos.map((a) => {
          const error = a.estado === "error" ? errorDe(a.id) : null;
          return (
            <li key={a.id} className="p-3 flex items-start gap-3">
              <div className="pt-0.5">
                {a.estado === "analizado" ? (
                  <CheckCircle2 className="w-5 h-5 text-green-600" />
                ) : a.estado === "error" ? (
                  <XCircle className="w-5 h-5 text-red-600" />
                ) : (
                  <div className="w-5 h-5 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
                )}
              </div>
              <div className="flex-1">
                <p className="text-sm font-medium text-gray-900">{a.nombre}</p>
                <p className="text-xs text-gray-500">{TIPOS_DOCUMENTO[a.tipo_declarado]}</p>
                {error?.error && <p className="text-sm text-red-700 mt-1">{error.error}</p>}
              </div>
            </li>
          );
        })}
      </ul>
    </Tarjeta>
  );
};

const Fuente = ({ fuente }) => {
  const cita =
    fuente.verificada === true ? CITAS.ok : fuente.verificada === false ? CITAS.fragmento_no_encontrado : null;
  return (
    <div className="text-sm">
      <span className="text-xs font-medium text-gray-500">{fuente.documento}: </span>
      <span className="text-gray-900">{fuente.valor}</span>
      {fuente.pagina > 0 && <span className="text-xs text-gray-500"> (pág. {fuente.pagina})</span>}
      {cita && <span className={`block text-xs ${cita.clase}`}>{cita.texto}</span>}
      {fuente.verificada === null && fuente.pagina > 0 && (
        <span className={`block text-xs ${CITAS.visual.clase}`}>{CITAS.visual.texto}</span>
      )}
      {fuente.fragmento && fuente.fragmento !== fuente.valor && (
        <span className="block text-xs italic text-gray-500">“{fuente.fragmento}”</span>
      )}
    </div>
  );
};

const FormularioDecision = ({ fila, onGuardar, onCancelar }) => {
  const unica = fila.opciones.length === 1 ? fila.opciones[0].id : "";
  const [eleccion, setEleccion] = useState(fila.decision?.eleccion || unica);
  const [valor, setValor] = useState(fila.decision?.eleccion === "manual" ? fila.decision.valor : "");
  const [nota, setNota] = useState(fila.decision?.nota || "");
  const [errores, setErrores] = useState({});
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    const nuevos = {};
    if (!eleccion) nuevos.eleccion = "Elija cuál valor es el correcto.";
    if (eleccion === "manual" && !valor.trim()) nuevos.valor = "Escriba el valor correcto.";
    if (!nota.trim()) nuevos.nota = "Escriba una nota que explique la decisión.";
    setErrores(nuevos);
    if (Object.keys(nuevos).length) return;
    setGuardando(true);
    const resultado = await onGuardar({ clave: fila.clave, eleccion, valor, nota });
    setGuardando(false);
    if (resultado?.errores) setErrores(resultado.errores);
  };

  return (
    <div className="mt-3 p-4 bg-white border border-yellow-300 rounded-lg space-y-3">
      <FormField
        label={fila.tipo === "faltante" ? "Confirmación" : "¿Cuál es el valor correcto?"}
        required
        error={errores.eleccion}
      >
        <div className={`space-y-1.5 rounded-lg p-2 ${errores.eleccion ? "border border-red-500 bg-red-50" : ""}`}>
          {fila.opciones.map((o) => (
            <label key={o.id} className="flex items-start gap-2 text-sm text-gray-800 cursor-pointer">
              <input
                type="radio"
                name={`eleccion-${fila.clave}`}
                checked={eleccion === o.id}
                onChange={() => setEleccion(o.id)}
                className="mt-0.5"
              />
              {o.texto}
            </label>
          ))}
        </div>
      </FormField>
      {eleccion === "manual" && (
        <FormField label="Valor correcto" required error={errores.valor}>
          <input value={valor} onChange={(e) => setValor(e.target.value)} className={claseInput(errores.valor)} />
        </FormField>
      )}
      <FormField label="Nota" required error={errores.nota} hint="Explique por qué.">
        <textarea rows={2} value={nota} onChange={(e) => setNota(e.target.value)} className={claseInput(errores.nota)} />
      </FormField>
      <div className="flex gap-2 justify-end">
        {onCancelar && (
          <Button variant="secondary" size="sm" onClick={onCancelar}>
            Cancelar
          </Button>
        )}
        <Button size="sm" onClick={guardar} loading={guardando}>
          Guardar
        </Button>
      </div>
    </div>
  );
};

const FilaVerificacion = ({ fila, editable, onGuardar }) => {
  const [editando, setEditando] = useState(false);
  const decidida = Boolean(fila.decision);
  const color =
    fila.estado === "coincide"
      ? "bg-green-50"
      : fila.estado === "difiere"
        ? decidida
          ? "bg-yellow-50/60"
          : "bg-yellow-100"
        : "bg-white";

  const guardar = async (datos) => {
    const resultado = await onGuardar(datos);
    if (!resultado?.errores) setEditando(false);
    return resultado;
  };

  return (
    <tr className={`border-t align-top ${color}`}>
      <td className="px-3 py-3 text-sm font-medium text-gray-800 w-48">{fila.etiqueta}</td>
      <td className="px-3 py-3 text-sm text-gray-900 w-56">{fila.base || <span className="text-gray-400">—</span>}</td>
      <td className="px-3 py-3 space-y-2">
        {fila.fuentes.length ? (
          fila.fuentes.map((f, i) => <Fuente key={i} fuente={f} />)
        ) : (
          <span className="text-sm text-gray-400">No aparece en los documentos</span>
        )}
      </td>
      <td className="px-3 py-3 text-sm w-80">
        {fila.estado === "coincide" && (
          <span className="inline-flex items-center gap-1 text-green-700 font-medium">
            <CheckCircle2 className="w-4 h-4" /> Coincide
          </span>
        )}
        {fila.estado === "unico" && <span className="text-gray-500">Una sola fuente, nada que comparar</span>}
        {fila.estado === "difiere" && (
          <div>
            {fila.mensaje && (
              <p className="flex gap-1.5 text-yellow-900 mb-1">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                {fila.mensaje}
              </p>
            )}
            {decidida && !editando ? (
              <div className="space-y-1">
                <p className="text-gray-900">
                  <span className="font-medium">{fila.tipo === "faltante" ? "Confirmado" : `Correcto: ${fila.decision.valor}`}</span>
                </p>
                <p className="text-gray-600 text-xs">Nota: {fila.decision.nota}</p>
                <p className="text-gray-500 text-xs">
                  {fila.decision.decidido_por} · {formatoFecha(fila.decision.decidido_en)}
                </p>
                {editable && (
                  <button
                    type="button"
                    onClick={() => setEditando(true)}
                    className="text-xs text-primary-600 hover:underline"
                  >
                    Cambiar
                  </button>
                )}
              </div>
            ) : (
              <>
                {!fila.mensaje && <span className="font-medium text-yellow-800">No coincide: decida cuál es el correcto</span>}
                {editable && (
                  <FormularioDecision fila={fila} onGuardar={guardar} onCancelar={decidida ? () => setEditando(false) : null} />
                )}
              </>
            )}
          </div>
        )}
      </td>
    </tr>
  );
};

const DatosExtraidos = ({ tramite, pasos }) => {
  const [abierto, setAbierto] = useState(null);
  const ultimo = (archivoId, paso) => [...pasos].reverse().find((p) => p.archivo_id === archivoId && p.paso === paso);
  return (
    <div className="border rounded-lg divide-y">
      {tramite.archivos.map((a) => {
        const extraccion = ultimo(a.id, "extraccion");
        const verif = ultimo(a.id, "verificacion_fuentes");
        const campos = camposExtraidos(extraccion?.salida).filter((c) => c.valor);
        return (
          <div key={a.id}>
            <button
              type="button"
              onClick={() => setAbierto(abierto === a.id ? null : a.id)}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-left hover:bg-gray-50"
            >
              {abierto === a.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              <span className="font-medium text-gray-900">{a.nombre}</span>
              <span className="text-gray-500">· {TIPOS_DOCUMENTO[a.tipo_declarado]} · {campos.length} datos</span>
            </button>
            {abierto === a.id && (
              <div className="px-4 pb-3">
                {!campos.length ? (
                  <p className="text-sm text-gray-500">La IA no encontró datos en este documento.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="text-left text-gray-500 text-xs">
                      <tr>
                        <th className="py-1 pr-3">Campo</th>
                        <th className="py-1 pr-3">Valor</th>
                        <th className="py-1 pr-3">Pág.</th>
                        <th className="py-1">Cita</th>
                      </tr>
                    </thead>
                    <tbody>
                      {campos.map((c) => {
                        const cita = CITAS[estadoCita(c.ruta, verif?.salida)];
                        return (
                          <tr key={c.ruta} className="border-t">
                            <td className="py-1.5 pr-3 text-gray-700">{nombreCampo(c.ruta)}</td>
                            <td className="py-1.5 pr-3 text-gray-900">{c.valor}</td>
                            <td className="py-1.5 pr-3 text-gray-500">{c.pagina || "—"}</td>
                            <td className="py-1.5">
                              {cita && <span className={`text-xs ${cita.clase}`}>{cita.texto}</span>}
                              {c.fragmento && <span className="block text-xs italic text-gray-500">“{c.fragmento}”</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

const PasoVerificacion = ({ tramite, pasos, verificacion, editable, onGuardar }) => {
  if (!verificacion) return <Tarjeta titulo="Verificación">Cargando…</Tarjeta>;
  const { resumen } = verificacion;
  const secciones = verificacion.filas.reduce((acc, f) => {
    (acc[f.seccion] ||= []).push(f);
    return acc;
  }, {});
  return (
    <div className="space-y-6">
      <Tarjeta
        titulo="Verificación"
        descripcion="Verde: coincide. Amarillo: no coincide o falta algo, y el matrizador debe decidir."
      >
        <div className="flex flex-wrap gap-3 mb-5 text-sm">
          <span className="px-3 py-1 rounded-full bg-green-100 text-green-800">{resumen.coinciden} coinciden</span>
          <span className="px-3 py-1 rounded-full bg-yellow-100 text-yellow-800">{resumen.difieren} por revisar</span>
          <span
            className={`px-3 py-1 rounded-full ${resumen.pendientes ? "bg-red-100 text-red-800" : "bg-gray-100 text-gray-700"}`}
          >
            {resumen.pendientes} sin decidir
          </span>
        </div>
        <div className="space-y-6">
          {Object.entries(secciones).map(([seccion, filas]) => (
            <div key={seccion}>
              <h3 className="text-sm font-semibold text-gray-700 mb-2">{seccion}</h3>
              <div className="border rounded-lg overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 text-left text-xs text-gray-500">
                    <tr>
                      <th className="px-3 py-2">Dato</th>
                      <th className="px-3 py-2">Base de datos / esperado</th>
                      <th className="px-3 py-2">Documentos (IA)</th>
                      <th className="px-3 py-2">Resultado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((f) => (
                      <FilaVerificacion key={f.clave} fila={f} editable={editable} onGuardar={onGuardar} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </Tarjeta>
      <Tarjeta titulo="Datos extraídos por documento" descripcion="Todo lo que la IA leyó, con la página y la cita.">
        <DatosExtraidos tramite={tramite} pasos={pasos} />
      </Tarjeta>
    </div>
  );
};

const PasoSiguientes = ({ verificacion, onReabrir, reabriendo }) => (
  <Tarjeta titulo="Verificación completada">
    <div className="flex items-start gap-3">
      <CheckCircle2 className="w-6 h-6 text-green-600 flex-shrink-0" />
      <div className="space-y-2 text-sm text-gray-700">
        <p>
          Verificado por <strong>{verificacion?.tramite?.verificado_por}</strong> el{" "}
          {formatoFecha(verificacion?.tramite?.verificado_en)}.
        </p>
        <p>Los pasos 4 a 7 (conocimiento, redacción, revisión y documento) todavía están en construcción.</p>
        <Button variant="secondary" size="sm" onClick={onReabrir} loading={reabriendo} icon={<RotateCcw className="w-4 h-4" />}>
          Volver a la verificación
        </Button>
      </div>
    </div>
  </Tarjeta>
);

const TramiteIAPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const toastRef = useRef(toast);

  const [tramite, setTramite] = useState(null);
  const [verificacion, setVerificacion] = useState(null);
  const [paso, setPaso] = useState(null);
  const [error, setError] = useState("");
  const [avanzando, setAvanzando] = useState(false);

  const cargarVerificacion = useCallback(async () => {
    const res = await apiFetch(`/api/tramites-ia/${id}/verificacion`);
    if (res.ok) setVerificacion(await res.json());
  }, [id]);

  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/tramites-ia/${id}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.detail === "string" ? data.detail : "No se pudo cargar el trámite.");
        return null;
      }
      setTramite(data);
      setPaso((actual) => {
        if (actual === null) return pasoInicial(data);
        if (actual === 2 && data.estado === "analizado") return 3;
        return actual;
      });
      if (data.estado !== "procesando") cargarVerificacion();
      return data;
    } catch {
      setError("Error de conexión.");
      return null;
    }
  }, [id, cargarVerificacion]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (tramite?.estado !== "procesando") return undefined;
    const intervalo = setInterval(cargar, INTERVALO_ACTUALIZACION);
    return () => clearInterval(intervalo);
  }, [tramite?.estado, cargar]);

  const actualizar = (data) => {
    setTramite((t) => ({ ...t, ...data }));
  };

  const analizar = async () => {
    const res = await apiFetch(`/api/tramites-ia/${id}/analizar`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toastRef.current.error(mensajeDeError(data, "No se pudo iniciar el análisis.").mensaje);
      return false;
    }
    await cargar();
    return true;
  };

  const desdeRecepcion = async () => {
    setAvanzando(true);
    try {
      if (tramite.archivos.some((a) => PENDIENTES.includes(a.estado))) {
        if (await analizar()) setPaso(2);
      } else {
        await cargarVerificacion();
        setPaso(3);
      }
    } finally {
      setAvanzando(false);
    }
  };

  const guardarDecision = async (datos) => {
    const res = await apiFetch(`/api/tramites-ia/${id}/decisiones`, { method: "PUT", body: JSON.stringify(datos) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const { mensaje, errores } = mensajeDeError(data, "No se pudo guardar la decisión.");
      if (!Object.keys(errores).length) toastRef.current.error(mensaje);
      return { errores };
    }
    setVerificacion((v) => ({ ...v, ...data }));
    return {};
  };

  const finalizar = async () => {
    setAvanzando(true);
    try {
      const res = await apiFetch(`/api/tramites-ia/${id}/finalizar-verificacion`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toastRef.current.error(mensajeDeError(data, "No se pudo completar la verificación.").mensaje);
        return;
      }
      await cargar();
      setPaso(4);
    } finally {
      setAvanzando(false);
    }
  };

  const reabrir = async () => {
    setAvanzando(true);
    try {
      const res = await apiFetch(`/api/tramites-ia/${id}/reabrir`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toastRef.current.error(mensajeDeError(data, "No se pudo volver a la verificación.").mensaje);
        return;
      }
      await cargar();
      setPaso(3);
    } finally {
      setAvanzando(false);
    }
  };

  if (error) return <div className="max-w-6xl mx-auto p-6 text-red-700">{error}</div>;
  if (!tramite || paso === null) return <div className="max-w-6xl mx-auto p-6 text-gray-500">Cargando…</div>;

  const estado = ESTADOS_TRAMITE[tramite.estado] || { texto: tramite.estado, clase: "bg-gray-100" };
  const pasos = tramite.pasos || [];
  const motivoRecepcion = !tramite.archivos.some((a) => a.tipo_declarado === "minuta")
    ? "Falta la minuta"
    : tramite.archivos.some((a) => !a.tipo_declarado)
      ? "Indique el tipo de cada documento"
      : !tramite.comparecientes.length
        ? "Agregue al menos un compareciente"
        : "";
  const pendientesVerif = verificacion?.resumen?.pendientes ?? 0;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div>
        <button
          type="button"
          onClick={() => navigate("/matrices/ia")}
          className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 mb-3"
        >
          <ArrowLeft className="w-4 h-4" /> Volver a la lista
        </button>
        <div className="flex flex-wrap justify-between items-start gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
              <Sparkles className="w-6 h-6 text-indigo-600" /> Trámite N.º {tramite.id}
            </h1>
            <p className="text-gray-500 mt-1 flex items-center gap-2">
              Matriz de compraventa
              <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${estado.clase}`}>{estado.texto}</span>
            </p>
          </div>
          {tramite.costos && (
            <div className="text-xs text-gray-500 text-right">
              <div>Costo IA: ${tramite.costos.costo_usd.toFixed(4)}</div>
              <div>
                {tramite.costos.llamadas} llamadas · {tramite.costos.tokens_entrada.toLocaleString("es-EC")} /{" "}
                {tramite.costos.tokens_salida.toLocaleString("es-EC")} tokens
              </div>
              {tramite.costos.modelos?.length > 0 && <div>{tramite.costos.modelos.join(" · ")}</div>}
            </div>
          )}
        </div>
      </div>

      <Indicador actual={paso} />

      {paso === 1 && (
        <>
          <PasoRecepcion
            tramite={tramite}
            id={id}
            recargar={cargar}
            actualizar={actualizar}
            toast={toastRef.current}
          />
          <Navegacion
            siguiente={desdeRecepcion}
            deshabilitado={Boolean(motivoRecepcion)}
            motivo={motivoRecepcion}
            cargando={avanzando}
          />
        </>
      )}

      {paso === 2 && (
        <>
          <PasoAnalisis tramite={tramite} pasos={pasos} />
          {tramite.estado === "con_errores" && (
            <Navegacion
              anterior={() => setPaso(1)}
              siguiente={async () => {
                setAvanzando(true);
                await analizar();
                setAvanzando(false);
              }}
              textoSiguiente="Reintentar análisis"
              cargando={avanzando}
            />
          )}
        </>
      )}

      {paso === 3 && (
        <>
          <PasoVerificacion
            tramite={tramite}
            pasos={pasos}
            verificacion={verificacion}
            editable={tramite.estado !== "verificado"}
            onGuardar={guardarDecision}
          />
          <Navegacion
            anterior={() => setPaso(1)}
            siguiente={finalizar}
            deshabilitado={pendientesVerif > 0}
            motivo={pendientesVerif ? `Faltan ${pendientesVerif} por decidir` : ""}
            cargando={avanzando}
          />
        </>
      )}

      {paso === 4 && <PasoSiguientes verificacion={verificacion} onReabrir={reabrir} reabriendo={avanzando} />}
    </div>
  );
};

export default TramiteIAPage;
