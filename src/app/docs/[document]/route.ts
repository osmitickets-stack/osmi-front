const documents = {
  "terminos.pdf": "Términos y Condiciones de Compra",
  "privacidad.pdf": "Aviso de Privacidad",
} as const;

type DocumentContext = { params: Promise<{ document: string }> };

export async function GET(_request: Request, { params }: DocumentContext) {
  const { document } = await params;
  if (!Object.hasOwn(documents, document)) {
    return new Response("Documento no encontrado.", {
      status: 404,
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const title = documents[document as keyof typeof documents];
  return new Response(`<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | OSMI Tickets</title>
<style>
:root{color-scheme:dark}body{background:#100c14;color:#faf8fc;margin:0;font:1rem/1.6 system-ui,sans-serif}
main{max-width:36rem;margin:12vh auto 0;padding:1.5rem}h1{font-size:clamp(1.8rem,5vw,2.6rem);line-height:1.18}
p{color:#e0d9e5}a{color:#ff8cdd;text-underline-offset:.2em}a:focus-visible{outline:2px solid #ff8cdd;outline-offset:.25rem}
</style>
</head>
<body><main>
<h1>${title}</h1>
<p>Este documento estará disponible pronto.</p>
<a href="/">Volver a OSMI Tickets</a>
</main></body></html>`, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export async function HEAD(request: Request, context: DocumentContext) {
  const response = await GET(request, context);
  return new Response(null, { status: response.status, headers: response.headers });
}
