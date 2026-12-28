console.log("API URL:", import.meta.env.VITE_API_URL);
const API_CONFIG = {
  BASE_URL: import.meta.env.VITE_API_URL || "http://localhost:8000",
  ENDPOINTS: {
    // Auth
    LOGIN: "/api/auth/login",
    VERIFY: "/api/auth/verify",
    LOGOUT: "/api/auth/logout",

    // System Users
    SYSTEM_USERS: "/api/system-users",

    // Comparecientes
    PARTIES: "/api/users",

    // Empresas
    COMPANIES: "/api/companies",

    // Documents
    GENERATE_MATRIZ: "/api/documents/generate-matriz",
    GENERATE_MINUTA: "/api/minutes/generate-minuta",
    GENERATE_PROMESA: "/api/minutes/generate-promesa",
    GENERATE_PODER: "/api/minutes/generate-poder",

    // Registro de clientes
    GENERAR_TOKEN: "/api/registro/generar-token",
    LISTAR_TOKENS: "/api/registro/tokens",
    DOWNLOAD_DOCUMENT: "/api/documents/download",
  },
};

export const getApiUrl = (endpoint) => {
  return `${API_CONFIG.BASE_URL}${endpoint}`;
};

export const getToken = () => {
  return document.cookie
    .split("; ")
    .find((row) => row.startsWith("token="))
    ?.split("=")[1];
};

export const apiFetch = async (endpoint, options = {}) => {
  const token = getToken();

  const headers = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(getApiUrl(endpoint), {
    ...options,
    headers,
  });

  return response;
};

export const apiUpload = async (endpoint, formData) => {
  const token = getToken();
  return fetch(getApiUrl(endpoint), {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
};

export default API_CONFIG;
