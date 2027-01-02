import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, MessageCircle, ShieldCheck, Ticket, Undo2 } from "lucide-react";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";

export const metadata: Metadata = {
  title: "Ayuda y atención",
  description: "Encuentra ayuda para tus boletos, compras y solicitudes de reembolso en OSMI.",
};

const supportEnabled = process.env.NEXT_PUBLIC_OSMI_BUYER_SUPPORT_ENABLED === "true" &&
  process.env.NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED === "true";

export default function HelpPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 sm:py-16">
        <div className="max-w-3xl">
          <p className="mb-3 text-xs font-bold uppercase tracking-[0.24em] text-accent">Estamos contigo</p>
          <h1 className="text-4xl font-black tracking-tight text-foreground sm:text-5xl">Ayuda que acompaña tu experiencia</h1>
          <p className="mt-5 text-base leading-relaxed text-muted sm:text-lg">
            Encuentra aquí las opciones disponibles para consultar tus boletos y recibir atención.
            Conserva tu número de orden para que podamos ubicar tu caso. Nunca compartas contraseñas ni datos completos de tu tarjeta.
          </p>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <article className="glass-card p-6 sm:p-8">
            <Ticket className="mb-5 text-primary" size={28} aria-hidden="true" />
            <h2 className="text-xl font-bold">Mis boletos y mi cuenta</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">Consulta tus boletos desde tu cuenta. Si compraste como invitado, usa el correo que ingresaste al pagar.</p>
            <Link href="/dashboard" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              Ir a mis boletos <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
            {process.env.NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED === "true" && (
              <Link href="/recuperar-boletos" className="ml-4 mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-primary hover:underline">Recuperar boletos de invitado</Link>
            )}
          </article>

          <article className="glass-card p-6 sm:p-8">
            <Undo2 className="mb-5 text-secondary" size={28} aria-hidden="true" />
            <h2 className="text-xl font-bold">Solicitar revisión de reembolso</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">Una solicitud de entrega de boletos no inicia un reembolso.</p>
            {process.env.NEXT_PUBLIC_OSMI_TICKET_REFUNDS_ENABLED === "true" && (
              <Link href="/refunds/follow-up" className="mt-4 inline-flex min-h-11 items-center font-semibold text-primary underline">Seguir un reembolso</Link>
            )}
          </article>

          <article className="glass-card p-6 sm:p-8">
            <MessageCircle className="mb-5 text-accent" size={28} aria-hidden="true" />
            <h2 className="text-xl font-bold">Atención y seguimiento</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">¿No recibiste tus boletos o perdiste acceso al correo de compra?</p>
            {supportEnabled ? (
              <Link href="/ayuda/boletos" className="mt-4 inline-flex min-h-11 items-center font-semibold text-primary underline">Abrir o consultar una solicitud</Link>
            ) : <p className="mt-4 text-sm text-muted">El formulario de atención web todavía no está disponible.</p>}
          </article>

        </div>

        <nav aria-label="Información de OSMI" className="mt-8 flex flex-wrap gap-x-5 gap-y-3 rounded-2xl border border-white/10 bg-white/[.03] p-5 text-sm text-muted">
          <a className="underline underline-offset-4 hover:text-white" href="/docs/privacidad.pdf">Aviso de privacidad</a>
          <a className="underline underline-offset-4 hover:text-white" href="/docs/terminos.pdf">Términos de compra</a>
          <Link className="underline underline-offset-4 hover:text-white" href="/cookies">Cookies</Link>
          <Link className="underline underline-offset-4 hover:text-white" href="/sobre-nosotros">Sobre OSMI</Link>
          <Link className="underline underline-offset-4 hover:text-white" href="/prensa">Prensa</Link>
        </nav>

        <aside className="mt-8 flex items-start gap-3 rounded-2xl border border-accent/20 bg-accent/5 p-5 text-sm text-muted">
          <ShieldCheck className="shrink-0 text-accent" size={20} aria-hidden="true" />
          <p>Una solicitud no cancela automáticamente la orden ni garantiza un reembolso.</p>
        </aside>
      </main>
      <Footer />
    </div>
  );
}
