"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type SupportCase = {
  folio: string; state: string; outcome?: string; contactUnavailable?: boolean;
  meetingStartsAt?: string; meetingEndsAt?: string; meetingUrl?: string;
};
const descriptions: Record<string, string> = {
  received: "Solicitud recibida. El equipo de atención podrá revisarla.",
  in_review: "Estamos revisando tu solicitud.",
  needs_verification: "La solicitud sigue en revisión. Hace falta verificar la titularidad o renovar la autorización. Conserva este navegador para consultar los cambios.",
  approved: "La revisión se completó. Verifica un correo nuevo bajo tu control para abrir los boletos autorizados.",
  access_issued: "Se habilitó una sesión privada de 30 minutos para los boletos autorizados.",
  unverified: "La revisión no pudo confirmar el derecho a recuperar los boletos de esta compra.",
  revoked: "El acceso excepcional quedó retirado. Puedes abrir otra solicitud si necesitas que se revise el caso.",
};
const outcomes: Record<string, string> = {
  insufficient: "La evidencia disponible fue insuficiente.",
  contradictory: "La información disponible no pudo corroborarse de forma independiente.",
  ineligible: "La recuperación solicitada no está disponible para este caso.",
};

async function post(action: string, body: Record<string, unknown> = {}) {
  return fetch("/api/buyer-support/" + action, {
    method: "POST", headers: { "Content-Type": "application/json" },
    referrerPolicy: "same-origin", cache: "no-store", body: JSON.stringify(body),
  });
}

export function BuyerSupportForm() {
  const router = useRouter();
  const [item, setItem] = useState<SupportCase | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [requested, setRequested] = useState(false);
  const [notice, setNotice] = useState("");

  async function refresh() {
    const response = await post("status");
    if (response.ok) setItem(await response.json());
    else if (response.status === 401 || response.status === 403) setItem(null);
    else throw new Error("status");
  }

  useEffect(() => {
    let open = true;
    void post("status").then(async response => {
      if (!open) return;
      if (response.ok) {
        const found = await response.json();
        if (open) setItem(found);
      } else if (response.status !== 401 && response.status !== 403) {
        setNotice("No pudimos comprobar si tienes una solicitud abierta. Inténtalo de nuevo.");
      }
    }).catch(() => {
      if (open) setNotice("No pudimos consultar tu solicitud. Inténtalo de nuevo.");
    }).finally(() => {
      if (open) setLoading(false);
    });
    return () => { open = false; };
  }, []);

  async function doAction(action: string, body: Record<string, unknown> = {}) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      if (action === "status") {
        await refresh();
        return;
      }
      const response = await post(action, body);
      if (!response.ok) {
        if (response.status === 429) setNotice("Espera un momento antes de volver a intentarlo.");
        else if (action === "verify") setNotice("El código no está disponible. Revisa que sea correcto y que siga vigente.");
        else setNotice("No pudimos completar la operación. Revisa los datos o consulta el estado de la solicitud.");
        return;
      }
      if (action === "start") setItem(await response.json());
      if (action === "clear") { setItem(null); setRequested(false); }
      if (action === "contact") setRequested(true);
      if (action === "verify") {
        await refresh();
        router.replace("/recuperar-boletos");
      }
    } catch {
      setNotice("El servicio no respondió. Consulta el estado antes de repetir la operación.");
    } finally {
      setBusy(false);
    }
  }

  function openCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = String(data.get("amount") ?? "").trim();
    const [whole, fraction = ""] = amount.split(".");
    const amountHintMinor = amount === "" ? undefined :
      String(BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0")));
    void doAction("start", {
      reason: data.get("reason"),
      orderHint: String(data.get("order") ?? "").trim(),
      purchaseDay: data.get("day"),
      amountHintMinor,
      eventSoon: data.get("soon") === "on",
    });
  }

  const control = "mt-1 block w-full rounded-lg border border-current/20 bg-transparent px-3 py-2 text-foreground";
  const button = "min-h-11 rounded-lg bg-primary px-4 py-2 font-semibold text-white disabled:opacity-60";
  if (loading) return <p role="status">Buscando tu solicitud…</p>;
  return (
    <section className="space-y-5">
      {notice && <p role="status" className="text-sm text-foreground">{notice}</p>}
      {!item ? (
        <form aria-label="Abrir una solicitud de atención" className="space-y-5" onSubmit={openCase}>
          <p className="text-sm text-muted">Los datos opcionales solo sirven para ubicar una compra. Abre la solicitud aunque hayas perdido el folio. No compartas tarjetas, CVV, contraseñas, códigos bancarios, QR ni documentos en este formulario.</p>
          <label className="block text-sm font-medium">Motivo
            <select name="reason" required className={control} defaultValue="">
              <option value="" disabled>Elige un motivo</option>
              <option value="wrong_email">Escribí mal el correo</option>
              <option value="mailbox_lost">Ya no tengo acceso a ese buzón</option>
              <option value="not_received">No recibí los boletos</option>
            </select>
          </label>
          <label className="block text-sm font-medium">Folio de compra, si lo tienes
            <input name="order" className={control} autoComplete="off" maxLength={36} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-medium">Fecha de compra, si la conoces
              <input name="day" type="date" className={control} />
            </label>
            <label className="text-sm font-medium">Importe pagado, si lo conoces
              <input name="amount" inputMode="decimal" maxLength={15} pattern="[0-9]+(\.[0-9]{1,2})?" className={control} />
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm"><input name="soon" type="checkbox" /> El evento empieza en las próximas 24 horas</label>
          <button disabled={busy} className={button}>Abrir solicitud</button>
          <p className="text-sm text-muted">Conserva este navegador para consultar el estado durante 14 días. El folio de atención por sí solo no abre la solicitud.</p>
        </form>
      ) : (
        <div className="space-y-5 rounded-xl border border-current/15 p-5">
          <h2 className="text-lg font-semibold">Seguimiento de tu solicitud</h2>
          <p className="break-all text-sm text-muted">Folio {item.folio}</p>
          <p aria-live="polite">{descriptions[item.state] ?? "Consulta el estado más tarde."}</p>
          {item.outcome && outcomes[item.outcome] && <p>{outcomes[item.outcome]}</p>}
          {item.meetingStartsAt && (
            <section aria-label="Cita privada" className="space-y-2">
              <h3 className="font-semibold">Revisión por videollamada</h3>
              <p>Hora de Ciudad de México {new Intl.DateTimeFormat("es-MX", {
                dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City",
              }).format(new Date(item.meetingStartsAt))}</p>
              <p className="text-sm text-muted">Ten a la mano únicamente comprobantes con los datos sensibles ocultos. Preséntalos durante la revisión privada con el personal autorizado.</p>
              {item.meetingUrl ? <a href={item.meetingUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline">Unirme a la cita privada</a> :
                <p className="text-sm">El acceso aparecerá diez minutos antes. Actualiza el estado cerca de la hora de tu cita.</p>}
            </section>
          )}
          {item.state === "approved" && (
            <>
              {item.contactUnavailable && <p>El intento de entrega no está disponible. Puedes volver a solicitar un código cuando venza el anterior.</p>}
              <form aria-label="Solicitar código de atención" className="space-y-3" onSubmit={event => {
                event.preventDefault();
                void doAction("contact", { email: new FormData(event.currentTarget).get("email") });
              }}>
                <label className="block text-sm font-medium">Correo nuevo
                  <input name="email" type="email" required maxLength={254} className={control} />
                </label>
                <button className={button} disabled={busy}>Solicitar código</button>
              </form>
              {requested && <p role="status">Si se pudo preparar el envío, recibirás un código en ese buzón.</p>}
              <form aria-label="Verificar correo de atención" className="space-y-3" onSubmit={event => {
                event.preventDefault();
                const form = event.currentTarget;
                const code = String(new FormData(form).get("code") ?? "").trim();
                form.reset();
                void doAction("verify", { code });
              }}>
                <label className="block text-sm font-medium">Código de verificación
                  <input name="code" autoComplete="one-time-code" required maxLength={43} className={control} />
                </label>
                <button className={button} disabled={busy}>Verificar y abrir boletos</button>
              </form>
            </>
          )}
          {item.state === "access_issued" && <Link href="/recuperar-boletos" className="block font-semibold text-primary underline">Abrir mis boletos</Link>}
          <button disabled={busy} onClick={() => void doAction("status")} className="text-sm font-semibold text-primary underline">Actualizar estado</button>
          {["unverified", "revoked", "access_issued"].includes(item.state) &&
            <button disabled={busy} onClick={() => void doAction("clear")} className="ml-4 text-sm font-semibold text-primary underline">Cerrar seguimiento</button>}
        </div>
      )}
    </section>
  );
}
