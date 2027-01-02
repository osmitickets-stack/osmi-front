"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { API_BASE_URL } from "@/lib/api";
import { sessionToken } from "@/lib/browser-session";

type Application = {
  name: string;
  approvalStatus: "pending" | "approved" | "rejected";
  isActive?: boolean;
  isVerified?: boolean;
  verificationStatus?: string;
};

function readApplication(data: unknown): Application | null {
  if (data === undefined || data === null) return null;
  if (typeof data !== "object") throw new Error("invalid organizer application");
  const entry = data as Record<string, unknown>;
  if (typeof entry.name !== "string" ||
      (entry.approvalStatus !== "pending" && entry.approvalStatus !== "approved" && entry.approvalStatus !== "rejected")) {
    throw new Error("invalid organizer application");
  }
  return {name: entry.name, approvalStatus: entry.approvalStatus, isActive: entry.isActive === true,
    isVerified: entry.isVerified === true, verificationStatus: typeof entry.verificationStatus === "string" ? entry.verificationStatus : undefined};
}

export default function OrganizadorRegistroPage() {
  const [access, setAccess] = useState<"loading" | "guest" | "unverified" | "ready" | "unavailable">("loading");
  const [application, setApplication] = useState<Application | null>(null);
  const [name, setName] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const token = sessionToken();
    const controller = new AbortController();
    async function load() {
      if (!token) { setAccess("guest"); return; }
      try {
        const res = await fetch(`${API_BASE_URL}/v1/organizers/application`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal,
        });
        if (controller.signal.aborted || sessionToken() !== token) return;
        if (res.status === 401) { setAccess("guest"); return; }
        if (res.status === 403) { setAccess("unverified"); return; }
        if (!res.ok) { setAccess("unavailable"); return; }
        const result = await res.json();
        if (controller.signal.aborted || sessionToken() !== token) return;
        setApplication(readApplication(result.application));
        setAccess("ready");
      } catch {
        if (!controller.signal.aborted && sessionToken() === token) setAccess("unavailable");
      }
    }
    void load();
    return () => controller.abort();
  }, [reload]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = sessionToken();
    if (!token || sending) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch(`${API_BASE_URL}/v1/organizers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: name.trim() }),
        cache: "no-store",
      });
      if (sessionToken() !== token) return;
      if (response.status === 401) { setAccess("guest"); return; }
      if (response.status === 403) { setAccess("unverified"); return; }
      if (response.status === 409) { setAccess("loading"); setReload((current) => current + 1); return; }
      if (!response.ok) { setError("No se pudo enviar la solicitud. Revisa el nombre e inténtalo nuevamente."); return; }
      const submitted = readApplication(await response.json());
      if (!submitted) throw new Error("missing organizer application");
      if (sessionToken() === token) setApplication(submitted);
    } catch {
      if (sessionToken() === token) setError("No se pudo confirmar la solicitud. Consulta su estado antes de reenviar.");
    } finally {
      setSending(false);
    }
  }

  const approved = application?.approvalStatus === "approved" && application.isActive &&
    application.isVerified && application.verificationStatus === "verified";
  return (
    <div className="min-h-screen flex flex-col bg-black">
      <Navbar />
      <main className="flex-1 max-w-2xl mx-auto px-4 sm:px-6 py-12 w-full">
        <div className="glass-card p-6 sm:p-10 border border-white/10 space-y-5">
          <Building2 size={32} className="text-primary" aria-hidden="true" />
          <h1 className="text-3xl sm:text-4xl font-black">Solicitud de organizador</h1>
          {access === "loading" && <p role="status">Consultando tu solicitud…</p>}
          {access === "guest" && <div className="space-y-3"><p>Usa tu cuenta de OSMI para solicitar el perfil.</p><Link className="text-primary underline" href="/login">Iniciar sesión</Link> <Link className="text-primary underline" href="/register">Crear cuenta</Link></div>}
          {access === "unverified" && <p role="status">Confirma el correo de tu cuenta antes de solicitar el perfil.</p>}
          {access === "unavailable" && <p role="status">La consulta de organizadores no está disponible temporalmente.</p>}
          {access === "ready" && application?.approvalStatus === "pending" &&
            <p role="status"><strong>{application.name}</strong> está pendiente de revisión por OSMI.</p>}
          {access === "ready" && application?.approvalStatus === "approved" &&
            (approved ? <Link className="text-primary underline" href="/organizador">Abrir mi panel de organizador</Link> :
              <p role="status">Tu perfil está aprobado y su acceso de organizador todavía no está habilitado.</p>)}
          {access === "ready" && (!application || application.approvalStatus === "rejected") &&
            <form onSubmit={submit} className="space-y-4">
              {application && <p role="status">Tu solicitud anterior fue rechazada. Puedes enviar una nueva.</p>}
              <label className="block font-semibold" htmlFor="organization-name">Nombre público del organizador</label>
              <input id="organization-name" name="name" required minLength={2} maxLength={120} value={name}
                onChange={(event) => setName(event.target.value)} className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3" />
              <p className="text-muted">La solicitud se vincula a tu cuenta. OSMI revisará el perfil antes de habilitar su acceso.</p>
              <button disabled={sending} className="rounded-xl bg-primary px-5 py-3 font-semibold text-white">
                {sending ? "Enviando…" : "Enviar solicitud"}
              </button>
            </form>}
          {error && <p role="alert" className="text-danger">{error}</p>}
        </div>
      </main>
      <Footer />
    </div>
  );
}
