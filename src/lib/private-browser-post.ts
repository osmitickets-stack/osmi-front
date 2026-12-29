import type { NextRequest } from "next/server";

export function privateBrowserOrigin(request: NextRequest): boolean {
  const host = request.headers.get("host");
  if (!host || /[\s\/@?#\\]/.test(host)) return false;
  try {
    // NextURL can normalize loopback names. The browser serializes the
    // actual HTTP Host, so compare the incoming authority.
    const origin = new URL(request.nextUrl.protocol + "//" + host);
    return (origin.protocol === "https:" || ["127.0.0.1", "localhost"].includes(origin.hostname)) &&
      request.headers.get("origin") === origin.origin;
  } catch {
    return false;
  }
}

export async function privateJSONBody(request: NextRequest): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError("missing body");
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 4096) {
        await reader.cancel();
        throw new RangeError("body too large");
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  const parsed: unknown = JSON.parse(text + decoder.decode());
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new SyntaxError("invalid body");
  return parsed as Record<string, unknown>;
}
