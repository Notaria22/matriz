import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../config/api";

/** Primera vez que entra (o cuando cambian): aceptar los términos de uso. */
const TerminosPage = () => {
  const { aceptarTerminos, logout } = useAuth();
  const [terminos, setTerminos] = useState(null);
  const [leido, setLeido] = useState(false);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    apiFetch("/api/auth/terminos")
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then(setTerminos)
      .catch(() => setError("No se pudieron cargar los términos."));
  }, []);

  const aceptar = async () => {
    if (!leido) {
      setError("Marque la casilla para confirmar que leyó los términos.");
      return;
    }
    setEnviando(true);
    setError("");
    const ok = await aceptarTerminos();
    if (!ok) setError("No se pudo registrar la aceptación. Intente de nuevo.");
    setEnviando(false);
  };

  return (
    <div className="min-h-screen bg-gray-50 py-10 px-4">
      <div className="max-w-3xl mx-auto bg-white rounded-xl shadow-md p-8 space-y-5">
        <div className="text-center space-y-2">
          <img
            src="/logo.svg"
            alt="Notaría Vigésimo Segunda"
            className="h-16 mx-auto object-contain"
            onError={(e) => {
              e.target.style.display = "none";
            }}
          />
          <h1 className="text-xl font-bold text-gray-900">
            {terminos?.titulo || "Términos y condiciones de uso"}
          </h1>
          <p className="text-sm text-gray-600">
            Para usar el sistema debe leer y aceptar estos términos.
          </p>
        </div>

        {terminos && (
          <ol className="space-y-3 text-sm text-gray-800 text-justify leading-relaxed max-h-[55vh] overflow-y-auto pr-2 border rounded-lg p-4">
            {terminos.clausulas.map((c, i) => (
              <li key={c.titulo}>
                <strong>
                  {i + 1}. {c.titulo}.
                </strong>{" "}
                {c.texto}
              </li>
            ))}
          </ol>
        )}

        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={leido}
            onChange={(e) => {
              setLeido(e.target.checked);
              setError("");
            }}
            className={`w-4 h-4 mt-0.5 rounded ${error && !leido ? "outline outline-2 outline-red-500" : ""}`}
          />
          <span className="text-sm text-gray-800">
            He leído y acepto los términos y condiciones de uso del sistema.
          </span>
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex gap-3">
          <button
            type="button"
            onClick={logout}
            className="px-5 py-2.5 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
          >
            Salir
          </button>
          <button
            type="button"
            onClick={aceptar}
            disabled={enviando || !terminos}
            className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg disabled:opacity-50"
          >
            {enviando ? "Guardando..." : "Acepto"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default TerminosPage;
