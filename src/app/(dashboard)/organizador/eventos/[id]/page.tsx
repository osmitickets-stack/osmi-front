"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { API_BASE_URL } from "@/lib/api";

type EventView = {
  publicId: string;
  name: string;
  description: string;
  shortDescription: string;
  startDate: string;
  endDate: string;
  location: string;
  imageUrl: string;
  status: string;
  ticketsSold: number;
  maxAttendees: number;
};

function readEvent(value: unknown): EventView {
  if (!value || typeof value !== "object") throw new Error("invalid event");
  const item = value as Record<string, unknown>;
  if (typeof item.publicId !== "string" || !item.publicId ||
      typeof item.name !== "string" || !item.name ||
      typeof item.startDate !== "string" || !item.startDate ||
      typeof item.endDate !== "string" || !item.endDate ||
      typeof item.status !== "string" || !item.status) {
    throw new Error("incomplete event");
  }
  const count = item.ticketsSold === undefined ? 0 : item.ticketsSold;
  const capacity = item.maxAttendees === undefined ? 0 : item.maxAttendees;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 ||
      typeof capacity !== "number" || !Number.isSafeInteger(capacity) || capacity < 0) {
    throw new Error("invalid event counts");
  }
  return {
    publicId: item.publicId,
    name: item.name,
    description: typeof item.description === "string" ? item.description : "",
    shortDescription: typeof item.shortDescription === "string" ? item.shortDescription : "",
    startDate: item.startDate,
    endDate: item.endDate,
    location: typeof item.location === "string" ? item.location : "",
    imageUrl: typeof item.imageUrl === "string" ? item.imageUrl : "",
    status: item.status,
    ticketsSold: count,
    maxAttendees: capacity,
  };
}

function cookie(name: string): string | null {
  const part = document.cookie.split("; ").find((entry) => entry.startsWith(`${name}=`));
  return part ? part.slice(name.length + 1) : null;
}

function dateForInput(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export default function OrganizerEventPage() {
  const params = useParams();
  const router = useRouter();
  const eventId = params.id as string;
  const [event, setEvent] = useState<EventView | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", description: "", shortDescription: "", startDate: "", endDate: "" });

  const readCurrentEvent = useCallback(async () => {
    const token = cookie("token");
    if (!token) { router.replace("/login"); return; }
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const profile = await fetch(`${API_BASE_URL}/v1/organizers/me`, { headers, cache: "no-store" });
      if (profile.status === 401) { router.replace("/login"); return; }
      if (!profile.ok) throw new Error("organizer profile unavailable");
      const own = await profile.json();
      if (!Array.isArray(own.organizers) || own.organizers.length === 0) {
        router.replace("/dashboard");
        return;
      }
      const response = await fetch(`${API_BASE_URL}/v1/events/${encodeURIComponent(eventId)}`, { headers, cache: "no-store" });
      if (response.status === 401) { router.replace("/login"); return; }
      if (!response.ok) throw new Error("event unavailable");
      const current = readEvent(await response.json());
      if (current.publicId !== eventId) throw new Error("event mismatch");
      return current;
    } catch { throw new Error("event unavailable"); }
  }, [eventId, router]);
  const applyEvent = (current: EventView | undefined) => {
    if (!current) { setEvent(null); return; }
    setEvent(current);
    setForm({ name: current.name, description: current.description, shortDescription: current.shortDescription, startDate: dateForInput(current.startDate), endDate: dateForInput(current.endDate) });
    setError("");
  };
  const failEvent = () => { setEvent(null); setError("No pudimos cargar el evento. Inténtalo de nuevo."); };
  const load = () => readCurrentEvent().then(applyEvent).catch(failEvent);
  useEffect(() => {
    let active = true;
    const onFocus = () => { void readCurrentEvent().then(value => { if (active) applyEvent(value); }).catch(() => { if (active) failEvent(); }); };
    void readCurrentEvent().then(value => { if (active) applyEvent(value); }).catch(() => { if (active) failEvent(); });
    window.addEventListener("focus", onFocus);
    return () => { active = false; window.removeEventListener("focus", onFocus); };
  }, [readCurrentEvent]);

  const save = async () => {
    if (!event || busy) return;
    const start = new Date(form.startDate);
    const end = new Date(form.endDate);
    if (!form.name.trim() || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      setError("Revisa el nombre y las fechas del evento.");
      return;
    }
    const token = cookie("token");
    if (!token) { router.replace("/login"); return; }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${API_BASE_URL}/v1/events/${encodeURIComponent(event.publicId)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          name: form.name.trim(),
          description: form.description,
          shortDescription: form.shortDescription,
          startDate: start.toISOString(),
          endDate: end.toISOString(),
        }),
      });
      if (!response.ok) throw new Error("save failed");
      setEditing(false);
      await load();
    } catch {
      setError("No pudimos guardar el evento. Comprueba tus permisos y vuelve a intentar.");
    } finally { setBusy(false); }
  };

  return <div className="min-h-screen bg-background text-foreground flex flex-col">
    <Navbar />
    <main className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-8 flex-1">
      <Link href="/organizador" className="text-sm text-primary">← Volver a mis eventos</Link>
      {error && <p role="alert" className="mt-5 rounded-xl border border-danger/20 bg-danger/10 p-4 text-danger">{error}</p>}
      {!event && !error && <p className="mt-8 text-muted">Cargando evento…</p>}
      {event && <>
        <div className="mt-7 flex flex-wrap items-start justify-between gap-4">
          <div><h1 className="text-3xl font-bold">{event.name}</h1><p className="text-sm text-muted mt-2">Estado: {event.status}</p></div>
          <Link href={`/events/${event.publicId}`} className="rounded-xl border border-white/10 px-4 py-2">Ver página pública</Link>
        </div>
        <div className="grid sm:grid-cols-3 gap-4 mt-7">
          <div className="glass-card p-5"><p className="text-sm text-muted">Boletos vigentes</p><p className="text-2xl font-bold">{event.ticketsSold}</p></div>
          <div className="glass-card p-5"><p className="text-sm text-muted">Capacidad máxima</p><p className="text-2xl font-bold">{event.maxAttendees || "Sin límite"}</p></div>
          <div className="glass-card p-5"><p className="text-sm text-muted">Ingresos</p><p className="text-sm mt-2">No disponibles</p></div>
        </div>
        {event.imageUrl && <img src={event.imageUrl} alt="" className="mt-7 w-full max-h-72 object-cover rounded-2xl" />}
        <section className="glass-card p-5 sm:p-7 mt-7 space-y-5">
          <div className="flex justify-between items-center gap-4"><h2 className="text-xl font-bold">Detalles</h2><button type="button" onClick={() => setEditing(!editing)} className="rounded-xl border border-white/10 px-4 py-2">{editing ? "Cancelar" : "Editar"}</button></div>
          {editing ? <div className="space-y-4">
            <label className="block text-sm">Nombre<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="block mt-2 w-full rounded-xl bg-white/5 border border-white/10 p-3" /></label>
            <label className="block text-sm">Descripción corta<input value={form.shortDescription} onChange={(e) => setForm({ ...form, shortDescription: e.target.value })} className="block mt-2 w-full rounded-xl bg-white/5 border border-white/10 p-3" /></label>
            <label className="block text-sm">Descripción<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="block mt-2 w-full rounded-xl bg-white/5 border border-white/10 p-3" /></label>
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block text-sm">Inicio<input type="datetime-local" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="block mt-2 w-full rounded-xl bg-white/5 border border-white/10 p-3" /></label>
              <label className="block text-sm">Fin<input type="datetime-local" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="block mt-2 w-full rounded-xl bg-white/5 border border-white/10 p-3" /></label>
            </div>
            <button type="button" onClick={save} disabled={busy} className="rounded-xl bg-primary text-white px-5 py-3 disabled:opacity-50">{busy ? "Guardando…" : "Guardar cambios"}</button>
          </div> : <div className="space-y-3 text-sm">
            <p>{event.shortDescription || "Sin descripción corta"}</p>
            <p className="whitespace-pre-wrap">{event.description || "Sin descripción"}</p>
            <p>Lugar: {event.location || "No especificado"}</p>
            <p>Inicio: {new Date(event.startDate).toLocaleString("es-MX")}</p>
            <p>Fin: {new Date(event.endDate).toLocaleString("es-MX")}</p>
          </div>}
        </section>
      </>}
    </main>
    <Footer />
  </div>;
}
