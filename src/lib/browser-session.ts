import { api, ApiError } from "./api";

const SERVER_SESSION_SECONDS = 24 * 60 * 60;

export function sessionToken(): string {
  return document.cookie.split(";").map(part => part.trim())
    .find(part => part.startsWith("token="))?.slice(6) ?? "";
}

export function storeSession(token: string, remember = false) {
  if (!/^[A-Za-z0-9._-]+$/.test(token)) throw new Error("Invalid access credential");
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  const lifetime = remember ? `; Max-Age=${SERVER_SESSION_SECONDS}` : "";
  document.cookie = `token=${token}; Path=/; SameSite=Lax${secure}${lifetime}`;
}

export function clearSession(expected: string) {
  if (sessionToken() === expected) {
    document.cookie = "token=; Path=/; Max-Age=0; SameSite=Lax";
  }
}

export async function logoutAndRedirect() {
  const token = sessionToken();
  clearSession(token);
  let revoked = true;
  if (token) {
    try {
      await api.post("/v1/auth/logout", { token }, token, {
        cache: "no-store", signal: AbortSignal.timeout(5000),
      });
    } catch (error) {
      revoked = error instanceof ApiError && error.status === 401;
    }
  }
  // A login completed in another tab while revocation was pending belongs
  // to its own session. Leave it intact.
  if (!sessionToken()) window.location.replace(revoked ? "/" : "/login?logout=local");
}
