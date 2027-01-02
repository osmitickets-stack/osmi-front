import type { ReactNode } from "react";
import { CalendarDays, MapPin, Ticket } from "lucide-react";
import type { CartTicket } from "@/store/cart";
import { formatMXN } from "@/lib/money";
import styles from "./purchase.module.css";

export function CheckoutLayout({ stage, title, intro, tickets, children }: {
  stage: "info" | "payment"; title: string; intro: string; tickets: CartTicket[]; children: ReactNode;
}) {
  const groups = new Map<string, CartTicket[]>();
  for (const ticket of tickets) {
    const group = groups.get(ticket.eventId);
    if (group) group.push(ticket);
    else groups.set(ticket.eventId, [ticket]);
  }
  const total = tickets.reduce((sum, ticket) => sum + ticket.price * ticket.quantity, 0);
  return (
    <main className={styles.checkout}>
      <ol className={styles.steps} aria-label="Pasos de compra">
        <li aria-current={stage === "info" ? "step" : undefined}>1. Tus datos</li>
        <li aria-current={stage === "payment" ? "step" : undefined}>2. Pago</li>
        <li>3. Confirmación</li>
      </ol>
      <header className={styles.title}>
        <h1>{title}</h1><p>{intro}</p>
      </header>
      <div className={styles.columns}>
        {children}
        <aside className={styles.summary} aria-labelledby="purchase-summary-title">
          <h2 id="purchase-summary-title"><Ticket size={22} aria-hidden="true" /> Tu selección</h2>
          {[...groups].map(([eventId, group]) => {
            const event = group[0];
            const date = [event.eventDate, event.eventTime].filter(Boolean).join(" · ");
            return (
              <section key={eventId} className={styles.event}>
                <h3>{event.eventName}</h3>
                {date && <p><CalendarDays size={16} aria-hidden="true" /> {date}</p>}
                {event.eventLocation && <p><MapPin size={16} aria-hidden="true" /> {event.eventLocation}</p>}
                <ul aria-label={`Boletos de ${event.eventName}`}>
                  {group.map(ticket => <li key={ticket.ticketTypeId}>
                    <span>{ticket.quantity} × {ticket.ticketTypeName}</span>
                    <strong>{formatMXN(ticket.price * ticket.quantity)}</strong>
                  </li>)}
                </ul>
              </section>
            );
          })}
          <div className={styles.total}><span>Total de la selección</span><strong>{formatMXN(total)}</strong></div>
        </aside>
      </div>
    </main>
  );
}
