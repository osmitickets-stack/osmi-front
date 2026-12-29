import { NextRequest, NextResponse } from "next/server";
import { privateBrowserOrigin, privateJSONBody } from "@/lib/private-browser-post";

const receiptCookie = "osmi-buyer-support";
const receiptPath = "/api/buyer-support";
const allowed = new Set(["start", "status", "contact", "verify", "clear"]);
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const privateHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };

function reply(status: number, value: unknown = {}) {
  return NextResponse.json(value, { status, headers: privateHeaders });
}

export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  if (process.env.NEXT_PUBLIC_OSMI_BUYER_SUPPORT_ENABLED !== "true" ||
      process.env.NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED !== "true") return reply(503);
  const { action } = await context.params;
  if (!allowed.has(action)) return reply(404);
  if (!privateBrowserOrigin(request)) return reply(403);
  let input: Record<string, unknown>;
  try {
    input = await privateJSONBody(request);
  } catch (error) {
    return reply(error instanceof RangeError ? 413 : 400);
  }
  const receipt = request.cookies.get(receiptCookie)?.value ?? "";
  const validReceipt = tokenPattern.test(receipt);
  if (!validReceipt && action !== "start") return reply(401);
  const cookieOptions = {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: request.nextUrl.protocol === "https:",
  };
  const base = (process.env.NEXT_PUBLIC_API_URL?.trim() || "http://127.0.0.1:8083").replace(/\/+$/, "");
  const upstream = (operation: string, payload: unknown) =>
    fetch(base + "/v1/buyer-support/" + operation, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });

  try {
    if (validReceipt && (action === "start" || action === "clear")) {
      const current = await upstream("status", { receipt });
      if (current.ok) {
        const item = await current.json();
        if (action === "start") return reply(200, publicCase(item));
        if (!["access_issued", "unverified", "revoked"].includes(item.state)) return reply(409);
      } else if (current.status !== 403) {
        return reply(503);
      }
      const response = reply(action === "clear" ? 200 : 401);
      response.cookies.set(receiptCookie, "", { ...cookieOptions, path: receiptPath, maxAge: 0 });
      return response;
    }

    let payload: Record<string, unknown> = { receipt };
    switch (action) {
      case "start":
        if (typeof input.reason !== "string" ||
            (input.orderHint !== undefined && typeof input.orderHint !== "string") ||
            (input.purchaseDay !== undefined && typeof input.purchaseDay !== "string") ||
            (input.amountHintMinor !== undefined && typeof input.amountHintMinor !== "string") ||
            (input.eventSoon !== undefined && typeof input.eventSoon !== "boolean")) return reply(400);
        payload = {
          reason: input.reason, orderHint: input.orderHint, purchaseDay: input.purchaseDay,
          amountHintMinor: input.amountHintMinor, eventSoon: input.eventSoon,
        };
        break;
      case "contact":
      case "verify": {
        const field = action === "contact" ? "email" : "code";
        if (typeof input[field] !== "string") return reply(400);
        payload[field] = input[field];
        break;
      }
    }

    const result = await upstream(action, payload);
    if (!result.ok) {
      const code = [400, 401, 403, 412, 429, 503].includes(result.status) ? result.status : 502;
      const response = reply(code);
      if (action === "status" && code === 403) {
        response.cookies.set(receiptCookie, "", { ...cookieOptions, path: receiptPath, maxAge: 0 });
      }
      return response;
    }
    if (action === "contact") return reply(200);
    const item = await result.json();
    if (action === "verify") {
      if (!tokenPattern.test(item.accessToken ?? "") || item.expiresInSeconds !== 1800) return reply(502);
      const response = reply(200);
      response.cookies.set("osmi-guest-purchases", item.accessToken,
        { ...cookieOptions, path: "/api/guest-recovery", maxAge: item.expiresInSeconds });
      return response;
    }
    const response = reply(200, publicCase(item));
    if (action === "start") {
      if (!tokenPattern.test(item.receipt ?? "") || item.expiresInSeconds !== 1209600) return reply(502);
      response.cookies.set(receiptCookie, item.receipt,
        { ...cookieOptions, path: receiptPath, maxAge: item.expiresInSeconds });
    }
    return response;
  } catch {
    return reply(502);
  }
}

function publicCase(item: Record<string, unknown>) {
  return {
    folio: item.folio, state: item.state, outcome: item.outcome,
    contactUnavailable: item.contactUnavailable,
    meetingStartsAt: item.meetingStartsAt, meetingEndsAt: item.meetingEndsAt,
    meetingUrl: item.meetingUrl,
  };
}
