"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Clock3, Pause, Play, Star } from "lucide-react";
import styles from "./home.module.css";

const editorial = [
  {
    label: "Eventos",
    title: "Los mejores momentos se viven.",
    text: "Descubre conciertos, festivales y experiencias cerca de ti.",
    image: "https://res.cloudinary.com/dkasxv8fj/image/upload/v1786533285/ChatGPT_Image_Aug_12_2026_05_13_53_AM_powlhq.png",
    url: "/events",
    action: "Explorar cartelera",
  },
  {
    label: "Noticias",
    title: "Las novedades tienen su lugar.",
    text: "Consulta los próximos anuncios de OSMI y de la comunidad.",
    image: "https://res.cloudinary.com/dkasxv8fj/image/upload/v1786533285/ChatGPT_Image_Aug_12_2026_05_11_34_AM_wboxeg.png",
    url: "#noticias",
    action: "Ver novedades",
  },
  {
    label: "Promociones",
    title: "Beneficios para tu próxima experiencia.",
    text: "Encuentra aquí las promociones de OSMI cuando haya una campaña vigente.",
    image: "https://res.cloudinary.com/dkasxv8fj/image/upload/v1786533285/ChatGPT_Image_Aug_12_2026_05_08_02_AM_w0cilx.png",
    url: "#ofertas",
    action: "Ver promociones",
  },
  {
    label: "Organizadores",
    title: "Tu evento merece un gran escenario.",
    text: "Conoce las herramientas para preparar la publicación y el acceso a tu evento.",
    image: "https://res.cloudinary.com/dkasxv8fj/image/upload/v1786533285/ChatGPT_Image_Aug_12_2026_05_08_02_AM_w0cilx.png",
    url: "#organizadores",
    action: "Conocer las herramientas",
  },
] as const;

export function HeroSection() {
  const [index, setIndex] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true);
  const slide = editorial[index];
  const rotating = !paused && !focused && !hovering && !reduced;

  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(preference.matches);
    const frame = requestAnimationFrame(sync);
    preference.addEventListener("change", sync);
    return () => { cancelAnimationFrame(frame); preference.removeEventListener("change", sync); };
  }, []);

  useEffect(() => {
    if (!rotating) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex(value => (value + 1) % editorial.length);
    }, 8500);
    return () => window.clearInterval(timer);
  }, [rotating]);

  function move(direction: number) {
    setIndex(value => (value + direction + editorial.length) % editorial.length);
  }

  function useArrows(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      move(event.key === "ArrowRight" ? 1 : -1);
    }
  }

  return (
    <div className={styles.heroLayout} id="inicio">
      <section aria-label="Destacados de OSMI" aria-roledescription="carrusel" className={styles.carousel}
        onKeyDown={useArrows} onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}
        onFocusCapture={() => setFocused(true)} onBlurCapture={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
        }}>
        <div className={styles.slide}>
          <Image src={slide.image} alt="" fill sizes="(max-width: 880px) 100vw, 65vw" priority={index === 0} />
          <div className={styles.slideCopy} aria-live={rotating ? "off" : "polite"}>
            <p className={styles.kicker}><Star size={14} aria-hidden="true" /> {slide.label} OSMI</p>
            <h1>{slide.title}</h1>
            <p>{slide.text}</p>
            <Link href={slide.url} className={styles.primary}>{slide.action}<ArrowRight size={18} aria-hidden="true" /></Link>
          </div>
        </div>
        <div className={styles.slideControls}>
          <div className={styles.slideChoices} role="group" aria-label="Elegir destacado">
            {editorial.map((item, position) => <button key={item.label} type="button" aria-pressed={position === index}
              aria-label={"Mostrar " + item.label} onClick={() => setIndex(position)}>{item.label}</button>)}
          </div>
          <div className={styles.slideArrows}>
            <button type="button" aria-label="Destacado anterior" onClick={() => move(-1)}><ChevronLeft size={19} aria-hidden="true" /></button>
            <button type="button" aria-label="Destacado siguiente" onClick={() => move(1)}><ChevronRight size={19} aria-hidden="true" /></button>
            {!reduced && <button type="button" aria-label={paused ? "Reanudar carrusel" : "Pausar carrusel"} onClick={() => setPaused(value => !value)}>
              {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
            </button>}
          </div>
        </div>
      </section>

      <aside className={styles.heroAside} aria-label="Evento exclusivo">
        <section className={styles.exclusive}>
          <p className={styles.kicker}><Star size={15} aria-hidden="true" /> Espacio exclusivo</p>
          <h2>Tu evento podría estar aquí</h2>
          <p>Dale a tu público una razón para marcar la fecha. Conoce cómo preparar tu evento con OSMI.</p>
          <Link href="/para-organizadores" className={styles.secondary}>Quiero organizar un evento <ArrowRight size={16} aria-hidden="true" /></Link>
        </section>
        <section className={styles.clock} aria-label="Cuenta regresiva del evento exclusivo">
          <p className={styles.kicker}><Clock3 size={16} aria-hidden="true" /> Cuenta regresiva</p>
          <p>Fecha por confirmar</p>
          <div className={styles.clockGrid} aria-hidden="true">
            {["Días", "Horas", "Min", "Seg"].map(unit => <div key={unit}><strong>—</strong><small>{unit}</small></div>)}
          </div>
        </section>
      </aside>
    </div>
  );
}
