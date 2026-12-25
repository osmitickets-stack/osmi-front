"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Navbar } from "@/components/navigation/Navbar";
import { Ticket, Calendar, MapPin } from "lucide-react";
import { logoutAndRedirect } from "@/lib/browser-session";
import { TicketRefundPanel } from "@/components/refunds/TicketRefundPanel";
import { PrivateTicketDetail, TicketEventTime, ticketStatus, ticketStatuses, usePrivateTicketRead, type BuyerTicket } from "@/components/PrivateTicket";

export default function DashboardPage() {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [openTicket, setOpenTicket] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const query = new URLSearchParams({ page: String(page), page_size: "12" });
  if (status) query.set("status", status);
  const response = usePrivateTicketRead<{ tickets: BuyerTicket[]; totalPages?: number }>("/v1/tickets?" + query, refresh);
  const tickets = leaving ? [] : response?.result?.tickets ?? [];
  const totalPages = response?.result?.totalPages ?? 0;

  useEffect(() => {
    const onVisibilityChange = () => {
      setOpenTicket(null);
      if (!document.hidden) setRefresh(value => value + 1);
    };
    const onRestore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setOpenTicket(null);
        setRefresh(value => value + 1);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onRestore);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onRestore);
    };
  }, []);

  const handleLogout = () => {
    setOpenTicket(null);
    setLeaving(true);
    void logoutAndRedirect();
  };

  return (
    <div className="min-h-screen">
      <Navbar />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between mb-8">
          <div>
            <h1 className="text-3xl sm:text-4xl font-bold">Mis Boletos</h1>
            <p className="text-muted mt-1">Gestiona tus experiencias</p>
          </div>
          <div className="flex flex-wrap gap-2 sm:gap-3">
           <button
              onClick={handleLogout}
              className="rounded-full bg-white/10 px-6 py-2.5 text-sm font-semibold text-foreground hover:bg-white/20 transition-all"
            >
              Cerrar sesión
            </button>
          </div>
        </div>

        <label className="mb-5 flex w-fit flex-wrap items-center gap-3 text-sm text-muted">
          Estado
          <select aria-label="Estado del boleto" value={status} onChange={event => { setOpenTicket(null); setPage(1); setStatus(event.target.value); }} className="min-h-11 rounded-xl border border-white/10 bg-[#120a21] px-3 text-foreground">
            <option value="">Todos</option>
            {Object.entries(ticketStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>

        {leaving ? null : !response ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (<div key={i} className="glass-card h-48 animate-pulse" />))}
          </div>
        ) : response.error !== undefined ? (
          <div className="glass-card p-8 text-center" role="alert">
            <h2 className="text-xl font-bold mb-2">No pudimos mostrar tus boletos</h2>
            <p className="text-muted mb-5">Intenta de nuevo para recuperar la lista.</p>
            <button onClick={() => setRefresh(value => value + 1)} className="rounded-full bg-primary px-6 py-3 text-sm font-bold text-white hover:bg-primary/90">
              Intentar de nuevo
            </button>
            <Link href="/ayuda" className="ml-4 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">Pedir ayuda</Link>
          </div>
        ) : tickets.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {tickets.map((ticket) => (
              <article key={ticket.ticketId} className="glass-card min-w-0 break-words p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <span className={`text-xs font-semibold px-3 py-1 rounded-full ${
                    ticket.status === "sold" && !ticket.accessOnHold ? "bg-success/20 text-success" :
                    ticket.status === "checked_in" || ticket.status === "used" ? "bg-muted-dark/20 text-muted-dark" : "bg-primary/20 text-primary"
                  }`}>
                    {ticketStatus(ticket)}
                  </span>
                  <Ticket size={16} className="text-secondary" />
                </div>
                <h3 className="text-lg font-bold">{ticket.eventName || "Evento"}</h3>
                <div className="space-y-2 text-sm text-muted">
                  {ticket.ticketTypeName && <p>{ticket.ticketTypeName}</p>}
                  <div className="flex items-center gap-2"><Calendar size={14} className="shrink-0 text-secondary" /><TicketEventTime ticket={ticket} /></div>
                  <div className="flex items-center gap-2"><MapPin size={14} className="shrink-0 text-secondary" /><span>{ticket.location || "Ubicación por confirmar"}</span></div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
                  <span className="text-xs text-muted-dark">Código: {ticket.code}</span>
                  {ticket.currency && typeof ticket.price === "number" && <span className="text-sm font-bold text-primary">{ticket.price.toLocaleString("es-MX")} {ticket.currency}</span>}
                </div>
                <button type="button" aria-expanded={openTicket === ticket.ticketId} className="min-h-11 w-full rounded-xl bg-primary/15 px-4 py-2 text-sm font-semibold text-[#ffacee] hover:bg-primary/25 focus-visible:outline-2 focus-visible:outline-primary" onClick={() => setOpenTicket(openTicket === ticket.ticketId ? null : ticket.ticketId)}>
                  {openTicket === ticket.ticketId ? "Cerrar boleto" : "Abrir boleto"}
                </button>
                {openTicket === ticket.ticketId && <PrivateTicketDetail key={ticket.ticketId} ticketId={ticket.ticketId} />}
              </article>
            ))}
          </div>
        ) : (
          <div className="glass-card p-12 text-center">
            <Ticket size={48} className="mx-auto mb-4 text-muted-dark" />
            <h2 className="text-xl font-bold mb-2">{status || page > 1 ? "No hay boletos en esta vista" : "No tienes boletos aún"}</h2>
            {!status && page === 1 && <>
              <p className="text-muted mb-6">Explora eventos y compra tus primeros boletos</p>
              <button onClick={() => router.push("/events")} className="rounded-full bg-primary px-6 py-3 text-sm font-bold text-white shadow-lg shadow-primary/30 hover:bg-primary/90 transition-all">Explorar eventos</button>
            </>}
          </div>
        )}
        {!leaving && response && (page > 1 || totalPages > 1) && <nav aria-label="Páginas de boletos" className="mt-6 flex flex-wrap items-center justify-center gap-3 text-sm">
          <button type="button" disabled={page <= 1} onClick={() => { setOpenTicket(null); setPage(page - 1); }} className="min-h-11 rounded-xl bg-white/10 px-4 disabled:opacity-40">Anterior</button>
          <span>Página {page}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => { setOpenTicket(null); setPage(page + 1); }} className="min-h-11 rounded-xl bg-white/10 px-4 disabled:opacity-40">Siguiente</button>
        </nav>}
        {!leaving && process.env.NEXT_PUBLIC_OSMI_TICKET_REFUNDS_ENABLED === "true" && response?.result && response.token &&
          <TicketRefundPanel token={response.token} />}
      </main>
    </div>
  );
}
