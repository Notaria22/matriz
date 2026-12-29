import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  RotateCcw,
  SearchCheck,
  Send,
  Sparkles,
  XCircle,
} from "lucide-react";
import { apiFetch } from "../../../config/api";
import { Button, FormField } from "../../../components/shared";
import { DatosAbogado, DatosAdministrativos } from "../../../components/documentos";
import ComparecienteOptions from "../../../components/comparecientes/ComparecienteOptions";
import { CLAUSULAS, formatoFecha } from "../../../utils/camposIA";
import { descargarRespuesta } from "../../../utils/descargas";
import { Tarjeta } from "./componentes";

const INTERVALO = 3000;
const ROLES = { vendedor: "Vendedor", comprador: "Comprador" };
const MARCADOR = /\{\{\s*([a-z0-9_.]+)\s*\}\}/g;

const mensaje = (data, porDefecto) => (typeof data?.detail === "string" ? data.detail : porDefecto);

const useRedaccion = (id) => {
  const [vista, setVista] = useState(null);
  const [error, setError] = useState("");
  const cargar = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/tramites-ia/${id}/redaccion`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(mensaje(data, "No se pudo cargar la redacción."));
        return null;
      }
      setError("");
      setVista(data);
      return data;
    } catch {
      setError("Error de conexión.");
      return null;
    }
  }, [id]);
  useEffect(() => {
    // La carga termina en un callback, no dentro del efecto.
    Promise.resolve().then(cargar);
  }, [cargar]);
  return { vista, setVista, error, cargar };
};

const Aviso = ({ tipo, titulo, items }) => {
  if (!items?.length) return null;
  const estilos = {
    error: ["bg-red-50 border-red-200 text-red-800", XCircle],
    alerta: ["bg-amber-50 border-amber-200 text-amber-800", AlertTriangle],
  }[tipo];
  const Icono = estilos[1];
  return (
    <div className={`border rounded-lg p-4 text-sm ${estilos[0]}`}>
      <p className="font-medium flex items-center gap-2">
        <Icono className="w-4 h-4" /> {titulo}
      </p>
      <ul className="list-disc ml-6 mt-2 space-y-0.5">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
};

// --- Paso 4: datos del protocolo y condiciones -------------------------------------------

export const PasoConocimiento = (props) => {
  const { vista, setVista, error } = useRedaccion(props.id);
  if (error) return <Tarjeta titulo="Datos para la matriz"><p className="text-red-700">{error}</p></Tarjeta>;
  if (!vista) return <Tarjeta titulo="Datos para la matriz"><p className="text-gray-500">Cargando…</p></Tarjeta>;
  return <FormularioConocimiento {...props} vista={vista} setVista={setVista} />;
};

const FormularioConocimiento = ({ id, toast, onRedactar, onReabrir, reabriendo, vista, setVista }) => {
  const [adm, setAdm] = useState(null);
  const [abogado, setAbogado] = useState(null);
  const [especiales, setEspeciales] = useState(() => vista.datos_protocolo.especiales || {});
  const [guardando, setGuardando] = useState(null);
  const [inicialAdm] = useState(() => {
    const d = vista.datos_protocolo;
    return {
      notarioKey: d.notarioKey,
      accionPersonal: d.notario?.accionPersonal || "",
      numeroProtocolo: d.numeroProtocolo,
      cuantia: d.cuantia,
      fechaEscritura: d.fechaEscritura,
    };
  });
  const [inicialAbogado] = useState(() => vista.datos_protocolo.abogado);

  const datos = () => ({
    numeroProtocolo: adm?.numeroProtocolo,
    fechaEscritura: adm?.fechaEscritura,
    matrizador: adm?.matrizador,
    cuantia: adm?.cuantia,
    notarioKey: adm?.notarioKey,
    notario: adm?.notario,
    abogado,
    especiales,
  });

  const guardar = async (yRedactar) => {
    setGuardando(yRedactar ? "redactar" : "guardar");
    try {
      const res = await apiFetch(`/api/tramites-ia/${id}/datos-protocolo`, {
        method: "PUT",
        body: JSON.stringify({ datos: datos() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(mensaje(data, "No se pudieron guardar los datos."));
        return;
      }
      setVista(data);
      if (!yRedactar) {
        toast.success("Datos guardados.");
        return;
      }
      if (data.faltantes.length) {
        toast.error("Complete los datos que faltan antes de redactar.");
        return;
      }
      const r = await apiFetch(`/api/tramites-ia/${id}/redactar`, { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error(mensaje(d, "No se pudo iniciar la redacción."));
        return;
      }
      onRedactar();
    } catch {
      toast.error("Error de conexión.");
    } finally {
      setGuardando(null);
    }
  };

  const cambiarEspeciales = (partyId, opciones) =>
    setEspeciales((e) => ({ ...e, [partyId]: opciones }));

  return (
    <>
      <Tarjeta
        titulo="Plantilla y datos del protocolo"
        descripcion={`Plantilla maestra de compraventa, versión ${vista.plantilla.version}. Los datos de los comparecientes salen de la verificación del paso 3.`}
      >
        <div className="space-y-6">
          <DatosAdministrativos onChange={setAdm} tipoContrato="compraventa" initialData={inicialAdm} />
          <DatosAbogado onChange={setAbogado} initialData={inicialAbogado} />
          {!vista.minuta.tiene_texto && (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
              La minuta es un documento escaneado: la IA la va a transcribir al redactar. Revise la transcripción en la
              vista previa del paso 5.
            </p>
          )}
        </div>
      </Tarjeta>

      <Tarjeta
        titulo="Condiciones especiales de los comparecientes"
        descripcion="Marque solo lo que corresponda. Con esto el sistema decide qué cláusulas lleva la matriz."
      >
        <div className="grid md:grid-cols-2 gap-4">
          {vista.comparecientes.map((c) => {
            const opciones = especiales[String(c.party_id)] || {};
            const pideTipo = opciones.isNoVidente && !opciones.hasDiscapacidadIntelectual;
            return (
              <div key={c.party_id} className="space-y-2">
                <p className="text-sm font-medium text-gray-900">
                  {c.nombre} <span className="text-gray-500 font-normal">· {ROLES[c.rol] || c.rol}</span>
                </p>
                <ComparecienteOptions
                  options={opciones}
                  onChange={(o) => cambiarEspeciales(String(c.party_id), o)}
                />
                {pideTipo && (
                  <FormField label="Tipo de discapacidad (para la cláusula de no vidente)">
                    <input
                      type="text"
                      value={opciones.tipoDiscapacidad || ""}
                      onChange={(e) =>
                        cambiarEspeciales(String(c.party_id), { ...opciones, tipoDiscapacidad: e.target.value.toUpperCase() })
                      }
                      className="input-field text-sm uppercase"
                      placeholder="VISUAL"
                    />
                  </FormField>
                )}
              </div>
            );
          })}
        </div>
      </Tarjeta>

      <Tarjeta
        titulo="Lo que llevará la matriz"
        descripcion={vista.guardado ? "Según los datos guardados." : "Guarde los datos para ver las cláusulas que aplican."}
      >
        <div className="space-y-4">
          <ul className="space-y-1.5 text-sm">
            {vista.condiciones.map((x) => (
              <li key={`${x.id}-${x.compareciente}`} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-green-600 mt-0.5 flex-shrink-0" />
                <span>
                  {CLAUSULAS[x.id] || x.id}
                  {x.persona && <span className="text-gray-500"> · {x.persona}</span>}
                </span>
              </li>
            ))}
          </ul>
          <Aviso tipo="alerta" titulo="Faltan datos para redactar" items={vista.faltantes} />
        </div>
      </Tarjeta>

      <div className="flex flex-wrap justify-between items-center gap-3 bg-white rounded-lg shadow-md px-6 py-4">
        <Button variant="secondary" onClick={onReabrir} loading={reabriendo} icon={<RotateCcw className="w-4 h-4" />}>
          Volver a la verificación
        </Button>
        <div className="flex gap-3">
          <Button variant="secondary" onClick={() => guardar(false)} loading={guardando === "guardar"} disabled={Boolean(guardando)}>
            Guardar
          </Button>
          <Button
            onClick={() => guardar(true)}
            loading={guardando === "redactar"}
            disabled={Boolean(guardando)}
            icon={<Sparkles className="w-4 h-4" />}
          >
            Guardar y redactar con IA
          </Button>
        </div>
      </div>
    </>
  );
};

// --- Paso 5: redacción y vista previa ----------------------------------------------------

const ConMarcadores = ({ texto, marcadores }) => {
  const partes = [];
  let ultimo = 0;
  for (const m of texto.matchAll(MARCADOR)) {
    if (m.index > ultimo) partes.push(texto.slice(ultimo, m.index));
    const valor = marcadores[m[1]];
    const esMinuta = m[1] === "minuta";
    partes.push(
      <mark
        key={m.index}
        title={`{{${m[1]}}}`}
        className={
          valor === undefined
            ? "bg-red-200 text-red-900 px-0.5 rounded"
            : esMinuta
              ? "bg-sky-50 text-gray-800 border-l-4 border-sky-300 block my-2 px-3 py-2 whitespace-pre-line"
              : "bg-indigo-100 text-indigo-900 px-0.5 rounded"
        }
      >
        {valor ?? `{{${m[1]}}}`}
      </mark>,
    );
    ultimo = m.index + m[0].length;
  }
  partes.push(texto.slice(ultimo));
  return partes;
};

const VistaPrevia = ({ documento, marcadores }) => (
  <div className="border rounded-lg bg-white px-8 py-6 font-serif text-[15px] leading-relaxed text-gray-900 space-y-3 max-h-[70vh] overflow-y-auto">
    {documento.split(/\n{2,}/).map((parrafo, i) =>
      parrafo.trim() === "---" ? (
        <hr key={i} className="my-4" />
      ) : (
        <p key={i} className="text-justify whitespace-pre-line">
          <ConMarcadores texto={parrafo.replace(/ {2}\n/g, "\n")} marcadores={marcadores} />
        </p>
      ),
    )}
  </div>
);

export const PasoRedaccion = ({ id, toast, onVolver, onSiguiente }) => {
  const { vista, error, cargar } = useRedaccion(id);
  const [reintentando, setReintentando] = useState(false);
  const procesando = vista?.estado_redaccion === "procesando";

  useEffect(() => {
    if (!procesando) return undefined;
    const t = setInterval(cargar, INTERVALO);
    return () => clearInterval(t);
  }, [procesando, cargar]);

  const redactarDeNuevo = async () => {
    setReintentando(true);
    try {
      const r = await apiFetch(`/api/tramites-ia/${id}/redactar`, { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.error(mensaje(d, "No se pudo iniciar la redacción."));
        return;
      }
      await cargar();
    } catch {
      toast.error("Error de conexión.");
    } finally {
      setReintentando(false);
    }
  };

  if (error) return <Tarjeta titulo="Redacción"><p className="text-red-700">{error}</p></Tarjeta>;
  if (!vista) return <Tarjeta titulo="Redacción"><p className="text-gray-500">Cargando…</p></Tarjeta>;

  const b = vista.borrador;
  const v = b?.validacion;

  return (
    <>
      {procesando && (
        <Tarjeta titulo="Redactando la matriz…">
          <div className="flex items-center gap-3 text-gray-600">
            <div className="w-6 h-6 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
            La IA está redactando con la plantilla. Suele tardar menos de un minuto.
          </div>
        </Tarjeta>
      )}

      {vista.estado_redaccion === "error" && (
        <Tarjeta titulo="No se pudo redactar">
          <p className="text-sm text-red-700">{vista.error || "Ocurrió un error al redactar."}</p>
        </Tarjeta>
      )}

      {b && !procesando && (
        <Tarjeta
          titulo="Borrador de la matriz"
          descripcion={`Plantilla ${b.version_plantilla} · ${b.modelo} · ${formatoFecha(b.creado_en)} · ${b.creado_por}`}
        >
          <div className="space-y-4">
            {v.ok ? (
              <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg p-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> Trae todas las secciones y cláusulas que corresponden, y solo usa
                datos verificados.
              </p>
            ) : (
              <Aviso tipo="error" titulo="La redacción tiene problemas: vuelva a redactar" items={v.errores} />
            )}
            <Aviso tipo="alerta" titulo="Revise con atención" items={v.advertencias} />
            {b.notas && <p className="text-sm text-gray-600"><strong>Notas de la IA:</strong> {b.notas}</p>}
            {Object.keys(b.ajustes || {}).length > 0 && (
              <p className="text-sm text-gray-600">
                Se usaron datos elegidos en la verificación (no los del registro) para:{" "}
                {Object.entries(b.ajustes)
                  .map(([k, campos]) => `${b.marcadores[`${k}.nombre_completo`] || k}: ${campos.join(", ")}`)
                  .join("; ")}
                .
              </p>
            )}
            <p className="text-xs text-gray-500 flex items-center gap-2">
              <FileText className="w-4 h-4" />
              <mark className="bg-indigo-100 text-indigo-900 px-1 rounded">Así</mark> se ven los datos que puso el
              sistema; el resto es texto de la plantilla. Pase el cursor sobre un dato para ver de dónde sale.
            </p>
            <VistaPrevia documento={b.documento} marcadores={b.marcadores} />
          </div>
        </Tarjeta>
      )}

      <div className="flex flex-wrap justify-between items-center gap-3 bg-white rounded-lg shadow-md px-6 py-4">
        <Button variant="secondary" onClick={onVolver} disabled={procesando}>
          Volver a los datos (paso 4)
        </Button>
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            onClick={redactarDeNuevo}
            loading={reintentando}
            disabled={procesando}
            icon={<Sparkles className="w-4 h-4" />}
          >
            Volver a redactar
          </Button>
          <Button onClick={onSiguiente} disabled={procesando || !v?.ok}>
            Siguiente: revisión
          </Button>
        </div>
      </div>
    </>
  );
};

const GRAVEDAD = {
  alta: { texto: "Importante", clase: "bg-red-100 text-red-800" },
  media: { texto: "Revisar", clase: "bg-amber-100 text-amber-800" },
  baja: { texto: "Menor", clase: "bg-gray-100 text-gray-700" },
};

const Observacion = ({ o }) => {
  const g = GRAVEDAD[o.gravedad] || GRAVEDAD.media;
  return (
    <li className="border rounded-lg p-3 space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${g.clase}`}>{g.texto}</span>
        {o.en_minuta && (
          <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800">
            En la minuta del abogado
          </span>
        )}
        {!o.ubicado && (
          <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">
            No se encontró el texto exacto
          </span>
        )}
      </div>
      <p className="text-sm text-gray-500 italic">«{o.fragmento}»</p>
      <p className="text-sm text-gray-900">{o.problema}</p>
      {o.sugerencia && <p className="text-sm text-gray-600">Sugerencia: {o.sugerencia}</p>}
    </li>
  );
};

export const PasoRevision = ({ id, toast, onVolver, onGenerado }) => {
  const { vista, error, cargar } = useRedaccion(id);
  const [ocupado, setOcupado] = useState("");
  const [enterado, setEnterado] = useState(false);
  const r = vista?.borrador?.revision_ia;
  const procesando = r?.estado === "procesando";

  useEffect(() => {
    if (!procesando) return undefined;
    const t = setInterval(cargar, INTERVALO);
    return () => clearInterval(t);
  }, [procesando, cargar]);

  const accion = async (ruta, nombre, porDefecto) => {
    setOcupado(nombre);
    try {
      const res = await apiFetch(`/api/tramites-ia/${id}/${ruta}`, { method: "POST" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(mensaje(d, porDefecto));
        return false;
      }
      return true;
    } catch {
      toast.error("Error de conexión.");
      return false;
    } finally {
      setOcupado("");
    }
  };

  const revisarDeNuevo = async () => {
    if (await accion("revisar", "revisar", "No se pudo iniciar la revisión.")) await cargar();
  };
  const generar = async () => {
    if (await accion("generar", "generar", "No se pudo generar el documento.")) {
      toast.success("Documento generado y enviado a revisión");
      onGenerado();
    }
  };

  if (error) return <Tarjeta titulo="Revisión"><p className="text-red-700">{error}</p></Tarjeta>;
  if (!vista) return <Tarjeta titulo="Revisión"><p className="text-gray-500">Cargando…</p></Tarjeta>;

  const b = vista.borrador;
  if (!b?.validacion?.ok) {
    return (
      <Tarjeta titulo="Revisión">
        <p className="text-sm text-gray-600">Primero redacte la matriz sin problemas (paso 5).</p>
        <div className="mt-4">
          <Button variant="secondary" onClick={onVolver}>Volver a la redacción</Button>
        </div>
      </Tarjeta>
    );
  }
  const observaciones = r?.observaciones || [];
  const enviado = vista.documento && vista.documento.estado_revision !== "devuelto";
  const necesitaConfirmar = observaciones.length > 0;
  const puedeGenerar = ["ok", "error"].includes(r?.estado) && !enviado && (!necesitaConfirmar || enterado);

  return (
    <>
      <Tarjeta
        titulo="Revisión automática"
        descripcion="Otra llamada a la IA lee la matriz con los datos reales y señala lo que conviene revisar."
      >
        {procesando && (
          <div className="flex items-center gap-3 text-gray-600">
            <div className="w-6 h-6 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
            La IA está revisando la matriz. Suele tardar menos de un minuto.
          </div>
        )}
        {!r && (
          <p className="text-sm text-gray-600">
            Este borrador se redactó antes de que existiera la revisión automática. Pulse «Revisar de nuevo».
          </p>
        )}
        {r?.estado === "error" && (
          <p className="text-sm text-red-700">
            No se pudo hacer la revisión automática: {r.error} Puede intentarlo de nuevo o generar el documento
            igual; el revisor humano lo revisará de todas formas.
          </p>
        )}
        {r?.estado === "ok" && (
          <div className="space-y-4">
            <p className="text-xs text-gray-500">
              {r.modelo} · {formatoFecha(r.revisado_en)}
            </p>
            {observaciones.length === 0 ? (
              <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg p-3 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> {r.resumen || "La IA no encontró nada que revisar."}
              </p>
            ) : (
              <>
                {r.resumen && <p className="text-sm text-gray-700">{r.resumen}</p>}
                <ul className="space-y-2">
                  {observaciones.map((o, i) => (
                    <Observacion key={i} o={o} />
                  ))}
                </ul>
                <p className="text-sm text-gray-600">
                  Para corregir, cambie el dato donde nace (el registro del compareciente o los datos del paso 4) y
                  vuelva a redactar. Lo que está en la minuta del abogado se transcribe tal cual.
                </p>
              </>
            )}
          </div>
        )}
      </Tarjeta>

      {enviado && (
        <Tarjeta titulo="Documento ya generado">
          <p className="text-sm text-gray-600">
            Esta matriz ya se envió a revisión ({vista.documento.codigo}). Véala en el paso 7.
          </p>
        </Tarjeta>
      )}

      <div className="flex flex-wrap justify-between items-center gap-3 bg-white rounded-lg shadow-md px-6 py-4">
        <Button variant="secondary" onClick={onVolver} disabled={Boolean(ocupado)}>
          Volver a la redacción (paso 5)
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          {necesitaConfirmar && !enviado && (
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" checked={enterado} onChange={(e) => setEnterado(e.target.checked)} />
              Revisé las observaciones
            </label>
          )}
          <Button
            variant="secondary"
            onClick={revisarDeNuevo}
            loading={ocupado === "revisar"}
            disabled={procesando || enviado || Boolean(ocupado)}
            icon={<SearchCheck className="w-4 h-4" />}
          >
            Revisar de nuevo
          </Button>
          <Button
            onClick={generar}
            loading={ocupado === "generar"}
            disabled={!puedeGenerar || Boolean(ocupado)}
            icon={<Send className="w-4 h-4" />}
          >
            Generar y enviar a revisión
          </Button>
        </div>
      </div>
    </>
  );
};

const ESTADOS_DOCUMENTO = {
  en_revision: {
    texto: "En revisión",
    clase: "bg-blue-100 text-blue-800",
    detalle: "Un revisor tiene que aprobarla antes de que pueda descargarla.",
  },
  aprobado: { texto: "Aprobado", clase: "bg-green-100 text-green-800", detalle: "Ya puede descargarla e imprimirla." },
  devuelto: {
    texto: "Devuelto",
    clase: "bg-amber-100 text-amber-800",
    detalle: "El revisor la devolvió. Corrija los datos, vuelva a redactar y genere otra vez.",
  },
};

export const PasoDocumento = ({ id, toast, onIrA }) => {
  const { vista, error, cargar } = useRedaccion(id);
  const [bajando, setBajando] = useState(false);
  const d = vista?.documento;

  useEffect(() => {
    if (d?.estado_revision !== "en_revision") return undefined;
    const t = setInterval(cargar, INTERVALO * 5);
    return () => clearInterval(t);
  }, [d?.estado_revision, cargar]);

  const descargar = async () => {
    setBajando(true);
    try {
      const res = await apiFetch(`/api/documents/download/${d.id}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(mensaje(data, "No se pudo descargar el documento."));
        return;
      }
      await descargarRespuesta(res, `${d.codigo}.docx`);
    } catch {
      toast.error("Error de conexión.");
    } finally {
      setBajando(false);
    }
  };

  if (error) return <Tarjeta titulo="Documento"><p className="text-red-700">{error}</p></Tarjeta>;
  if (!vista) return <Tarjeta titulo="Documento"><p className="text-gray-500">Cargando…</p></Tarjeta>;
  if (!d) {
    return (
      <Tarjeta titulo="Documento">
        <p className="text-sm text-gray-600">Todavía no se generó el documento. Hágalo desde la revisión (paso 6).</p>
        <div className="mt-4">
          <Button variant="secondary" onClick={() => onIrA(6)}>Ir a la revisión</Button>
        </div>
      </Tarjeta>
    );
  }
  const e = ESTADOS_DOCUMENTO[d.estado_revision] || ESTADOS_DOCUMENTO.en_revision;
  return (
    <Tarjeta titulo={`Matriz ${d.codigo}`} descripcion={`Generada el ${formatoFecha(d.generado_en)}`}>
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${e.clase}`}>{e.texto}</span>
          <span className="text-sm text-gray-600">{e.detalle}</span>
        </div>
        {d.estado_revision === "devuelto" && d.observaciones_revision && (
          <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-3">
            <strong>Observaciones del revisor:</strong> {d.observaciones_revision}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          {d.estado_revision === "aprobado" && (
            <Button onClick={descargar} loading={bajando} icon={<Download className="w-4 h-4" />}>
              Descargar DOCX
            </Button>
          )}
          {d.estado_revision === "devuelto" && (
            <Button variant="secondary" onClick={() => onIrA(4)} icon={<RotateCcw className="w-4 h-4" />}>
              Corregir datos (paso 4)
            </Button>
          )}
          {d.estado_revision === "en_revision" && (
            <Button variant="secondary" onClick={cargar} icon={<RotateCcw className="w-4 h-4" />}>
              Actualizar estado
            </Button>
          )}
        </div>
        <p className="text-xs text-gray-500">También aparece en el Archivo, con el resto de matrices.</p>
      </div>
    </Tarjeta>
  );
};
