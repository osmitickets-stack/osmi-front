"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

type Receipt = {
  folio: string; status: string; reasonCode: string; currency: string;
  requestedMinor: string; approvedMinor?: string;
  tickets: Array<{ ticketId: string; amountMinor: string }>;
  rejectionReason?: string;
};

type Queue = {
  requests: Array<{ folio: string; orderId: string; status: string; requestedMinor: string; currency: string; ticketCount: number; requestedAt: string; processingAt?: string; reviewOwner?: string; reviewDueAt?: string; reviewOverdue?: boolean }>;
  exceptions: Array<{ providerRefundId: string; orderId: string; providerStatus: string; amountMinor: string; currency: string; createdAt: string; reviewOwner?: string; reviewDueAt?: string; reviewOverdue?: boolean }>;
  nextRequestPage: number;
  nextExceptionPage: number;
  openReviewCases: string;
  overdueReviewCases: string;
  unassignedReviewCases: string;
};

// Embedded in the existing admin page; API rechecks active superuser status.
export function RefundAdminPanel({ token }: { token: string }) {
  const [folio, setFolio] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [responsibility, setResponsibility] = useState("osmi");
  const [explanation, setExplanation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [queueError, setQueueError] = useState("");
  const [queuePage, setQueuePage] = useState(1);
  const [externalRefundId, setExternalRefundId] = useState("");
  const [externalTicketIds, setExternalTicketIds] = useState("");
  const [externalExplanation, setExternalExplanation] = useState("");
  const [assignmentMessage, setAssignmentMessage] = useState("");
  async function loadQueue(page = queuePage) {
    try {
      const result = await api.post<Queue>("/v1/refund-requests/queue", { page, page_size: 20 }, token, { cache: "no-store" });
      setQueue({ ...result, requests: result.requests ?? [], exceptions: result.exceptions ?? [],
        nextRequestPage: result.nextRequestPage ?? 0, nextExceptionPage: result.nextExceptionPage ?? 0 });
      setQueuePage(page);
      setQueueError("");
    } catch {
      setQueue(null);
      setQueueError("No se pudo consultar la bandeja de reembolsos.");
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void api.post<Queue>("/v1/refund-requests/queue", { page: 1, page_size: 20 }, token, { cache: "no-store", signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      setQueue({ ...result, requests: result.requests ?? [], exceptions: result.exceptions ?? [], nextRequestPage: result.nextRequestPage ?? 0, nextExceptionPage: result.nextExceptionPage ?? 0 });
      setQueuePage(1); setQueueError("");
    }).catch(() => {
      if (!controller.signal.aborted) { setQueue(null); setQueueError("No se pudo consultar la bandeja de reembolsos."); }
    });
    return () => controller.abort();
  }, [token]);
  async function resolveExternal() {
    const ticketIds = externalTicketIds.split(/[\s,]+/).map((value) => value.trim()).filter(Boolean);
    if (busy || !externalRefundId || ticketIds.length === 0 || externalExplanation.trim().length < 10 ||
        !window.confirm("Confirma en el proveedor el reembolso y verifica cada boleto e importe. Esta acción invalidará solo los QR seleccionados.")) return;
    setBusy(true); setError("");
    try {
      await api.post("/v1/refund-requests/external/resolve", {
        provider_refund_id: externalRefundId, ticket_ids: ticketIds, explanation: externalExplanation.trim(),
      }, token, { cache: "no-store" });
      setExternalRefundId(""); setExternalTicketIds(""); setExternalExplanation("");
      await loadQueue();
    } catch { setError("No se pudo verificar o conciliar el reembolso. Los boletos siguen pendientes de revisión."); }
    finally { setBusy(false); }
  }
  async function claimExternal() {
    if (busy || !externalRefundId || externalExplanation.trim().length < 10) return;
    setBusy(true); setError(""); setAssignmentMessage("");
    try {
      await api.post("/v1/refund-requests/external/claim", {
        provider_refund_id: externalRefundId, reason: externalExplanation.trim(),
      }, token, { cache: "no-store" });
      setAssignmentMessage("Caso asignado a tu revisión. Identifica cada boleto antes de conciliar.");
      await loadQueue();
    } catch { setError("No se pudo asignar el caso. Puede estar a cargo de otro administrador o tu sesión ya no está autorizada."); }
    finally { setBusy(false); }
  }
  async function load() {
    if (!folio.trim() || busy) return;
    setBusy(true); setError("");
    try {
      setReceipt(await api.post<Receipt>(`/v1/refund-requests/${encodeURIComponent(folio.trim())}/status`, {}, token, { cache: "no-store" }));
    } catch { setReceipt(null); setError("No se pudo consultar el folio o no tienes autorización."); }
    finally { setBusy(false); }
  }
  async function decide(action: "approve" | "reject") {
    if (!receipt || receipt.status !== "requested" || busy || action === "reject" && explanation.trim().length < 5) return;
    setBusy(true); setError("");
    try {
      setReceipt(await api.post<Receipt>(`/v1/refund-requests/${encodeURIComponent(receipt.folio)}/${action}`,
        action === "approve" ? { economic_responsibility: responsibility } : { explanation: explanation.trim() },
        token, { cache: "no-store" }));
      void loadQueue();
    } catch { setError("No se pudo registrar la decisión. Consulta el estado antes de volver a actuar."); }
    finally { setBusy(false); }
  }
  async function processApproved() {
    if (!receipt || receipt.status !== "approved" || busy ||
        !window.confirm("Confirma que verificaste el folio, boletos e importe. Esta acción solicitará la devolución al proveedor de pago.")) return;
    setBusy(true); setError("");
    try {
      setReceipt(await api.post<Receipt>(`/v1/refund-requests/${encodeURIComponent(receipt.folio)}/process`,
        {}, token, { cache: "no-store" }));
      void loadQueue();
    } catch {
      // A timeout can follow provider acceptance; never offer a blind retry.
      setError("El resultado financiero necesita conciliación. Consulta el folio y el proveedor antes de otra acción.");
    } finally { setBusy(false); }
  }
  async function resolveLinked() {
    if (!receipt || !["processing", "review_required"].includes(receipt.status) || busy ||
        explanation.trim().length < 10 ||
        !window.confirm("Esta operación solo consultará el estado de Stripe. Si no hay resultado concluyente, los QR seguirán protegidos.")) return;
    setBusy(true); setError("");
    try {
      setReceipt(await api.post<Receipt>(`/v1/refund-requests/${encodeURIComponent(receipt.folio)}/resolve`,
        { explanation: explanation.trim() }, token, { cache: "no-store" }));
      setExplanation("");
      await loadQueue();
    } catch { setError("El proveedor aún no permite una conciliación segura. El caso conserva su responsable y los QR protegidos."); }
    finally { setBusy(false); }
  }
  return <section className="glass-card mt-8 p-6" aria-label="Gestión de reembolsos">
    <h2 className="text-xl font-bold">Solicitudes de devolución</h2>
    <p className="mt-2 text-sm text-muted">Consulta un folio y verifica los boletos e importes antes de decidir. Aprobar no devuelve dinero todavía.</p>
    <div className="mt-4 space-y-3" aria-label="Bandeja de reembolsos">
      <button type="button" onClick={() => void loadQueue()} className="rounded-full border border-white/20 px-4 py-2">Actualizar bandeja</button>
      {queueError && <p role="alert">{queueError}</p>}
      {queue && <>
        <p role="status">Casos financieros abiertos: {queue.openReviewCases ?? "0"}. Vencidos: {queue.overdueReviewCases ?? "0"}. Sin administrador asignado: {queue.unassignedReviewCases ?? "0"}.</p>
        <p>Página {queuePage}. Solicitudes abiertas: {queue.requests.length}{queue.nextRequestPage ? " (hay más páginas)" : ""}. Excepciones financieras sin boleto identificado: {queue.exceptions.length}{queue.nextExceptionPage ? " (hay más páginas)" : ""}.</p>
        <ul>{queue.requests.map((item) => <li key={item.folio} className="py-1">
          <button type="button" onClick={() => { setFolio(item.folio); setReceipt(null); }} className="underline">{item.folio}</button>
          {` · ${item.status} · ${item.ticketCount} boleto(s) · ${item.requestedMinor} centavos ${item.currency}`}
          {item.status === "review_required" && <span role="alert"> · {item.reviewOwner ?? "Equipo administrador"} · límite {item.reviewDueAt ?? "pendiente"}{item.reviewOverdue ? " · vencido" : ""}</span>}
        </li>)}</ul>
        {queue.exceptions.length > 0 && <div role="alert"><strong>Revisión financiera requerida:</strong><ul>
          {queue.exceptions.map((item) => <li key={item.providerRefundId}>{item.providerRefundId} · pedido {item.orderId} · {item.providerStatus} · {item.amountMinor} centavos {item.currency}. Conciliar sin asignar boletos por importe. Responsable: {item.reviewOwner ?? "Equipo administrador"}. Límite: {item.reviewDueAt ?? "pendiente"}{item.reviewOverdue ? " · vencido" : ""}.
            <button type="button" onClick={() => setExternalRefundId(item.providerRefundId)} className="ml-2 underline">Revisar caso</button>
          </li>)}
        </ul></div>}
        <div className="flex gap-2">
          <button type="button" disabled={queuePage === 1} onClick={() => void loadQueue(queuePage - 1)}>Anterior</button>
          <button type="button" disabled={!queue.nextRequestPage && !queue.nextExceptionPage} onClick={() => void loadQueue(queuePage + 1)}>Siguiente</button>
        </div>
      </>}
      {externalRefundId && <div className="space-y-2 rounded-lg border border-amber-400 p-3" aria-label="Conciliación externa">
        <p>Reembolso del proveedor: {externalRefundId}. Verifica en el proveedor su estado, pedido e importe antes de continuar.</p>
        {assignmentMessage && <p role="status">{assignmentMessage}</p>}
        <label className="block">IDs públicos de boletos afectados, separados por coma
          <textarea value={externalTicketIds} onChange={(event) => setExternalTicketIds(event.target.value)} className="mt-1 block w-full rounded-lg bg-black/30 p-2" />
        </label>
        <label className="block">Evidencia y motivo de la asociación
          <textarea value={externalExplanation} onChange={(event) => setExternalExplanation(event.target.value)} className="mt-1 block w-full rounded-lg bg-black/30 p-2" />
        </label>
        <button type="button" disabled={busy || externalExplanation.trim().length < 10}
          onClick={() => void claimExternal()} className="rounded-full border border-white/20 px-4 py-2">Asignarme este caso</button>
        <button type="button" disabled={busy || !externalTicketIds.trim() || externalExplanation.trim().length < 10}
          onClick={() => void resolveExternal()} className="rounded-full border border-amber-400 px-4 py-2">Verificar y conciliar boletos</button>
      </div>}
    </div>
    <div className="mt-4 flex flex-wrap gap-2">
      <input value={folio} onChange={(event) => setFolio(event.target.value)} placeholder="Folio de solicitud" aria-label="Folio de solicitud" className="min-w-64 flex-1 rounded-lg bg-black/30 p-3" />
      <button type="button" disabled={busy || !folio.trim()} onClick={() => void load()} className="rounded-full border border-white/20 px-4 py-2">Consultar</button>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
    {receipt && <div className="mt-4 space-y-2 text-sm">
      <p>Folio: {receipt.folio} · Estado: <strong>{receipt.status}</strong></p>
      <p>Motivo: {receipt.reasonCode} · Solicitado: {receipt.requestedMinor} centavos {receipt.currency}</p>
      <ul>{receipt.tickets.map((ticket) => <li key={ticket.ticketId}>Boleto {ticket.ticketId}: {ticket.amountMinor} centavos</li>)}</ul>
      {receipt.rejectionReason && <p>Rechazo: {receipt.rejectionReason}</p>}
      {receipt.status === "requested" && <div className="space-y-3 pt-2">
        <label className="block">Responsable económico
          <select value={responsibility} onChange={(event) => setResponsibility(event.target.value)} className="ml-2 rounded-lg bg-black/30 p-2">
            <option value="osmi">OSMI</option><option value="organizer">Organizador</option>
            <option value="processor">Procesador</option><option value="shared">Compartido</option>
          </select>
        </label>
        <button type="button" disabled={busy} onClick={() => void decide("approve")} className="rounded-full bg-primary px-4 py-2 text-white">Aprobar sin procesar</button>
        <label className="block">Motivo de rechazo
          <textarea value={explanation} onChange={(event) => setExplanation(event.target.value)} className="mt-1 block w-full rounded-lg bg-black/30 p-2" />
        </label>
        <button type="button" disabled={busy || explanation.trim().length < 5} onClick={() => void decide("reject")} className="rounded-full border border-red-400 px-4 py-2">Rechazar</button>
      </div>}
      {receipt.status === "approved" && <div className="pt-2">
        <button type="button" disabled={busy} onClick={() => void processApproved()} className="rounded-full border border-amber-400 px-4 py-2">Procesar devolución aprobada</button>
        <p className="mt-2 text-xs text-muted">Si la respuesta es incierta, el boleto queda protegido hasta conciliar el resultado financiero.</p>
      </div>}
      {["processing", "review_required"].includes(receipt.status) && <div className="space-y-2 rounded-lg border border-amber-400 p-3">
        <p>Resultado financiero en revisión. Consulta Stripe antes de liberar el acceso de cualquier boleto.</p>
        <label className="block">Motivo y evidencia de la revisión
          <textarea value={explanation} onChange={(event) => setExplanation(event.target.value)} className="mt-1 block w-full rounded-lg bg-black/30 p-2" />
        </label>
        <button type="button" disabled={busy || explanation.trim().length < 10} onClick={() => void resolveLinked()}
          className="rounded-full border border-amber-400 px-4 py-2">Consultar proveedor y conciliar</button>
      </div>}
    </div>}
  </section>;
}
