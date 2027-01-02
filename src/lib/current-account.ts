import { api } from "./api";

const USER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The token supplies only the lookup ID. Auth and all account fields come from
// the backend, which requires an authentic credential and owns the role.
export function accountIdFromToken(token: string): string | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  let id: unknown;
  try {
    id = (JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { user_id?: unknown }).user_id;
  } catch {
    return null;
  }
  return typeof id === "string" && USER_ID.test(id) ? id : null;
}

export async function readCurrentAccount(token: string, signal?: AbortSignal) {
  const id = accountIdFromToken(token);
  if (!id) return null;
  const user = await api.get<{ userId?: string; user_id?: string; status: string; name?: string; email?: string; avatarUrl?: string; role: string }>(
    `/v1/users/${id}`, token, { cache: "no-store", signal },
  );
  return user && (user.userId ?? user.user_id) === id && user.status === "active" ? user : null;
}
