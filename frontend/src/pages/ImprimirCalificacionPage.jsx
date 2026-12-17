import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { Printer } from "lucide-react";
import { apiFetch } from "../config/api";
import { NIVELES_RIESGO } from "../utils/reglasRiesgo";

const TIPOS_DOC = { cedula: "Cédula", pasaporte: "Pasaporte", ruc: "RUC" };

// Las del usuario en el sistema (ej. "R.G."); si no tiene, se arman del nombre
const iniciales = (datos) =>
  datos.calificado_por_iniciales?.trim() ||
  (datos.calificado_por || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => `${p[0].toUpperCase()}.`)
    .join("");

/** Calificación de riesgo vigente de un compareciente, para imprimir y firmar. */
const ImprimirCalificacionPage = () => {
  const { tipo, documento } = useParams();
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const cargar = async () => {
      try {
        const res = await apiFetch(
          `/api/riesgo/calificacion/${tipo}/${encodeURIComponent(documento)}`,
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok)
          setError(data.detail || "No se pudo cargar la calificación.");
        else if (!data.nivel)
          setError("El compareciente aún no está calificado.");
        else setDatos(data);
      } catch {
        setError("Error de conexión.");
      }
    };
    cargar();
  }, [tipo, documento]);

  useEffect(() => {
    document.title = `calificacion-riesgo-notaria22UIO-${documento}`;
  }, [documento]);

  if (error) return <div className="p-8 text-red-700">{error}</div>;
  if (!datos) return <div className="p-8 text-gray-600">Cargando...</div>;

  const fecha = datos.calificado_en
    ? new Date(datos.calificado_en).toLocaleString("es-EC", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

  return (
    <div className="hoja-impresion bg-white min-h-screen">
      <div className="no-print sticky top-0 bg-gray-100 border-b px-6 py-3 flex justify-between items-center">
        <span className="text-sm text-gray-700">
          Calificación de riesgo de {documento}
        </span>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium"
        >
          <Printer className="w-4 h-4" /> Descargar / Imprimir
        </button>
      </div>

      <div className="hoja-calificacion max-w-2xl mx-auto p-8 print:p-0 space-y-6 text-gray-900">
        <header className="text-center">
          <img
            src="/logo.svg"
            alt="Notaría Vigésimo Segunda"
            className="h-14 mx-auto mb-2 object-contain"
            onError={(e) => {
              e.target.style.display = "none";
            }}
          />
          <h1 className="text-base font-bold uppercase">
            Notaría Vigésimo Segunda del Cantón Quito
          </h1>
          <h2 className="text-sm font-semibold mt-1">
            Calificación de riesgo del compareciente
          </h2>
        </header>

        <section className="border border-gray-400 p-4 grid grid-cols-2 gap-4 text-sm">
          <div className="col-span-2">
            <p className="text-xs text-gray-500">
              {tipo === "empresa" ? "Razón social" : "Nombres y apellidos"}
            </p>
            <p className="font-semibold uppercase">{datos.nombre}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Tipo de documento</p>
            <p className="font-medium">
              {TIPOS_DOC[datos.tipo_documento] || datos.tipo_documento || "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Número de documento</p>
            <p className="font-medium">{datos.documento}</p>
          </div>
        </section>

        <section className="border border-gray-400 p-4">
          <p className="text-sm font-semibold mb-3">Nivel de riesgo asignado</p>
          <div className="grid grid-cols-3 gap-2">
            {NIVELES_RIESGO.map((n) => {
              const marcado = n.valor === datos.nivel;
              return (
                <div
                  key={n.valor}
                  className={`nivel-calificacion flex items-center gap-2 px-3 py-2 rounded-lg text-sm border ${marcado ? `${n.clase} border-gray-900 border-2 font-bold` : "bg-white text-gray-500 border-gray-300"}`}
                >
                  <span
                    className={`inline-flex items-center justify-center w-4 h-4 border rounded-sm text-xs leading-none ${marcado ? "border-gray-900 text-gray-900" : "border-gray-400"}`}
                  >
                    {marcado ? "✓" : ""}
                  </span>
                  {n.etiqueta}
                </div>
              );
            })}
          </div>
        </section>

        <section className="border border-gray-400 p-4 text-sm">
          <p className="text-xs text-gray-500">Observaciones</p>
          <p className="whitespace-pre-line break-words">
            {datos.observacion?.trim() || "Sin observaciones."}
          </p>
        </section>

        <section className="border border-gray-400 p-4 grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-xs text-gray-500">Calificado por</p>
            <p className="font-medium">
              {iniciales(datos) || "—"}
            </p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Fecha de calificación</p>
            <p className="font-medium">{fecha || "—"}</p>
          </div>
        </section>

        <div className="pt-24 flex justify-center">
          <div className="w-72 border-t border-gray-900 pt-1 text-center text-sm">
            <p className="font-semibold">
              Matrizador {iniciales(datos)}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ImprimirCalificacionPage;
