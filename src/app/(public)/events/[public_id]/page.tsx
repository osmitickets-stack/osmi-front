import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ArrowDown, ArrowLeft, CalendarDays, Clock3, MapPin, Ticket } from "lucide-react";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import EventMap from "@/components/events/EventMap";
import BuyTicketCard from "@/components/events/BuyTicketCard";
import { PublicReadNotice } from "@/components/events/PublicReadNotice";
import { EventDescription } from "@/components/events/EventDescription";
import { readEvent, readEventTicketTypes } from "@/modules/events/public-api";
import styles from "@/components/events/event-experience.module.css";

const getEvent = cache(readEvent);
const eventTimeZone = "America/Mexico_City";

export async function generateMetadata({ params }: { params: Promise<{ public_id: string }> }): Promise<Metadata> {
  const { public_id } = await params;
  const result = await getEvent(public_id);
  if (!result.ok) {
    return {
      title: result.issue === "not-found" ? "Evento no encontrado" : "Consulta del evento",
      robots: { index: false },
    };
  }
  const event = result.data;
  return {
    title: event.name,
    description: event.description?.slice(0, 160) || `Consulta los detalles y boletos para ${event.name} en OSMI.`,
    alternates: { canonical: `/events/${public_id}` },
    openGraph: { title: event.name, description: event.description?.slice(0, 160), images: event.image_url ? [event.image_url] : [] },
  };
}

export default async function EventPage({ params }: { params: Promise<{ public_id: string }> }) {
  const { public_id } = await params;
  const result = await getEvent(public_id);
  if (!result.ok) {
    if (result.issue === "not-found") notFound();
    return (
      <div className="flex min-h-svh flex-col">
        <Navbar />
        <main className={styles.frame}>
          <PublicReadNotice issue={result.issue} subject="el evento" />
          <Link href="/events" className={styles.back}><ArrowLeft size={17} aria-hidden="true" /> Volver a eventos</Link>
        </main>
        <Footer />
      </div>
    );
  }

  const event = result.data;
  const availability = event.soldOut ? null : await readEventTicketTypes(event.public_id);
  const date = new Date(event.start_date);
  const hasDate = Number.isFinite(date.getTime()) && Boolean(event.start_date);
  const formattedDate = hasDate ? date.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: eventTimeZone }) : "Fecha por confirmar";
  const formattedTime = hasDate ? date.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", timeZone: eventTimeZone, timeZoneName: "short" }) : "";
  const venue = event.location === "Próximamente" ? "" : event.location;

  return (
    <div className="flex min-h-svh flex-col">
      <Navbar />
      <main className={styles.frame}>
        <Link href="/events" className={styles.back}><ArrowLeft size={17} aria-hidden="true" /> Volver a eventos</Link>

        <section className={styles.hero} data-cover={Boolean(event.image_url)} aria-labelledby="event-title">
          {event.image_url && (
            <figure className={styles.art}>
              <Image src={event.image_url} alt={`Cartel de ${event.name}`} fill preload sizes="(max-width: 820px) 100vw, (max-width: 1312px) 55vw, 690px" />
            </figure>
          )}
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}><Ticket size={16} aria-hidden="true" /> En cartelera</p>
            <h1 id="event-title">{event.name}</h1>
            {event.shortDescription && <p className={styles.intro}>{event.shortDescription}</p>}
            <ul className={styles.facts} aria-label="Datos del evento">
              <li><CalendarDays size={19} aria-hidden="true" /><div><span>Fecha</span><strong>{formattedDate}</strong></div></li>
              {formattedTime && <li><Clock3 size={19} aria-hidden="true" /><div><span>Hora</span><strong>{formattedTime}</strong></div></li>}
              <li><MapPin size={19} aria-hidden="true" /><div><span>Lugar</span><strong>{venue || "Por confirmar"}</strong></div></li>
            </ul>
            <a className={styles.primary} href="#seleccion-boletos">Ver boletos <ArrowDown size={17} aria-hidden="true" /></a>
          </div>
        </section>

        <div className={styles.details} data-description={Boolean(event.description)}>
          <div className={styles.booking}>
            <section id="seleccion-boletos" className={styles.select} aria-labelledby="event-tickets-title">
              <div>
                <h2 id="event-tickets-title">Elige tus boletos</h2>
                <p className={styles.muted}>Consulta los tipos y selecciona la cantidad que necesitas.</p>
              </div>
              {availability && !availability.ok ? (
                <PublicReadNotice issue={availability.issue} subject="la disponibilidad de boletos" />
              ) : (
                <BuyTicketCard eventId={event.public_id} eventName={event.name} formattedDate={formattedDate} formattedTime={formattedTime}
                  location={venue} ticketTypes={availability?.data ?? []} soldOut={event.soldOut} />
              )}
            </section>
            <section className={styles.panel} aria-labelledby="event-map-title">
              <h2 id="event-map-title">Cómo llegar</h2>
              <EventMap venue={venue} address={event.venueAddress} latitude={event.latitude} longitude={event.longitude} />
            </section>
          </div>

          {event.description && (
            <section className={styles.panel} aria-labelledby="event-description-title">
              <h2 id="event-description-title">Sobre el evento</h2>
              <EventDescription text={event.description} />
            </section>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
}
