export const dynamic = "force-dynamic";
export const revalidate = 0;

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BadgePercent, BriefcaseBusiness, Drama, Gamepad2, Headphones, Heart, Music2, PartyPopper, Shapes, Sparkles, Trophy } from "lucide-react";
import { HomeShell } from "@/components/home/HomeShell";
import { HeroSection } from "@/components/home/HeroSection";
import styles from "@/components/home/home.module.css";
import { EventCard } from "@/components/ui/EventCard";
import { Footer } from "@/components/navigation/Footer";
import { PublicReadNotice } from "@/components/events/PublicReadNotice";
import { CATEGORIES } from "@/lib/categories";
import { catalogHref } from "@/modules/events/catalog-filter";
import { readEventCatalog } from "@/modules/events/public-api";

export const metadata: Metadata = {
  title: "Eventos y boletos",
  description: "Descubre música, deportes, teatro y experiencias. Encuentra eventos y consulta tus boletos en OSMI.",
  alternates: { canonical: "/" },
  openGraph: { title: "OSMI | Eventos y boletos", description: "Encuentra tu próxima experiencia en OSMI.", type: "website", locale: "es_MX", siteName: "OSMI" },
};

const categoryIcons = {
  conciertos: Music2, deportes: Trophy, teatro: Drama,
  festivales: PartyPopper, experiencias: Sparkles, infantiles: Shapes,
};

export default async function HomePage() {
  const catalog = await readEventCatalog();
  const jsonLd = {
    "@context": "https://schema.org", "@type": "WebSite", name: "OSMI", url: "https://myosmi.com",
    potentialAction: { "@type": "SearchAction", target: "https://myosmi.com/events?search={search_term_string}", "query-input": "required name=search_term_string" },
  };
  return (
    <HomeShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <main id="contenido" className={styles.container}>
        <HeroSection />

        <section id="categorias" className={styles.section} aria-labelledby="categories-title">
          <div className={styles.sectionHead}>
            <h2 id="categories-title">¿Qué quieres vivir?</h2>
            <Link href="/events" className={styles.secondary}>Ver todos los eventos <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
          <div className={styles.categories}>
            {CATEGORIES.map(category => {
              const Icon = categoryIcons[category.slug];
              return <Link key={category.slug} href={catalogHref(category.slug)}>
                <Icon size={26} className={category.color} aria-hidden="true" />
                <span>{category.label}</span>
              </Link>;
            })}
          </div>
        </section>

        <section id="conciertos" className={styles.section} aria-labelledby="events-title">
          <div className={styles.sectionHead}>
            <h2 id="events-title">En cartelera</h2>
            <Link href="/events" className={styles.secondary}>Explorar cartelera <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
          {!catalog.ok ? <PublicReadNotice issue={catalog.issue} subject="la cartelera" /> : catalog.data.length ? (
            <ul className={styles.eventGrid} aria-label="Eventos en cartelera">
              {catalog.data.map(event => <li key={event.public_id}><EventCard event={event} /></li>)}
            </ul>
          ) : <div className={styles.empty}><p>Aún no hay eventos publicados. Vuelve pronto para ver la cartelera.</p></div>}
        </section>

        <section id="noticias" className={styles.section} aria-labelledby="news-title">
          <div className={styles.sectionHead}><h2 id="news-title">Noticias y novedades</h2></div>
          <div className={styles.panel}>
            <h3>Sigue lo que está pasando en OSMI</h3>
            <p>Descubre a los artistas y eventos que ya tienen un lugar en la cartelera.</p>
            <Link href="/events" className={styles.secondary}>Ver la cartelera <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </section>

        <div className={styles.pair}>
          <section id="ofertas" className={styles.panel} aria-labelledby="offers-title">
            <BadgePercent size={27} aria-hidden="true" />
            <h2 id="offers-title">Promociones y preventas</h2>
            <p>¿Estás preparando tu primer evento? Conoce las opciones de boletaje y consulta las condiciones con OSMI.</p>
            <Link href="/para-organizadores" className={styles.secondary}>Conocer opciones <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
          <section id="favoritos" className={styles.panel} aria-labelledby="favorites-title">
            <Heart size={27} aria-hidden="true" />
            <h2 id="favorites-title">Favoritos</h2>
            <p>Próximamente podrás guardar los eventos que te interesan.</p>
            <Link href="/dashboard" className={styles.secondary}>Abrir Mis boletos <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
        </div>

        <section id="desfragmentado" className={styles.artist} aria-labelledby="artist-title">
          <Image src="https://res.cloudinary.com/dkasxv8fj/image/upload/v1779219665/WhatsApp_Image_2026-05-09_at_2.02.54_PM_mxqy93.jpg"
            alt="" fill sizes="(max-width: 800px) 100vw, 75vw" />
          <div>
            <p className={styles.kicker}>Rap y hip hop</p>
            <h2 id="artist-title">Desfragmentado</h2>
            <p>Conoce su música y su trayectoria.</p>
            <Link href="/desfragmentado" className={styles.secondary}>Conocer al artista <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </section>

        <div className={styles.pair}>
          <section id="minijuegos" className={styles.panel} aria-labelledby="games-title">
            <Gamepad2 size={27} aria-hidden="true" />
            <h2 id="games-title">Minijuegos OSMI</h2>
            <p>Próximamente encontrarás nuevas experiencias para la comunidad.</p>
            <Link href="/minijuegos" className={styles.secondary}>Ir a Minijuegos <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
          <section id="organizadores" className={styles.panel} aria-labelledby="organizers-title">
            <BriefcaseBusiness size={27} aria-hidden="true" />
            <h2 id="organizers-title">Para organizadores</h2>
            <p>Conoce cómo preparar la publicación y el acceso a tu evento.</p>
            <Link href="/para-organizadores" className={styles.secondary}>Conocer herramientas <ArrowRight size={16} aria-hidden="true" /></Link>
          </section>
        </div>

        <section id="ayuda" className={styles.help} aria-labelledby="help-title">
          <Headphones size={29} aria-hidden="true" />
          <div><h2 id="help-title">¿Necesitas ayuda?</h2><p>Consulta información sobre tu cuenta, boletos o accesos.</p></div>
          <Link href="/ayuda" className={styles.secondary}>Centro de ayuda <ArrowRight size={16} aria-hidden="true" /></Link>
        </section>
      </main>
      <Footer />
    </HomeShell>
  );
}
