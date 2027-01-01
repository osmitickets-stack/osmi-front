import Link from "next/link";
import { Star } from "lucide-react";
import styles from "./footer.module.css";

export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.identity}>
          <Link href="/" aria-label="Volver al inicio de OSMI">
            <span><Star size={18} fill="currentColor" aria-hidden="true" /></span> OSMI
          </Link>
          <p>Experiencias para recordar.</p>
        </div>
        <div className={styles.legal}>
          <p>© {new Date().getFullYear()} OSMI. Todos los derechos reservados.</p>
          <p>Hecho para vivir experiencias.</p>
        </div>
      </div>
    </footer>
  );
}
