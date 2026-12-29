import Link from "next/link";
import { Navbar } from "@/components/navigation/Navbar";
import { Footer } from "@/components/navigation/Footer";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="section-inner flex-1 px-4 py-12 text-center">
        <h1 className="text-3xl font-bold text-white">Página no encontrada</h1>
        <p className="mt-3 text-sm text-muted">Revisa el enlace. Si buscabas un evento, puedes volver a la cartelera de OSMI.</p>
        <Link href="/events" className="mt-6 inline-flex min-h-11 items-center text-primary">Volver a eventos</Link>
      </main>
      <Footer />
    </div>
  );
}
