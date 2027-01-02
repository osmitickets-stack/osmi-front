"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, CircleAlert, KeyRound, LockKeyhole, Mail, UserRound } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { storeSession } from "@/lib/browser-session";
import { AccountCreatedLoginError, confirmCustomerRegistrationAndLogin, startCustomerRegistration } from "@/lib/customer-auth";
import { AccountField, AccountShell } from "../_components/AccountShell";
import styles from "../_components/account.module.css";

type Step = "welcome" | "details" | "verify" | "signIn";
type BusyAction = "start" | "confirm" | "resend";
const senderMessage = "Si el correo puede recibir mensajes, te enviamos un código que dura 15 minutos. Revisa también la carpeta de spam.";

function unavailable(error: unknown) {
  if (error instanceof ApiError && error.status === 503) return "El registro está temporalmente fuera de servicio. Inténtalo en unos minutos.";
  if (error instanceof ApiError && error.status === 429) return "Espera un momento antes de volver a solicitar un código.";
  return "";
}

export default function RegisterPage() {
  const [step, setStep] = useState<Step>("welcome");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState<BusyAction | null>(null);
  const inFlight = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const logInLink = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (step === "details") nameInput.current?.focus();
    if (step === "verify") codeInput.current?.focus();
    if (step === "signIn") logInLink.current?.focus();
  }, [step]);

  const input = { name: name.trim(), email: email.trim(), password };
  const nameError = input.name.length < 2 ? "Escribe tu nombre completo." : "";
  const emailError = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) ? "" : "Escribe un correo electrónico válido.";
  const passwordError = password.length < 6 ? "Usa al menos 6 caracteres." : "";
  const confirmationError = confirmation && confirmation === password ? "" : "Las contraseñas deben coincidir.";

  async function perform(action: BusyAction, operation: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(action);
    setError("");
    setNotice("");
    try {
      await operation();
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function submitDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowErrors(true);
    if (nameError || emailError || passwordError || confirmationError) {
      const field = nameError ? "name" : emailError ? "email" : passwordError ? "password" : "confirmation";
      event.currentTarget.querySelector<HTMLInputElement>("[name=" + field + "]")?.focus();
      return;
    }
    await perform("start", async () => {
      try {
        await startCustomerRegistration(api, input);
        setStep("verify");
      } catch (failure) {
        setError(unavailable(failure) || "No pudimos solicitar el código. Revisa los datos o inténtalo más tarde.");
      }
    });
  }

  function finishWithLogin(message: string) {
    setPassword("");
    setConfirmation("");
    setCode("");
    setNotice(message);
    setStep("signIn");
  }

  async function confirmEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^[A-Za-z0-9_-]{43}$/.test(code.trim())) {
      setError("Copia el código completo tal como aparece en el correo.");
      codeInput.current?.focus();
      return;
    }
    await perform("confirm", async () => {
      try {
        const token = await confirmCustomerRegistrationAndLogin(api, input, code.trim());
        if (token === null) {
          finishWithLogin("Ya tienes una cuenta con este correo. Inicia sesión para continuar.");
          return;
        }
        setPassword("");
        setConfirmation("");
        setCode("");
        storeSession(token);
        window.location.replace("/dashboard");
      } catch (failure) {
        if (failure instanceof AccountCreatedLoginError) {
          finishWithLogin("Para entrar a tu cuenta, inicia sesión con tu correo y contraseña.");
          return;
        }
        setError(unavailable(failure) || "No pudimos confirmar el código. Revisa que sea el más reciente o solicita otro.");
      }
    });
  }

  async function resendCode() {
    await perform("resend", async () => {
      try {
        await startCustomerRegistration(api, input);
        setCode("");
        setNotice("Solicitamos otro código. Consulta el mensaje más reciente.");
        codeInput.current?.focus();
      } catch (failure) {
        setError(unavailable(failure) || "No pudimos solicitar otro código ahora. Inténtalo más tarde.");
      }
    });
  }

  const title = step === "verify" ? "Confirma tu correo" : step === "signIn" ? "Continúa a tu cuenta" : "Crea tu cuenta";
  const lead = step === "welcome"
    ? "Toma tu boleto de bienvenida y completa tu registro en OSMI."
    : step === "details"
      ? "Unos datos y estarás más cerca de tus próximos eventos."
      : step === "verify"
        ? senderMessage
        : "Ya puedes continuar desde el inicio de sesión.";

  return (
    <AccountShell registration claimed={step !== "welcome"} onTake={step === "welcome" ? () => setStep("details") : undefined}>
      <h1 id="account-title" className={styles.heading}>{title}</h1>
      <p className={styles.lead}>{lead}</p>

      {error && <p className={styles.problem + " mt-4"} role="alert"><CircleAlert size={17} aria-hidden="true" />{error}</p>}
      {notice && <p className={styles.notice + " mt-4"} role="status"><Mail size={17} aria-hidden="true" />{notice}</p>}

      {step === "details" && <form onSubmit={submitDetails} className={styles.form} noValidate aria-busy={busy !== null}>
        <AccountField ref={nameInput} id="registration-name" name="name" label="Nombre completo" icon={UserRound}
          autoComplete="name" placeholder="Tu nombre completo" value={name} onChange={event => setName(event.target.value)}
          error={showErrors ? nameError : undefined} maxLength={255} required />
        <AccountField id="registration-email" name="email" type="email" label="Correo electrónico" icon={Mail}
          autoComplete="email" placeholder="tu@correo.com" value={email} onChange={event => setEmail(event.target.value)}
          error={showErrors ? emailError : undefined} required />
        <AccountField id="registration-password" name="password" type="password" label="Contraseña" icon={LockKeyhole}
          autoComplete="new-password" placeholder="Crea una contraseña" value={password} onChange={event => setPassword(event.target.value)}
          help="Usa al menos 6 caracteres." error={showErrors ? passwordError : undefined} required />
        <AccountField id="registration-confirmation" name="confirmation" type="password" label="Confirmar contraseña" icon={LockKeyhole}
          autoComplete="new-password" placeholder="Repite tu contraseña" value={confirmation} onChange={event => setConfirmation(event.target.value)}
          error={showErrors ? confirmationError : undefined} required />
        <button className={styles.primary} type="submit" disabled={busy !== null}>
          {busy === "start" ? "Preparando tu bienvenida…" : "Enviar código de verificación"}
          {!busy && <ArrowRight size={18} aria-hidden="true" />}
        </button>
      </form>}

      {step === "verify" && <form onSubmit={confirmEmail} className={styles.form} aria-busy={busy !== null}>
        <AccountField ref={codeInput} id="registration-code" name="code" label="Código de verificación" icon={KeyRound}
          autoComplete="one-time-code" autoCapitalize="off" spellCheck={false} placeholder="Pega el código del correo"
          value={code} onChange={event => setCode(event.target.value)} required />
        <button type="submit" disabled={busy !== null} className={styles.primary}>
          {busy === "confirm" ? "Abriendo las puertas de OSMI…" : "Verificar correo"}
          {!busy && <ArrowRight size={18} aria-hidden="true" />}
        </button>
        <div className={styles.choices}>
          <button type="button" disabled={busy !== null} onClick={resendCode} className={styles.textButton}>
            {busy === "resend" ? "Solicitando código…" : "Solicitar otro código"}
          </button>
          <button type="button" disabled={busy !== null} className={styles.textButton} onClick={() => {
            setCode(""); setNotice(""); setError(""); setStep("details");
          }}>Cambiar correo</button>
        </div>
      </form>}

      {step === "signIn" && <div className={styles.form}>
        <Link ref={logInLink} href="/login" className={styles.primary}>Ir a iniciar sesión <ArrowRight size={18} aria-hidden="true" /></Link>
      </div>}

      <p className={styles.bottom}>
        ¿Ya tienes cuenta? <Link href="/login" className={styles.textLink}>Inicia sesión</Link>
      </p>
    </AccountShell>
  );
}
