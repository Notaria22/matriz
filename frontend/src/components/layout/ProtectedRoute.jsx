import { Navigate } from "react-router";
import { useAuth } from "../../context/AuthContext";
import TerminosPage from "../../pages/TerminosPage";

const ProtectedRoute = ({ children, allowedRoles = [] }) => {
  const { isAuthenticated, loading, user } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-primary-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600">Cargando...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (user?.terminos_pendientes) {
    return <TerminosPage />;
  }

  // El colaborador solo usa el registro de clientes
  if (user?.rol === "colaborador" && !allowedRoles.includes("colaborador")) {
    return <Navigate to="/registro" replace />;
  }

  // El revisor solo usa la revisión de documentos
  if (user?.rol === "revisor" && !allowedRoles.includes("revisor")) {
    return <Navigate to="/revision" replace />;
  }

  // Verificar roles si se especificaron
  if (allowedRoles.length > 0 && !allowedRoles.includes(user?.rol)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-gray-800 mb-2">
            Acceso Denegado
          </h2>
          <p className="text-gray-600">
            No tienes permisos para acceder a esta página.
          </p>
        </div>
      </div>
    );
  }

  return children;
};

export default ProtectedRoute;
