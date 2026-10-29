"use client";

import "leaflet/dist/leaflet.css";
import "./project-map.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import type { MapBase, MapProject } from "./types";

// Carte nationale grise de swisstopo (WMTS, projection web) : utilisation libre avec la mention « © swisstopo ».
const TILES = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-grau/default/current/3857/{z}/{x}/{y}.jpeg";
const DEFAULT_CENTER: L.LatLngTuple = [46.6, 6.9];

const SCORE_LABELS: Record<number, string> = { 3: "Très pertinent", 2: "Pertinent", 1: "Possible" };
const KIND_LABELS: Record<string, string> = { enquete: "Mise à l'enquête", appel_offres: "Appel d'offres" };

/** Contenu de la bulle construit avec des nœuds DOM : les textes des sources ne sont jamais interprétés comme du HTML. */
function popupContent([id, title, commune, canton, kind, , , score]: MapProject) {
  const root = document.createElement("div");

  const heading = document.createElement("p");
  heading.className = "map-popup-title";
  heading.textContent = title;

  const place = document.createElement("p");
  place.className = "map-popup-meta";
  place.textContent = [commune, canton, KIND_LABELS[kind]].filter(Boolean).join(" · ");
  root.append(heading, place);

  if (score != null && SCORE_LABELS[score]) {
    const badge = document.createElement("p");
    badge.className = "map-popup-score";
    badge.textContent = SCORE_LABELS[score];
    root.append(badge);
  }

  const link = document.createElement("a");
  link.href = `/projets/${encodeURIComponent(id)}`;
  link.className = "map-popup-link";
  link.textContent = "Ouvrir le projet →";
  root.append(link);
  return root;
}

export default function ProjectMap({ projects, base }: { projects: MapProject[]; base: MapBase | null }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!container.current) return;
    // Couleurs du thème (clair ou sombre) lues dans les variables CSS.
    const styles = getComputedStyle(document.documentElement);
    const color = (name: string) => styles.getPropertyValue(name).trim();
    const accent = color("--accent");
    const success = color("--success");
    const surface = color("--surface");
    const fg = color("--fg");

    // Canevas plutôt que SVG : plusieurs milliers de points restent fluides.
    const map = L.map(container.current, { preferCanvas: true, minZoom: 7, maxZoom: 18 });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>');
    L.tileLayer(TILES, {
      maxZoom: 18,
      attribution: '© <a href="https://www.swisstopo.admin.ch" target="_blank" rel="noreferrer">swisstopo</a>',
    }).addTo(map);

    const bounds = L.latLngBounds([]);
    for (const project of projects) {
      const [, , , , kind, lat, lon, score] = project;
      L.circleMarker([lat, lon], {
        radius: score === 3 ? 8 : 6,
        color: surface,
        weight: 1.5,
        fillColor: kind === "appel_offres" ? accent : success,
        fillOpacity: 0.85,
      })
        .bindPopup(() => popupContent(project), { maxWidth: 260 })
        .addTo(map);
      bounds.extend([lat, lon]);
    }

    if (base) {
      const center = L.latLng(base.lat, base.lon);
      if (base.radiusKm) {
        L.circle(center, {
          radius: base.radiusKm * 1000,
          color: accent,
          weight: 2,
          fillColor: accent,
          fillOpacity: 0.05,
          interactive: false,
        }).addTo(map);
        bounds.extend(center.toBounds(base.radiusKm * 2000));
      } else {
        bounds.extend(center);
      }
      const label = document.createElement("span");
      label.textContent = `Base : ${base.label}${base.radiusKm ? ` · rayon ${base.radiusKm} km` : ""}`;
      L.circleMarker(center, { radius: 7, color: surface, weight: 2, fillColor: fg, fillOpacity: 1 })
        .bindTooltip(label)
        .addTo(map);
    }

    if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
    else map.setView(DEFAULT_CENTER, 9);

    // Le cadre change de taille (rotation du téléphone, fenêtre) : Leaflet doit recalculer ses tuiles.
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(container.current);

    return () => {
      observer.disconnect();
      map.remove();
    };
  }, [projects, base]);

  return (
    <div
      ref={container}
      role="region"
      aria-label="Carte des projets"
      className="project-map isolate h-[55vh] min-h-[360px] w-full overflow-hidden rounded-2xl border border-line lg:h-[70vh] lg:min-h-[420px]"
    />
  );
}
