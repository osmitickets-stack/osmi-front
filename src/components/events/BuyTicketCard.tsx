"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Minus, Plus, Ticket } from "lucide-react";
import type { PublicTicketType } from "@/modules/events/public-api";
import { useCartStore } from "@/store/cart";
import { formatMXN } from "@/lib/money";
import styles from "./event-experience.module.css";

interface BuyTicketCardProps {
  eventId: string;
  eventName: string;
  formattedDate: string;
  formattedTime: string;
  location: string;
  ticketTypes: PublicTicketType[];
  soldOut: boolean;
}

export default function BuyTicketCard({
  eventId, eventName, formattedDate, formattedTime, location, ticketTypes, soldOut,
}: BuyTicketCardProps) {
  const router = useRouter();
  const { tickets, addTicket, removeTicket, updateQuantity, validateStock } = useCartStore();
  const [error, setError] = useState("");
  const own = tickets.filter(ticket => ticket.eventId === eventId && ticket.quantity > 0);
  const otherEvent = tickets.some(ticket => ticket.eventId !== eventId && ticket.quantity > 0);
  const total = own.reduce((sum, ticket) => sum + ticket.price * ticket.quantity, 0);
  const quantity = own.reduce((sum, ticket) => sum + ticket.quantity, 0);

  function change(type: PublicTicketType, next: number) {
    const max = Math.min(type.maxPerOrder, type.availableQuantity);
    if (next > max || otherEvent) return;
    setError("");
    const existing = own.find(ticket => ticket.ticketTypeId === type.id);
    if (next === 0) removeTicket(type.id);
    else if (existing) updateQuantity(type.id, next);
    else addTicket({
      eventId, eventName, eventDate: formattedDate, eventTime: formattedTime, eventLocation: location,
      ticketTypeId: type.id, ticketTypeName: type.name, section: type.name, price: type.basePrice,
      quantity: next, maxPerOrder: type.maxPerOrder, availableQuantity: type.availableQuantity,
    });
  }

  function continueToCheckout() {
    if (!quantity || otherEvent) return;
    const validation = validateStock();
    if (!validation.valid) setError(validation.errors.join(" "));
    else router.push("/checkout");
  }

  if (!ticketTypes.length) {
    return <div className={styles.empty} role="status">
      <Ticket size={25} aria-hidden="true" />
      <strong>{soldOut ? "Boletos agotados" : "No hay boletos a la venta en este momento"}</strong>
    </div>;
  }

  return (
    <>
      {otherEvent && <div className={styles.empty} role="status">
        <strong>Ya tienes boletos de otro evento en el carrito.</strong>
        <Link href="/checkout" className={styles.back}>Revisar carrito <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>}
      <ul className={styles.ticketList} aria-label="Tipos de boleto">
        {ticketTypes.map(type => {
          const count = own.find(ticket => ticket.ticketTypeId === type.id)?.quantity ?? 0;
          const max = Math.min(type.maxPerOrder, type.availableQuantity);
          return <li key={type.id} className={styles.ticket} data-selected={count > 0}>
            <div className={styles.ticketBody}>
              <h3>{type.name}</h3>
              <p><strong>{formatMXN(type.basePrice)}</strong> <span>por boleto</span></p>
              <p className={styles.micro}>{max ? `Máximo ${max} por orden` : "Agotado"}</p>
            </div>
            {count ? <div className={styles.quantity} aria-label={`Cantidad de ${type.name}`}>
              <button type="button" aria-label={`Quitar un boleto ${type.name}`} onClick={() => change(type, count - 1)} disabled={otherEvent}><Minus size={18} /></button>
              <span aria-live="polite">{count}</span>
              <button type="button" aria-label={`Añadir un boleto ${type.name}`} onClick={() => change(type, count + 1)} disabled={count >= max || otherEvent}><Plus size={18} /></button>
            </div> : (
              <button type="button" className={styles.add} aria-label={`Agregar ${type.name}`} onClick={() => change(type, 1)} disabled={!max || otherEvent}>
                <Plus size={16} aria-hidden="true" /> Agregar
              </button>
            )}
          </li>;
        })}
      </ul>
      {error && <p role="alert" className={styles.issue}>{error}</p>}
      {quantity > 0 && !otherEvent && <div className={styles.selectionSummary}>
        <div aria-live="polite"><span>{quantity === 1 ? "1 boleto seleccionado" : `${quantity} boletos seleccionados`}</span><strong>{formatMXN(total)}</strong></div>
        <button type="button" className={styles.primary} onClick={continueToCheckout}>Revisar y continuar <ArrowRight size={18} aria-hidden="true" /></button>
      </div>}
    </>
  );
}
