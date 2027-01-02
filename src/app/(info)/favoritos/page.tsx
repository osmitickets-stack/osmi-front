import type { Metadata } from "next";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { OsmiStatus } from "@/components/ui/OsmiStatus";

export const metadata: Metadata = { title: "Favoritos" };

export default function Favorites() {
  return (
    <div className="flex min-h-svh flex-col">
      <Navbar />
      <OsmiStatus title="Tus favoritos tendrán su lugar">
        <p>Esta sección aún está en preparación. Mientras tanto, puedes explorar los eventos de OSMI.</p>
      </OsmiStatus>
      <Footer />
    </div>
  );
}
