import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const USER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The decoded token only supplies the lookup ID. The API validates the token,
// checks that the ID belongs to its current user, and reads the role from the DB.
function tokenUserId(token: string): string | null {
  try {
    const payload = JSON.parse(atob(token.split(".")[1] ?? "")) as Record<string, unknown>;
    const id = payload.user_id;
    return typeof id === "string" && USER_ID_PATTERN.test(id) ? id : null;
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  const token = request.cookies.get("token")?.value;
  const path = request.nextUrl.pathname;

  if (!token && (path.startsWith("/dashboard") || path.startsWith("/admin") || path.startsWith("/organizador"))) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if ((path === "/organizador" || path.startsWith("/organizador/")) && !path.startsWith("/organizador/registro")) {
    try {
      const api = process.env.NEXT_PUBLIC_API_URL?.trim() || "http://localhost:8083";
      const response = await fetch(`${api}/v1/organizers/me`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (response.status === 401) return NextResponse.redirect(new URL("/login", request.url));
      if (!response.ok) return NextResponse.redirect(new URL("/dashboard", request.url));
      const data = await response.json() as { organizers?: unknown };
      if (!Array.isArray(data.organizers) || data.organizers.length === 0) {
        return NextResponse.redirect(new URL("/dashboard", request.url));
      }
    } catch {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
  }

  if (path.startsWith("/admin")) {
    const userId = token ? tokenUserId(token) : null;
    if (!userId) return NextResponse.redirect(new URL("/login", request.url));

    try {
      const api = process.env.NEXT_PUBLIC_API_URL?.trim() || "http://localhost:8083";
      const response = await fetch(`${api}/v1/users/${userId}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (response.status === 401) return NextResponse.redirect(new URL("/login", request.url));
      if (!response.ok) return NextResponse.redirect(new URL("/dashboard", request.url));

      const user = await response.json() as Record<string, unknown>;
      if ((user.user_id ?? user.userId) !== userId || user.role !== "admin" || user.status !== "active") {
        return NextResponse.redirect(new URL("/dashboard", request.url));
      }
    } catch {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
  }

  // Scanner access is scoped to current event assignments in the Server.
  // A token claim or a visible menu item cannot grant an event assignment.
  if (path.startsWith("/dashboard/scanner")) {
    try {
      const api = process.env.NEXT_PUBLIC_API_URL?.trim() || "http://localhost:8083";
      const response = await fetch(`${api}/v1/check-in/events`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      });
      if (response.status === 401) return NextResponse.redirect(new URL("/login", request.url));
      if (!response.ok) return NextResponse.redirect(new URL("/dashboard", request.url));
      const data = await response.json() as { events?: unknown };
      if (!Array.isArray(data.events) || data.events.length === 0) {
        return NextResponse.redirect(new URL("/dashboard", request.url));
      }
    } catch {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
