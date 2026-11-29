import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { Printer } from "lucide-react";
import VistaRegistro from "../../components/registro/VistaRegistro";
import { apiFetch } from "../../config/api";
import { useAuth } from "../../context/AuthContext";

/** Formulario que envió el cliente con un link (el colaborador ve solo los de sus links). */
const FormularioDeLinkPage = () => {
  const { token } = useParams();
  const { isColaborador } = useAuth();
  const [registro, setRegistro] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch(`/api/registro/tokens/${encodeURIComponent(token)}/registro`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          setRegistro(data);
          const p = data.payload || {};
          const doc =
            p.tipo === "empresa" ? p.empresa?.ruc : p.titular?.document_number;
          document.title = `formulario-UAFE-notaria22UIO-${doc || ""}`;
        } else setError(data.detail || "No se pudo cargar el formulario.");
      })
      .catch(() => setError("Error de conexión."));
  }, [token]);

  if (error) return <div className="p-8 text-red-700">{error}</div>;
  if (!registro) return <div className="p-8 text-gray-600">Cargando...</div>;

  return (
    <div className="hoja-impresion bg-white min-h-screen">
      <div className="no-print sticky top-0 bg-gray-100 border-b px-6 py-3 flex justify-between items-center">
        <span className="text-sm text-gray-700">
          Formulario enviado con el enlace
        </span>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium"
        >
          <Printer className="w-4 h-4" /> Descargar / Imprimir
        </button>
      </div>
      <div className="max-w-3xl mx-auto p-8 print:px-1 print:py-0 print:max-w-none">
        <div className="no-print mb-4">
          <VistaRegistro registro={registro} mostrarAlertas={!isColaborador} />
        </div>
        <div className="hidden print:block">
          <VistaRegistro registro={registro} imprimible />
        </div>
      </div>
    </div>
  );
};

export default FormularioDeLinkPage;
