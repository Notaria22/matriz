import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Card, Button } from "../components/shared";
import { apiFetch } from "../config/api";
import { useToast } from "../hooks/useToast";
import { getCantones, getProvincias } from "../utils/datosEcuador";

const Fichas = ({ valores, onQuitar }) =>
  valores.length === 0 ? (
    <p className="text-sm text-gray-500">No hay ninguno en la lista.</p>
  ) : (
    <div className="flex flex-wrap gap-2">
      {valores.map((v) => (
        <span
          key={v}
          className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-50 border border-red-200 text-red-800 rounded-full text-sm"
        >
          {v}
          <button
            type="button"
            onClick={() => onQuitar(v)}
            className="hover:text-red-600"
            aria-label={`Quitar ${v}`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </span>
      ))}
    </div>
  );

/** Países y ciudades que la notaría considera de riesgo (solo el administrador). */
const ListasRiesgoPage = () => {
  const toast = useToast();
  const [paisesTodos, setPaisesTodos] = useState([]);
  const [paises, setPaises] = useState([]);
  const [ciudades, setCiudades] = useState([]);
  const [pais, setPais] = useState("");
  const [provincia, setProvincia] = useState("");
  const [canton, setCanton] = useState("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [cambios, setCambios] = useState(false);

  useEffect(() => {
    apiFetch("/api/public/riesgo/reglas")
      .then((res) => res.json())
      .then((data) => {
        setPaisesTodos(data.nacionalidades.map((n) => n.pais).sort());
        setPaises(data.paises);
        setCiudades(data.ciudades);
      })
      .catch(() => toast.error("No se pudieron cargar las listas."))
      .finally(() => setCargando(false));
    // solo al abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const agregar = (lista, setLista, valor) => {
    if (!valor || lista.includes(valor)) return;
    setLista([...lista, valor].sort((a, b) => a.localeCompare(b, "es")));
    setCambios(true);
  };
  const quitar = (lista, setLista, valor) => {
    setLista(lista.filter((x) => x !== valor));
    setCambios(true);
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      const res = await apiFetch("/api/riesgo/listas", {
        method: "PUT",
        body: JSON.stringify({ paises, ciudades }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          typeof data.detail === "string"
            ? data.detail
            : "No se pudieron guardar las listas.",
        );
        return;
      }
      setPaises(data.paises);
      setCiudades(data.ciudades);
      setCambios(false);
      toast.success("Listas guardadas");
    } catch {
      toast.error("Error de conexión.");
    } finally {
      setGuardando(false);
    }
  };

  if (cargando) return <p className="text-gray-600">Cargando...</p>;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Listas de riesgo</h1>
        <p className="text-gray-600 mt-1">
          Si un compareciente es de uno de estos países, o tiene su domicilio en
          una de estas ciudades, el formulario le pide la situación patrimonial.
        </p>
      </div>

      <Card title={`Países de riesgo (${paises.length})`}>
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Se aplica por nacionalidad a los extranjeros, y por el país de
            domicilio a las empresas extranjeras. La lista inicial es la del
            GAFI (octubre de 2026) más Colombia, México, Perú y Nicaragua.
          </p>
          <div className="flex gap-2 max-w-md">
            <select
              value={pais}
              onChange={(e) => setPais(e.target.value)}
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm"
            >
              <option value="">Seleccione un país</option>
              {paisesTodos
                .filter((p) => p !== "Ecuador" && !paises.includes(p))
                .map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
            </select>
            <Button
              variant="outline"
              onClick={() => {
                agregar(paises, setPaises, pais);
                setPais("");
              }}
            >
              Agregar
            </Button>
          </div>
          <Fichas
            valores={paises}
            onQuitar={(v) => quitar(paises, setPaises, v)}
          />
        </div>
      </Card>

      <Card title={`Ciudades de riesgo (${ciudades.length})`}>
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Se compara con el cantón del domicilio en Ecuador (la ciudad es la
            cabecera del cantón del mismo nombre).
          </p>
          <div className="flex flex-wrap gap-2 max-w-2xl">
            <select
              value={provincia}
              onChange={(e) => {
                setProvincia(e.target.value);
                setCanton("");
              }}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
            >
              <option value="">Provincia</option>
              {getProvincias().map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select
              value={canton}
              onChange={(e) => setCanton(e.target.value)}
              disabled={!provincia}
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm disabled:bg-gray-100"
            >
              <option value="">Ciudad (cantón)</option>
              {getCantones(provincia)
                .filter((c) => !ciudades.includes(c))
                .map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
            </select>
            <Button
              variant="outline"
              onClick={() => {
                agregar(ciudades, setCiudades, canton);
                setCanton("");
              }}
            >
              Agregar
            </Button>
          </div>
          <Fichas
            valores={ciudades}
            onQuitar={(v) => quitar(ciudades, setCiudades, v)}
          />
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <Button onClick={guardar} loading={guardando} disabled={!cambios}>
          Guardar listas
        </Button>
        {cambios && (
          <span className="text-sm text-amber-700">
            Hay cambios sin guardar.
          </span>
        )}
      </div>
    </div>
  );
};

export default ListasRiesgoPage;
