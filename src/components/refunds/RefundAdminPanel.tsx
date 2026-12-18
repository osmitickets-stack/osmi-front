"use client";

import { useState } from "react";
import { api } from "@/lib/api";

type Receipt = {
  folio: string; status: string; reasonCode: string; currency: string;
  requestedMinor: string; approvedMinor?: string;
  tickets: Array<{ ticketId: string; amountMinor: string }>;
  rejectionReason?: string;
};

// Embedded in the existing admin page; API rechecks active superuser status.
export function RefundAdminPanel({ token }: { token: string }) {
  const [folio, setFolio] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [responsibility, setResponsibility] = useState("osmi");
  const [explanation, setExplanation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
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
    } catch {
      // A timeout can follow provider acceptance; never offer a blind retry.
      setError("El resultado financiero necesita conciliación. Consulta el folio y el proveedor antes de otra acción.");
    } finally { setBusy(false); }
  }
  return <section className="glass-card mt-8 p-6" aria-label="Gestión de reembolsos">
    <h2 className="text-xl font-bold">Solicitudes de devolución</h2>
    <p className="mt-2 text-sm text-muted">Consulta un folio y verifica los boletos e importes antes de decidir. Aprobar no devuelve dinero todavía.</p>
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
    </div>}
  </section>;
}
