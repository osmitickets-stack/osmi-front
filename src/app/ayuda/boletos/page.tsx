import type { Metadata } from "next";
import Link from "next/link";
import { BuyerSupportForm } from "@/components/support/BuyerSupportForm";

export const metadata: Metadata = {
  title: "Ayuda con mis boletos",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function BuyerSupportPage() {
  return (
    <main className="mx-auto min-h-[60vh] max-w-2xl px-5 py-12 sm:py-16">
      <Link href="/ayuda" className="text-sm font-semibold text-primary underline">Volver a Ayuda</Link>
      <h1 className="mb-4 mt-5 text-3xl font-bold text-foreground sm:text-4xl">Ayuda con mis boletos</h1>
      {process.env.NEXT_PUBLIC_OSMI_BUYER_SUPPORT_ENABLED === "true" &&
       process.env.NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED === "true" ? (
        <>
          <p className="mb-4 text-muted">Abre una solicitud si el correo de tu compra es incorrecto, perdiste acceso al buzón o tus boletos no llegaron.</p>
          <p className="mb-7 text-sm text-muted">Atención ordinaria de lunes a sábado, de 10:00 a 18:00, hora de Ciudad de México. Puedes dejar tu solicitud fuera de horario.</p>
          <BuyerSupportForm />
        </>
      ) : (
        <p className="text-muted">El formulario web todavía no está disponible. Si conservas el buzón original, puedes <Link href="/ayuda" className="underline">consultar las opciones de recuperación</Link>.</p>
      )}
    </main>
  );
}
