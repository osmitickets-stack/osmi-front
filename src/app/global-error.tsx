"use client";

import "./globals.css";
import { OsmiStatus } from "@/components/ui/OsmiStatus";

export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang="es" className="dark">
      <body>
        <div className="flex min-h-svh flex-col">
          <OsmiStatus title="OSMI no pudo cargar esta página" alert
            actions={<><button type="button" onClick={reset}>Intentar de nuevo</button><a href="/ayuda">Ir a Ayuda</a></>}>
            <p>Vuelve a intentarlo en unos momentos. Si acabas de iniciar un pago, consulta su estado antes de intentar otra compra.</p>
          </OsmiStatus>
        </div>
      </body>
    </html>
  );
}
