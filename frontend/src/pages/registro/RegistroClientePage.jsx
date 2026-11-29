import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { Download } from "lucide-react";
import FormularioRegistro from "../../components/registro/FormularioRegistro";
import VistaRegistro from "../../components/registro/VistaRegistro";
import { errorDeApi } from "../../utils/erroresApi";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:8000";

/** Link público que la notaría envía al cliente para que llene sus datos. */
const RegistroClientePage = () => {
  const { token } = useParams();
  const [tokenInfo, setTokenInfo] = useState(null); // null = verificando
  const [enviado, setEnviado] = useState(null); // registro enviado
  // Cliente ya registrado: confirma su fecha de nacimiento para ver sus datos
  const [datosIniciales, setDatosIniciales] = useState(null);
  const [precargaResuelta, setPrecargaResuelta] = useState(false);
  const [fechaNacimiento, setFechaNacimiento] = useState("");
  const [errorPrecarga, setErrorPrecarga] = useState("");
  const [cargando, setCargando] = useState(false);

  useEffect(() => {
    const verificar = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/api/public/registro/verificar/${token}`,
        );
        const data = await res.json();
        setTokenInfo(
          data.valido && data.tipo && data.documento
            ? {
                valido: true,
                tipo: data.tipo,
                documento: data.documento,
                tipo_documento: data.tipo_documento,
                precarga_disponible: data.precarga_disponible,
                patrimonio_obligatorio: data.patrimonio_obligatorio,
              }
            : { valido: false, mensaje: data.mensaje },
        );
      } catch {
        setTokenInfo({ valido: false });
      }
    };
    verificar();
  }, [token]);

  const cargarDatos = async () => {
    if (!fechaNacimiento) {
      setErrorPrecarga("Escriba la fecha de nacimiento.");
      return;
    }
    setCargando(true);
    setErrorPrecarga("");
    try {
      const res = await fetch(
        `${API_BASE}/api/public/registro/${token}/precarga`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fecha_nacimiento: fechaNacimiento }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setDatosIniciales(data);
        setPrecargaResuelta(true);
      } else if (res.status === 403) {
        setTokenInfo({ valido: false, mensaje: data.detail });
      } else {
        setErrorPrecarga(
          typeof data.detail === "string"
            ? data.detail
            : "No se pudieron cargar sus datos.",
        );
      }
    } catch {
      setErrorPrecarga("Error de conexión. Intente nuevamente.");
    } finally {
      setCargando(false);
    }
  };

  const enviar = async (payload) => {
    let res;
    try {
      res = await fetch(`${API_BASE}/api/public/registro/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch {
      throw new Error("Error de conexión. Intente nuevamente.");
    }
    if (!res.ok) {
      throw await errorDeApi(
        res,
        "Error al guardar los datos. Intente nuevamente.",
      );
    }
    setEnviado({
      tipo: payload.tipo,
      origen: "formulario_publico",
      fecha: new Date().toISOString(),
      acepta_condiciones: payload.acepta_condiciones,
      acepta_privacidad: payload.acepta_privacidad,
      payload,
    });
    document.title = `formulario-UAFE-notaria22UIO-${tokenInfo.documento}`;
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (tokenInfo === null) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-gray-600">Verificando enlace...</p>
        </div>
      </div>
    );
  }
  if (!tokenInfo.valido) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="bg-white rounded-xl shadow-md p-8 max-w-md w-full text-center">
          <h1 className="text-xl font-bold text-gray-900 mb-2">
            Enlace no válido
          </h1>
          <p className="text-gray-600">
            {tokenInfo.mensaje?.includes("bloqueó")
              ? tokenInfo.mensaje
              : "Este enlace no es válido, ya fue utilizado o ha expirado. Por favor contacte a la notaría para obtener un nuevo enlace."}
          </p>
        </div>
      </div>
    );
  }
  if (enviado) {
    return (
      <>
        <div className="no-print min-h-screen flex items-center justify-center bg-gray-50 px-4">
          <div className="bg-white rounded-xl shadow-md p-8 max-w-md w-full text-center">
            <h1 className="text-xl font-bold text-gray-900 mb-2">
              ¡Datos registrados!
            </h1>
            <p className="text-gray-600">
              Sus datos han sido guardados correctamente. Al momento de su cita,
              el personal de la notaría ya tendrá su información disponible.
            </p>
            <p className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm font-medium text-amber-800">
              Descargue el formulario y fírmelo física o electrónicamente.
            </p>
            <button
              type="button"
              onClick={() => window.print()}
              className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium"
            >
              <Download className="w-4 h-4" /> Descargar formulario
            </button>
          </div>
        </div>
        <div className="hidden print:block">
          <VistaRegistro registro={enviado} imprimible />
        </div>
      </>
    );
  }

  if (tokenInfo.precarga_disponible && !precargaResuelta) {
    const esEmpresa = tokenInfo.tipo === "empresa";
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="bg-white rounded-xl shadow-md p-8 max-w-md w-full space-y-4">
          <h1 className="text-xl font-bold text-gray-900">
            Ya tenemos sus datos
          </h1>
          <p className="text-gray-600 text-sm">
            {esEmpresa
              ? "Esta empresa ya se registró antes en la notaría."
              : "Usted ya se registró antes en la notaría."}{" "}
            Para cargar los datos y solo corregir lo que haya cambiado, por su
            seguridad escriba la fecha de nacimiento{" "}
            {esEmpresa ? "del representante legal" : "del titular"}.
          </p>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Fecha de nacimiento
            </label>
            <input
              type="date"
              value={fechaNacimiento}
              onChange={(e) => {
                setFechaNacimiento(e.target.value);
                setErrorPrecarga("");
              }}
              data-campo="fecha_verificacion"
              className={`w-full px-3 py-2 border rounded-lg text-sm ${errorPrecarga ? "border-red-400 bg-red-50" : "border-gray-300"}`}
            />
            {errorPrecarga && (
              <p className="text-red-500 text-xs mt-1">{errorPrecarga}</p>
            )}
          </div>
          <button
            type="button"
            onClick={cargarDatos}
            disabled={cargando}
            className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium disabled:opacity-50"
          >
            {cargando ? "Cargando..." : "Cargar mis datos"}
          </button>
          <button
            type="button"
            onClick={() => setPrecargaResuelta(true)}
            className="w-full py-2 text-sm text-gray-600 hover:underline"
          >
            Prefiero llenar todo desde cero
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 py-8 px-4">
      {datosIniciales && (
        <p className="max-w-2xl mx-auto mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-800">
          Cargamos sus datos anteriores. Revise y corrija lo que haya cambiado;
          si todo está igual, complete lo que falte del trámite y envíe.
        </p>
      )}
      <FormularioRegistro
        tipo={tokenInfo.tipo}
        documento={tokenInfo.documento}
        tipoDocumento={tokenInfo.tipo_documento}
        documentoFijo
        datosIniciales={datosIniciales}
        patrimonioObligatorio={!!tokenInfo.patrimonio_obligatorio}
        onEnviar={enviar}
      />
    </div>
  );
};

export default RegistroClientePage;
