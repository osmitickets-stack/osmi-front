"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { clearSession, onSessionChange, sessionIsClosing, sessionToken } from "@/lib/browser-session";

export interface BuyerTicket {
  ticketId: string;
  code: string;
  status: string;
  eventName?: string;
  ticketTypeName?: string;
  eventDate?: string;
  eventTimezone?: string;
  location?: string;
  customerName?: string;
  price?: number;
  currency?: string;
  accessOnHold?: boolean;
  qrPngBase64?: string;
}

export const ticketStatuses = {
  sold: "Vendido",
  checked_in: "Utilizado",
  cancelled: "Cancelado",
  refunded: "Reembolsado",
};

export function ticketStatus(ticket: BuyerTicket): string {
  if (ticket.status === "sold" && ticket.accessOnHold) return "Acceso en revisión";
  return ticketStatuses[ticket.status as keyof typeof ticketStatuses] ?? "Estado no disponible";
}

export function TicketEventTime({ ticket }: { ticket: BuyerTicket }) {
  const date = ticket.eventDate ? new Date(ticket.eventDate) : null;
  if (!date || Number.isNaN(date.getTime())) return <>Fecha por confirmar</>;
  const options: Intl.DateTimeFormatOptions = { dateStyle: "long", timeStyle: "short" };
  let label: string;
  try {
    label = new Intl.DateTimeFormat("es-MX", { ...options, timeZone: ticket.eventTimezone || "UTC" }).format(date);
  } catch {
    label = new Intl.DateTimeFormat("es-MX", { ...options, timeZone: "UTC" }).format(date) + " UTC";
  }
  return <time dateTime={date.toISOString()}>{label}</time>;
}

type ReadState<T> = { path: string; revision: number; result?: T; error?: number; token: string };

export function usePrivateTicketRead<T>(path: string, revision: number) {
  const [state, setState] = useState<ReadState<T>>();
  useEffect(() => {
    let controller: AbortController | undefined;
    let frame = 0;
    function refresh() {
      controller?.abort();
      cancelAnimationFrame(frame);
      const request = new AbortController();
      controller = request;
      frame = requestAnimationFrame(() => {
        const token = sessionToken();
        if (!token) {
          if (!sessionIsClosing()) window.location.replace("/login");
          return;
        }
        const current = () => !request.signal.aborted && sessionToken() === token;
        void api.get<T>(path, token, { cache: "no-store", signal: request.signal }).then(result => {
          if (current()) setState({ path, revision, result, token });
        }).catch(error => {
          if (!current()) return;
          const status = error instanceof ApiError ? error.status : 0;
          if (status === 401) {
            clearSession(token);
            window.location.replace("/login?expired=1");
            return;
          }
          setState({ path, revision, error: status, token });
        });
      });
    }
    refresh();
    const unsubscribe = onSessionChange(remote => {
      controller?.abort();
      cancelAnimationFrame(frame);
      setState(undefined);
      if (remote || sessionToken()) refresh();
    });
    return () => { unsubscribe(); controller?.abort(); cancelAnimationFrame(frame); };
  }, [path, revision]);
  return state?.path === path && state.revision === revision ? state : undefined;
}

export function PrivateTicketDetail({ ticketId }: { ticketId: string }) {
  const [retry, setRetry] = useState(0);
  const state = usePrivateTicketRead<BuyerTicket>("/v1/tickets/" + encodeURIComponent(ticketId), retry);
  if (!state) return <p role="status">Cargando boleto…</p>;
  if (state.error === 403 || state.error === 404) return <p role="alert">Este boleto no está disponible en tu cuenta.</p>;
  const ticket = state.result;
  if (!ticket || ticket.ticketId !== ticketId) {
    return <div role="alert"><p>No pudimos abrir el boleto.</p><button type="button" className="min-h-11 underline" onClick={() => setRetry(value => value + 1)}>Intentar de nuevo</button></div>;
  }
  return <TicketDetailContent ticket={ticket} />;
}

export function TicketDetailContent({ ticket }: { ticket: BuyerTicket }) {
  const qr = ticket.status === "sold" && !ticket.accessOnHold && /^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(ticket.qrPngBase64 ?? "")
    ? ticket.qrPngBase64 : null;
  return (
    <section className="space-y-3 border-t border-white/10 pt-4" aria-label="Detalle del boleto">
      <p className="font-semibold">{ticket.eventName || "Evento"}</p>
      <dl className="space-y-2 text-sm text-muted">
        <div><dt className="font-semibold text-foreground">Tipo</dt><dd>{ticket.ticketTypeName || "Tipo no disponible"}</dd></div>
        <div><dt className="font-semibold text-foreground">Fecha del evento</dt><dd><TicketEventTime ticket={ticket} /></dd></div>
        <div><dt className="font-semibold text-foreground">Lugar</dt><dd>{ticket.location || "Ubicación por confirmar"}</dd></div>
        <div><dt className="font-semibold text-foreground">Código</dt><dd>{ticket.code}</dd></div>
        <div><dt className="font-semibold text-foreground">Estado</dt><dd>{ticketStatus(ticket)}</dd></div>
        {ticket.customerName && <div><dt className="font-semibold text-foreground">Titular</dt><dd>{ticket.customerName}</dd></div>}
      </dl>
      {qr ? (
        // The private image stays in this document, outside the image optimizer.
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="Código QR del boleto" src={"data:image/png;base64," + qr} width={256} height={256} className="mx-auto h-auto max-w-full rounded-lg" />
      ) : <p className="text-sm text-muted">QR de acceso no disponible.</p>}
    </section>
  );
}
