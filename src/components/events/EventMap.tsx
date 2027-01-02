import { ArrowUpRight } from "lucide-react";
import styles from "./event-experience.module.css";

interface EventMapProps {
  venue: string;
  address: string;
  latitude?: number;
  longitude?: number;
}

function embedUrl(latitude?: number, longitude?: number) {
  if (
    typeof latitude !== "number" || !Number.isFinite(latitude) || Math.abs(latitude) >= 85 ||
    typeof longitude !== "number" || !Number.isFinite(longitude) || Math.abs(longitude) > 180 ||
    (latitude === 0 && longitude === 0)
  ) return;

  const margin = 0.006;
  const bounds = [
    Math.max(-180, longitude - margin), latitude - margin,
    Math.min(180, longitude + margin), latitude + margin,
  ];
  const url = new URL("https://www.openstreetmap.org/export/embed.html");
  url.searchParams.set("bbox", bounds.join(","));
  url.searchParams.set("layer", "mapnik");
  url.searchParams.set("marker", [latitude, longitude].join(","));
  return url.href;
}

export default function EventMap({ venue, address, latitude, longitude }: EventMapProps) {
  const map = embedUrl(latitude, longitude);
  const directions = new URL("https://www.google.com/maps/dir/");
  directions.searchParams.set("api", "1");
  directions.searchParams.set("destination", map ? [latitude, longitude].join(",") : [venue, address].filter(Boolean).join(", "));

  return (
    <div className={styles.location}>
      <div className={styles.address}>
        {venue && <strong>{venue}</strong>}
        {address && address !== venue && <p className={styles.muted}>{address}</p>}
        {!venue && !address && !map && <p className={styles.muted}>Lugar por confirmar.</p>}
        {(map || venue || address) && (
          <a href={directions.href} target="_blank" rel="noopener noreferrer" className={styles.back}>
            Indicaciones en Google Maps <ArrowUpRight size={17} aria-hidden="true" />
          </a>
        )}
      </div>
      {map && (
        <div className={styles.map}>
          <iframe
            src={map}
            title={venue ? `Mapa de ${venue}` : "Mapa del recinto"}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            className={styles.mapCanvas}
          />
        </div>
      )}
    </div>
  );
}
