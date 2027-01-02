"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowRight, Calendar, LogOut, MapPin, Sparkles, Ticket } from "lucide-react";
import { Navbar } from "@/components/navigation/Navbar";
import { logoutAndRedirect, onSessionChange, sessionToken } from "@/lib/browser-session";
import { accountIdFromToken } from "@/lib/current-account";
import { TicketRefundPanel } from "@/components/refunds/TicketRefundPanel";
import { PrivateTicketDetail, TicketEventTime, ticketStatus, ticketStatuses, usePrivateTicketRead, type BuyerTicket } from "@/components/PrivateTicket";
import { DashboardProfile } from "./dashboard-profile";
import styles from "./dashboard.module.css";

function ticketError(status: number) {
  if (status === 503) return { title: "Mis boletos está en mantenimiento", text: "Vuelve en unos minutos para consultar tus accesos." };
  if (status === 403) return { title: "No tienes acceso a este listado", text: "Comprueba que entraste con tu cuenta de comprador." };
  if (status === 0) return { title: "No pudimos conectar", text: "Revisa tu conexión a internet y vuelve a intentar." };
  return { title: "No pudimos mostrar tus boletos", text: "Vuelve a intentar o contacta a soporte si el problema continúa." };
}

export default function DashboardPage() {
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
  const accountId = !leaving && response?.result ? accountIdFromToken(response.token) : null;
  const error = response?.error === undefined ? null : ticketError(response.error);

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
    const unsubscribe = onSessionChange(() => setOpenTicket(null));
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", onRestore);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", onRestore);
    };
  }, []);

  function changePage(value: number) {
    setOpenTicket(null);
    setPage(value);
  }

  function handleLogout() {
    setOpenTicket(null);
    setLeaving(true);
    void logoutAndRedirect();
  }

  return (
    <div className={styles.scene}>
      <Navbar />
      <main className={styles.main}>
        <header className={styles.hero}>
          <div className={styles.heroCopy}>
            <h1>Mis boletos</h1>
            <p>Consulta tus accesos y abre tu código QR cuando llegue el momento de entrar.</p>
            <a className={styles.action} href="#lista-boletos">Ver mis boletos <ArrowDown aria-hidden size={17} /></a>
          </div>
          <div className={styles.emblem} aria-hidden="true"><Ticket /><Sparkles /></div>
        </header>

        <div className={styles.layout}>
          <section className={styles.wallet} aria-labelledby="lista-boletos">
            <div className={styles.sectionHeading}>
              <h2 id="lista-boletos">Tus accesos</h2>
              <label className={styles.filter}>
                <span>Estado del boleto</span>
                <select aria-label="Estado del boleto" value={status} onChange={event => { changePage(1); setStatus(event.target.value); }}>
                  <option value="">Todos</option>
                  {Object.entries(ticketStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>

            {leaving ? null : !response ? (
              <div className={styles.message} role="status"><Ticket aria-hidden /><p>Cargando tus boletos…</p></div>
            ) : error ? (
              <div className={styles.message} role="alert">
                <Ticket aria-hidden />
                <h3>{error.title}</h3>
                <p>{error.text}</p>
                <div className={styles.actions}>
                  <button type="button" className={styles.action} onClick={() => setRefresh(value => value + 1)}>Intentar de nuevo</button>
                  <Link href="/ayuda" className={styles.secondary}>Pedir ayuda</Link>
                </div>
              </div>
            ) : tickets.length ? (
              <div className={styles.tickets}>
                {tickets.map(ticket => (
                  <article key={ticket.ticketId} className={styles.ticket}>
                    <div className={styles.ticketTop}>
                      <Ticket aria-hidden size={20} />
                      <span className={styles.ticketStatus} data-ready={ticket.status === "sold" && !ticket.accessOnHold}>{ticketStatus(ticket)}</span>
                    </div>
                    <h3>{ticket.eventName || "Evento"}</h3>
                    {ticket.ticketTypeName && <p>{ticket.ticketTypeName}</p>}
                    <ul className={styles.ticketMeta}>
                      <li><Calendar aria-hidden size={16} /><TicketEventTime ticket={ticket} /></li>
                      <li><MapPin aria-hidden size={16} />{ticket.location || "Ubicación por confirmar"}</li>
                    </ul>
                    <div className={styles.ticketCode}>
                      <span>Código <strong>{ticket.code}</strong></span>
                      {ticket.currency && typeof ticket.price === "number" && <span>{ticket.price.toLocaleString("es-MX")} {ticket.currency}</span>}
                    </div>
                    <button type="button" className={styles.secondary} aria-expanded={openTicket === ticket.ticketId}
                      onClick={() => setOpenTicket(openTicket === ticket.ticketId ? null : ticket.ticketId)}>
                      {openTicket === ticket.ticketId ? "Cerrar boleto" : "Abrir boleto"}
                    </button>
                    {openTicket === ticket.ticketId && <PrivateTicketDetail key={ticket.ticketId} ticketId={ticket.ticketId} />}
                  </article>
                ))}
              </div>
            ) : (
              <div className={styles.message}>
                <Ticket aria-hidden />
                <h3>{status || page > 1 ? "No hay boletos en esta vista" : "No tienes boletos aún"}</h3>
                <p>{status || page > 1 ? "Elige otro estado o vuelve a la primera página." : "Tus próximos accesos aparecerán aquí."}</p>
                {!status && page === 1 && <Link href="/events" className={styles.action}>Explorar eventos <ArrowRight aria-hidden size={17} /></Link>}
              </div>
            )}

            {!leaving && response && (page > 1 || totalPages > 1) && (
              <nav className={styles.pagination} aria-label="Páginas de boletos">
                <button type="button" className={styles.secondary} disabled={page <= 1} onClick={() => changePage(page - 1)}>
                  <ArrowLeft aria-hidden size={16} /> Anterior
                </button>
                <span>Página {page}</span>
                <button type="button" className={styles.secondary} disabled={page >= totalPages} onClick={() => changePage(page + 1)}>
                  Siguiente <ArrowRight aria-hidden size={16} />
                </button>
              </nav>
            )}
            {!leaving && process.env.NEXT_PUBLIC_OSMI_TICKET_REFUNDS_ENABLED === "true" && response?.result && response.token &&
              <TicketRefundPanel token={response.token} />}
          </section>

          <aside className={styles.aside} aria-label="Mi cuenta">
            {accountId && response && <DashboardProfile key={accountId} accountId={accountId} isCurrent={() => sessionToken() === response.token} />}
            <section className={styles.points}>
              <Sparkles aria-hidden size={20} />
              <h2>Puntos OSMI</h2>
              <p>Próximamente podrás acumular puntos con tus compras.</p>
            </section>
            <button type="button" className={styles.secondary} onClick={handleLogout} disabled={leaving}>
              <LogOut aria-hidden size={17} /> Cerrar sesión
            </button>
          </aside>
        </div>
      </main>
    </div>
  );
}
