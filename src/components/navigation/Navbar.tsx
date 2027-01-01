"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, LogOut, Menu, Search, Ticket, X } from "lucide-react";
import { api } from "@/lib/api";
import { logoutAndRedirect, sessionToken } from "@/lib/browser-session";
import { useNavigationSession } from "@/lib/use-navigation-session";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const session = useNavigationSession(pathname);
  const loggedIn = session.kind === "authenticated";
  const token = session.kind === "authenticated" && session.account ? session.token : undefined;
  const role = session.kind === "authenticated" ? session.account?.role : undefined;
  const [access, setAccess] = useState<{
    token: string;
    role: string;
    organizer: boolean;
    scanner: boolean;
  }>();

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

  const currentAccess = access?.token === token && access?.role === role ? access : undefined;
  const organizer = currentAccess?.organizer === true;
  const scanner = currentAccess?.scanner === true;
  const admin = role === "admin";

  const navigateSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = search.trim();
    router.push(query ? `/events?search=${encodeURIComponent(query)}` : "/events");
    setOpen(false);
  };

  const logout = () => {
    setOpen(false);
    void logoutAndRedirect();
  };

  const linkClass = (active: boolean) => `inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-primary ${active ? "bg-primary/15 text-[#ff86e8]" : "text-white/70 hover:bg-white/[.06] hover:text-white"}`;
  const restrictedLinks = [
    { allowed: organizer, href: "/organizador", label: "Mi panel" },
    { allowed: scanner, href: "/dashboard/scanner", label: "Escáner" },
    { allowed: admin, href: "/admin", label: "Administración" },
  ].filter(link => link.allowed);
  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-[#080611]/95 backdrop-blur-xl">
      <div className="section-inner flex h-[72px] items-center gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" aria-label="OSMI, inicio" className="inline-flex shrink-0 items-center gap-2 text-xl font-black tracking-[-.06em] text-white focus-visible:outline-2 focus-visible:outline-primary"><span className="grid size-9 place-items-center rounded-xl bg-primary text-[#17051c]"><Ticket size={21} strokeWidth={2.5} /></span>OSMI</Link>
        <nav aria-label="Navegación principal" className="ml-4 hidden items-center gap-1 xl:flex">
          <Link href="/events" className={linkClass(pathname.startsWith("/events"))}>Explorar</Link>
          <Link href="/events#categorias" className={linkClass(false)}>Categorías</Link>
          <Link href="/para-organizadores" className={linkClass(pathname.startsWith("/para-organizadores"))}>Organizadores</Link>
          <Link href="/ayuda" className={linkClass(pathname.startsWith("/ayuda"))}>Ayuda</Link>
        </nav>
        <form onSubmit={navigateSearch} role="search" className="ml-auto hidden min-w-0 max-w-xs flex-1 items-center rounded-xl border border-white/10 bg-white/[.04] focus-within:border-primary/50 md:flex">
          <Search size={17} className="ml-3 shrink-0 text-muted" aria-hidden="true" />
          <input aria-label="Buscar eventos" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar eventos..." className="h-10 min-w-0 flex-1 bg-transparent px-3 text-sm text-white placeholder:text-muted outline-none" />
          <button type="submit" aria-label="Enviar búsqueda" className="mr-1 grid size-9 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-primary/20 hover:text-white"><ArrowRight size={16} /></button>
        </form>
        <div className="ml-auto hidden shrink-0 items-center gap-2 md:flex">
          {loggedIn ? (
            <>
              <Link href="/dashboard" className={linkClass(pathname.startsWith("/dashboard"))}><Ticket size={16} className="mr-2" />Mis boletos</Link>
              {restrictedLinks.map(link => <Link key={link.href} href={link.href} className={linkClass(pathname.startsWith(link.href))}>{link.label}</Link>)}
              <button type="button" onClick={logout} aria-label="Cerrar sesión" title="Cerrar sesión" className="grid size-11 place-items-center rounded-xl text-muted transition hover:bg-white/[.06] hover:text-white"><LogOut size={18} /></button>
            </>
          ) : session.kind === "guest" ? (
            <>
              <Link href="/login" className={linkClass(pathname === "/login")}>Entrar</Link>
              <Link href="/register" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-5 text-sm font-bold text-[#16051a] transition hover:bg-[#ff78e3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Crear cuenta</Link>
            </>
          ) : session.kind !== "checking" && (
            <button type="button" onClick={logout} className={linkClass(false)}>Cerrar sesión</button>
          )}
        </div>
        <button type="button" aria-label={open ? "Cerrar menú" : "Abrir menú"} aria-expanded={open} aria-controls="mobile-navigation" onClick={() => setOpen(!open)} className="ml-auto grid size-11 place-items-center rounded-xl border border-white/10 text-white md:hidden">{open ? <X size={21} /> : <Menu size={21} />}</button>
      </div>
      {open && <div id="mobile-navigation" className="border-t border-white/10 bg-[#0b0819] px-4 pb-5 pt-4 md:hidden">
        <form onSubmit={navigateSearch} role="search" className="mx-auto mb-4 flex max-w-xl items-center rounded-xl border border-white/10 bg-white/[.05] px-3"><Search size={17} className="text-muted" /><input aria-label="Buscar eventos" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar eventos..." className="h-12 min-w-0 flex-1 bg-transparent px-3 text-sm text-white outline-none" /><button type="submit" aria-label="Buscar" className="grid size-10 place-items-center text-primary"><ArrowRight size={18} /></button></form>
        <nav aria-label="Navegación móvil" className="mx-auto grid max-w-xl gap-1">
          {[["Explorar eventos","/events"],["Categorías","/events#categorias"],["Para organizadores","/para-organizadores"],["Ayuda y reembolsos","/ayuda"]].map(([label, href]) => <Link key={href} href={href} onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-white/85 hover:bg-white/[.06]">{label}</Link>)}
          <div className="mt-2 border-t border-white/10 pt-3">
            {loggedIn ? <><Link href="/dashboard" onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-white">Mis boletos</Link>{restrictedLinks.map(link => <Link key={link.href} href={link.href} onClick={() => setOpen(false)} className="flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-white">{link.label}</Link>)}<button type="button" onClick={logout} className="flex min-h-11 w-full items-center rounded-xl px-3 text-left text-sm text-muted">Cerrar sesión</button></> : session.kind === "guest" ? <div className="grid grid-cols-2 gap-3"><Link href="/login" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-center rounded-xl border border-white/20 text-sm font-semibold text-white">Entrar</Link><Link href="/register" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-center rounded-xl bg-primary text-sm font-bold text-[#16051a]">Crear cuenta</Link></div> : session.kind === "unavailable" ? <button type="button" onClick={logout} className="flex min-h-11 w-full items-center rounded-xl px-3 text-sm text-muted">Cerrar sesión</button> : null}
          </div>
        </nav>
      </div>}
    </header>
  );
}

