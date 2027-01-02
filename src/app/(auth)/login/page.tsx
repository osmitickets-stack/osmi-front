"use client";

import { Suspense, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, CircleAlert, LockKeyhole, Mail } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { storeSession } from "@/lib/browser-session";
import { AccountField, AccountShell } from "../_components/AccountShell";
import styles from "../_components/account.module.css";

function SessionNotice() {
  const params = useSearchParams();
  const message = params.get("expired") === "1"
    ? "Tu sesión venció. Inicia sesión de nuevo para consultar tus boletos."
    : params.get("logout") === "local"
      ? "La sesión se cerró en este navegador. No pudimos confirmar su revocación en el servidor."
      : "";
  return message ? <p role="status" className={styles.notice}>{message}</p> : null;
}

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const busy = useRef(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError("");
    try {
      const result = await api.post<{ token: string }>("/v1/auth/login", { email: email.trim(), password });
      if (typeof result?.token !== "string" || !result.token) throw new Error("Login response without token");
      storeSession(result.token, rememberMe);
      window.location.replace("/dashboard");
    } catch (failure) {
      if (failure instanceof ApiError) {
        if (failure.status === 503) {
          setError("El inicio de sesión está temporalmente fuera de servicio. Inténtalo en unos minutos.");
        } else if (failure.status === 429) {
          setError("Hubo varios intentos seguidos. Espera un momento y vuelve a intentarlo.");
        } else if ([400, 401, 403].includes(failure.status)) {
          setError("Revisa tu correo y contraseña, y vuelve a intentarlo.");
        } else {
          setError("No pudimos iniciar sesión. Inténtalo más tarde.");
        }
      } else {
        setError("No pudimos iniciar sesión. Comprueba tu conexión y vuelve a intentarlo.");
      }
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  return (
    <AccountShell>
      <h1 id="account-title" className={styles.heading}>Qué gusto verte de nuevo</h1>
      <p className={styles.lead}>Tus boletos y tus próximos eventos te esperan.</p>
      <form onSubmit={handleSubmit} className={styles.form} aria-busy={loading}>
        <Suspense><SessionNotice /></Suspense>
        {error && <p role="alert" className={styles.problem}><CircleAlert size={17} aria-hidden="true" />{error}</p>}
        <AccountField id="login-email" name="email" type="email" label="Correo electrónico" icon={Mail}
          autoComplete="email" placeholder="tu@correo.com" value={email} onChange={event => setEmail(event.target.value)} required />
        <AccountField id="login-password" name="password" type="password" label="Contraseña" icon={LockKeyhole}
          autoComplete="current-password" placeholder="Tu contraseña" value={password} onChange={event => setPassword(event.target.value)} required />
        <div className={styles.auxiliary}>
          <label className={styles.checkbox}>
            <input type="checkbox" checked={rememberMe} onChange={event => setRememberMe(event.target.checked)} />
            Recordarme
          </label>
          <Link href="/ayuda" className={styles.textLink}>Ayuda para entrar</Link>
        </div>
        <button type="submit" disabled={loading} className={styles.primary}>
          {loading ? "Abriendo tu cuenta…" : "Iniciar sesión"}
          {!loading && <ArrowRight size={18} aria-hidden="true" />}
        </button>
      </form>
      <p className={styles.bottom}>
        ¿Aún no tienes cuenta? <Link href="/register" className={styles.textLink}>Crea una cuenta</Link>
      </p>
    </AccountShell>
  );
}
