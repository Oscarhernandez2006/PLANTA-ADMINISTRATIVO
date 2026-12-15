import axios from 'axios';

let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

const configuredApiBase = (import.meta.env.VITE_API_URL as string | undefined)
  ?.trim()
  .replace(/\/+$/, '');
// Sin VITE_API_URL se usa el mismo origen (/api): en desarrollo lo proxya Vite y en
// producción nginx (deploy/nginx.conf).
const apiBase = configuredApiBase ? `${configuredApiBase.replace(/\/api$/i, '')}/api` : '/api';

/** URL base del API tal como la usa esta instalación (para diagnóstico). */
export const API_BASE_URL = apiBase;

/** Cliente HTTP base. */
export const api = axios.create({
  baseURL: apiBase,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  if (authToken) {
    config.headers['X-Sigpro-Authorization'] = `Bearer ${authToken}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (error) => {
    const status = error?.response?.status;
    const url: string | undefined = error?.config?.url;
    // Cierra sesión ante 401, salvo en endpoints de credenciales puntuales
    // (login y verificación de administrador), que manejan su propio error.
    const isCredentialCheck =
      url === '/auth/login' || url === '/auth/verify-admin';
    if (status === 401 && !isCredentialCheck && onUnauthorized) {
      onUnauthorized();
    }
    // El servidor indica qué permiso faltó: se muestra el aviso para que el usuario sepa cuál pedir.
    const permiso = error?.response?.data?.permiso;
    if (status === 403 && permiso?.modulo && onSinPermiso) {
      onSinPermiso(permiso);
    }
    return Promise.reject(error);
  },
);

let onSinPermiso: ((p: { modulo: string; accion?: string }) => void) | null = null;

export function setSinPermisoHandler(cb: typeof onSinPermiso) {
  onSinPermiso = cb;
}

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function setUnauthorizedHandler(cb: (() => void) | null) {
  onUnauthorized = cb;
}
