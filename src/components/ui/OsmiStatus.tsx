import Link from "next/link";
import type { ReactNode } from "react";
import { CircleAlert, Star } from "lucide-react";
import styles from "./osmi-status.module.css";

export function OsmiStatus({ title, children, actions, alert = false }: {
  title: string; children: ReactNode; actions?: ReactNode; alert?: boolean;
}) {
  return (
    <main className={styles.main}>
      <section className={styles.card} aria-labelledby="osmi-status-title">
        <div className={styles.mark}>
          {alert ? <CircleAlert size={29} aria-hidden="true" /> : <Star size={27} fill="currentColor" aria-hidden="true" />}
        </div>
        <h1 id="osmi-status-title">{title}</h1>
        <div className={styles.message}>{children}</div>
        <div className={styles.actions}>
          {actions ?? <Link href="/events">Volver a los eventos</Link>}
        </div>
      </section>
    </main>
  );
}
