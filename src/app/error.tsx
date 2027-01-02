"use client";

import Link from "next/link";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { OsmiStatus } from "@/components/ui/OsmiStatus";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="flex min-h-svh flex-col">
      <Navbar />
      <OsmiStatus title="No pudimos cargar esta página" alert actions={
        <><button type="button" onClick={reset}>Intentar de nuevo</button><Link href="/ayuda">Ir a Ayuda</Link></>
      }>
        <p>Inténtalo de nuevo. Si acabas de iniciar un pago, consulta su estado antes de intentar otra compra.</p>
      </OsmiStatus>
      <Footer />
    </div>
  );
}
