//src/app/checkout/page.tsx

"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { useRouter } from "next/navigation";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { useCartStore } from "@/store/cart";
import { ApiError, api, checkoutPilotConfig, isCheckoutAdmissionCode, postCheckoutAdmission } from "@/lib/api";
import { checkoutPolicyPaths } from "@/lib/checkout-policy";
import { checkoutPolicyKey, PendingOrderConflict, browserCheckoutCoordinator, prepareCheckout, reviewAbandonedCheckout } from "@/lib/checkout-flow";
import {
  AlertCircle,
  Lock,
  Loader2,
  Mail,
  ArrowRight,
  Shield,
  CheckCircle,
  Sparkles,
  ShoppingBag,
  Ticket,
  Calendar,
  MapPin,
  CreditCard,
  Building2,
  User,
  Clock,
  ArrowLeft,
  Wallet,
  Zap
} from "lucide-react";

const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_KEY!);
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
  const [focusedField, setFocusedField] = useState<"name" | "email" | null>(null);

  useEffect(() => {
    // Contact details belong to this checkout tab, not persistent shared storage.
    localStorage.removeItem("osmi_checkout_email");
    localStorage.removeItem("osmi_checkout_name");

  }, []);

  const total = tickets.reduce((sum, t) => sum + t.price * t.quantity, 0);
  const itemCount = tickets.reduce((sum, t) => sum + t.quantity, 0);

  const grouped = useMemo(() => {
    return tickets.reduce((acc, ticket) => {
      if (!acc[ticket.eventName]) acc[ticket.eventName] = [];
      acc[ticket.eventName].push(ticket);
      return acc;
    }, {} as Record<string, typeof tickets>);
  }, [tickets]);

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
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
      {/* Header */}
      <div className="flex items-center gap-4 mb-8">
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-primary/20 text-primary font-bold border border-primary/30">
            1
          </div>
          <span className="text-sm font-semibold text-foreground">Información</span>
        </div>
        <div className="h-px flex-1 bg-white/10" />
        <div className="flex items-center gap-2 opacity-40">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-white/5 text-muted-dark font-bold border border-white/10">
            2
          </div>
          <span className="text-sm font-semibold text-muted-dark">Pago</span>
        </div>
        <div className="h-px flex-1 bg-white/10" />
        <div className="flex items-center gap-2 opacity-40">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-white/5 text-muted-dark font-bold border border-white/10">
            3
          </div>
          <span className="text-sm font-semibold text-muted-dark">Confirmación</span>
        </div>
      </div>

      <div className="grid lg:grid-cols-5 gap-8">
        {/* Formulario */}
        <div className="lg:col-span-3 space-y-6">
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-black text-foreground">Checkout</h1>
            <span className="text-xs px-3 py-1 rounded-full bg-primary/10 text-primary border border-primary/20">
              {itemCount} {itemCount === 1 ? "boleto" : "boletos"}
            </span>
          </div>
          <p className="text-muted text-sm">Completa tus datos para recibir tus boletos</p>

          {/* Formulario */}
          <div className="glass-card p-6 sm:p-8 space-y-5 border border-white/5">
            <h3 className="font-bold text-foreground flex items-center gap-2">
              <User size={18} className="text-primary" />
              Datos personales
            </h3>

            {/* Nombre */}
            <div>
              <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-2 ml-1">
                Nombre completo
              </label>
              <div className={`relative transition-all duration-300 ${
                focusedField === "name" ? "scale-[1.01]" : "scale-100"
              }`}>
                <div className={`absolute inset-0 rounded-2xl transition-all duration-300 ${
                  focusedField === "name" ? "bg-primary/5 blur-sm" : ""
                }`} />
                <User size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-dark pointer-events-none z-10" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => { setName(e.target.value); setNameError(""); }}
                  onFocus={() => setFocusedField("name")}
                  onBlur={() => setFocusedField(null)}
                  placeholder="Tu nombre completo"
                  className={`relative w-full h-12 rounded-2xl border bg-white/[0.03] pl-11 pr-4 text-sm text-foreground placeholder:text-muted-dark outline-none transition-all duration-300 z-10 ${
                    nameError
                      ? "border-danger/50 focus:border-danger focus:ring-2 focus:ring-danger/10"
                      : "border-white/[0.08] focus:border-primary/30 focus:bg-white/[0.05] focus:ring-2 focus:ring-primary/10"
                  }`}
                  required
                />
              </div>
              {nameError && (
                <p className="text-danger text-xs flex items-center gap-1 mt-1 ml-1">
                  <AlertCircle size={12} /> {nameError}
                </p>
              )}
            </div>

            {/* Email */}
            <div>
              <label className="block text-xs font-semibold text-muted uppercase tracking-wider mb-2 ml-1">
                Correo electrónico
              </label>
              <div className={`relative transition-all duration-300 ${
                focusedField === "email" ? "scale-[1.01]" : "scale-100"
              }`}>
                <div className={`absolute inset-0 rounded-2xl transition-all duration-300 ${
                  focusedField === "email" ? "bg-primary/5 blur-sm" : ""
                }`} />
                <Mail size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-dark pointer-events-none z-10" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setEmailError(""); }}
                  onFocus={() => setFocusedField("email")}
                  onBlur={() => setFocusedField(null)}
                  placeholder="tu@correo.com"
                  className={`relative w-full h-12 rounded-2xl border bg-white/[0.03] pl-11 pr-4 text-sm text-foreground placeholder:text-muted-dark outline-none transition-all duration-300 z-10 ${
                    emailError
                      ? "border-danger/50 focus:border-danger focus:ring-2 focus:ring-danger/10"
                      : "border-white/[0.08] focus:border-primary/30 focus:bg-white/[0.05] focus:ring-2 focus:ring-primary/10"
                  }`}
                  required
                />
              </div>
              {emailError && (
                <p className="text-danger text-xs flex items-center gap-1 mt-1 ml-1">
                  <AlertCircle size={12} /> {emailError}
                </p>
              )}
              <p className="text-xs text-muted-dark mt-2 flex items-center gap-1">
                <Mail size={12} /> Enviaremos tu boleto con código QR a este correo
              </p>
            </div>
          </div>

          {error && (
            <div className="bg-danger/10 border border-danger/30 rounded-2xl p-4 text-sm flex items-start gap-3">
              <AlertCircle size={18} className="text-danger flex-shrink-0 mt-0.5" />
              <span className="text-danger">{error}</span>
            </div>
          )}

          <div className="rounded-2xl border border-white/20 p-4 text-sm">
            <p className="flex flex-wrap gap-x-4 gap-y-2">
              <a href={checkoutPolicy?.terms ?? "/docs/terminos.pdf"} target="_blank" rel="noreferrer" className="underline">Términos y Condiciones de Compra</a>
              <a href={checkoutPolicy?.privacy ?? "/docs/privacidad.pdf"} target="_blank" rel="noreferrer" className="underline">Aviso de Privacidad</a>
            </p>
            {documentsReady ? (
              <label className="mt-4 flex items-start gap-3">
                <input type="checkbox" checked={termsAccepted} onChange={event => onTermsAccepted(event.target.checked)} />
                Acepto los Términos y Condiciones de Compra.
              </label>
            ) : (
              <p className="mt-3 text-muted">La compra se habilitará cuando estén disponibles los documentos vigentes.</p>
            )}
          </div>

          {pilotEnabled && (pilotBlocked ? (
            <p className="text-muted text-sm" role="status">{pilotUnavailable}</p>
          ) : (
            <div>
              <label htmlFor="checkout-admission" className="block text-sm font-semibold mb-2">
                Código privado de compra
              </label>
              <input id="checkout-admission" ref={pilotInput} type="password" autoComplete="off"
                spellCheck={false} maxLength={43} disabled={isCreatingPayment}
                className="w-full h-12 rounded-2xl border border-white/10 bg-white/[0.03] px-4 text-sm" />
            </div>
          ))}

          {onReviewAttempt && (
            <button type="button" onClick={onReviewAttempt} disabled={isCreatingPayment}
              className="w-full rounded-2xl border border-white/20 px-6 py-3 text-sm font-semibold text-foreground hover:border-primary/50 disabled:opacity-50">
              Revisar si puedo iniciar una compra nueva
            </button>
          )}

          <button
            disabled={isCreatingPayment || !documentsReady || !termsAccepted || pilotBlocked}
            onClick={handleContinue}
            className="group w-full rounded-2xl bg-gradient-to-r from-primary to-secondary px-6 py-4 text-white font-bold flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-300 hover:shadow-2xl hover:shadow-primary/30"
          >
            {isCreatingPayment ? (
              <><Loader2 className="animate-spin" size={18} /> Preparando pago...</>
            ) : (
              <>
                Continuar al pago
                <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
              </>
            )}
          </button>
        </div>

        {/* Resumen */}
        <div className="lg:col-span-2">
          <div className="lg:sticky lg:top-24">
            <div className="glass-card p-6 border border-white/5">
              <h3 className="font-bold text-foreground flex items-center gap-2 mb-4">
                <ShoppingBag size={18} className="text-primary" />
                Resumen
              </h3>

              <div className="space-y-4 max-h-[300px] overflow-y-auto pr-2 custom-scroll">
                {Object.entries(grouped).map(([event, items]) => (
                  <div key={event} className="bg-white/5 rounded-xl p-3">
                    <p className="text-xs font-semibold text-primary mb-2 truncate">{event}</p>
                    {items.map((ticket) => (
                      <div key={ticket.ticketTypeId} className="flex justify-between text-sm py-1">
                        <span className="text-muted">{ticket.ticketTypeName} x{ticket.quantity}</span>
                        <span className="text-foreground font-medium">
                          ${(ticket.price * ticket.quantity).toLocaleString("es-MX")}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              <div className="border-t border-white/10 mt-4 pt-4 space-y-2">
                <div className="flex justify-between text-sm text-muted">
                  <span>Subtotal</span>
                  <span>${total.toLocaleString("es-MX")}</span>
                </div>
                <div className="flex justify-between text-sm text-muted">
                  <span>Cargos por servicio</span>
                  <span className="text-success">Gratis</span>
                </div>
                <div className="flex justify-between text-lg font-bold pt-2 border-t border-white/10">
                  <span>Total</span>
                  <span className="text-primary">${total.toLocaleString("es-MX")}</span>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2 text-xs text-muted-dark">
                <Shield size={14} className="text-success" />
                <span>Pago seguro con Stripe</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

// ============================================================
// PASO 2: PAYMENT
// ============================================================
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
            colorBackground: "#05010f",
            colorText: "#f0edf6",
            borderRadius: "16px",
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
}) {  const router = useRouter();
  const stripe = useStripe();
  const elements = useElements();
  const { tickets, validateStock, clearCart } = useCartStore();
  const [error, setError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const total = tickets.reduce((sum, t) => sum + t.price * t.quantity, 0);
  const itemCount = tickets.reduce((sum, t) => sum + t.quantity, 0);

  async function pay() {
    if (!stripe || !elements) return;
    const validation = validateStock();
    if (!validation.valid) {
      setError(validation.errors.join("\n"));
      return;
    }
    setProcessing(true);
    setError(null);

    const result = await stripe.confirmPayment({
      elements,
      redirect: "always",
      confirmParams: {
        return_url:`${window.location.origin}/success?order_id=${encodeURIComponent(orderId)}`,
      },
    });

    if (result.error) {
      setError(result.error.message || "Pago fallido");
      setProcessing(false);
    }
  }

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
      {/* Header */}
      <div className="flex items-center gap-4 mb-8">
        <div className="flex items-center gap-2 opacity-40">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-white/5 text-muted-dark font-bold border border-white/10">
            1
          </div>
          <span className="text-sm font-semibold text-muted-dark">Información</span>
        </div>
        <div className="h-px flex-1 bg-white/10" />
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-primary/20 text-primary font-bold border border-primary/30">
            2
          </div>
          <span className="text-sm font-semibold text-foreground">Pago</span>
        </div>
        <div className="h-px flex-1 bg-white/10" />
        <div className="flex items-center gap-2 opacity-40">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-white/5 text-muted-dark font-bold border border-white/10">
            3
          </div>
          <span className="text-sm font-semibold text-muted-dark">Confirmación</span>
        </div>
      </div>

      <div className="grid lg:grid-cols-5 gap-8">
        {/* Payment Form */}
        <div className="lg:col-span-3 space-y-6">
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-black text-foreground">Pago seguro</h1>
            <span className="text-xs px-3 py-1 rounded-full bg-success/10 text-success border border-success/20">
              <Lock size={12} className="inline mr-1" />
              Cifrado
            </span>
          </div>
          <p className="text-muted text-sm">Tus datos están protegidos por Stripe</p>

          <div className="glass-card p-6 sm:p-8 border border-white/5">
            <div className="flex items-center gap-3 mb-4 pb-4 border-b border-white/5">
              <div className="w-10 h-10 rounded-full bg-secondary/20 flex items-center justify-center text-secondary font-bold border border-secondary/30">
                <CreditCard size={18} />
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">{name}</p>
                <p className="text-xs text-muted-dark">{email}</p>
              </div>
            </div>
            <PaymentElement />
            <div className="flex items-center gap-2 mt-4 text-xs text-muted-dark">
              <Lock size={12} /> Pago seguro cifrado con SSL
            </div>
          </div>

          {error && (
            <div className="bg-danger/10 border border-danger/30 rounded-2xl p-4 text-sm flex items-start gap-3">
              <AlertCircle size={18} className="text-danger flex-shrink-0 mt-0.5" />
              <span className="text-danger">{error}</span>
            </div>
          )}

          <div className="flex gap-3">
            <button
              onClick={onBack}
              className="flex-1 rounded-2xl bg-white/5 border border-white/10 px-6 py-4 text-sm font-semibold text-foreground hover:bg-white/10 transition-all flex items-center justify-center gap-2"
            >
              <ArrowLeft size={18} />
              Volver
            </button>
            <button
              disabled={processing || !stripe}
              onClick={pay}
              className="flex-1 rounded-2xl bg-gradient-to-r from-primary to-secondary px-6 py-4 text-sm font-bold text-white hover:shadow-2xl hover:shadow-primary/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {processing ? (
                <><Loader2 className="animate-spin" size={18} /> Procesando...</>
              ) : (
                <>
                  <Lock size={16} />
                  Pagar ${total.toLocaleString("es-MX")}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Resumen */}
        <div className="lg:col-span-2">
          <div className="lg:sticky lg:top-24">
            <div className="glass-card p-6 border border-white/5">
              <h3 className="font-bold text-foreground flex items-center gap-2 mb-4">
                <Wallet size={18} className="text-secondary" />
                Resumen de compra
              </h3>

              <div className="flex items-center gap-3 bg-white/5 rounded-xl p-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                  <Ticket size={18} className="text-primary" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">{itemCount} boletos</p>
                  <p className="text-xs text-muted-dark">Seleccionados</p>
                </div>
              </div>

              <div className="space-y-3 max-h-[200px] overflow-y-auto pr-2 custom-scroll">
                {tickets.map((ticket, index) => (
                  <div key={index} className="flex justify-between text-sm py-1 border-b border-white/5 last:border-0">
                    <span className="text-muted">{ticket.ticketTypeName} x{ticket.quantity}</span>
                    <span className="text-foreground font-medium">
                      ${(ticket.price * ticket.quantity).toLocaleString("es-MX")}
                    </span>
                  </div>
                ))}
              </div>

              <div className="border-t border-white/10 mt-4 pt-4 space-y-2">
                <div className="flex justify-between text-sm text-muted">
                  <span>Subtotal</span>
                  <span>${total.toLocaleString("es-MX")}</span>
                </div>
                <div className="flex justify-between text-sm text-muted">
                  <span>Cargos por servicio</span>
                  <span className="text-success">Gratis</span>
                </div>
                <div className="flex justify-between text-lg font-bold pt-2 border-t border-white/10">
                  <span>Total</span>
                  <span className="text-primary">${total.toLocaleString("es-MX")}</span>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-muted-dark">
                <span className="flex items-center gap-1">
                  <Shield size={12} className="text-success" /> Stripe
                </span>
                <span className="w-px h-3 bg-white/10" />
                <span className="flex items-center gap-1">
                  <Lock size={12} /> Cifrado SSL
                </span>
                <span className="w-px h-3 bg-white/10" />
                <span className="flex items-center gap-1">
                  <CheckCircle size={12} className="text-success" /> Confirmación inmediata
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

// ============================================================
// PAGE PRINCIPAL
// ============================================================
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
  const router = useRouter();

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

  // Recuperar estado al refrescar
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (!useCartStore.getState().tickets.length) {
        try {
          const savedCart = JSON.parse(sessionStorage.getItem("osmi_checkout_cart") || "[]");
          if (Array.isArray(savedCart)) {
            for (const ticket of savedCart) {
              if (typeof ticket.ticketTypeId === "string" && ticket.ticketTypeId &&
                  Number.isInteger(ticket.quantity) && ticket.quantity > 0 &&
                  Number.isInteger(ticket.maxPerOrder) && ticket.maxPerOrder > 0 &&
                  Number.isInteger(ticket.availableQuantity) && ticket.availableQuantity > 0) {
                addTicket(ticket);
              }
            }
          }
        } catch { /* damaged browser cache must not create an order */ }
      }
      const savedSecret = sessionStorage.getItem("osmi_client_secret");
      const savedOrderId = sessionStorage.getItem("osmi_order_id");
      if (!pilotEnabled && savedSecret && savedOrderId && checkoutPolicy &&
          sessionStorage.getItem(checkoutPolicyKey) === checkoutPolicy.version) {
        setClientSecret(savedSecret);
        setOrderId(savedOrderId);
        setStep("payment");
        setCustomerEmail(sessionStorage.getItem("osmi_checkout_email") || "");
        setCustomerName(sessionStorage.getItem("osmi_checkout_name") || "");
      }
      setCartRestored(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [addTicket]);

  useEffect(() => {
    if (!cartRestored) return;
    if (tickets.length) sessionStorage.setItem("osmi_checkout_cart", JSON.stringify(tickets));
    else if (!sessionStorage.getItem("osmi_order_id")) sessionStorage.removeItem("osmi_checkout_cart");
  }, [cartRestored, tickets]);

  useEffect(() => {
    if (cartRestored && !tickets.length && !sessionStorage.getItem("osmi_order_id")) {
      router.push("/events");
    }
  }, [cartRestored, tickets, router]);

  const handleContinue = async (email: string, name: string) => {
    if (creatingPayment.current || !checkoutPolicy || !documentsReady || !termsAccepted) return;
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
      const token = document.cookie.split("; ").find((part) => part.startsWith("token="))?.slice(6);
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
    if (creatingPayment.current) return;
    creatingPayment.current = true;
    setIsCreatingPayment(true);
    try {
      const token = document.cookie.split("; ").find((part) => part.startsWith("token="))?.slice(6);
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

  if (!cartRestored) return null;

  if (!tickets.length) {
    return (
      <div className="min-h-screen flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-2xl mx-auto px-4 py-20 text-center">
          <div className="glass-card p-12">
            <div className="w-20 h-20 rounded-full bg-white/5 flex items-center justify-center mx-auto mb-4">
              <ShoppingBag size={36} className="text-muted-dark" />
            </div>
            <h1 className="text-3xl font-bold mb-4">No pudimos restaurar el carrito</h1>
            <p className="text-muted mb-6">Si ya preparaste un pago, no inicies otro. Contacta a soporte para verificar tu orden.</p>
            <button
              onClick={() => router.push("/events")}
              className="rounded-2xl bg-gradient-to-r from-primary to-secondary px-8 py-4 text-white font-bold hover:shadow-2xl hover:shadow-primary/30 transition-all"
            >
              Explorar eventos
            </button>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-black">
      <Navbar />
      {(step === "info" || !documentsReady) && (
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
      {step === "payment" && documentsReady && clientSecret && orderId && (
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
