import { NextRequest, NextResponse } from "next/server";

const cookie = "osmi-guest-purchases";
const path = "/api/guest-recovery";
const endpoint = "/v1/guest-recovery";
const actions = new Set(["start", "verify", "tickets", "ticket", "end"]);
const privateHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

function reply(status: number, value: unknown = {}) {
  return NextResponse.json(value, { status, headers: privateHeaders });
}

async function readBody(request: NextRequest): Promise<string> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return text + decoder.decode();
      size += chunk.value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        throw new RangeError("guest recovery body too large");
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  if (process.env.NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED !== "true") return reply(503);
  const { action } = await context.params;
  if (!actions.has(action)) return reply(404);
  const secure = request.nextUrl.protocol === "https:";
  const host = request.headers.get("host");
  if (!host || /[\s\/@?#\\]/.test(host)) return reply(403);
  let frontOrigin: URL;
  try {
    // NextURL canonicalizes loopback aliases. The browser uses the original
    // Host when it serializes its origin, so compare against that authority.
    frontOrigin = new URL(request.nextUrl.protocol + "//" + host);
  } catch { return reply(403); }
  if ((!secure && !["127.0.0.1", "localhost"].includes(frontOrigin.hostname)) ||
      request.headers.get("origin") !== frontOrigin.origin) {
    return reply(403);
  }
  let input: Record<string, unknown>;
  try {
    const raw = await readBody(request);
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return reply(400);
    input = parsed as Record<string, unknown>;
  } catch (error) { return reply(error instanceof RangeError ? 413 : 400); }

  const proof = request.cookies.get(cookie)?.value ?? "";
  let payload: Record<string, unknown>;
  switch (action) {
    case "start":
      payload = { email: input.email };
      break;
    case "verify":
      payload = { email: input.email, code: input.code };
      break;
    default:
      if (!tokenPattern.test(proof)) return reply(401);
      payload = { accessToken: proof };
      if (action === "ticket") payload.ticketId = input.ticketId;
      if (action === "tickets") payload.cursor = input.cursor;
  }
  if (Object.values(payload).some(value => value !== undefined && typeof value !== "string")) return reply(400);

  try {
    const base = (process.env.NEXT_PUBLIC_API_URL?.trim() || "http://127.0.0.1:8083").replace(/\/+$/, "");
    const upstream = await fetch(base + endpoint + "/" + action, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      const status = [400, 401, 403, 404, 412, 429, 503].includes(upstream.status) ? upstream.status : 502;
      const response = reply(status);
      if (status === 401 && tokenPattern.test(proof)) response.cookies.set(cookie, "", cookieOptions(secure, 0));
      return response;
    }
    if (action === "start") return reply(200);
    if (action === "end") {
      const response = reply(200);
      response.cookies.set(cookie, "", cookieOptions(secure, 0));
      return response;
    }
    const result = await upstream.json();
    if (action === "verify") {
      if (!tokenPattern.test(result?.accessToken ?? "") || result.expiresInSeconds !== 1800) return reply(502);
      const response = reply(200);
      response.cookies.set(cookie, result.accessToken, cookieOptions(secure, result.expiresInSeconds));
      return response;
    }
    return reply(200, result);
  } catch { return reply(502); }
}

function cookieOptions(secure: boolean, maxAge: number) {
  return { path, httpOnly: true, secure, sameSite: "strict" as const, maxAge };
}
