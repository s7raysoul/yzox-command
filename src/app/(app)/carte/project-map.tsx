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
  const element = (tag: string, className: string, text?: string) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const root = element("div", "map-popup");

  // Score en barres, comme dans les listes (3 barres remplies pour « Très pertinent »).
  if (score != null && SCORE_LABELS[score]) {
    const row = element("p", "map-popup-score");
    row.dataset.score = String(score);
    const bars = element("span", "map-popup-bars");
    bars.setAttribute("aria-hidden", "true");
    for (let level = 1; level <= 3; level++) bars.append(element("span", level <= score ? "is-on" : ""));
    row.append(bars, SCORE_LABELS[score]);
    root.append(row);
  }

  root.append(element("p", "map-popup-title", title));

  const meta = element("div", "map-popup-meta");
  const place = [commune, canton].filter(Boolean).join(", ");
  if (place) meta.append(element("span", "map-popup-place", place));
  if (KIND_LABELS[kind]) meta.append(element("span", "map-popup-tag", KIND_LABELS[kind]));
  root.append(meta);

  const link = element("a", "map-popup-link", "Ouvrir le projet") as HTMLAnchorElement;
  link.href = `/projets/${encodeURIComponent(id)}`;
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
      // Bleu plan pour tous les points (on peut cliquer) : plein pour une mise à l'enquête, anneau pour un appel d'offres.
      const tender = kind === "appel_offres";
      L.circleMarker([lat, lon], {
        radius: score === 3 ? 8 : 6,
        color: tender ? accent : surface,
        weight: tender ? 2.5 : 1.5,
        fillColor: tender ? surface : accent,
        fillOpacity: tender ? 1 : 0.85,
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
      label.textContent = `Base : ${base.label}${base.radiusKm ? `, rayon de ${base.radiusKm} km` : ""}`;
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
      className="project-map isolate h-[60vh] min-h-[360px] w-full overflow-hidden rounded-panel border border-line lg:h-[72vh] lg:min-h-[480px]"
    />
  );
}
