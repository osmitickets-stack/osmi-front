import type { Metadata } from "next";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { OsmiStatus } from "@/components/ui/OsmiStatus";

export const metadata: Metadata = { title: "Minijuegos" };

export default function Minijuegos() {
  return (
    <div className="flex min-h-svh flex-col">
      <Navbar />
      <OsmiStatus title="Minijuegos en preparación">
        <p>Estamos preparando este espacio. Mientras tanto, puedes explorar los próximos eventos de OSMI.</p>
      </OsmiStatus>
      <Footer />
    </div>
  );
}
