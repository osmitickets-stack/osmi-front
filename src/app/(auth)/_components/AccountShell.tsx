import Link from "next/link";
import { ArrowLeft, ArrowRight, Eye, EyeOff, type LucideIcon } from "lucide-react";
import { useState, type ComponentPropsWithRef, type ReactNode } from "react";
import styles from "./account.module.css";

function TicketFace({ registration, claimed }: { registration: boolean; claimed: boolean }) {
  return (
    <span className={styles.ticketStack} data-claimed={claimed} aria-hidden="true">
      <span className={styles.ticketFace}>
        <span className={styles.ticketPrint}>
          <span className={styles.ticketBrand}>OSMI<span>.</span></span>
          <span className={styles.ticketTitle}>{registration ? <>Nos vemos<br />dentro.</> : <>Qué gusto<br />verte.</>}</span>
          <span className={styles.ticketCaption}>{registration ? "Tu pase a OSMI Tickets" : "Tus eventos y boletos"}</span>
        </span>
        <span className={styles.ticketStub}>
          <span className={styles.ticketStar} />
          <span className={styles.ticketPattern} />
        </span>
      </span>
    </span>
  );
}

export function AccountShell({
  registration = false, claimed = false, onTake, children,
}: {
  registration?: boolean;
  claimed?: boolean;
  onTake?: () => void;
  children: ReactNode;
}) {
  return (
    <div className={styles.scene} data-claimed={claimed}>
      <header className={styles.header}>
        <Link href="/" aria-label="OSMI Tickets, inicio" className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true" />
          <span>OSMI<span className={styles.brandDot}>.</span></span>
        </Link>
        <Link href="/" className={styles.back}><ArrowLeft size={16} aria-hidden="true" /> Volver al inicio</Link>
      </header>
      <main className={styles.main}>
        <div className={styles.ticketArea}>
          {onTake ? (
            <button type="button" onClick={onTake} className={styles.takeTicket} aria-controls="registration-panel">
              <TicketFace registration claimed={false} />
              <span className={styles.takeLabel}>Tomar mi boleto <ArrowRight size={17} aria-hidden="true" /></span>
            </button>
          ) : (
            <TicketFace registration={registration} claimed={claimed} />
          )}
        </div>
        <section id={registration ? "registration-panel" : undefined} className={styles.panel} aria-labelledby="account-title">
          {children}
        </section>
      </main>
      <footer className={styles.footer}>
        <span>OSMI Tickets</span>
        <nav aria-label="Ayuda y documentos">
          <Link href="/ayuda">Ayuda</Link>
          <a href="/docs/privacidad.pdf">Privacidad</a>
          <a href="/docs/terminos.pdf">Términos</a>
        </nav>
      </footer>
    </div>
  );
}

type AccountFieldProps = Omit<ComponentPropsWithRef<"input">, "className"> & {
  id: string;
  label: string;
  icon: LucideIcon;
  help?: string;
  error?: string;
};

export function AccountField({
  id, label, icon: Icon, type = "text", help, error, ...input
}: AccountFieldProps) {
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.inputShell} data-invalid={Boolean(error)}>
        <Icon className={styles.fieldIcon} size={18} aria-hidden="true" />
        <input
          {...input}
          id={id}
          type={isPassword && visible ? "text" : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || help ? id + "-hint" : undefined}
        />
        {isPassword && <button
          type="button"
          className={styles.passwordToggle}
          aria-label={visible ? "Ocultar " + label.toLowerCase() : "Mostrar " + label.toLowerCase()}
          onClick={() => setVisible(value => !value)}
        >
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>}
      </div>
      {(error || help) && <p id={id + "-hint"} className={error ? styles.fieldError : styles.hint}>{error || help}</p>}
    </div>
  );
}
