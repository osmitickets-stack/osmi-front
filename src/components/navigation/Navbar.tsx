"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LogOut, Menu, Star, Ticket, UserRound, X } from "lucide-react";
import { CatalogSearch } from "@/components/events/CatalogSearch";
import styles from "@/components/home/home.module.css";
import { api } from "@/lib/api";
import { logoutAndRedirect, sessionToken } from "@/lib/browser-session";
import { useNavigationSession } from "@/lib/use-navigation-session";

const sections = [
  ["Inicio", "/"], ["Explorar", "/events"], ["Categorías", "/events#categorias"],
  ["Noticias", "/#noticias"], ["Promociones", "/#ofertas"], ["Favoritos", "/#favoritos"],
  ["Organizadores", "/para-organizadores"], ["Desfragmentado", "/desfragmentado"],
  ["Minijuegos", "/minijuegos"], ["Ayuda", "/ayuda"],
] as const;

export function Navbar({ home = false, compact = false }: { home?: boolean; compact?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const session = useNavigationSession(pathname);
  const authenticated = session.kind === "authenticated";
  const token = session.kind === "authenticated" && session.account ? session.token : undefined;
  const role = session.kind === "authenticated" ? session.account?.role : undefined;
  const [access, setAccess] = useState<{ token: string; role: string; organizer: boolean; scanner: boolean }>();

  useEffect(() => {
    if (!token || !role) return;
    const controller = new AbortController();
    const options = { cache: "no-store" as const, signal: controller.signal };
    void (async () => {
      const organizers = await api.get<{ organizers?: unknown }>("/v1/organizers/me", token, options).catch(() => null);
      const organizer = Array.isArray(organizers?.organizers) && organizers.organizers.length > 0;
      const events = organizer || role === "staff" || role === "admin"
        ? await api.get<{ events?: unknown }>("/v1/check-in/events", token, options).catch(() => null)
        : null;
      if (!controller.signal.aborted && sessionToken() === token) {
        setAccess({ token, role, organizer, scanner: Array.isArray(events?.events) && events.events.length > 0 });
      }
    })();
    return () => controller.abort();
  }, [token, role, session]);

  useEffect(() => {
    if (!open) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [open]);

  const currentAccess = access?.token === token && access?.role === role ? access : undefined;
  const privileged = [
    { allowed: currentAccess?.organizer === true, href: "/organizador", label: "Mi panel" },
    { allowed: currentAccess?.scanner === true, href: "/dashboard/scanner", label: "Escáner" },
    { allowed: role === "admin", href: "/admin", label: "Administración" },
  ].filter(link => link.allowed);
  const accountHref = session.kind === "guest" ? "/login" : "/dashboard";

  function logout() {
    setOpen(false);
    void logoutAndRedirect();
  }

  return (
    <header className={styles.header} data-compact={compact}>
      <div className={styles.headerRow}>
        <Link href="/" aria-label="OSMI, inicio" className={styles.brand}>
          <span><Star size={22} fill="currentColor" aria-hidden="true" /></span> OSMI
        </Link>
        <div className={styles.headerSearch}><CatalogSearch /></div>
        <div className={styles.headerActions}>
          <Link href={accountHref} className={styles.ticketLink}>
            <Ticket size={17} aria-hidden="true" /><span>Mis boletos</span>
          </Link>
          {session.kind !== "checking" && (
            <Link href={accountHref} className={styles.accountLink}
              aria-label={session.kind === "guest" ? "Iniciar sesión" : "Abrir mi cuenta"}>
              <UserRound size={18} aria-hidden="true" /><span>{session.kind === "guest" ? "Entrar" : "Mi cuenta"}</span>
            </Link>
          )}
          {(authenticated || session.kind === "unavailable") && (
            <button type="button" onClick={logout} aria-label="Cerrar sesión" title="Cerrar sesión" className={styles.logout}>
              <LogOut size={18} aria-hidden="true" />
            </button>
          )}
          <button ref={toggle} className={styles.menuButton} type="button" aria-expanded={open}
            aria-label={open ? "Cerrar menú" : "Abrir menú"} aria-controls="mobile-navigation"
            onClick={() => setOpen(value => !value)}>
            {open ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <nav aria-label="Navegación principal" id="mobile-navigation" data-open={open} className={styles.nav}>
        {sections.map(([label, href]) => (
          <Link key={href} href={home && href.startsWith("/#") ? href.slice(1) : href}
            aria-current={href === pathname ? "page" : undefined} onClick={() => setOpen(false)}>{label}</Link>
        ))}
        {privileged.map(({ href, label }) => (
          <Link key={href} href={href} aria-current={href === pathname ? "page" : undefined} onClick={() => setOpen(false)}>{label}</Link>
        ))}
        {session.kind === "guest" && <Link href="/register" onClick={() => setOpen(false)}>Crear cuenta</Link>}
        {authenticated && <Link href="/dashboard" onClick={() => setOpen(false)} className={styles.mobileTickets}>Mis boletos</Link>}
      </nav>
    </header>
  );
}
