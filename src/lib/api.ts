// src/lib/api.ts — Cliente HTTP para el backend gRPC-Gateway

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL?.trim() || "http://localhost:8083"
).replace(/\/+$/, "");

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
  cache?: RequestCache;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function publicErrorMessage(status: number): string {
  if (status === 400 || status === 422) return "Revisa los datos e inténtalo de nuevo.";
  if (status === 401) return "Inicia sesión para continuar.";
  if (status === 403) return "No tienes permiso para realizar esta acción.";
  if (status === 404) return "No encontramos lo que solicitaste.";
  if (status === 409) return "La solicitud entra en conflicto con un registro existente.";
  if (status === 429) return "Hay demasiadas solicitudes. Espera un momento e inténtalo de nuevo.";
  return "No pudimos completar la solicitud. Inténtalo de nuevo más tarde.";
}

async function request<T = unknown>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, token, signal, cache } = options;
  const url = `${API_BASE_URL}${endpoint}`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal,
    cache,
  });

  if (!response.ok) {
    // La respuesta puede contener datos internos o de terceros. No se muestra ni se registra.
    throw new ApiError(response.status, publicErrorMessage(response.status));
  }

  if (response.status === 204) {
    return null as T;
  }

  const data = await response.json();
  return data as T;
}

export const api = {
  get: <T = unknown>(endpoint: string, token?: string, options?: Pick<RequestOptions, "signal" | "cache">) =>
    request<T>(endpoint, { method: "GET", token, ...options }),

  post: <T = unknown>(endpoint: string, body?: unknown, token?: string, options?: Pick<RequestOptions, "signal" | "cache">) =>
    request<T>(endpoint, { method: "POST", body, token, ...options }),

  patch: <T = unknown>(endpoint: string, body?: unknown, token?: string) =>
    request<T>(endpoint, { method: "PATCH", body, token }),

  delete: <T = unknown>(endpoint: string, token?: string) =>
    request<T>(endpoint, { method: "DELETE", token }),
};

export default api;
