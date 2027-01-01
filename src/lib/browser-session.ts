import { api, ApiError } from "./api";

const SERVER_SESSION_SECONDS = 24 * 60 * 60;
const SESSION_CHANGE = "osmi:session-change";

function notifySessionChange() {
  window.dispatchEvent(new Event(SESSION_CHANGE));
  try {
    localStorage.setItem(SESSION_CHANGE, crypto.randomUUID());
  } catch {
    // The active tab still receives the change when browser storage is unavailable.
  }
}

export function onSessionChange(listener: (remote: boolean) => void) {
  const inThisTab = () => listener(false);
  const otherTab = (event: StorageEvent) => {
    if (event.key === SESSION_CHANGE) listener(true);
  };
  window.addEventListener(SESSION_CHANGE, inThisTab);
  window.addEventListener("storage", otherTab);
  return () => {
    window.removeEventListener(SESSION_CHANGE, inThisTab);
    window.removeEventListener("storage", otherTab);
  };
}

export function sessionToken(): string {
  return document.cookie.split(";").map(part => part.trim())
    .find(part => part.startsWith("token="))?.slice(6) ?? "";
}

export function storeSession(token: string, remember = false) {
  if (!/^[A-Za-z0-9._-]+$/.test(token)) throw new Error("Invalid access credential");
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  const lifetime = remember ? `; Max-Age=${SERVER_SESSION_SECONDS}` : "";
  document.cookie = `token=${token}; Path=/; SameSite=Lax${secure}${lifetime}`;
  notifySessionChange();
}

export function clearSession(expected: string) {
  if (expected && sessionToken() === expected) {
    document.cookie = "token=; Path=/; Max-Age=0; SameSite=Lax";
    notifySessionChange();
  }
}

let logoutInProgress = false;

export function sessionIsClosing() {
  return logoutInProgress;
}

export async function logoutAndRedirect() {
  if (logoutInProgress) return;
  logoutInProgress = true;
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
  logoutInProgress = false;
  if (!sessionToken()) window.location.replace(revoked ? "/" : "/login?logout=local");
}
