import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/shared";
import { apiFetch } from "../config/api";
import { FileText, FileEdit, History, Users, ShieldAlert } from "lucide-react";

const HomePage = () => {
  const navigate = useNavigate();
  const { user, hasLexdataAccess, isAdmin } = useAuth();
  // Formularios de mis enlaces (o que registré) que aún no tienen calificación
  const [porCalificar, setPorCalificar] = useState(null);

  useEffect(() => {
    apiFetch("/api/riesgo/pendientes?mios=true&por_pagina=1")
      .then((res) => (res.ok ? res.json() : null))
      .then((d) => setPorCalificar(d ? d.total : null))
      .catch(() => setPorCalificar(null));
  }, []);

  const stats = [
    {
      title: "Matrices Generadas",
      value: "0",
      icon: FileText,
      color: "text-blue-600",
      bgColor: "bg-blue-100",
      show: true,
    },
    {
      title: "Minutas Generadas",
      value: "0",
      icon: FileEdit,
      color: "text-purple-600",
      bgColor: "bg-purple-100",
      show: hasLexdataAccess,
    },
    {
      title: "Documentos Totales",
      value: "0",
      icon: History,
      color: "text-green-600",
      bgColor: "bg-green-100",
      show: true,
    },
    {
      title: "Usuarios del Sistema",
      value: "0",
      icon: Users,
      color: "text-orange-600",
      bgColor: "bg-orange-100",
      show: isAdmin,
    },
  ].filter((stat) => stat.show);

  return (
    <div>
      <div className="flex justify-between">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900">
            Bienvenido, {user?.nombre}
          </h1>
          <p className="text-gray-600 mt-2">
            Sistema de generación de matrices y minutas notariales
          </p>
        </div>
        <div className="w-72">
          <img src="./logo.svg" />
        </div>
      </div>

      {porCalificar > 0 && (
        <button
          type="button"
          onClick={() => navigate("/registro")}
          className="w-full mb-6 p-4 flex items-center gap-3 bg-orange-50 border border-orange-200 rounded-lg text-left hover:bg-orange-100"
        >
          <ShieldAlert className="w-6 h-6 text-orange-600 shrink-0" />
          <span className="text-sm text-orange-900">
            Tiene <strong>{porCalificar}</strong>{" "}
            {porCalificar === 1
              ? "compareciente pendiente"
              : "comparecientes pendientes"}{" "}
            de calificación de riesgo. Vaya a Registro de Clientes → Por
            calificar.
          </span>
        </button>
      )}

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        {stats.map((stat, index) => {
          const Icon = stat.icon;
          return (
            <Card key={index} padding="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm text-gray-600 mb-1">{stat.title}</p>
                  <p className="text-3xl font-bold text-gray-900">
                    {stat.value}
                  </p>
                </div>
                <div
                  className={`w-12 h-12 ${stat.bgColor} rounded-full flex items-center justify-center`}
                >
                  <Icon className={`w-6 h-6 ${stat.color}`} />
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Quick Actions */}
      <Card title="Acciones Rápidas">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            onClick={() => navigate("/matrices")}
            className="p-6 border-2 border-dashed border-gray-300 rounded-lg hover:border-primary-500 hover:bg-primary-50 transition-all text-left"
          >
            <FileText className="w-8 h-8 text-primary-600 mb-3" />
            <h3 className="font-semibold text-gray-900 mb-1">Nueva Matriz</h3>
            <p className="text-sm text-gray-600">
              Generar matriz de compraventa
            </p>
          </button>

          {hasLexdataAccess && (
            <button
              onClick={() => navigate("/minutas")}
              className="p-6 border-2 border-dashed border-gray-300 rounded-lg hover:border-purple-500 hover:bg-purple-50 transition-all text-left"
            >
              <FileEdit className="w-8 h-8 text-purple-600 mb-3" />
              <h3 className="font-semibold text-gray-900 mb-1">Nueva Minuta</h3>
              <p className="text-sm text-gray-600">Generar minuta notarial</p>
            </button>
          )}
        </div>
      </Card>
    </div>
  );
};

export default HomePage;
