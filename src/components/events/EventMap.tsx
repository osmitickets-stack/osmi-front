"use client";

import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { ArrowUpRight } from "lucide-react";
import styles from "./event-experience.module.css";

const markerIcon = L.divIcon({
  className: "osmi-map-marker",
  html: '<span aria-hidden="true"></span>',
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

interface EventMapProps {
  location: string;
  latitude?: number;
  longitude?: number;
}

export default function EventMap({ location, latitude, longitude }: EventMapProps) {
  const position: [number, number] | undefined =
    typeof latitude === "number" && Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    typeof longitude === "number" && Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
    (latitude !== 0 || longitude !== 0) ? [latitude, longitude] : undefined;

  const osm = new URL("https://www.openstreetmap.org/");
  if (position) {
    osm.searchParams.set("mlat", String(position[0]));
    osm.searchParams.set("mlon", String(position[1]));
    osm.hash = `map=16/${position[0]}/${position[1]}`;
  } else if (location) {
    osm.pathname = "/search";
    osm.searchParams.set("query", location);
  }

  return <div className={styles.location}>
    {position ? (
      <div className={styles.map} role="region" aria-label="Mapa del recinto">
        <MapContainer key={position.join(",")} center={position} zoom={15} scrollWheelZoom={false} className={styles.mapCanvas}>
          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
            url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png" />
          <Marker position={position} icon={markerIcon} title={location || "Lugar del evento"}><Popup>{location || "Lugar del evento"}</Popup></Marker>
        </MapContainer>
      </div>
    ) : <p className={styles.muted}>El organizador todavía no ha publicado un punto exacto en el mapa.</p>}
    {(position || location) && <a href={osm.href} target="_blank" rel="noopener noreferrer" className={styles.back}>
      {position ? "Abrir ubicación en el mapa" : "Buscar el recinto en el mapa"} <ArrowUpRight size={17} aria-hidden="true" />
    </a>}
  </div>;
}
