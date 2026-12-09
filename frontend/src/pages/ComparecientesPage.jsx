import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Button, Card } from "../components/shared";
import ComparecienteSearch from "../components/comparecientes/ComparecienteSearch";
import ComparecienteCard from "../components/comparecientes/ComparecienteCard";
import EmpresaCard from "../components/comparecientes/EmpresaCard";
import RegistroInterno from "../components/registro/RegistroInterno";
import VistaRegistro from "../components/registro/VistaRegistro";
import HistorialUAFE from "../components/comparecientes/HistorialUAFE";
import { PanelCalificacion } from "../components/registro/CalificacionRiesgo";
import { apiFetch } from "../config/api";
import API_CONFIG from "../config/api";
import { useToast } from "../hooks/useToast";
import { transformToCamelCase } from "../utils/transformPartyData";
import {
  Plus,
  Edit,
  ArrowLeft,
  User,
  Building2,
  Printer,
  AlertTriangle,
} from "lucide-react";

const ComparecientesPage = () => {
  const navigate = useNavigate();
  // El compareciente abierto queda en la URL (?tipo=persona&doc=...): al volver
  // atrás desde otra pantalla se carga solo, sin buscarlo de nuevo.
  const [searchParams, setSearchParams] = useSearchParams();
  // 'persona' | 'empresa'
  const [entityType, setEntityType] = useState(
    searchParams.get("tipo") === "empresa" ? "empresa" : "persona",
  );

  // Estados compartidos por los dos modos
  const [view, setView] = useState("search"); // 'search' | 'create' | 'edit' | 'view'
  const [loading, setLoading] = useState(false);
  const [currentPersona, setCurrentPersona] = useState(null);
  const [currentEmpresa, setCurrentEmpresa] = useState(null);
  // Documento a actualizar cuando se llega desde "Nuevo" (ya registrado)
  const [documentoEditar, setDocumentoEditar] = useState("");
  // Último formulario llenado (se muestra en el orden del formulario)
  const [registroVigente, setRegistroVigente] = useState(null);
  // cargando | si | no: si no hay formulario, se avisa en vez de ocultar "Imprimir"
  const [estadoVigente, setEstadoVigente] = useState("cargando");
  const [nivelVigente, setNivelVigente] = useState(null);
  const toast = useToast();

  // ─── Helpers de navegación ───────────────────────────────────────────────
  const handleBackToSearch = () => {
    setView("search");
    setSearchParams({}, { replace: true });
    if (entityType === "persona") setCurrentPersona(null);
    else setCurrentEmpresa(null);
  };

  const handleSwitchType = (type) => {
    if (type === entityType) return;
    setEntityType(type);
    setView("search");
    setSearchParams({}, { replace: true });
    setCurrentPersona(null);
    setCurrentEmpresa(null);
  };

  const recordarEnUrl = (tipo, documento) =>
    setSearchParams({ tipo, doc: documento }, { replace: true });

  const documentoActual =
    entityType === "persona"
      ? currentPersona?.documentNumber
      : currentEmpresa?.ruc;

  useEffect(() => {
    if (view !== "view" || !documentoActual) return;
    let cancelado = false;
    setRegistroVigente(null);
    setEstadoVigente("cargando");
    setNivelVigente(null);
    apiFetch(
      `/api/registro/vigente/${entityType}/${encodeURIComponent(documentoActual)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelado) return;
        setRegistroVigente(data);
        setEstadoVigente(data ? "si" : "no");
      })
      .catch(() => !cancelado && setEstadoVigente("no"));
    return () => {
      cancelado = true;
    };
  }, [view, entityType, documentoActual]);

  const imprimir = () =>
    window.open(
      `/comparecientes/imprimir/${entityType}/${encodeURIComponent(documentoActual)}`,
      "_blank",
    );

  const imprimirCalificacion = () =>
    window.open(
      `/comparecientes/calificacion/${entityType}/${encodeURIComponent(documentoActual)}`,
      "_blank",
    );

  // ─── Lógica Persona Natural ──────────────────────────────────────────────
  const handleSearchPersona = async (documentNumber) => {
    setLoading(true);
    try {
      const response = await apiFetch(
        `${API_CONFIG.ENDPOINTS.PARTIES}/${documentNumber}`,
      );
      if (response.ok) {
        const data = await response.json();
        setCurrentPersona(transformToCamelCase(data));
        setView("view");
        recordarEnUrl("persona", data.document_number);
      } else if (response.status === 404) {
        toast.info("Compareciente no encontrado. Puede crear uno nuevo.");
        setCurrentPersona(null);
      } else {
        const err = await response.json();
        toast.error(err.detail || "Error al buscar compareciente");
      }
    } catch {
      toast.error("Error al buscar compareciente");
    } finally {
      setLoading(false);
    }
  };

  const handlePersonaSuccess = (data) => {
    setCurrentPersona(transformToCamelCase(data));
    setView("view");
    if (data?.document_number) recordarEnUrl("persona", data.document_number);
  };

  // ─── Lógica Empresa ──────────────────────────────────────────────────────
  const handleSearchEmpresa = async (ruc) => {
    setLoading(true);
    try {
      const response = await apiFetch(
        `${API_CONFIG.ENDPOINTS.COMPANIES}/${ruc}`,
      );
      if (response.ok) {
        const data = await response.json();
        setCurrentEmpresa(transformToCamelCase(data));
        setView("view");
        recordarEnUrl("empresa", data.ruc);
      } else if (response.status === 404) {
        toast.info("Empresa no encontrada. Puede registrar una nueva.");
        setCurrentEmpresa(null);
      } else {
        const err = await response.json();
        toast.error(err.detail || "Error al buscar empresa");
      }
    } catch {
      toast.error("Error al buscar empresa");
    } finally {
      setLoading(false);
    }
  };

  const handleEmpresaSuccess = (data) => {
    setCurrentEmpresa(transformToCamelCase(data));
    setView("view");
    if (data?.ruc) recordarEnUrl("empresa", data.ruc);
  };

  // Al llegar con ?doc= (volver atrás, o desde Registro de Clientes), se abre solo
  const abiertoDeUrl = useRef(false);
  useEffect(() => {
    if (abiertoDeUrl.current) return;
    abiertoDeUrl.current = true;
    const doc = searchParams.get("doc");
    if (!doc) return;
    if (searchParams.get("tipo") === "empresa") handleSearchEmpresa(doc);
    else handleSearchPersona(doc);
    // solo al abrir la página
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const nombreActual =
    entityType === "persona"
      ? [currentPersona?.names, currentPersona?.lastNames]
          .filter(Boolean)
          .join(" ")
      : currentEmpresa?.razonSocial;
  const enviarLink = () =>
    navigate(
      `/registro?tipo=${entityType}&doc=${encodeURIComponent(documentoActual)}&nombre=${encodeURIComponent(nombreActual || "")}`,
    );

  // ─── Render ──────────────────────────────────────────────────────────────
  const isPersona = entityType === "persona";
  const currentItem = isPersona ? currentPersona : currentEmpresa;

  return (
    <div>
      {/* Encabezado */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">
            Gestión de Comparecientes
          </h1>
          <p className="text-gray-600 mt-1">
            Buscar, crear y editar personas naturales y empresas
          </p>
        </div>

        {view === "search" && (
          <Button
            variant="primary"
            icon={<Plus className="w-5 h-5" />}
            onClick={() => setView("create")}
          >
            {isPersona ? "Nuevo Compareciente" : "Nueva Empresa"}
          </Button>
        )}

        {(view === "view" || view === "edit") && (
          <Button
            variant="secondary"
            icon={<ArrowLeft className="w-5 h-5" />}
            onClick={handleBackToSearch}
          >
            Volver a Búsqueda
          </Button>
        )}
      </div>

      {/* Toggle Persona / Empresa */}
      <div className="flex gap-1 p-1 bg-gray-100 rounded-lg w-fit mb-6">
        <button
          onClick={() => handleSwitchType("persona")}
          className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all ${
            isPersona
              ? "bg-white text-gray-900 shadow-sm"
              : "text-gray-500 hover:text-gray-700"
          }`}
        >
          <User className="w-4 h-4" />
          Persona Natural
        </button>
        <button
          onClick={() => handleSwitchType("empresa")}
          className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-all ${
            !isPersona
              ? "bg-white text-gray-900 shadow-sm"
              : "text-gray-500 hover:text-gray-700"
          }`}
        >
          <Building2 className="w-4 h-4" />
          Empresa
        </button>
      </div>

      {/* ── BÚSQUEDA ── */}
      {view === "search" && (
        <div className="max-w-2xl">
          {isPersona ? (
            <>
              <ComparecienteSearch
                onSearch={handleSearchPersona}
                loading={loading}
              />
              <div className="mt-8 p-6 bg-blue-50 rounded-lg border border-blue-200">
                <h3 className="font-semibold text-blue-900 mb-2">
                  ℹ️ Instrucciones
                </h3>
                <ul className="text-sm text-blue-800 space-y-1">
                  <li>
                    • Busque un compareciente existente por número de cédula
                  </li>
                  <li>• Si no existe, podrá crear uno nuevo</li>
                  <li>
                    • "Editar" abre el formulario completo y crea una
                    declaración nueva
                  </li>
                </ul>
              </div>
            </>
          ) : (
            <>
              <ComparecienteSearch
                onSearch={handleSearchEmpresa}
                loading={loading}
                placeholder="Ej: 1790012345001"
                label="Buscar por RUC"
                mode="ruc"
              />
              <div className="mt-8 p-6 bg-amber-50 rounded-lg border border-amber-200">
                <h3 className="font-semibold text-amber-900 mb-2">
                  ℹ️ Instrucciones
                </h3>
                <ul className="text-sm text-amber-800 space-y-1">
                  <li>• Busque una empresa existente por RUC</li>
                  <li>• Si no existe, podrá registrar una nueva</li>
                  <li>
                    • Con "Nueva Empresa" se registra también al representante
                    legal
                  </li>
                </ul>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── NUEVO (mismo formulario del cliente) ── */}
      {view === "create" && (
        <RegistroInterno
          key={`nuevo-${entityType}`}
          tipo={entityType}
          modo="nuevo"
          onGuardado={(data) => {
            toast.success("Datos registrados correctamente");
            if (isPersona) handlePersonaSuccess(data);
            else handleEmpresaSuccess(data);
          }}
          onCancelar={() => setView("search")}
          onActualizar={(doc) => {
            setDocumentoEditar(doc);
            setView("edit");
          }}
        />
      )}

      {/* ── ACTUALIZAR: identidad precargada, parte UAFE vacía ── */}
      {view === "edit" && (
        <RegistroInterno
          key={`actualizar-${entityType}-${documentoEditar || documentoActual}`}
          tipo={entityType}
          modo="actualizar"
          documento={documentoEditar || documentoActual}
          onGuardado={(data) => {
            toast.success("Datos actualizados correctamente");
            setDocumentoEditar("");
            if (isPersona) handlePersonaSuccess(data);
            else handleEmpresaSuccess(data);
          }}
          onCancelar={() => {
            const veniaDeNuevo = !!documentoEditar;
            setDocumentoEditar("");
            setView(veniaDeNuevo || !currentItem ? "search" : "view");
          }}
        />
      )}

      {/* ── VER ── */}
      {view === "view" && currentItem && (
        <div className="space-y-4">
          <div className="flex justify-end gap-3">
            {registroVigente && (
              <Button
                variant="secondary"
                icon={<Printer className="w-5 h-5" />}
                onClick={imprimir}
              >
                Imprimir declaración
              </Button>
            )}
            {nivelVigente && (
              <Button
                variant="secondary"
                icon={<Printer className="w-5 h-5" />}
                onClick={imprimirCalificacion}
              >
                Imprimir calificación
              </Button>
            )}
            <Button
              variant="primary"
              icon={<Edit className="w-5 h-5" />}
              onClick={() => setView("edit")}
            >
              {isPersona ? "Editar Compareciente" : "Editar Empresa"}
            </Button>
          </div>

          {estadoVigente === "no" && (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900 flex flex-wrap items-start justify-between gap-3">
              <p className="flex items-start gap-2 max-w-2xl">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                Este compareciente no tiene un formulario que se pueda imprimir:
                se registró por otro camino o con una versión anterior del
                sistema. Envíele un enlace para que revise sus datos (le llegan
                precargados) y lo envíe.
              </p>
              <button
                type="button"
                onClick={enviarLink}
                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-medium"
              >
                Generar enlace
              </button>
            </div>
          )}

          <Card title="Calificación de riesgo">
            <PanelCalificacion
              key={`${entityType}-${documentoActual}`}
              tipo={entityType}
              documento={documentoActual}
              onGenerarLink={enviarLink}
              onEditar={() => setView("edit")}
              onCargado={(d) => setNivelVigente(d?.nivel || null)}
            />
          </Card>

          {isPersona && currentPersona?.representanteLegalDe?.length > 0 && (
            <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-900">
              <p className="font-medium flex items-center gap-2">
                <Building2 className="w-4 h-4" /> También es representante legal
                de:
              </p>
              <ul className="mt-1 ml-6 list-disc">
                {currentPersona.representanteLegalDe.map((e) => (
                  <li key={e.ruc}>
                    {e.razon_social} (RUC {e.ruc})
                    {e.cargo ? ` · ${e.cargo}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {registroVigente ? (
            <VistaRegistro registro={registroVigente} mostrarAlertas />
          ) : isPersona ? (
            <ComparecienteCard data={currentPersona} showPartner={true} />
          ) : (
            <EmpresaCard data={currentEmpresa} />
          )}

          {isPersona ? (
            <HistorialUAFE
              declaraciones={currentPersona.declaraciones}
              pendientes={[
                {
                  titulo: "Datos personales",
                  items: currentPersona.datosReportadosPendientes,
                },
              ]}
              onActualizado={() =>
                handleSearchPersona(currentPersona.documentNumber)
              }
            />
          ) : (
            <HistorialUAFE
              declaraciones={currentEmpresa.declaraciones}
              pendientes={[
                {
                  titulo: "Datos de la empresa",
                  items: currentEmpresa.datosReportadosPendientes,
                },
                {
                  titulo: "Representante legal",
                  items: currentEmpresa.repDatosReportadosPendientes,
                },
              ]}
              onActualizado={() => handleSearchEmpresa(currentEmpresa.ruc)}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default ComparecientesPage;
