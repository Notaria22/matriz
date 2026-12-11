import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Modal } from "../shared";
import { apiFetch } from "../../config/api";
import { useToast } from "../../hooks/useToast";
import { NIVELES_RIESGO, nivelDe } from "../../utils/reglasRiesgo";

export const InsigniaRiesgo = ({ nivel }) => {
  const n = nivelDe(nivel);
  if (!n)
    return (
      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600">
        Sin calificar
      </span>
    );
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${n.clase}`}>
      Riesgo {n.etiqueta.toLowerCase()}
    </span>
  );
};

const fechaHora = (iso) =>
  iso
    ? new Date(iso).toLocaleString("es-EC", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

/**
 * Calificación de riesgo de un compareciente: nivel vigente, alertas que
 * detectó el formulario, aviso si falta la situación patrimonial y el historial.
 */
export const PanelCalificacion = ({
  tipo,
  documento,
  onGuardado,
  onGenerarLink, // (datos) => void: link nuevo para que complete la situación patrimonial
  onEditar, // () => void: completarla desde Editar compareciente
  onCargado, // (datos) => void: al cargar y al guardar
}) => {
  const toast = useToast();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [nivel, setNivel] = useState("");
  const [observacion, setObservacion] = useState("");
  const [errorNivel, setErrorNivel] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [verHistorial, setVerHistorial] = useState(false);

  const cargar = useCallback(async () => {
    setError("");
    try {
      const res = await apiFetch(
        `/api/riesgo/calificacion/${tipo}/${encodeURIComponent(documento)}`,
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.detail || "No se pudo cargar la calificación.");
        return;
      }
      setDatos(data);
      setNivel(data.nivel || "");
      setObservacion(data.observacion || "");
      onCargado?.(data);
    } catch {
      setError("Error de conexión.");
    }
    // onCargado es un callback del padre; no debe volver a disparar la carga
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipo, documento]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const guardar = async () => {
    if (!nivel) {
      setErrorNivel("Seleccione el nivel de riesgo.");
      return;
    }
    setGuardando(true);
    try {
      const res = await apiFetch(
        `/api/riesgo/calificacion/${tipo}/${encodeURIComponent(documento)}`,
        {
          method: "PUT",
          body: JSON.stringify({ nivel, observacion: observacion || null }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          typeof data.detail === "string"
            ? data.detail
            : "No se pudo guardar la calificación.",
        );
        return;
      }
      setDatos(data);
      toast.success("Calificación guardada");
      onGuardado?.(data);
      onCargado?.(data);
    } catch {
      toast.error("Error de conexión.");
    } finally {
      setGuardando(false);
    }
  };

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!datos)
    return (
      <p className="flex items-center gap-2 text-sm text-gray-500">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando calificación...
      </p>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-600">Calificación actual:</span>
        <InsigniaRiesgo nivel={datos.nivel} />
        {datos.calificado_por && (
          <span className="text-xs text-gray-500">
            por {datos.calificado_por}, {fechaHora(datos.calificado_en)}
          </span>
        )}
      </div>

      {datos.motivos.length > 0 && (
        <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg text-sm text-orange-900">
          <p className="font-medium mb-1">Alertas que detectó el formulario:</p>
          <ul className="list-disc ml-5">
            {datos.motivos.map((m) => (
              <li key={m.clave}>{m.texto}</li>
            ))}
          </ul>
        </div>
      )}

      {datos.falta_patrimonio && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800 space-y-2">
          <p className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            Con riesgo medio alto o mayor la situación patrimonial es
            obligatoria, y su último formulario no la tiene.
          </p>
          {(onGenerarLink || onEditar) && (
            <div className="flex flex-wrap gap-2">
              {onGenerarLink && (
                <button
                  type="button"
                  onClick={() => onGenerarLink(datos)}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-medium"
                >
                  Enviarle un link nuevo
                </button>
              )}
              {onEditar && (
                <button
                  type="button"
                  onClick={onEditar}
                  className="px-3 py-1.5 border border-red-300 text-red-700 hover:bg-red-100 rounded-lg text-xs font-medium"
                >
                  Completarla desde Editar
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="space-y-3">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Nivel de riesgo
          </label>
          <div
            className={`grid grid-cols-2 sm:grid-cols-3 gap-2 p-1 rounded-lg ${errorNivel ? "ring-2 ring-red-400" : ""}`}
          >
            {NIVELES_RIESGO.map((n) => (
              <button
                key={n.valor}
                type="button"
                onClick={() => {
                  setNivel(n.valor);
                  setErrorNivel("");
                }}
                className={`px-2 py-2 rounded-lg text-xs font-medium border ${nivel === n.valor ? `${n.clase} border-transparent ring-2 ring-offset-1 ring-blue-500` : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"}`}
              >
                {n.etiqueta}
              </button>
            ))}
          </div>
          {errorNivel && (
            <p className="text-red-500 text-xs mt-1">{errorNivel}</p>
          )}
          {["medio_alto", "alto", "muy_alto"].includes(nivel) && (
            <p className="text-xs text-amber-700 mt-1">
              Desde medio alto, el compareciente debe llenar la situación
              patrimonial.
            </p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Observación (opcional)
          </label>
          <textarea
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
            maxLength={2000}
            rows={2}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            placeholder="Por qué asigna este nivel"
          />
        </div>
        <button
          type="button"
          onClick={guardar}
          disabled={guardando}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium disabled:opacity-50"
        >
          {guardando
            ? "Guardando..."
            : datos.nivel
              ? "Guardar cambio"
              : "Calificar"}
        </button>
      </div>

      {datos.historial.length > 0 && (
        <div className="border-t pt-3">
          <button
            type="button"
            onClick={() => setVerHistorial((v) => !v)}
            className="text-sm text-blue-600 hover:underline"
          >
            {verHistorial ? "Ocultar" : "Ver"} historial de calificaciones (
            {datos.historial.length})
          </button>
          {verHistorial && (
            <ul className="mt-2 space-y-2 text-sm">
              {datos.historial.map((h, i) => (
                <li key={i} className="p-2 bg-gray-50 rounded-lg">
                  <div className="flex flex-wrap items-center gap-2">
                    {h.nivel_anterior && (
                      <>
                        <InsigniaRiesgo nivel={h.nivel_anterior} />
                        <span className="text-gray-400">→</span>
                      </>
                    )}
                    <InsigniaRiesgo nivel={h.nivel} />
                    <span className="text-xs text-gray-500">
                      {h.usuario} · {fechaHora(h.fecha)}
                    </span>
                  </div>
                  {h.observacion && (
                    <p className="text-xs text-gray-700 mt-1">
                      {h.observacion}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export const ModalCalificacion = ({
  abierto,
  tipo,
  documento,
  nombre,
  onClose,
  onGuardado,
  onGenerarLink,
}) => (
  <Modal
    isOpen={abierto}
    onClose={onClose}
    title={`Calificación de riesgo${nombre ? ` · ${nombre}` : ""}`}
    size="lg"
  >
    {abierto && (
      <PanelCalificacion
        tipo={tipo}
        documento={documento}
        onGuardado={onGuardado}
        onGenerarLink={onGenerarLink}
      />
    )}
  </Modal>
);
