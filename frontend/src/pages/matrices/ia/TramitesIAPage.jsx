import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, Cpu, Plus, Sparkles } from "lucide-react";
import { apiFetch } from "../../../config/api";
import { Button } from "../../../components/shared";
import { useAuth } from "../../../context/AuthContext";
import { useToast } from "../../../hooks/useToast";
import { ESTADOS_TRAMITE, formatoFecha } from "../../../utils/camposIA";

const ProveedorIA = () => {
  const toast = useToast();
  const [config, setConfig] = useState(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    apiFetch("/api/tramites-ia/configuracion")
      .then((res) => (res.ok ? res.json() : null))
      .then(setConfig)
      .catch(() => setConfig(null));
  }, []);

  const cambiar = async (proveedor) => {
    if (proveedor === config.proveedor) return;
    setGuardando(true);
    try {
      const res = await apiFetch("/api/tramites-ia/configuracion", {
        method: "PUT",
        body: JSON.stringify({ proveedor }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(typeof data.detail === "string" ? data.detail : "No se pudo cambiar el proveedor.");
        return;
      }
      setConfig(data);
      toast.success("Proveedor de IA actualizado. Se usa desde el próximo análisis.");
    } catch {
      toast.error("Error de conexión.");
    } finally {
      setGuardando(false);
    }
  };

  if (!config) return null;
  const ultimo = config.historial[0];

  return (
    <div className="bg-white rounded-lg shadow-md p-4 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-semibold text-gray-900 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-indigo-600" /> Proveedor de IA
          </h2>
          <p className="text-xs text-gray-500 mt-1">
            Solo lo ve el administrador. El cambio se aplica desde el próximo análisis.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-gray-200 p-1 bg-gray-50">
          {config.proveedores.map((p) => {
            const activo = p.id === config.proveedor;
            return (
              <button
                key={p.id}
                type="button"
                disabled={guardando || !p.configurado}
                onClick={() => cambiar(p.id)}
                title={p.configurado ? "" : "Falta la llave en el .env del servidor"}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition ${
                  activo ? "bg-indigo-600 text-white shadow" : "text-gray-700 hover:bg-white"
                } disabled:opacity-50 disabled:cursor-not-allowed`}
              >
                {p.nombre}
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-3 grid sm:grid-cols-2 gap-2 text-xs text-gray-600">
        {config.proveedores.map((p) => (
          <div key={p.id} className={p.id === config.proveedor ? "text-gray-900" : ""}>
            <span className="font-medium">{p.nombre}:</span>{" "}
            {p.configurado
              ? `${p.modelos.clasificar || "sin modelo"} (clasificar) · ${p.modelos.extraer || "sin modelo"} (extraer) · ${p.modelos.redactar || "sin modelo"} (redactar)`
              : "sin llave configurada"}
          </div>
        ))}
      </div>
      {ultimo && (
        <p className="mt-2 text-xs text-gray-400">
          Último cambio: {ultimo.cambiado_por}, {formatoFecha(ultimo.cambiado_en)}
        </p>
      )}
    </div>
  );
};

const TramitesIAPage = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [tramites, setTramites] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    const cargar = async () => {
      try {
        const res = await apiFetch("/api/tramites-ia");
        const data = await res.json().catch(() => []);
        if (res.ok) setTramites(data);
      } finally {
        setCargando(false);
      }
    };
    cargar();
  }, []);

  const crear = async () => {
    setCreando(true);
    try {
      const res = await apiFetch("/api/tramites-ia", {
        method: "POST",
        body: JSON.stringify({ tipo_tramite: "matriz_compraventa" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(typeof data.detail === "string" ? data.detail : "No se pudo crear el trámite.");
        return;
      }
      navigate(`/matrices/ia/${data.id}`);
    } catch {
      toast.error("Error de conexión.");
    } finally {
      setCreando(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto">
      <button
        type="button"
        onClick={() => navigate("/matrices")}
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 mb-4"
      >
        <ArrowLeft className="w-4 h-4" /> Volver a Generar Matriz
      </button>
      <div className="flex justify-between items-start mb-6 gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-indigo-600" /> Compraventa con IA
            <span className="text-xs font-medium bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">Piloto</span>
          </h1>
          <p className="text-gray-500 mt-1">
            Suba los documentos, asocie los comparecientes y revise lo que encontró la IA.
          </p>
        </div>
        <Button onClick={crear} loading={creando} icon={<Plus className="w-4 h-4" />}>
          Nuevo trámite
        </Button>
      </div>

      {user?.rol === "admin" && <ProveedorIA />}

      <div className="bg-white rounded-lg shadow-md overflow-hidden">
        {cargando ? (
          <p className="p-6 text-gray-500">Cargando…</p>
        ) : tramites.length === 0 ? (
          <p className="p-6 text-gray-500">Todavía no hay trámites con IA.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600 text-left">
              <tr>
                <th className="px-4 py-3">Trámite</th>
                <th className="px-4 py-3">Comparecientes</th>
                <th className="px-4 py-3">Documentos</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Creado</th>
              </tr>
            </thead>
            <tbody>
              {tramites.map((t) => {
                const estado = ESTADOS_TRAMITE[t.estado] || { texto: t.estado, clase: "bg-gray-100" };
                return (
                  <tr
                    key={t.id}
                    onClick={() => navigate(`/matrices/ia/${t.id}`)}
                    className="border-t hover:bg-gray-50 cursor-pointer"
                  >
                    <td className="px-4 py-3 font-medium text-gray-900">N.º {t.id}</td>
                    <td className="px-4 py-3 text-gray-700">
                      {t.comparecientes.length
                        ? t.comparecientes.map((c) => c.nombre).join(", ")
                        : <span className="text-gray-400">Sin comparecientes</span>}
                    </td>
                    <td className="px-4 py-3 text-gray-700">{t.archivos.length}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${estado.clase}`}>
                        {estado.texto}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-500">{formatoFecha(t.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default TramitesIAPage;
