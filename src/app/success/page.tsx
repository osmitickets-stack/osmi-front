"use client";

import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { OsmiStatus } from "@/components/ui/OsmiStatus";
import styles from "@/components/purchase/purchase.module.css";
import { onSessionChange, sessionToken } from "@/lib/browser-session";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { useCartStore } from "@/store/cart";
import { ApiError, api } from "@/lib/api";
import { confirmationReference, isCompletedPurchase, rememberCompletedPurchase } from "@/lib/purchase-confirmation";
import { browserCheckoutCoordinator, checkoutSessionIdentity, checkoutSessionKey, clearCompletedCheckoutAttempt } from "@/lib/checkout-flow";
import { TicketRefundPanel } from "@/components/refunds/TicketRefundPanel";

type ConfirmationItem = {
  ticketTypeId: string;
  ticketTypeName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  eventName: string;
};

type OrderConfirmation = {
  orderId: string;
  orderStatus: string;
  paymentStatus: string;
  customerEmail: string;
  customerName: string;
  totalAmount: number;
  currency: string;
  items: ConfirmationItem[];
};

type ConfirmationState = "processing" | "pending" | "completed" | "failed" | "error";

type RawConfirmationItem = {
  ticketTypeId?: string;
  ticket_type_id?: string;
  ticketTypeName?: string;
  ticket_type_name?: string;
  quantity?: number;
  unitPrice?: number;
  unit_price?: number;
  totalPrice?: number;
  total_price?: number;
  eventName?: string;
  event_name?: string;
};

type RawConfirmation = {
  orderId?: string;
  order_id?: string;
  orderStatus?: string;
  order_status?: string;
  paymentStatus?: string;
  payment_status?: string;
  customerEmail?: string;
  customer_email?: string;
  customerName?: string;
  customer_name?: string;
  totalAmount?: number;
  total_amount?: number;
  currency?: string;
  items?: RawConfirmationItem[];
};

function normalizeConfirmation(data: RawConfirmation): OrderConfirmation {
  return {
    orderId: data.orderId ?? data.order_id ?? "",
    orderStatus: data.orderStatus ?? data.order_status ?? "",
    paymentStatus: data.paymentStatus ?? data.payment_status ?? "",
    customerEmail: data.customerEmail ?? data.customer_email ?? "",
    customerName: data.customerName ?? data.customer_name ?? "",
    totalAmount: Number(data.totalAmount ?? data.total_amount ?? 0),
    currency: data.currency ?? "MXN",
    items: (data.items ?? []).map((item: RawConfirmationItem) => ({
      ticketTypeId:
        item.ticketTypeId ??
        item.ticket_type_id ??
        "",
      ticketTypeName:
        item.ticketTypeName ??
        item.ticket_type_name ??
        "",
      quantity: Number(item.quantity ?? 0),
      unitPrice: Number(
        item.unitPrice ??
        item.unit_price ??
        0
      ),
      totalPrice: Number(
        item.totalPrice ??
        item.total_price ??
        0
      ),
      eventName:
        item.eventName ??
        item.event_name ??
        "",
    })),
  };
}

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: currency || "MXN",
  }).format(amount);
}

function SuccessPageContent() {
  const token = useSyncExternalStore(onSessionChange, sessionToken, () => "");
  const [confirmedSession, setConfirmedSession] = useState<string | null>(null);
  const searchParams = useSearchParams();
  const clearCart = useCartStore((state) => state.clearCart);

  const [state, setState] =
    useState<ConfirmationState>("processing");

  const [confirmation, setConfirmation] =
    useState<OrderConfirmation | null>(null);

  const [error, setError] = useState("");
  const [refundCheckoutProof, setRefundCheckoutProof] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function confirmPurchase() {
      const identity = await checkoutSessionIdentity(token);
      if (cancelled || token !== sessionToken()) return;
      const requestedOrder = searchParams.get("order_id") || sessionStorage.getItem("osmi_order_id") ||
        sessionStorage.getItem("osmi_completed_order_id");
      const canUseProof = (requestedOrder === sessionStorage.getItem("osmi_order_id") &&
        identity === sessionStorage.getItem(checkoutSessionKey)) ||
        (requestedOrder === sessionStorage.getItem("osmi_completed_order_id") &&
          identity === sessionStorage.getItem("osmi_completed_checkout_session"));
      const reference = confirmationReference(
        sessionStorage, searchParams.get("order_id"), searchParams.get("payment_intent"), Boolean(token), canUseProof,
      );
      if (window.location.search) window.history.replaceState(window.history.state, "", window.location.pathname);
      if (!reference) {
        if (!cancelled) {
          setState("error");
          setError(
            "No pudimos identificar la compra. Conserva tu comprobante de Stripe y contacta a soporte."
          );
        }
        return;
      }

      const { orderId, paymentIntentId, checkoutProof } = reference;

      sessionStorage.setItem("osmi_payment_intent_id", paymentIntentId);


      const maxAttempts = 40;
      const delayMs = 750;

      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        if (cancelled) return;

        try {
          const response = await api.post<RawConfirmation>(
            `/v1/orders/${encodeURIComponent(orderId)}/confirmation`,
            { payment_intent_id: paymentIntentId, checkout_proof: checkoutProof },
            token || undefined, { cache: "no-store", signal: controller.signal },
          );

          const data = normalizeConfirmation(response);
          if (data.orderId !== orderId) throw new Error("Unexpected order confirmation");

          if (isCompletedPurchase(data.orderStatus, data.paymentStatus)) {
            if (cancelled || token !== sessionToken()) return;
            setConfirmedSession(token);
            setConfirmation(data);
            setState("completed");
            setRefundCheckoutProof(checkoutProof);

            clearCart();

            rememberCompletedPurchase(sessionStorage, reference);
            sessionStorage.setItem("osmi_completed_checkout_session", identity);
            try {
              await clearCompletedCheckoutAttempt(sessionStorage, browserCheckoutCoordinator());
            } catch {
              // Keep the shared attempt locked if storage is unavailable;
              // never turn a completed purchase into a second checkout.
            }

            sessionStorage.removeItem(checkoutSessionKey);
            sessionStorage.removeItem("osmi_order_id");
            sessionStorage.removeItem("osmi_client_secret");
            sessionStorage.removeItem("osmi_payment_intent_id");
            sessionStorage.removeItem("osmi_checkout_proof");
            sessionStorage.removeItem("osmi_order_email");
            sessionStorage.removeItem("osmi_order_name");
            sessionStorage.removeItem("osmi_order_cart");
            sessionStorage.removeItem("osmi_checkout_cart");
            sessionStorage.removeItem("osmi_checkout_email");
            sessionStorage.removeItem("osmi_checkout_name");



            return;
          }

          if (
            data.paymentStatus === "failed" ||
            data.orderStatus === "cancelled"
          ) {
            if (!cancelled) {
              setState("failed");
              setError(
                "El pago fue rechazado o la orden quedó cancelada. Si ves un cargo, conserva el comprobante y consulta con soporte."
              );
            }
            return;
          }
        } catch (issue) {
          if (cancelled || token !== sessionToken()) return;
          if (issue instanceof ApiError && [401, 403, 404].includes(issue.status)) {
            setState("error");
            setError("Esta sesión no puede consultar la orden. Abre la pestaña original o contacta a soporte.");
            return;
          }
          if (attempt === maxAttempts - 1 && !cancelled) {
            setState("error");
            setError(
              "No pudimos verificar la compra en este momento. Si Stripe confirmó el cargo, no vuelvas a pagar. Intenta consultar nuevamente en unos momentos."
            );
            return;
          }
        }

        await new Promise((resolve) =>
          setTimeout(resolve, delayMs)
        );
      }

      if (!cancelled) {
        setState("pending");
        setError(
          "La compra sigue procesándose. Si Stripe confirmó el cargo, no realices otro pago."
        );
      }
    }

    void confirmPurchase().catch(() => {
      if (!cancelled) {
        setState("error");
        setError("La consulta está temporalmente indisponible. Comprueba el estado del pago antes de volver a comprar.");
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [searchParams, clearCart, token]);

  if (state !== "completed" || !confirmation || confirmedSession !== token) {
    const status = state === "completed" ? "processing" : state;
    const titles = {
      processing: "Confirmando tu compra",
      pending: "Tu pago sigue en revisión",
      failed: "El pago no se completó",
      error: "No pudimos confirmar la compra",
    };
    return (
      <div className="flex min-h-svh flex-col">
        <Navbar />
        <OsmiStatus title={titles[status]} alert={status === "error" || status === "failed"}
          actions={status !== "processing" ? <>
            {status === "failed" ? <Link href="/events">Volver a los eventos</Link> : <button type="button" onClick={() => window.location.reload()}>Volver a consultar</button>}
            <Link href="/ayuda">Ir a Ayuda</Link>
          </> : undefined}>
          <p role="status">{status === "processing" ? "Estamos consultando el estado del pago. Mantén esta pestaña abierta." : error}</p>
        </OsmiStatus>
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex min-h-svh flex-col">
      <Navbar />
      <main className={styles.checkout}>
        <header className={styles.title}>
          <h1>Tu compra está confirmada</h1>
          <p>Tu pago fue confirmado y tus boletos quedaron registrados.</p>
        </header>
        <div className={styles.columns}>
          <section className={styles.form} aria-labelledby="order-title">
            <h2 id="order-title">Boletos de tu orden</h2>
            {confirmation.items.map((item, index) => (
              <section key={item.ticketTypeId + "-" + index} className={styles.event}>
                <h3>{item.eventName || item.ticketTypeName}</h3>
                <ul><li><span>{item.quantity} × {item.ticketTypeName}</span>
                  <strong>{formatMoney(item.totalPrice, confirmation.currency)}</strong></li></ul>
              </section>
            ))}
            <div className={styles.total}>
              <span>Total pagado</span><strong>{formatMoney(confirmation.totalAmount, confirmation.currency)}</strong>
            </div>
          </section>
          <aside className={styles.summary} aria-labelledby="confirmation-next">
            <h2 id="confirmation-next">Tus boletos</h2>
            <div className={styles.notice}>
              <span className={styles.micro}>Número de orden</span>
              <strong className="break-all font-mono">{confirmation.orderId}</strong>
              {confirmation.customerEmail && <span className="break-all">Correo de compra: {confirmation.customerEmail}</span>}
            </div>
            {token ? <Link href="/dashboard" className={styles.primary}>Abrir Mis boletos</Link> :
              <p className={styles.muted}>Revisa el buzón que usaste al comprar y conserva tu comprobante.</p>}
            <Link href={process.env.NEXT_PUBLIC_OSMI_BUYER_SUPPORT_ENABLED === "true" &&
              process.env.NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED === "true" ? "/ayuda/boletos" : "/ayuda"} className={styles.secondary}>
              Ayuda con mis boletos
            </Link>
          </aside>
        </div>
        {process.env.NEXT_PUBLIC_OSMI_TICKET_REFUNDS_ENABLED === "true" && refundCheckoutProof &&
          <TicketRefundPanel orderId={confirmation.orderId} checkoutProof={refundCheckoutProof} />}
      </main>
      <Footer />
    </div>
  );
}

export default function SuccessPage() {
  return (
    <Suspense fallback={<div className="flex min-h-svh flex-col">
      <Navbar />
      <OsmiStatus title="Consultando tu compra"><p>Un momento mientras comprobamos el estado.</p></OsmiStatus>
      <Footer />
    </div>}>
      <SuccessPageContent />
    </Suspense>
  );
}
