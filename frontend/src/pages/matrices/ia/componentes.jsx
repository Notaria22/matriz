import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "../../../components/shared";

export const Tarjeta = ({ titulo, descripcion, children }) => (
  <section className="bg-white rounded-lg shadow-md">
    <div className="border-b px-6 py-4">
      <h2 className="text-lg font-semibold text-gray-900">{titulo}</h2>
      {descripcion && <p className="text-sm text-gray-500 mt-0.5">{descripcion}</p>}
    </div>
    <div className="p-6">{children}</div>
  </section>
);

export const Navegacion = ({ anterior, siguiente, textoSiguiente = "Siguiente", deshabilitado, cargando, motivo }) => (
  <div className="flex flex-wrap justify-between items-center gap-3 bg-white rounded-lg shadow-md px-6 py-4">
    <div>
      {anterior && (
        <Button variant="secondary" onClick={anterior} icon={<ChevronLeft className="w-4 h-4" />}>
          Anterior
        </Button>
      )}
    </div>
    <div className="flex items-center gap-3">
      {motivo && <span className="text-sm text-gray-500">{motivo}</span>}
      {siguiente && (
        <Button onClick={siguiente} disabled={deshabilitado} loading={cargando}>
          {textoSiguiente} <ChevronRight className="w-4 h-4 ml-1" />
        </Button>
      )}
    </div>
  </div>
);
