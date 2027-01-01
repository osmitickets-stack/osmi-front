// src/lib/api.ts — Cliente HTTP para el backend gRPC-Gateway

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL?.trim() || "http://localhost:8083"
).replace(/\/+$/, "");

type CheckoutAdmissionPath = "/v1/orders" | "/v1/payments/intent";
type CheckoutPilot = { origin: string; endsAt: number };

export function checkoutPilotConfig(origin: string | undefined, end: string | undefined): CheckoutPilot | null {
  if (!origin || !end || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(end)) return null;
  const endsAt = Date.parse(end);
  if (!Number.isFinite(endsAt) || new Date(endsAt).toISOString() !== (end.includes(".") ? end : end.replace(/Z$/, ".000Z"))) return null;
  try {
    const url = new URL(origin);
    if (origin !== url.origin && origin !== url.origin + "/") return null;
    if (url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) return null;
    return { origin: url.origin, endsAt };
  } catch {
    return null;
  }
}

export function isCheckoutAdmissionCode(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value);
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  token?: string;
  signal?: AbortSignal;
  cache?: RequestCache;
  admission?: { origin: string; code: string };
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
  const { method = "GET", body, token, signal, cache, admission } = options;
  const url = `${admission?.origin ?? API_BASE_URL}${endpoint}`;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (admission) headers["X-OSMI-Checkout-Admission"] = admission.code;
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
      ...(admission && { redirect: "error", credentials: "omit", referrerPolicy: "no-referrer" }),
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

export async function postCheckoutAdmission<T>(
  pilot: CheckoutPilot, endpoint: CheckoutAdmissionPath, body: unknown, token: string | undefined, code: string,
): Promise<T> {
  if (endpoint !== "/v1/orders" && endpoint !== "/v1/payments/intent") {
    throw new TypeError("La ruta no admite el código privado.");
  }
  const local = typeof window !== "undefined" && window.location.hostname === "127.0.0.1";
  if ((!pilot.origin.startsWith("https://") && !local) || !isCheckoutAdmissionCode(code) || Date.now() >= pilot.endsAt) {
    throw new ApiError(503, "La ventana de compra no está disponible.");
  }
  return request<T>(endpoint, { method: "POST", body, token, cache: "no-store", admission: { origin: pilot.origin, code } });
}

export default api;
