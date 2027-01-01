import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";
import { OsmiStatus } from "@/components/ui/OsmiStatus";

export default function NotFound() {
  return (
    <div className="flex min-h-svh flex-col">
      <Navbar />
      <OsmiStatus title="Esta página ya no está aquí" alert>
        <p>Revisa el enlace o vuelve a la cartelera para encontrar tu evento.</p>
      </OsmiStatus>
      <Footer />
    </div>
  );
}
