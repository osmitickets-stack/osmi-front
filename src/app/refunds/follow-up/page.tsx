"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { api } from "@/lib/api";

type Receipt = { folio: string; status: string; requestedMinor: string; approvedMinor?: string;
  currency: string; tickets: Array<{ ticketId: string; amountMinor: string }>;
  history?: Array<{ status: string; changedAt: string }> };

function money(minor: string | number, currency: string) {
  const value = Number(minor);
  if (!Number.isSafeInteger(value) || value < 0) return "Importe no disponible";
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: currency || "MXN" }).format(value / 100);
}

export default function RefundFollowUpPage() {
  const [folio, setFolio] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [step, setStep] = useState<"start" | "verify" | "receipt">("start");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function start(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      await api.post("/v1/refund-requests/guest-access/start", { folio: folio.trim(), email: email.trim() }, undefined, { cache: "no-store" });
      setStep("verify");
      setMessage("Si los datos coinciden con una compra invitada, recibirás un código en el correo original. Revisa también spam.");
    } catch { setMessage("No pudimos solicitar el código. Inténtalo más tarde o contacta a soporte."); }
    finally { setBusy(false); }
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const result = await api.post<{ accessToken: string }>("/v1/refund-requests/guest-access/verify",
        { folio: folio.trim(), code: code.trim() }, undefined, { cache: "no-store" });
      setCode("");
      const response = await api.post<Receipt>(`/v1/refund-requests/${encodeURIComponent(folio.trim())}/status`,
        { guest_access_token: result.accessToken }, undefined, { cache: "no-store" });
      setAccessToken(result.accessToken); setReceipt(response); setStep("receipt");
    } catch { setCode(""); setMessage("El código no es válido o ha vencido. Solicita uno nuevo si es necesario."); }
    finally { setBusy(false); }
  }

  async function refresh() {
    if (!accessToken || busy) return;
    setBusy(true); setMessage("");
    try {
      setReceipt(await api.post<Receipt>(`/v1/refund-requests/${encodeURIComponent(folio.trim())}/status`,
        { guest_access_token: accessToken }, undefined, { cache: "no-store" }));
    } catch { setAccessToken(""); setReceipt(null); setStep("start"); setMessage("El acceso temporal venció. Solicita uno nuevo para consultar el estado."); }
    finally { setBusy(false); }
  }

  return <div className="min-h-screen flex flex-col bg-black"><Navbar />
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-bold">Seguimiento de tu devolución</h1>
      <p className="mt-3 text-sm text-muted">Si compraste sin cuenta y ya caducó tu acceso de compra, verifica el correo original para consultar solo esta solicitud.</p>
      {message && <p role="status" className="mt-4 rounded-xl border border-white/10 p-3 text-sm">{message}</p>}
      {process.env.NEXT_PUBLIC_OSMI_TICKET_REFUNDS_ENABLED !== "true" ?
        <p className="mt-6">Este servicio aún no está disponible. <Link href="/ayuda" className="text-primary underline">Contacta a soporte</Link>.</p> :
        <section className="glass-card mt-6 space-y-4 p-6">
          {step === "start" && <form onSubmit={start} className="space-y-4">
            <label className="block text-sm">Folio de la solicitud
              <input required value={folio} onChange={(event) => setFolio(event.target.value)} autoComplete="off" className="mt-1 w-full rounded-lg bg-black/30 p-3" /></label>
            <label className="block text-sm">Correo usado en la compra
              <input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" className="mt-1 w-full rounded-lg bg-black/30 p-3" /></label>
            <button disabled={busy} className="rounded-full bg-primary px-5 py-3 font-semibold text-white disabled:opacity-50">Solicitar código</button>
          </form>}
          {step === "verify" && <form onSubmit={verify} className="space-y-4">
            <label className="block text-sm">Código temporal recibido por correo
              <input required value={code} onChange={(event) => setCode(event.target.value)} autoComplete="one-time-code" className="mt-1 w-full rounded-lg bg-black/30 p-3" /></label>
            <button disabled={busy} className="rounded-full bg-primary px-5 py-3 font-semibold text-white disabled:opacity-50">Verificar y consultar</button>
          </form>}
          {step === "receipt" && receipt && <div className="space-y-2 text-sm" role="status">
            <p>Folio: <strong>{receipt.folio}</strong></p><p>Estado financiero: <strong>{receipt.status}</strong></p>
            <p>Importe solicitado: {money(receipt.requestedMinor, receipt.currency)}</p>
            {receipt.approvedMinor && <p>Importe aprobado: {money(receipt.approvedMinor, receipt.currency)}</p>}
            <p>Boletos: {receipt.tickets.map((ticket) => ticket.ticketId).join(", ")}</p>
            {!!receipt.history?.length && <ol aria-label="Historial de la devolución" className="space-y-1">
              {receipt.history.map((item,index) => <li key={`${item.changedAt}-${index}`}>{item.status} · {new Date(item.changedAt).toLocaleString("es-MX")}</li>)}
            </ol>}
            <button type="button" disabled={busy} onClick={() => void refresh()} className="rounded-full border border-white/20 px-4 py-2">Actualizar estado</button>
          </div>}
        </section>}
      <p className="mt-6 text-sm text-muted">Si ya no tienes acceso al correo original, <Link href="/ayuda" className="text-primary underline">contacta a soporte</Link>. El folio o el correo por sí solos no acreditan la titularidad.</p>
    </main><Footer /></div>;
}
