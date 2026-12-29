import type { PublicReadIssue } from "@/lib/api";

export function PublicReadNotice({ issue, subject }: { issue: PublicReadIssue; subject: string }) {
  const messages: Record<PublicReadIssue, [string, string]> = {
    "not-found": ["Consulta no disponible", `Ya no pudimos consultar ${subject}. Vuelve a la cartelera e inténtalo de nuevo.`],
    "sign-in": ["Inicia sesión para continuar", `Inicia sesión y vuelve a consultar ${subject}.`],
    forbidden: ["Acceso restringido", `Tu cuenta no tiene permiso para consultar ${subject}.`],
    maintenance: ["OSMI está en mantenimiento", `Vuelve a consultar ${subject} al terminar el mantenimiento.`],
    connection: ["No pudimos conectarnos", `Comprueba tu conexión o vuelve a consultar ${subject} en unos momentos.`],
    unavailable: ["Consulta temporalmente no disponible", `Intenta consultar ${subject} en unos momentos.`],
    server: ["Ocurrió un problema en OSMI", `No pudimos consultar ${subject}. Inténtalo de nuevo más tarde.`],
  };
  const [title, description] = messages[issue];
  return (
    <section role="status" className="rounded-3xl border border-white/10 bg-[#111024] px-6 py-10 text-center">
      <h2 className="text-xl font-bold text-white">{title}</h2>
      <p className="mt-3 text-sm leading-6 text-muted">{description}</p>
    </section>
  );
}
