//src/app/checkout/page.tsx

"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { ArrowLeft, ArrowRight, Loader2, Lock } from "lucide-react";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { CheckoutLayout } from "@/components/purchase/CheckoutLayout";
import { OsmiStatus } from "@/components/ui/OsmiStatus";
import styles from "@/components/purchase/purchase.module.css";
import { useCartStore } from "@/store/cart";
import { ApiError, api, checkoutPilotConfig, isCheckoutAdmissionCode, postCheckoutAdmission } from "@/lib/api";
import { onSessionChange, sessionToken } from "@/lib/browser-session";
import { checkoutPolicyPaths } from "@/lib/checkout-policy";
import { checkoutPolicyKey, checkoutSessionKey, checkoutSessionIdentity, PendingOrderConflict, browserCheckoutCoordinator, prepareCheckout, reviewAbandonedCheckout } from "@/lib/checkout-flow";
const previewReadOnly = process.env.NEXT_PUBLIC_OSMI_PREVIEW_READ_ONLY === "true";
const publishableKey = process.env.NEXT_PUBLIC_STRIPE_KEY;
const stripePromise = !previewReadOnly && publishableKey ? loadStripe(publishableKey) : null;
const checkoutPolicy = checkoutPolicyPaths(process.env.NEXT_PUBLIC_OSMI_CHECKOUT_POLICY_VERSION);
const pilotEnabled = process.env.NEXT_PUBLIC_OSMI_CHECKOUT_PILOT_ENABLED === "true";
const pilot = pilotEnabled ? checkoutPilotConfig(
  process.env.NEXT_PUBLIC_OSMI_CHECKOUT_PILOT_ORIGIN,
  process.env.NEXT_PUBLIC_OSMI_CHECKOUT_PILOT_ENDS_AT,
) : null;
const pilotUnavailable = "La ventana de compra privada no está disponible.";

// ============================================================
// PASO 1: INFO
// ============================================================
function CheckoutInfoStep({
  onContinue,
  isCreatingPayment,
  error,
  onReviewAttempt,
  documentsReady,
  termsAccepted,
  onTermsAccepted,
  pilotInput,
  pilotBlocked,
}: {
  onContinue: (email: string, name: string) => void;
  isCreatingPayment: boolean;
  error: string | null;
  onReviewAttempt: (() => void) | null;
  documentsReady: boolean;
  termsAccepted: boolean;
  onTermsAccepted: (accepted: boolean) => void;
  pilotInput: RefObject<HTMLInputElement | null>;
  pilotBlocked: boolean;
}) {
  const { tickets } = useCartStore();
  const storedEmail = useSyncExternalStore(subscribeCheckoutStorage, () => sessionStorage.getItem("osmi_checkout_email") || "", () => "");
  const storedName = useSyncExternalStore(subscribeCheckoutStorage, () => sessionStorage.getItem("osmi_checkout_name") || "", () => "");
  const [emailInput, setEmail] = useState<string | null>(null);
  const [nameInput, setName] = useState<string | null>(null);
  const email = emailInput ?? storedEmail;
  const name = nameInput ?? storedName;
  const [emailError, setEmailError] = useState("");
  const [nameError, setNameError] = useState("");
  useEffect(() => {
    try {
      localStorage.removeItem("osmi_checkout_email");
      localStorage.removeItem("osmi_checkout_name");
    } catch { /* Checkout stays gated by coordinated storage. */ }
  }, []);
  function validateEmail(e: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  }

  function validateName(n: string): boolean {
    return n.trim().length >= 2;
  }

  function handleContinue() {
    let hasError = false;

    if (!name.trim()) {
      setNameError("Ingresa tu nombre completo");
      hasError = true;
    } else if (!validateName(name)) {
      setNameError("El nombre debe tener al menos 2 caracteres");
      hasError = true;
    } else {
      setNameError("");
    }

    if (!email.trim()) {
      setEmailError("Ingresa tu correo para recibir el boleto");
      hasError = true;
    } else if (!validateEmail(email.trim())) {
      setEmailError("Ingresa un correo válido");
      hasError = true;
    } else {
      setEmailError("");
    }

    if (hasError) return;

    sessionStorage.setItem("osmi_checkout_email", email.trim().toLowerCase());
    sessionStorage.setItem("osmi_checkout_name", name.trim());
    onContinue(
    email.trim().toLowerCase(),
    name.trim()
    );
  }

  return (
    <CheckoutLayout stage="info" title="Revisa tu compra" intro="Confirma los boletos seleccionados y el correo donde recibirás la confirmación." tickets={tickets}>
      <form className={styles.form} onSubmit={event => { event.preventDefault(); handleContinue(); }} noValidate>
        <h2>Datos de contacto</h2>
        <div className={styles.fields}>
          <div className={styles.field}>
            <label htmlFor="checkout-name">Nombre completo</label>
            <input id="checkout-name" autoComplete="name" value={name} onChange={event => setName(event.target.value)}
              placeholder="Tu nombre" required aria-invalid={Boolean(nameError)} aria-describedby={nameError ? "checkout-name-error" : undefined} />
            {nameError && <p className={styles.error} id="checkout-name-error" role="alert">{nameError}</p>}
          </div>
          <div className={styles.field}>
            <label htmlFor="checkout-email">Correo electrónico</label>
            <input id="checkout-email" type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)}
              placeholder="nombre@correo.com" required aria-invalid={Boolean(emailError)} aria-describedby={emailError ? "checkout-email-error" : "checkout-email-hint"} />
            {emailError ? <p className={styles.error} id="checkout-email-error" role="alert">{emailError}</p>
              : <p className={styles.micro} id="checkout-email-hint">Los boletos se emiten después de confirmar el pago.</p>}
          </div>
        </div>
        {error && <p role="alert" className={styles.alert}>{error}</p>}
        <div className={styles.terms}>
          <p>
            <a href={checkoutPolicy?.terms ?? "/docs/terminos.pdf"} target="_blank" rel="noreferrer">Términos de Compra</a>
            <a href={checkoutPolicy?.privacy ?? "/docs/privacidad.pdf"} target="_blank" rel="noreferrer">Aviso de Privacidad</a>
          </p>
          {documentsReady ? (
            <label><input type="checkbox" checked={termsAccepted} onChange={event => onTermsAccepted(event.target.checked)} /> Acepto los Términos y Condiciones de Compra.</label>
          ) : <p role="status">La compra se habilitará cuando estén disponibles los documentos vigentes.</p>}
        </div>
        {pilotEnabled && (pilotBlocked ? <p className={styles.notice} role="status">{pilotUnavailable}</p> :
          <div className={styles.field}>
            <label htmlFor="checkout-admission">Código privado de compra</label>
            <input id="checkout-admission" ref={pilotInput} type="password" autoComplete="off" spellCheck={false} maxLength={43} disabled={isCreatingPayment} />
          </div>
        )}
        {onReviewAttempt && <button type="button" onClick={onReviewAttempt} disabled={isCreatingPayment} className={styles.secondary}>Revisar el intento anterior</button>}
        <button type="submit" disabled={isCreatingPayment || !stripePromise || !documentsReady || !termsAccepted || pilotBlocked} className={styles.primary}>
          {isCreatingPayment ? <><Loader2 className="animate-spin" size={18} aria-hidden="true" /> Preparando el pago…</>
            : <>Continuar al pago <ArrowRight size={18} aria-hidden="true" /></>}
        </button>
      </form>
    </CheckoutLayout>
  );
}

function PaymentStep({
  clientSecret,
  orderId,
  onBack,
  email,
  name,
}: {
  clientSecret: string;
  orderId: string;
  onBack: () => void;
  email: string;
  name: string;
}) {
  return (
    <Elements
      stripe={stripePromise}
      options={{
        clientSecret,
        appearance: {
          theme: "night",
          variables: {
            colorPrimary: "#ff2bd6",
            colorBackground: "#100b1b",
            colorText: "#f0edf6",
            colorDanger: "#ff9faf",
            borderRadius: "12px",
            spacingUnit: "5px",
            fontFamily: "Segoe UI, system-ui, sans-serif",
          },
        },
      }}
    >
      <PaymentForm
        orderId={orderId}
        onBack={onBack}
        email={email}
        name={name}
      />
    </Elements>
  );
}

function PaymentForm({
  orderId,
  onBack,
  email,
  name,
}: {
  orderId: string;
  onBack: () => void;
  email: string;
  name: string;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const { tickets, validateStock } = useCartStore();
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const inFlight = useRef(false);

  async function pay() {
    if (!stripe || !elements || inFlight.current) return;
    const validation = validateStock();
    if (!validation.valid) {
      setError(validation.errors.join(" "));
      return;
    }
    if (pilotEnabled && (!pilot || Date.now() >= pilot.endsAt)) {
      setError(pilotUnavailable);
      return;
    }
    const token = sessionToken();
    inFlight.current = true;
    setProcessing(true);
    setError(null);
    try {
      const identity = await checkoutSessionIdentity(token);
      if (token !== sessionToken() || sessionStorage.getItem(checkoutSessionKey) !== identity) {
        setError("Tu sesión cambió. Vuelve al resumen antes de continuar.");
        return;
      }
      const result = await stripe.confirmPayment({
        elements,
        redirect: "always",
        confirmParams: {
          return_url: `${window.location.origin}/success?order_id=${encodeURIComponent(orderId)}`,
        },
      });
      if (result.error?.type === "card_error") {
        setError("Stripe no pudo aprobar el pago. Revisa el medio de pago y el aviso del formulario.");
      } else if (result.error?.type === "validation_error") {
        setError("Revisa los campos marcados antes de continuar.");
      } else {
        setError("No pudimos confirmar el resultado. Consulta el estado de tu orden antes de intentar otro pago.");
      }
    } catch {
      setError("Se interrumpió la conexión al procesar el pago. Consulta su estado antes de volver a pagar.");
    } finally {
      inFlight.current = false;
      setProcessing(false);
    }
  }


  return (
    <CheckoutLayout stage="payment" title="Completa el pago" intro="Revisa tu selección antes de confirmar. Los datos de pago se capturan en el formulario seguro de Stripe." tickets={tickets}>
      <form className={styles.form} onSubmit={event => { event.preventDefault(); void pay(); }}>
        <h2>Forma de pago</h2>
        <div className={styles.notice}><strong>{name}</strong><span className={styles.micro}>{email}</span></div>
        <PaymentElement />
        {error && <p role="alert" className={styles.alert}>{error}</p>}
        <div className={styles.actions}>
          <button type="button" onClick={onBack} disabled={processing} className={styles.secondary}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
          <button type="submit" disabled={processing || !stripe} className={styles.primary}>
            {processing ? <><Loader2 className="animate-spin" size={18} aria-hidden="true" /> Procesando…</>
              : <><Lock size={16} aria-hidden="true" /> Confirmar pago</>}
          </button>
        </div>
      </form>
    </CheckoutLayout>
  );
}

export default function CheckoutPage() {
  const { tickets, addTicket } = useCartStore();
  const [cartRestored, setCartRestored] = useState(false);
  const [documentsReady, setDocumentsReady] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [step, setStep] = useState<"info" | "payment">("info");
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [isCreatingPayment, setIsCreatingPayment] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canReviewAttempt, setCanReviewAttempt] = useState(false);
  const [customerEmail, setCustomerEmail] = useState<string>("");
  const [customerName, setCustomerName] = useState<string>("");
  const creatingPayment = useRef(false);
  const pilotInput = useRef<HTMLInputElement>(null);
  const pilotCode = useRef("");
  const [pilotClosed, setPilotClosed] = useState(false);
  const pilotBlocked = pilotEnabled && (!pilot || pilotClosed);
  const paymentSession = useRef<string | null>(null);

  useEffect(() => {
    if (!pilot) return;
    const { endsAt } = pilot;
    let timer: number;
    function clearCode() {
      pilotCode.current = "";
      if (pilotInput.current) pilotInput.current.value = "";
    }
    function checkExpiry() {
      window.clearTimeout(timer);
      const remaining = endsAt - Date.now();
      if (remaining <= 0) {
        clearCode();
        setPilotClosed(true);
        return;
      }
      timer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647));
    }
    timer = window.setTimeout(checkExpiry, 0);
    window.addEventListener("pagehide", clearCode);
    document.addEventListener("visibilitychange", checkExpiry);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", clearCode);
      document.removeEventListener("visibilitychange", checkExpiry);
      clearCode();
    };
  }, []);

  useEffect(() => {
    if (!checkoutPolicy) return;
    const controller = new AbortController();
    const paths = [checkoutPolicy.terms, checkoutPolicy.privacy];
    void Promise.all(paths.map(async (path) => {
      const response = await fetch(path, {
        method: "HEAD",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      });
      return response.ok && response.headers.get("content-type")?.split(";")[0] === "application/pdf";
    })).then(results => {
      if (!controller.signal.aborted) setDocumentsReady(results.every(Boolean));
    }).catch(() => {
      if (!controller.signal.aborted) setDocumentsReady(false);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let mounted = true;
    const frame = requestAnimationFrame(() => {
      try {
        if (!useCartStore.getState().tickets.length) {
          const savedCart = JSON.parse(sessionStorage.getItem("osmi_checkout_cart") || "[]");
          if (Array.isArray(savedCart)) {
            for (const ticket of savedCart) {
              if (typeof ticket?.ticketTypeId === "string" && ticket.ticketTypeId &&
                  Number.isFinite(ticket.price) && ticket.price >= 0 &&
                  Number.isInteger(ticket.quantity) && ticket.quantity > 0 &&
                  Number.isInteger(ticket.maxPerOrder) && ticket.maxPerOrder > 0 &&
                  Number.isInteger(ticket.availableQuantity) && ticket.availableQuantity > 0) addTicket(ticket);
            }
          }
        }
        const secret = sessionStorage.getItem("osmi_client_secret");
        const pendingId = sessionStorage.getItem("osmi_order_id");
        const token = sessionToken();
        if (!pilotEnabled && secret && pendingId && checkoutPolicy &&
            sessionStorage.getItem(checkoutPolicyKey) === checkoutPolicy.version) {
          void checkoutSessionIdentity(token).then(identity => {
            if (!mounted || token !== sessionToken() || identity !== sessionStorage.getItem(checkoutSessionKey)) return;
            paymentSession.current = token;
            setClientSecret(secret);
            setOrderId(pendingId);
            setStep("payment");
            setCustomerEmail(sessionStorage.getItem("osmi_checkout_email") || "");
            setCustomerName(sessionStorage.getItem("osmi_checkout_name") || "");
          }).catch(() => {});
        }
      } catch { /* A damaged cart must not create an order. */ }
      setCartRestored(true);
    });

    const unsubscribe = onSessionChange(() => {
      if (paymentSession.current === null || paymentSession.current === sessionToken()) return;
      paymentSession.current = null;
      setClientSecret(null);
      setOrderId(null);
      setCustomerEmail("");
      setCustomerName("");
      setStep("info");
      setError("Tu sesión cambió. Revisa el intento anterior antes de continuar.");
    });
    return () => {
      mounted = false;
      cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [addTicket]);

  useEffect(() => {
    if (!cartRestored) return;
    if (tickets.length) sessionStorage.setItem("osmi_checkout_cart", JSON.stringify(tickets));
    else if (!sessionStorage.getItem("osmi_order_id")) sessionStorage.removeItem("osmi_checkout_cart");
  }, [cartRestored, tickets]);

  const handleContinue = async (email: string, name: string) => {
    if (previewReadOnly || !stripePromise || creatingPayment.current || !checkoutPolicy || !documentsReady || !termsAccepted) return;
    if (pilotEnabled) {
      pilotCode.current = pilotInput.current?.value ?? "";
      if (pilotInput.current) pilotInput.current.value = "";
      if (!pilot || Date.now() >= pilot.endsAt) {
        pilotCode.current = "";
        setPilotClosed(true);
        return;
      }
      if (!isCheckoutAdmissionCode(pilotCode.current)) {
        pilotCode.current = "";
        setError("Ingresa un código privado de compra válido.");
        return;
      }
    }
    creatingPayment.current = true;
    setIsCreatingPayment(true);
    setError(null);
    setCanReviewAttempt(false);

    setCustomerEmail(email);
    setCustomerName(name);

    try {
      const token = sessionToken();
      const checkoutApi = pilot ? {
        post: <T,>(path: string, body: unknown, checkoutToken?: string) => {
          if (path !== "/v1/orders" && path !== "/v1/payments/intent") {
            throw new TypeError("La ruta no admite el código privado.");
          }
          return postCheckoutAdmission<T>(pilot, path, body, checkoutToken, pilotCode.current);
        },
      } : api;
      const { orderId: preparedOrderId, clientSecret: preparedSecret } = await prepareCheckout(
        checkoutApi, sessionStorage, {
          email, name,
          tickets: tickets.map((ticket) => ({ ticketTypeId: ticket.ticketTypeId, quantity: ticket.quantity })),
          token,
          acceptedPolicyVersion: checkoutPolicy.version,
          requireFreshIntent: pilotEnabled,
        },
          browserCheckoutCoordinator(),
      );
      if (token !== sessionToken()) {
        setError("Tu sesión cambió. Revisa el intento anterior antes de continuar.");
        return;
      }
      paymentSession.current = token;
      setOrderId(preparedOrderId);
      setClientSecret(preparedSecret);
      setStep("payment");
    } catch (err) {
      setCanReviewAttempt(err instanceof PendingOrderConflict);
      if (pilotEnabled && err instanceof ApiError && err.status === 403) {
        setError("El código privado no autorizó esta compra.");
      } else if (pilotEnabled && err instanceof ApiError && err.status === 503) {
        setError(pilotUnavailable);
      } else {
        setError(err instanceof PendingOrderConflict ? err.message : "No pudimos preparar el pago. Si ya se registró un cargo, no vuelvas a pagar; contacta a soporte.");
      }
    } finally {
      pilotCode.current = "";
      creatingPayment.current = false;
      setIsCreatingPayment(false);
    }
  };

  const handleReviewAttempt = async () => {
    if (previewReadOnly || creatingPayment.current) return;
    creatingPayment.current = true;
    setIsCreatingPayment(true);
    try {
      const token = sessionToken();
      const result = await reviewAbandonedCheckout(api, sessionStorage, browserCheckoutCoordinator(), token);
      setCanReviewAttempt(result !== "ready");
      setError(result === "ready"
        ? "El intento anterior ya no bloquea una compra nueva. Si no sabes si hubo un cobro, revisa Mis boletos o contacta a soporte antes de volver a pagar."
        : "El pago anterior podría seguir pendiente o no puede verificarse desde esta pestaña. No vuelvas a pagar; contacta a soporte para revisar la compra.");
    } catch {
      setError("No pudimos verificar el intento anterior. No vuelvas a pagar; contacta a soporte.");
    } finally {
      creatingPayment.current = false;
      setIsCreatingPayment(false);
    }
  };

  if (previewReadOnly) {
    return <div className="flex min-h-svh flex-col">
      <Navbar />
      <OsmiStatus title="Vista de prueba. Compras cerradas">
        <p>Esta versión sirve para revisar el evento y la selección. Aquí no se crean órdenes ni se procesan pagos.</p>
      </OsmiStatus>
      <Footer />
    </div>;
  }

  if (!cartRestored || !tickets.length) {
    return (
      <div className="flex min-h-svh flex-col">
        <Navbar />
        {!cartRestored ? <OsmiStatus title="Cargando tu compra"><p>Un momento mientras consultamos la selección de esta pestaña.</p></OsmiStatus>
          : <OsmiStatus title="No encontramos una selección" actions={<>
            <Link href="/events">Explorar eventos</Link><Link href="/ayuda">Ir a Ayuda</Link>
          </>}>
            <p>Elige tus boletos desde la ficha del evento. Si ya intentaste pagar, revisa primero el estado de tu orden.</p>
          </OsmiStatus>}
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex min-h-svh flex-col">
      <Navbar />
      {(step === "info" || !documentsReady || pilotBlocked) && (
        <CheckoutInfoStep
          onContinue={handleContinue}
          isCreatingPayment={isCreatingPayment}
          error={error}
          onReviewAttempt={canReviewAttempt ? handleReviewAttempt : null}
          documentsReady={documentsReady}
          termsAccepted={termsAccepted}
          onTermsAccepted={setTermsAccepted}
          pilotInput={pilotInput}
          pilotBlocked={pilotBlocked}
        />
      )}
      {step === "payment" && documentsReady && clientSecret && orderId && !pilotBlocked && (
        <PaymentStep
          clientSecret={clientSecret}
          orderId={orderId}
          onBack={() => setStep("info")}
          email={customerEmail}
          name={customerName}
         />
      )}
      <Footer />
    </div>
  );
}

function subscribeCheckoutStorage(notify: () => void) {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
}
