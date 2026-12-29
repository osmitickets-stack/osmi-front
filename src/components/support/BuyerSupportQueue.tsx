"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { sessionToken } from "@/lib/browser-session";

type Review = {
  folio: string; state: string; reason: string; orderHint?: string; purchaseDay?: string;
  amountHintMinor?: string; eventSoonReported?: boolean; openedAt: string; updatedAt: string;
  owner?: string; assignedToMe?: boolean; orderId?: string; paymentState?: string;
  deliveryState?: string; earliestEvent?: string; ticketIds?: string[]; evidenceRef?: string; relation?: string;
  reviewRef?: string; meetingStartsAt?: string; candidateOrderIds?: string[]; escalated?: boolean;
  audit?: Array<{ actor?: string; action: string; reason: string; occurredAt: string; meetingAt?: string; evidenceCategories?: string[]; assignedTo?: string }>;
};
type Queue = { cases?: Review[]; nextPage?: number; canApprove?: boolean };
const states: Record<string,string> = {
  received: "Recibido", in_review: "En revisión", needs_verification: "Falta verificación",
  second_review: "Segunda revisión", approved: "Pendiente de verificar correo",
  access_issued: "Acceso emitido", revoked: "Acceso retirado", unverified: "Sin verificación",
};
const reasons: Record<string,string> = {
  wrong_email: "Correo incorrecto", mailbox_lost: "Buzón inaccesible", not_received: "Boletos no recibidos",
};
const auditActions: Record<string,string> = {
  received: "Caso recibido", assigned: "Responsable asignado", needs_verification: "Falta verificación",
  recommended: "Primera revisión registrada", approved: "Segunda revisión aprobada",
  unverified: "Sin titularidad comprobada", contact_requested: "Se solicitó verificar un correo",
  contact_verified: "Control del correo comprobado", access_issued: "Acceso limitado emitido", revoked: "Acceso retirado",
  escalated: "Urgencia escalada", scheduled: "Videollamada coordinada",
};
const closed = new Set(["access_issued", "unverified", "revoked"]);

export function BuyerSupportQueue() {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [page, setPage] = useState(1);
  const [showClosed, setShowClosed] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    const token = sessionToken();
    if (!token) { setQueue(null); setMessage("Inicia sesión para consultar la bandeja."); return; }
    try {
      const result = await api.post<Queue>("/v1/buyer-support/staff/queue",
        { page, includeClosed: showClosed }, token, { cache: "no-store", signal });
      if (!signal?.aborted && sessionToken() === token) {
        setQueue(result); setMessage("");
      }
    } catch {
      if (!signal?.aborted) {
        setQueue(null);
        setMessage("No se pudo abrir la bandeja de atención. Comprueba tus permisos o vuelve a intentarlo.");
      }
    }
  }, [page, showClosed]);

  useEffect(() => {
    const controller = new AbortController();
    function load() { void refresh(controller.signal); }
    load();
    window.addEventListener("focus", load);
    window.addEventListener("storage", load);
    return () => {
      controller.abort();
      window.removeEventListener("focus", load);
      window.removeEventListener("storage", load);
    };
  }, [refresh]);

  async function act(folio: string, action: string, fields: Record<string, unknown> = {}) {
    const token = sessionToken();
    if (busy || !token) return;
    setBusy(true);
    try {
      await api.post("/v1/buyer-support/staff/decision", { folio, action, ...fields }, token, { cache: "no-store" });
      await refresh();
    } catch {
      await refresh();
      setMessage("La operación no se aplicó. Verifica el estado del caso, los permisos y, cuando corresponda, el pago y los boletos.");
    } finally {
      setBusy(false);
    }
  }

  const button = "rounded-lg border border-current/20 px-3 py-2 text-sm font-medium disabled:opacity-60";
  const input = "mt-1 w-full rounded-lg border border-current/20 bg-transparent px-3 py-2";
  return (
    <section className="space-y-5">
      <p className="text-sm text-muted">Contrasta la operación con el proveedor y evidencia independiente. Conserva solo la referencia interna autorizada. Un folio, importe, fecha, captura o fragmento de tarjeta por sí solos no acreditan titularidad. La urgencia no cambia las verificaciones.</p>
      <p className="text-sm text-muted">Revisa por separado pago y entrega. Ante aceptación incierta de SES, conserva el intento para conciliación. Esta bandeja no reenvía boletos ni devuelve pagos.</p>
      {message && <p role="status">{message}</p>}
      {!queue && <Link href="/login" className="text-primary underline">Iniciar sesión</Link>}
      {queue && <>
        <div className="flex flex-wrap items-center gap-4">
          <button className={button} disabled={busy} onClick={() => void refresh()}>Actualizar bandeja</button>
          <label className="text-sm"><input type="checkbox" checked={showClosed} onChange={event => { setShowClosed(event.target.checked); setPage(1); }} /> Incluir casos cerrados</label>
        </div>
        {!queue.cases?.length && <p>No hay casos en esta página.</p>}
        {queue.cases?.map(item => (
          <article key={item.folio} className="space-y-4 rounded-xl border border-current/15 p-5">
            <header className="space-y-1">
              <h2 className="text-lg font-semibold">{reasons[item.reason] ?? item.reason}</h2>
              <p className="break-all text-sm">Caso {item.folio} · {states[item.state] ?? item.state}</p>
              {item.eventSoonReported && <p className="text-sm">Urgencia declarada por el comprador. Verifica la fecha antes de escalar.</p>}
              {item.escalated && <p className="text-sm font-semibold">Escalado para cobertura de evento</p>}
              {item.meetingStartsAt && <p className="text-sm">Tu cita registrada {item.meetingStartsAt}</p>}
              {item.earliestEvent && <p className="text-sm">Próximo evento vinculado {item.earliestEvent}</p>}
              <p className="break-all text-sm text-muted">Creado {item.openedAt} · Actualizado {item.updatedAt}</p>
              <p className="break-all text-sm text-muted">Responsable {item.assignedToMe ? "tu cuenta" : item.owner ?? "sin asignar"}</p>
            </header>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt>Folio aportado</dt><dd className="break-all">{item.orderHint ?? "Sin folio"}</dd></div>
              <div><dt>Fecha aportada</dt><dd>{item.purchaseDay ?? "Sin fecha"}</dd></div>
              <div><dt>Importe aportado en centavos</dt><dd>{item.amountHintMinor ?? "Sin importe"}</dd></div>
              <div><dt>Pago y correo registrados</dt><dd>{item.paymentState ?? "Sin vincular"} · {item.deliveryState ?? "Sin registro"}</dd></div>
            </dl>
            {!!item.candidateOrderIds?.length &&
              <p className="break-all text-sm">Coincidencias orientativas por fecha e importe {item.candidateOrderIds.join(", ")}. Deben cotejarse con evidencia independiente.</p>}
            <div className="flex flex-wrap gap-2">
              {["received","in_review","needs_verification"].includes(item.state) && !item.assignedToMe &&
                <button className={button} disabled={busy} onClick={() => void act(item.folio, "claim")}>Asumir caso</button>}
              {item.assignedToMe && item.state === "in_review" &&
                <button className={button} disabled={busy} onClick={() => void act(item.folio, "wait")}>Marcar verificación pendiente</button>}
              {item.assignedToMe && !item.escalated && item.eventSoonReported &&
                ["in_review","needs_verification","second_review"].includes(item.state) &&
                <button className={button} disabled={busy} onClick={() => void act(item.folio, "escalate")}>Escalar por evento próximo</button>}
              {queue.canApprove && ["approved","access_issued"].includes(item.state) &&
                <button className={button} disabled={busy} onClick={() => void act(item.folio, "revoke")}>Retirar autorización</button>}
            </div>
            {item.assignedToMe && ["in_review","needs_verification"].includes(item.state) && (
              <form className="flex flex-wrap gap-2" onSubmit={event => {
                event.preventDefault();
                const form = event.currentTarget;
                void act(item.folio, "handoff", { assigneeId: String(new FormData(form).get("assignee") ?? "").trim() });
                form.reset();
              }}>
                <label className="text-sm">ID del administrador revisor
                  <input name="assignee" required maxLength={36} className={input} />
                </label>
                <button className={button} disabled={busy}>Asignar revisión</button>
              </form>
            )}
            {queue.canApprove && ((item.assignedToMe && ["in_review","needs_verification"].includes(item.state)) ||
              item.state === "second_review") && (
              <form className="space-y-2" onSubmit={event => {
                event.preventDefault();
                const form = event.currentTarget;
                const fields = new FormData(form);
                const local = new Date(String(fields.get("starts") ?? ""));
                if (Number.isNaN(local.getTime())) return;
                void act(item.folio, "schedule", { meetingStartsAt: local.toISOString(), meetingUrl: fields.get("meeting") });
                form.reset();
              }}>
                <h3 className="font-medium">Coordinar videollamada privada</h3>
                <label className="block text-sm">Inicio en la zona horaria de este equipo
                  <input name="starts" type="datetime-local" required className={input} />
                </label>
                <label className="block text-sm">Enlace institucional de la cita
                  <input name="meeting" type="url" autoComplete="off" required maxLength={350} className={input} />
                </label>
                <button className={button} disabled={busy}>Guardar cita</button>
              </form>
            )}
            {queue.canApprove && item.assignedToMe && ["in_review","needs_verification"].includes(item.state) && (
              <form className="space-y-3" onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                const values = new FormData(event.currentTarget);
                void act(item.folio, "recommend", {
                  orderId: String(values.get("order") ?? "").trim(),
                  ticketIds: String(values.get("tickets") ?? "").trim().split(/[\s,]+/),
                  evidenceRef: item.reviewRef,
                  relation: values.get("relation"),
                  evidenceCategories: values.getAll("category"),
                });
              }}>
                <h3 className="font-medium">Primera revisión</h3>
                <label className="block text-sm">Pedido cotejado<input className={input} name="order" required maxLength={36} defaultValue={item.orderHint} /></label>
                <label className="block text-sm">IDs públicos de los boletos verificados, separados por espacios<input className={input} name="tickets" required maxLength={3700} /></label>
                <label className="block text-sm">Relación comprobada
                  <select name="relation" required defaultValue="" className={input}>
                    <option value="" disabled>Seleccionar</option><option value="payer">Pagador</option>
                    <option value="authorized_recipient">Destinatario autorizado</option>
                  </select>
                </label>
                <EvidenceCategories />
                <label className="block text-sm"><input type="checkbox" required /> Cotejé evidencia independiente y verifiqué que corresponde a esta persona y a estos boletos.</label>
                <button className={button} disabled={busy || !item.reviewRef}>Enviar a segunda revisión</button>
              </form>
            )}
            {queue.canApprove && item.state === "second_review" && (
              <form className="space-y-3" onSubmit={event => {
                event.preventDefault();
                void act(item.folio, "approve", {
                  evidenceRef: item.reviewRef, evidenceCategories: new FormData(event.currentTarget).getAll("category"),
                });
              }}>
                <h3 className="font-medium">Segunda revisión</h3>
                <p className="break-all text-sm">Pedido {item.orderId} · Referencia {item.evidenceRef}</p>
                <p className="break-all text-sm">Boletos {item.ticketIds?.join(", ")} · Relación {item.relation === "payer" ? "pagador" : "destinatario autorizado"}</p>
                <EvidenceCategories />
                <label className="block text-sm"><input type="checkbox" required /> Verifiqué de forma independiente la evidencia y los boletos seleccionados.</label>
                <button className={button} disabled={busy || !item.reviewRef}>Aprobar segunda revisión</button>
              </form>
            )}
            {queue.canApprove && !closed.has(item.state) && ["in_review","needs_verification","second_review"].includes(item.state) && (
              <form className="flex flex-wrap gap-2" onSubmit={event => {
                event.preventDefault();
                void act(item.folio, "reject", { outcome: new FormData(event.currentTarget).get("outcome") });
              }}>
                <label className="text-sm">Motivo de rechazo
                  <select name="outcome" className={input} required defaultValue="">
                    <option value="" disabled>Seleccionar</option><option value="insufficient">Evidencia insuficiente</option>
                    <option value="contradictory">Información contradictoria</option><option value="ineligible">Caso no elegible</option>
                  </select>
                </label>
                <button className={button} disabled={busy}>Cerrar sin conceder acceso</button>
              </form>
            )}
            {!!item.audit?.length && <details className="text-sm">
              <summary>Últimos movimientos</summary>
              <ul className="ml-5 list-disc space-y-1">{item.audit.map((entry, index) =>
                <li className="break-all" key={index}>{entry.occurredAt} · {auditActions[entry.action] ?? entry.action} · {entry.actor ?? "Portal"} · {entry.reason}
                  {entry.meetingAt && " · Cita " + entry.meetingAt}{entry.evidenceCategories?.length ? " · " + entry.evidenceCategories.join(", ") : ""}</li>)}</ul>
            </details>}
          </article>
        ))}
        <div className="flex gap-3">
          {page > 1 && <button className={button} onClick={() => setPage(page - 1)}>Anterior</button>}
          {!!queue.nextPage && <button className={button} onClick={() => setPage(queue.nextPage!)}>Siguiente</button>}
        </div>
      </>}
    </section>
  );
}

function EvidenceCategories() {
  return <fieldset className="space-y-1 text-sm">
    <legend className="font-medium">Categorías cotejadas en vivo</legend>
    <label className="block"><input type="checkbox" required name="category" value="institutional_record" /> Registro institucional independiente</label>
    <label className="block"><input type="checkbox" name="category" value="masked_payment_record" /> Comprobante de pago con datos ocultos</label>
    <label className="block"><input type="checkbox" name="category" value="authorization_record" /> Autorización del pagador comprobada independientemente</label>
  </fieldset>;
}
