"use client";

import { useCallback, useEffect, useState } from "react";
import { logoutAndRedirect, sessionToken } from "@/lib/browser-session";
import { Navbar } from "@/components/navigation/Navbar";
import { Shield, CheckCircle, XCircle } from "lucide-react";
import { API_BASE_URL } from "@/lib/api";
import { RefundAdminPanel } from "@/components/refunds/RefundAdminPanel";

interface OrganizerRequest {
  publicUuid: string;
  name: string;
  contactEmail: string;
  approvalStatus: string;
}

export default function AdminPage() {
  const [requests, setRequests] = useState<OrganizerRequest[]>([]);
  const [access, setAccess] = useState<"loading" | "ready" | "denied" | "unavailable">("loading");
  const [refundToken, setRefundToken] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [feedback, setFeedback] = useState("");

  const fetchRequests = useCallback(async (signal?: AbortSignal) => {
    const token = sessionToken();
    if (!token) { setAccess("denied"); return; }
    try {
      const response = await fetch(`${API_BASE_URL}/v1/organizers`, {
        headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal,
      });
      if (signal?.aborted || sessionToken() !== token) return;
      if (response.status === 401 || response.status === 403) {
        setRefundToken(""); setRequests([]); setAccess("denied"); return;
      }
      if (!response.ok) throw new Error("organizer requests unavailable");
      const data = await response.json();
      if (signal?.aborted || sessionToken() !== token) return;
      setRefundToken(token);
      setRequests(Array.isArray(data.organizers) ? data.organizers : []);
      setAccess("ready");
    } catch {
      if (!signal?.aborted && sessionToken() === token) { setRequests([]); setAccess("unavailable"); }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void fetchRequests(controller.signal); });
    return () => controller.abort();
  }, [fetchRequests]);

  async function review(publicUuid: string, decision: "approved" | "rejected") {
    const token = sessionToken();
    const identityVerified = decision === "approved" && confirmed === publicUuid;
    if (!token || reviewing || access !== "ready" || (decision === "approved" && !identityVerified)) return;
    setReviewing(true);
    setFeedback("");
    try {
      const response = await fetch(`${API_BASE_URL}/v1/organizers/${encodeURIComponent(publicUuid)}`, {
        method: "PATCH", cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ approval_status: decision, identity_verified: identityVerified }),
      });
      if (sessionToken() !== token) return;
      if (!response.ok) {
        setFeedback("La decisión no pudo confirmarse. Se actualizará el listado.");
      } else {
        setFeedback(identityVerified ? "Solicitud aprobada y verificada." : "Solicitud rechazada.");
      }
      setConfirmed("");
      await fetchRequests();
    } catch {
      if (sessionToken() === token) setFeedback("No se pudo confirmar la decisión. Actualiza el listado antes de repetirla.");
    } finally {
      setReviewing(false);
    }
  }

  function handleLogout() {
    setRefundToken("");
    setRequests([]);
    void logoutAndRedirect();
  }

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="max-w-4xl mx-auto px-4 py-8">
        <div className="flex items-center justify-between gap-4 mb-8">
          <div className="flex items-center gap-3">
            <Shield size={28} className="text-primary" />
            <h1 className="text-3xl font-bold">Panel de administración</h1>
          </div>
          <button onClick={handleLogout} className="rounded-full bg-white/10 px-6 py-2.5 text-sm font-semibold text-foreground">
            Cerrar sesión
          </button>
        </div>
        <h2 className="text-xl font-bold mb-6">Solicitudes de organizador</h2>
        {feedback && <p className="mb-4" role="status">{feedback}</p>}
        {access === "loading" && <p role="status">Consultando solicitudes…</p>}
        {access === "denied" && <p role="status">Se requiere acceso administrativo para revisar las solicitudes.</p>}
        {access === "unavailable" && <p role="status">La consulta de solicitudes no está disponible temporalmente.</p>}
        {access === "ready" && requests.length === 0 && <p className="glass-card p-6">No hay solicitudes pendientes.</p>}
        {access === "ready" && requests.length > 0 && (
          <div className="space-y-4">
            {requests.filter(request => request.approvalStatus === "pending").map(request => (
              <div key={request.publicUuid} className="glass-card p-6 space-y-3">
                <p className="font-semibold">{request.name}</p>
                <p className="text-sm text-muted">{request.contactEmail}</p>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={confirmed === request.publicUuid}
                    onChange={event => setConfirmed(event.target.checked ? request.publicUuid : "")} />
                  Confirmo que verifiqué la identidad del solicitante
                </label>
                <div className="flex flex-wrap gap-3">
                  <button type="button" disabled={reviewing || confirmed !== request.publicUuid}
                    onClick={() => review(request.publicUuid, "approved")}
                    className="flex items-center gap-2 rounded-full bg-success/10 px-4 py-2 font-semibold text-success disabled:opacity-50">
                    <CheckCircle size={16} /> Aprobar
                  </button>
                  <button type="button" disabled={reviewing} onClick={() => review(request.publicUuid, "rejected")}
                    className="flex items-center gap-2 rounded-full bg-danger/10 px-4 py-2 font-semibold text-danger disabled:opacity-50">
                    <XCircle size={16} /> Rechazar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {process.env.NEXT_PUBLIC_OSMI_BUYER_SUPPORT_ENABLED === "true" && refundToken &&
          <a href="/soporte/bandeja" className="mt-5 inline-block font-semibold text-primary underline">Bandeja de atención de boletos</a>}
        {process.env.NEXT_PUBLIC_OSMI_TICKET_REFUNDS_ENABLED === "true" && refundToken &&
          <RefundAdminPanel token={refundToken} />}
      </main>
    </div>
  );
}
