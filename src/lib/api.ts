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

  readonly maintenance: boolean;

  constructor(status: number, message: string, maintenance = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.maintenance = maintenance;
  }
}

class ApiConnectionError extends Error {
  constructor() {
    super("No pudimos conectarnos. Inténtalo de nuevo.");
    this.name = "ApiConnectionError";
  }
}

export type PublicReadIssue =
  | "not-found" | "sign-in" | "forbidden" | "maintenance"
  | "connection" | "unavailable" | "server";

export type PublicReadResult<T> =
  | { ok: true; data: T }
  | { ok: false; issue: PublicReadIssue };

export async function readPublic<T>(endpoint: string, decode: (body: unknown) => T): Promise<PublicReadResult<T>> {
  try {
    return { ok: true, data: decode(await request(endpoint, { cache: "no-store" })) };
  } catch (error) {
    if (error instanceof ApiConnectionError) return { ok: false, issue: "connection" };
    if (error instanceof ApiError) {
      if (error.maintenance) return { ok: false, issue: "maintenance" };
      switch (error.status) {
        case 401: return { ok: false, issue: "sign-in" };
        case 403: return { ok: false, issue: "forbidden" };
        case 404: return { ok: false, issue: "not-found" };
        case 408:
        case 429:
        case 502:
        case 503:
        case 504: return { ok: false, issue: "unavailable" };
      }
    }
    return { ok: false, issue: "server" };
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

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal,
      cache,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
    throw new ApiConnectionError();
  }

  if (!response.ok) {
    // La respuesta puede contener datos internos o de terceros. No se muestra ni se registra.
    let maintenance = false;
    if (response.status === 503) {
      const body: unknown = await response.json().catch(() => null);
      maintenance = typeof body === "object" && body !== null &&
        "code" in body && body.code === "OSMI_MAINTENANCE";
    }
    throw new ApiError(response.status, publicErrorMessage(response.status), maintenance);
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
