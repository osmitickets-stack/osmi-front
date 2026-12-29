"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";

type Option = { ticketId: string; orderId: string; eventName: string; paidMinor: string; currency: string; voluntaryAvailable: boolean };
type Receipt = { folio: string; status: string; requestedMinor: string; approvedMinor?: string; currency: string; tickets: Array<{ ticketId: string }>; rejectionReason?: string; history?: Array<{ status: string; changedAt: string }> };
const reasons = [
  ["voluntary", "Cancelación voluntaria"], ["event_cancelled", "Evento cancelado"],
  ["event_changed", "Cambio sustancial"], ["platform_error", "Error de plataforma"],
  ["duplicate_charge", "Cobro duplicado"], ["payment_error", "Error de pago"],
  ["other", "Otra reclamación"],
] as const;
function money(minor: string | number, currency: string) {
  const amount = Number(minor);
  if (!Number.isSafeInteger(amount) || amount < 0) return "Importe no disponible";
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: currency || "MXN" }).format(amount / 100);
}

/** Server supplies the eligible tickets and exact cents; no amount is sent back. */
export function TicketRefundPanel({ token, orderId, checkoutProof }: { token?: string; orderId?: string; checkoutProof?: string }) {
  const [options, setOptions] = useState<Option[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [reason, setReason] = useState<(typeof reasons)[number][0]>("voluntary");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [nextPage, setNextPage] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void api.post<{ tickets?: Option[]; nextPage?: number }>("/v1/refund-eligible-tickets",
      { order_id: orderId || "", checkout_proof: checkoutProof || "", page: 1, page_size: 100 },
      token, { cache: "no-store" }).then((result) => {
        if (active) { setOptions(result.tickets ?? []); setNextPage(result.nextPage ?? 0); }
      }).catch(() => {
        if (active) setError("No pudimos consultar las opciones de devolución. Contacta a soporte si necesitas ayuda.");
      });
    return () => { active = false; };
  }, [token, orderId, checkoutProof]);
  function toggle(id: string) {
    setSelected((previous) => previous.includes(id) ? previous.filter((value) => value !== id) : [...previous, id]);
  }
  async function loadMore() {
    if (!nextPage || busy) return;
    setBusy(true);
    try {
      const result = await api.post<{ tickets?: Option[]; nextPage?: number }>("/v1/refund-eligible-tickets",
        { order_id: orderId || "", checkout_proof: checkoutProof || "", page: nextPage, page_size: 100 },
        token, { cache: "no-store" });
      setOptions((previous) => [...previous, ...(result.tickets ?? [])]);
      setNextPage(result.nextPage ?? 0);
    } catch { setError("No pudimos cargar más boletos. Inténtalo de nuevo."); }
    finally { setBusy(false); }
  }
  async function submit() {
    if (busy || selected.length === 0) return;
    const chosen = options.filter((option) => selected.includes(option.ticketId));
    const sourceOrder = chosen[0]?.orderId;
    if (!sourceOrder || chosen.some((option) => option.orderId !== sourceOrder) ||
        reason === "voluntary" && chosen.some((option) => !option.voluntaryAvailable)) {
      setError("Selecciona boletos del mismo pedido disponibles para ese motivo."); return;
    }
    setBusy(true); setError("");
    try {
      const result = await api.post<Receipt>("/v1/refund-requests", {
        order_id: sourceOrder, checkout_proof: checkoutProof || "", ticket_ids: selected, reason_code: reason,
      }, token, { cache: "no-store" });
      setReceipt(result); setSelected([]);
    } catch { setError("No pudimos registrar la solicitud. Consulta su estado antes de volver a intentar."); }
    finally { setBusy(false); }
  }
  async function refresh() {
    if (!receipt) return;
    try {
      const result = await api.post<Receipt>(`/v1/refund-requests/${encodeURIComponent(receipt.folio)}/status`,
        { checkout_proof: checkoutProof || "" }, token, { cache: "no-store" });
      setReceipt(result); setError("");
    } catch { setError("No pudimos actualizar el estado. Conserva tu folio para soporte."); }
  }
  return <section className="glass-card mt-8 p-6" aria-label="Devolución de boletos">
    <h2 className="text-xl font-bold">Solicitar devolución</h2>
    <p className="mt-2 text-sm text-muted">Enviar una solicitud no cancela el boleto ni confirma un reembolso.</p>
    {error && <p role="alert" className="mt-4 text-sm text-red-400">{error}</p>}
    {!receipt && <div className="mt-4 space-y-3">
      {options.length === 0 && <p className="text-sm">No hay boletos disponibles para este trámite. Si tienes una reclamación, contacta a soporte.</p>}
      {options.map((option) => <label key={option.ticketId} className="flex items-start gap-3 rounded-xl border border-white/10 p-3 text-sm">
        <input type="checkbox" checked={selected.includes(option.ticketId)} onChange={() => toggle(option.ticketId)} />
        <span><strong>{option.eventName}</strong><br />Boleto {option.ticketId}<br />Pagado: {money(option.paidMinor, option.currency)}
          {!option.voluntaryAvailable && <><br />La cancelación voluntaria ordinaria ya no está disponible; puedes presentar otro motivo para revisión.</>}</span>
      </label>)}
      {nextPage > 0 && <button type="button" disabled={busy} onClick={() => void loadMore()} className="rounded-full border border-white/20 px-4 py-2">Cargar más boletos</button>}
      {options.length > 0 && <><label className="block text-sm">Motivo
        <select value={reason} onChange={(event) => setReason(event.target.value as typeof reason)} className="mt-1 block w-full rounded-lg bg-black/30 p-3">
          {reasons.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select></label>
        <button type="button" disabled={busy || !selected.length} onClick={() => void submit()} className="rounded-full bg-primary px-5 py-3 font-semibold text-white disabled:opacity-50">
          {busy ? "Enviando…" : "Enviar solicitud"}</button></>}
    </div>}
    {receipt && <div className="mt-4 space-y-2 text-sm" role="status">
      <p>Folio: <strong>{receipt.folio}</strong></p><p>Estado financiero: <strong>{receipt.status}</strong></p>
      <p>Importe solicitado: {money(receipt.requestedMinor, receipt.currency)}</p>
      {receipt.approvedMinor && <p>Importe aprobado: {money(receipt.approvedMinor, receipt.currency)}</p>}
      <p>Boletos afectados: {receipt.tickets.map((ticket) => ticket.ticketId).join(", ")}</p>
      {receipt.rejectionReason && <p>Motivo del rechazo: {receipt.rejectionReason}</p>}
      {!!receipt.history?.length && <div aria-label="Historial de la devolución">
        <h3 className="font-semibold">Seguimiento</h3>
        <ol className="mt-2 space-y-1">
          {receipt.history.map((event, index) => <li key={`${event.changedAt}-${index}`}>
            {event.status} · {new Date(event.changedAt).toLocaleString("es-MX")}
          </li>)}
        </ol>
      </div>}
      <button type="button" onClick={() => void refresh()} className="rounded-full border border-white/20 px-4 py-2">Actualizar estado</button>
      <p><Link href="/refunds/follow-up" className="text-primary underline">Consultar esta solicitud después desde el correo de compra</Link></p>
    </div>}
  </section>;
}
