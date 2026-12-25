import type { Metadata } from "next";
import { BuyerSupportQueue } from "@/components/support/BuyerSupportQueue";

export const metadata: Metadata = {
  title: "Bandeja de atención",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function BuyerSupportStaffPage() {
  return (
    <main className="mx-auto min-h-[60vh] max-w-5xl px-5 py-12">
      <h1 className="mb-4 text-3xl font-bold text-foreground">Bandeja de atención</h1>
      {process.env.NEXT_PUBLIC_OSMI_BUYER_SUPPORT_ENABLED === "true" &&
       process.env.NEXT_PUBLIC_OSMI_GUEST_PURCHASE_RECOVERY_ENABLED === "true" ? (
        <BuyerSupportQueue />
      ) : <p>La bandeja todavía no está disponible.</p>}
    </main>
  );
}
