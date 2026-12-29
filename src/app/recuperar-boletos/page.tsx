"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Navbar } from "@/components/navigation/Navbar";
import { TicketDetailContent, TicketEventTime, ticketStatus, type BuyerTicket } from "@/components/PrivateTicket";

const enabled = process.env.NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED === "true";
const channelName = "osmi-guest-recovery-session";
const expiredMessage = "Tu acceso temporal terminó. Puedes solicitar otro código.";
type History = { tickets?: { orderId: string; ticket: BuyerTicket }[]; nextCursor?: string; remainingSeconds: number };

class RecoveryError extends Error {
  constructor(readonly status: number) { super("guest recovery request failed"); }
}

async function recover<T>(action: string, body: object = {}, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/guest-recovery/" + action, {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
    // Keep the Origin on same-origin POSTs even though this page never
    // sends referrers to another site.
    cache: "no-store", referrerPolicy: "same-origin", signal,
  });
  if (!response.ok) throw new RecoveryError(response.status);
  return response.json() as Promise<T>;
}

export default function RecoverGuestTicketsPage() {
  const [step, setStep] = useState<"loading" | "start" | "verify" | "tickets">("loading");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState([""]);
  const [history, setHistory] = useState<History>();
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<BuyerTicket>();
  const [revision, setRevision] = useState(0);
  const hadSession = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const cursor = pages[pages.length - 1];

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const expire = () => {
      hadSession.current = false;
      setHistory(undefined);
      setSelected("");
      setDetail(undefined);
      setStep("start");
      setMessage(expiredMessage);
    };
    const frame = requestAnimationFrame(() => {
      void recover<History>("tickets", { cursor }, controller.signal).then(data => {
        if (controller.signal.aborted) return;
        if (!Number.isInteger(data.remainingSeconds) || data.remainingSeconds < 1) { expire(); return; }
        hadSession.current = true;
        setHistory(data);
        setStep("tickets");
        timer = setTimeout(expire, data.remainingSeconds * 1000);
      }).catch(error => {
        if (controller.signal.aborted) return;
        if (error instanceof RecoveryError && error.status === 401) {
          if (hadSession.current) expire();
          else setStep("start");
          return;
        }
        setHistory(undefined);
        setSelected("");
        setDetail(undefined);
        setStep(hadSession.current ? "tickets" : "start");
        setMessage("No pudimos consultar tus boletos. Intenta de nuevo.");
      });
    });
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); controller.abort(); };
  }, [cursor, revision]);

  useEffect(() => {
    if (!selected || step !== "tickets") return;
    const controller = new AbortController();
    const frame = requestAnimationFrame(() => {
      void recover<BuyerTicket>("ticket", { ticketId: selected }, controller.signal).then(ticket => {
        if (!controller.signal.aborted && ticket.ticketId === selected) setDetail(ticket);
      }).catch(error => {
        if (controller.signal.aborted) return;
        setSelected("");
        setDetail(undefined);
        if (error instanceof RecoveryError && error.status === 401) {
          setRevision(value => value + 1);
        } else {
          setMessage("Este boleto no está disponible. Actualiza la lista e inténtalo de nuevo.");
        }
      });
    });
    return () => { cancelAnimationFrame(frame); controller.abort(); };
  }, [selected, step]);

  useEffect(() => {
    if (!enabled) return;
    const bus = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(channelName);
    channel.current = bus;
    const reload = () => {
      setSelected("");
      setDetail(undefined);
      setHistory(undefined);
      setStep("loading");
      setPages([""]);
      setRevision(value => value + 1);
    };
    const visibility = () => {
      setSelected("");
      setDetail(undefined);
      if (!document.hidden && hadSession.current) reload();
    };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) reload(); };
    bus?.addEventListener("message", reload);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pageshow", restore);
    return () => {
      bus?.close();
      channel.current = null;
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pageshow", restore);
    };
  }, []);

  async function requestCode(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await recover("start", { email: email.trim() });
      setStep("verify");
      setMessage("Si hay compras invitadas que se puedan recuperar, recibirás un código en ese correo. Revisa también el correo no deseado.");
    } catch { setMessage("No pudimos procesar la solicitud. Espera un momento e inténtalo de nuevo."); }
    finally { setBusy(false); }
  }

  async function verifyCode(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      await recover("verify", { email: email.trim(), code: code.trim() });
      setEmail("");
      setCode("");
      hadSession.current = true;
      setPages([""]);
      setStep("loading");
      setRevision(value => value + 1);
      channel.current?.postMessage("changed");
    } catch (error) {
      if (error instanceof RecoveryError && error.status === 400) {
        setCode("");
        setMessage("El código no es válido o ya no está disponible. Puedes solicitar otro cuando venza.");
      } else {
        setMessage("No pudimos verificar el código. Intenta de nuevo.");
      }
    } finally { setBusy(false); }
  }

  async function endSession() {
    if (busy) return;
    setBusy(true);
    setSelected("");
    setDetail(undefined);
    try {
      await recover("end");
    } catch (error) {
      if (!(error instanceof RecoveryError && error.status === 401)) {
        setMessage("No pudimos confirmar el cierre. Intenta de nuevo.");
        setBusy(false);
        return;
      }
    }
    hadSession.current = false;
    setHistory(undefined);
    setPages([""]);
    setRevision(value => value + 1);
    setStep("start");
    setMessage("Cerraste el acceso a tus boletos de invitado.");
    setBusy(false);
    channel.current?.postMessage("changed");
  }

  const button = "min-h-11 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50";
  const input = "mt-2 w-full rounded-lg border border-white/15 bg-black/30 p-3";
  return <div className="min-h-screen">
    <Navbar />
    <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-bold">Recuperar boletos de invitado</h1>
      <p className="mt-3 text-muted">Usa el correo que ingresaste al pagar. Puedes recuperar tus boletos sin cuenta ni número de pedido.</p>
      {message && <p role="status" className="mt-4 rounded-xl border border-white/10 p-3 text-sm">{message}</p>}
      {!enabled ? <p className="mt-5">La recuperación automática está temporalmente indisponible.</p> : <>
        {step === "loading" && <p role="status" className="mt-6">Cargando…</p>}
        {step === "start" && <form aria-label="Solicitar código de recuperación" onSubmit={requestCode} className="glass-card mt-6 max-w-xl space-y-4 p-6">
          <label className="block">Correo usado en la compra<input type="email" autoComplete="email" maxLength={254} required value={email} onChange={event => setEmail(event.target.value)} className={input} /></label>
          <button className={button} disabled={busy}>Solicitar código</button>
        </form>}
        {step === "verify" && <form aria-label="Verificar código de recuperación" onSubmit={verifyCode} className="glass-card mt-6 max-w-xl space-y-4 p-6">
          <label className="block">Código temporal<input required autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={43} value={code} onChange={event => setCode(event.target.value)} className={input} /></label>
          <button className={button} disabled={busy}>Verificar y consultar</button>
          <button type="button" className="ml-4 min-h-11 text-sm underline" disabled={busy} onClick={() => { setCode(""); setMessage(""); setStep("start"); }}>Volver a solicitar</button>
        </form>}
        {step === "tickets" && <section aria-label="Boletos de invitado recuperados" className="mt-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Tus boletos recuperados</h2>
            <button type="button" disabled={busy} onClick={() => void endSession()} className="min-h-11 rounded-xl border border-white/20 px-4 text-sm">Cerrar acceso temporal</button>
          </div>
          {history && !history.tickets?.length && <p>Actualmente no hay boletos disponibles para este acceso.</p>}
          {!history && <button type="button" onClick={() => setRevision(value => value + 1)} className={button}>Volver a consultar</button>}
          <div className="grid gap-4 sm:grid-cols-2">
            {history?.tickets?.map(({ orderId, ticket }) => <article key={ticket.ticketId} className="glass-card min-w-0 space-y-3 break-words p-5">
              <h3 className="text-lg font-semibold">{ticket.eventName || "Evento"}</h3>
              <p className="text-sm text-muted">{ticket.ticketTypeName} · {ticketStatus(ticket)}</p>
              <p className="text-sm text-muted"><TicketEventTime ticket={ticket} /></p>
              <p className="text-xs text-muted">Pedido {orderId}</p>
              <button type="button" aria-expanded={selected === ticket.ticketId} className={button} onClick={() => {
                setMessage("");
                setDetail(undefined);
                setSelected(selected === ticket.ticketId ? "" : ticket.ticketId);
              }}>{selected === ticket.ticketId ? "Cerrar boleto" : "Abrir boleto"}</button>
              {selected === ticket.ticketId && (detail ? <TicketDetailContent ticket={detail} /> : <p role="status">Cargando boleto…</p>)}
            </article>)}
          </div>
          {(pages.length > 1 || history?.nextCursor) && <nav aria-label="Páginas de boletos" className="flex flex-wrap gap-3">
            <button type="button" disabled={pages.length === 1} className={button} onClick={() => {
              setSelected(""); setDetail(undefined); setHistory(undefined); setPages(current => current.slice(0, -1));
            }}>Anterior</button>
            <button type="button" disabled={!history?.nextCursor} className={button} onClick={() => {
              if (!history?.nextCursor) return;
              setSelected(""); setDetail(undefined); setHistory(undefined); setPages(current => [...current, history.nextCursor!]);
            }}>Siguiente</button>
          </nav>}
        </section>}
      </>}
      <p className="mt-8 text-sm text-muted">Si ya no tienes acceso al correo original, <Link href={process.env.NEXT_PUBLIC_OSMI_BUYER_SUPPORT_ENABLED === "true" ? "/ayuda/boletos" : "/ayuda"} className="font-semibold text-primary underline">consulta las opciones de ayuda</Link>.</p>
    </main>
  </div>;
}
