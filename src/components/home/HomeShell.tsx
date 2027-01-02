import type { ReactNode } from "react";
import { Navbar } from "@/components/navigation/Navbar";
import styles from "./home.module.css";

export function HomeShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.site}>
      <a href="#contenido" className={styles.skip}>Saltar al contenido</a>
      <Navbar home />
      {children}
    </div>
  );
}
