import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck, Download, Loader2, Undo2 } from "lucide-react";
import { apiFetch } from "../config/api";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../hooks/useToast";
import { descargarRespuesta } from "../utils/descargas";

const formatoFecha = (valor) =>
  valor
    ? new Date(valor).toLocaleString("es-EC", { dateStyle: "medium", timeStyle: "short" })
    : "";

const ESTADOS = {
  aprobado: { texto: "Aprobado", clase: "bg-green-100 text-green-800" },
  devuelto: { texto: "Devuelto", clase: "bg-amber-100 text-amber-800" },
};

const mensajeError = (data, porDefecto) => (typeof data?.detail === "string" ? data.detail : porDefecto);

const RevisionPage = () => {
  const { user } = useAuth();
  const toast = useToast();
  const [pendientes, setPendientes] = useState([]);
  const [revisados, setRevisados] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(null);
  const [devolviendo, setDevolviendo] = useState(null);
  const [observaciones, setObservaciones] = useState("");
  const [error, setError] = useState("");

  const cargar = useCallback(async () => {
    try {
      const [rp, rr] = await Promise.all([
        apiFetch("/api/revision/pendientes"),
        apiFetch("/api/revision/revisados"),
      ]);
      if (!rp.ok || !rr.ok) throw new Error();
      setPendientes(await rp.json());
      setRevisados(await rr.json());
      setError("");
    } catch {
      setError("No se pudo cargar la revisión. Recargue la página.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const clave = (f) => `${f.clase}-${f.id}`;

  const descargar = async (f) => {
    setOcupado(clave(f));
    try {
      const res = await apiFetch(`/api/revision/${f.clase}/${f.id}/archivo`);
      if (!res.ok) throw new Error();
      await descargarRespuesta(res, `${f.codigo}.docx`);
    } catch {
      toast.error("No se pudo descargar el documento.");
    } finally {
      setOcupado(null);
    }
  };

  const resolver = async (f, accion, nota) => {
    setOcupado(clave(f));
    try {
      const res = await apiFetch(`/api/revision/${f.clase}/${f.id}/${accion}`, {
        method: "POST",
        body: JSON.stringify({ observaciones: nota || null }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(mensajeError(data, "No se pudo guardar la revisión."));
        return;
      }
      toast.success(accion === "aprobar" ? `${f.codigo} aprobado` : `${f.codigo} devuelto con observaciones`);
      setDevolviendo(null);
      setObservaciones("");
      await cargar();
    } catch {
      toast.error("Error de conexión.");
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <ClipboardCheck className="w-6 h-6 text-primary-600" /> Revisión de documentos
        </h1>
        <p className="text-gray-500 mt-1">
          Descargue cada documento, revíselo y apruébelo o devuélvalo con observaciones. Solo los aprobados se
          pueden descargar para imprimir. No puede revisar documentos que generó usted mismo.
        </p>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <section className="bg-white rounded-lg shadow-md overflow-hidden">
        <h2 className="px-4 py-3 font-semibold text-gray-900 border-b">
          Pendientes {pendientes.length > 0 && <span className="text-gray-400">({pendientes.length})</span>}
        </h2>
        {cargando ? (
          <p className="p-6 text-gray-500">Cargando…</p>
        ) : pendientes.length === 0 ? (
          <p className="p-6 text-gray-500">No hay documentos pendientes de revisión.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-2">Código</th>
                <th className="px-4 py-2">Documento</th>
                <th className="px-4 py-2">Comparecientes</th>
                <th className="px-4 py-2">Generado por</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {pendientes.map((f) => {
                const propio = f.generado_por_id === user?.id;
                const trabajando = ocupado === clave(f);
                return (
                  <tr key={clave(f)} className="border-t align-top">
                    <td className="px-4 py-3 font-mono text-primary-700 whitespace-nowrap">{f.codigo}</td>
                    <td className="px-4 py-3">{f.tipo}</td>
                    <td className="px-4 py-3 text-gray-700">{f.comparecientes}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {f.generado_por}
                      <div className="text-xs text-gray-400">{formatoFecha(f.generado_en)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => descargar(f)}
                          disabled={trabajando}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                        >
                          {trabajando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                          Descargar
                        </button>
                        {propio ? (
                          <span className="text-xs text-gray-400 self-center">Lo generó usted: otra persona debe revisarlo</span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => resolver(f, "aprobar")}
                              disabled={trabajando}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-green-600 text-white hover:bg-green-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-4 h-4" /> Aprobar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDevolviendo(devolviendo === clave(f) ? null : clave(f));
                                setObservaciones("");
                              }}
                              disabled={trabajando}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-amber-500 text-white hover:bg-amber-600 disabled:opacity-50"
                            >
                              <Undo2 className="w-4 h-4" /> Devolver
                            </button>
                          </>
                        )}
                      </div>
                      {devolviendo === clave(f) && (
                        <div className="mt-3 space-y-2">
                          <textarea
                            value={observaciones}
                            onChange={(e) => setObservaciones(e.target.value)}
                            rows={3}
                            placeholder="¿Qué debe corregir el matrizador?"
                            className="input-field w-full"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setDevolviendo(null)}
                              className="px-3 py-1.5 rounded-md border text-gray-700 hover:bg-gray-50"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => resolver(f, "devolver", observaciones)}
                              disabled={trabajando || !observaciones.trim()}
                              className="px-3 py-1.5 rounded-md bg-amber-500 text-white hover:bg-amber-600 disabled:opacity-50"
                            >
                              Devolver con observaciones
                            </button>
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="bg-white rounded-lg shadow-md overflow-hidden">
        <h2 className="px-4 py-3 font-semibold text-gray-900 border-b">Revisados recientemente</h2>
        {revisados.length === 0 ? (
          <p className="p-6 text-gray-500">Todavía no hay documentos revisados.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-2">Código</th>
                <th className="px-4 py-2">Documento</th>
                <th className="px-4 py-2">Generado por</th>
                <th className="px-4 py-2">Estado</th>
                <th className="px-4 py-2">Revisado por</th>
              </tr>
            </thead>
            <tbody>
              {revisados.map((f) => {
                const estado = ESTADOS[f.estado_revision] || { texto: f.estado_revision, clase: "bg-gray-100" };
                return (
                  <tr key={clave(f)} className="border-t align-top">
                    <td className="px-4 py-3 font-mono text-primary-700 whitespace-nowrap">{f.codigo}</td>
                    <td className="px-4 py-3">{f.tipo}</td>
                    <td className="px-4 py-3">{f.generado_por}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${estado.clase}`}>{estado.texto}</span>
                      {f.observaciones && <p className="text-xs text-gray-600 mt-1">{f.observaciones}</p>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {f.revisado_por}
                      <div className="text-xs text-gray-400">{formatoFecha(f.revisado_en)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};

export default RevisionPage;
