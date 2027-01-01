"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Menu, Star, Ticket, UserRound, X } from "lucide-react";
import { CatalogSearch } from "@/components/events/CatalogSearch";
import { NavigationSessionContext, useNavigationSession } from "@/lib/use-navigation-session";
import styles from "./home.module.css";

const sections = [
  ["Inicio", "#inicio"], ["Explorar", "#categorias"], ["Cartelera", "#conciertos"],
  ["Noticias", "#noticias"], ["Promociones", "#ofertas"], ["Favoritos", "#favoritos"],
  ["Organizadores", "#organizadores"], ["Desfragmentado", "#desfragmentado"],
  ["Minijuegos", "#minijuegos"], ["Ayuda", "#ayuda"],
] as const;

export function HomeShell({ children }: { children: ReactNode }) {
  const session = useNavigationSession("/");
  const [menuOpen, setMenuOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const accountHref = session.kind === "guest" ? "/login" : "/dashboard";

  useEffect(() => {
    if (!menuOpen) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        toggle.current?.focus();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [menuOpen]);

  return (
    <NavigationSessionContext.Provider value={session}>
      <div className={styles.site}>
        <a href="#contenido" className={styles.skip}>Saltar al contenido</a>
        <header className={styles.header}>
          <div className={styles.headerRow}>
            <Link href="/" aria-label="OSMI, inicio" className={styles.brand}>
              <span><Star size={22} fill="currentColor" aria-hidden="true" /></span> OSMI
            </Link>
            <div className={styles.headerSearch}><CatalogSearch /></div>
            <div className={styles.headerActions}>
              <Link href={accountHref} className={styles.ticketLink}>
                <Ticket size={17} aria-hidden="true" /><span>Mis boletos</span>
              </Link>
              <Link href={accountHref} className={styles.accountLink}
                aria-label={session.kind === "guest" ? "Iniciar sesión" : "Abrir mi cuenta"}>
                <UserRound size={18} aria-hidden="true" /><span>{session.kind === "guest" ? "Entrar" : "Mi cuenta"}</span>
              </Link>
              <button ref={toggle} className={styles.menuButton} type="button" aria-expanded={menuOpen}
                aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"} aria-controls="portada-menu"
                onClick={() => setMenuOpen(open => !open)}>
                {menuOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
              </button>
            </div>
          </div>
          <nav aria-label="Secciones de la portada" id="portada-menu" data-open={menuOpen} className={styles.nav}>
            {sections.map(([label, href]) => <a key={href} href={href} onClick={() => setMenuOpen(false)}>{label}</a>)}
          </nav>
        </header>
        {children}
      </div>
    </NavigationSessionContext.Provider>
  );
}
