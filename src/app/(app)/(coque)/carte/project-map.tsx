"use client";

import "leaflet/dist/leaflet.css";
import "./project-map.css";
import L from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatCount } from "@/estimates/numbers";
import { shortDate } from "@/lib/format";
import { CANTONS } from "@/lib/referentiels";
import { communePlace, spreadMarks, type AreaMark } from "@/map/territory";
import { useAffichage } from "@/app/(app)/shell/coque";
import { aLaCommune } from "@/chantiers/commune";
import { titreChantier } from "./actions";
import { nomCommune } from "./phrases";
import { depuisTuple, etatPoint, noteAvecToutes, notePoint, tonPoint, type PointCarte } from "./points";
import type { MapBase, MapData, MapFocus } from "./types";

// Carte nationale grise de swisstopo (WMTS, projection web) : utilisation libre avec la mention « © swisstopo ».
const TILES = "https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-grau/default/current/3857/{z}/{x}/{y}.jpeg";
const DEFAULT_CENTER: L.LatLngTuple = [46.6, 6.9];

// Paliers de zoom : marques par canton sous 10, par commune à 10 et 11, points dès 12.
const COMMUNE_ZOOM = 10;
const POINT_ZOOM = 12;
// Zoom où mène une marque touchée : le canton au zoom des communes, la commune au zoom 13 (ses points).
const CANTON_TARGET = COMMUNE_ZOOM;
const COMMUNE_TARGET = 13;
const FOCUS_ZOOM = 15;
const MARK_SIZE = 32;
// 36 px entre deux marques, plus 1 px : Leaflet pose chaque marque au pixel entier, ce qui peut rapprocher deux centres.
const MARK_SPACING = 37;

const KIND_LABELS: Record<string, string> = { enquete: "Mise à l'enquête", appel_offres: "Appel d'offres" };
const CANTON_NAMES: Record<string, string> = Object.fromEntries(CANTONS.map((c) => [c.code, c.label]));
// Ordre de dessin : ce qui est sorti des listes dessous, ce qui ferme d'ici 7 jours (orangé) par-dessus tout.
const TONE_ORDER = { sorti: 0, faible: 1, fort: 2, presse: 3 } as const;

type Level = "cantons" | "communes" | "points";

function element(tag: string, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

/**
 * Contenu de la bulle construit avec des nœuds DOM (les textes des sources ne sont jamais lus comme du HTML) : la note et
 * l'étape (« Noté 4/5, Gardé »), le titre du chantier (lu à l'ouverture : map_points ne le rend pas), la commune, la sorte, la
 * fin, et « Ouvrir le chantier ».
 */
function popupContent({ id, commune, canton, kind, note, etape, horsRail, fin }: PointCarte, today: string) {
  const root = element("div", "map-popup");
  const etat = etatPoint({ etape, horsRail });
  root.append(element("p", "map-popup-score", [notePoint(note), etat].filter(Boolean).join(", ")));

  // En attendant le titre : « Chantier à Vernier » (la sorte est déjà dite par l'étiquette dessous).
  const titre = element("p", "map-popup-title", commune ? `Chantier ${aLaCommune(nomCommune(commune))}` : "Chantier");
  root.append(titre);
  void titreChantier(id)
    .then((t) => {
      if (t) titre.textContent = t;
    })
    .catch(() => {
      // Lecture manquée : la bulle garde la sorte et la commune.
    });

  const meta = element("div", "map-popup-meta");
  const place = commune ? communePlace(commune, canton) : canton;
  if (place) meta.append(element("span", "map-popup-place", place));
  if (KIND_LABELS[kind]) meta.append(element("span", "map-popup-tag", KIND_LABELS[kind]));
  root.append(meta);

  if (fin && fin >= today) {
    const label = kind === "appel_offres" ? "Délai d'offre" : "Fin d'enquête";
    root.append(element("p", "map-popup-date", `${label} : ${shortDate(fin, today)}`));
  }

  const link = element("a", "map-popup-link", "Ouvrir le chantier") as HTMLAnchorElement;
  link.href = `/chantiers/${encodeURIComponent(id)}?depuis=carte`;
  root.append(link);
  return root;
}

/**
 * Marque d'un canton (« VD 243 ») ou d'une commune (« 27 ») : fond de carte, filet d'encre ; point orangé si un chantier
 * ferme d'ici 7 jours, fond orangé s'il ferme aujourd'hui. Le texte lu nomme le lieu et le nombre (le chiffre
 * affiché est caché).
 */
function markIcon(mark: AreaMark, level: "cantons" | "communes") {
  const canton = level === "cantons";
  const relevant = formatCount(mark.relevant);
  const text = canton ? `${mark.label} ${relevant}` : relevant;
  const root = element("span", "map-mark-inner");
  const count = element("span", "map-mark-count", text);
  count.setAttribute("aria-hidden", "true");
  root.append(count);
  if (mark.closingSoon && !mark.closingToday) {
    const dot = element("span", "map-mark-dot");
    dot.setAttribute("aria-hidden", "true");
    root.append(dot);
  }
  const place = canton ? (CANTON_NAMES[mark.label] ?? mark.label) : communePlace(mark.label, mark.key.split(":")[0]);
  const one = mark.relevant === 1;
  const when = mark.closingToday ? "aujourd'hui" : "d'ici 7 jours";
  const urgency = mark.closingToday || mark.closingSoon ? (one ? `, qui ferme ${when}` : `, dont au moins un qui ferme ${when}`) : "";
  root.append(element("span", "sr-only", `${place} : ${relevant} chantier${mark.relevant > 1 ? "s" : ""}${urgency}`));
  // Largeur d'un canton selon son texte ; une commune est un rond de 32 px.
  const width = canton ? 24 + text.length * 8.5 : MARK_SIZE;
  return L.divIcon({
    html: root,
    className: ["map-mark", canton ? "map-mark--canton" : "map-mark--commune", mark.closingToday ? "map-mark--today" : ""].filter(Boolean).join(" "),
    iconSize: [width, MARK_SIZE],
    iconAnchor: [width / 2, MARK_SIZE / 2],
  });
}

export default function ProjectMap({
  data: dataRecue,
  base: baseRecue,
  focus: focusRecu,
  today,
  days,
  vers = null,
  toutes = false,
}: {
  data: MapData;
  base: MapBase | null;
  focus: MapFocus | null;
  today: string;
  days: number;
  /** Une commune touchée dans la liste à côté : la carte s'y rend (zoom des points). cle : un nouvel appui sur la même commune. */
  vers?: { lat: number; lon: number; cle: number } | null;
  /** « Toutes » est choisi : la légende dit que la note est la meilleure des entreprises. */
  toutes?: boolean;
}) {
  // Après un changement d'Affichage, refresh() rend les mêmes données dans de nouveaux objets : la carte (fond compris) ne se
  // reconstruit que si leur contenu change, pas une seconde fois après le dessin optimiste.
  const signature = useMemo(() => JSON.stringify([dataRecue, baseRecue, focusRecu]), [dataRecue, baseRecue, focusRecu]);
  const [selection, setSelection] = useState({ signature, data: dataRecue, base: baseRecue, focus: focusRecu });
  if (selection.signature !== signature) setSelection({ signature, data: dataRecue, base: baseRecue, focus: focusRecu });
  const { data, base, focus } = selection;
  const container = useRef<HTMLDivElement>(null);
  const carte = useRef<L.Map | null>(null);
  const [level, setLevel] = useState<Level>("cantons");
  // Les tracés du canevas ont leurs couleurs écrites au dessin : la carte se redessine quand le thème change, par Affichage
  // (état optimiste de la coque) ou par l'appareil (nuit, contraste accru), sans rechargement de la page.
  const { affichage, soleil } = useAffichage();
  const [themeKey, setThemeKey] = useState(0);
  useEffect(() => {
    const queries = ["(prefers-color-scheme: dark)", "(prefers-contrast: more)"].map((q) => window.matchMedia(q));
    const reread = () => setThemeKey((k) => k + 1);
    for (const q of queries) q.addEventListener("change", reread);
    return () => {
      for (const q of queries) q.removeEventListener("change", reread);
    };
  }, []);
  // Cadrage gardé d'un dessin à l'autre tant que la sélection est la même (changement de thème, puis rendu serveur qui le
  // suit) ; une autre sélection repart du cadrage par défaut.
  const savedView = useRef<{ key: string; center: L.LatLng; zoom: number } | null>(null);
  const counts = [data.points.length, data.communes.length, data.cantons.length];
  const viewKey = [...counts, base?.lat, base?.lon, base?.radiusKm, focus?.lat, focus?.lon, today].join(":");

  useEffect(() => {
    if (!container.current) return;
    // Couleurs du thème lues dans les variables CSS (tirage, nuit ou Soleil, selon la coque).
    const styles = getComputedStyle(document.documentElement);
    const color = (name: string) => styles.getPropertyValue(name).trim();
    const ink = color("--encre");
    // Ferme d'ici 7 jours : orangé et plus grand, comme ce qui presse partout ailleurs ; noté 4 ou 5 : encre ; 3 ou moins, ou
    // pas encore noté : gris ; sorti des listes (écarté, perdu, délai passé…) : gris clair.
    const tones = { presse: color("--presse-point"), fort: ink, faible: color("--encre-3"), sorti: color("--filet-fort") };
    const surface = color("--carte");
    const fg = color("--encre");

    // Canevas plutôt que SVG : plusieurs milliers de points restent fluides ; tolérance de 6 px pour les toucher au doigt. Un
    // seul canevas pour tous les tracés (points, cercles), celui de la carte.
    const map = L.map(container.current, { renderer: L.canvas({ padding: 0.5, tolerance: 6 }), minZoom: 7, maxZoom: 18 });
    carte.current = map;
    map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>');
    L.tileLayer(TILES, {
      maxZoom: 18,
      attribution: '© <a href="https://www.swisstopo.admin.ch" target="_blank" rel="noreferrer">swisstopo</a>',
    }).addTo(map);

    // Points teintés (tonPoint) ; anneau pour un appel d'offres, plein pour une enquête.
    const points = data.points.map(depuisTuple);
    const pointLayer = L.layerGroup();
    const bounds = L.latLngBounds([]);
    const toned = points.map((p) => ({ p, tone: tonPoint(p, today) })).sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);
    for (const { p, tone } of toned) {
      const tender = p.kind === "appel_offres";
      const soon = tone === "presse";
      const fill = tones[tone];
      L.circleMarker([p.lat, p.lon], {
        // La taille double la teinte : ce qui presse est plus grand, ce qui est sorti des étapes plus petit.
        radius: soon ? 5 : tone === "sorti" ? 3 : 4,
        color: tender ? fill : surface,
        weight: tender || soon ? 2 : 1,
        opacity: 1,
        fillColor: tender ? surface : fill,
        fillOpacity: 1,
      })
        .bindPopup(() => popupContent(p, today), { maxWidth: 260 })
        .addTo(pointLayer);
      bounds.extend([p.lat, p.lon]);
    }

    // Marques de cantons ou de communes, recalculées à chaque zoom (dédoublonnées à 32 px aux zooms 10 et 11).
    const markLayer = L.layerGroup().addTo(map);
    // Marque activée au clavier : elle disparaît au nouveau zoom, et le focus tomberait sur la page. Il va à la marque posée
    // la plus proche de l'endroit visé (la commune la plus chargée du canton), sinon à la carte (points, sans marque).
    let refocus: L.LatLng | null = null;
    function restoreFocus() {
      const target = refocus;
      refocus = null;
      if (!target) return;
      const view = map.getBounds();
      const nearest = (markLayer.getLayers() as L.Marker[])
        .filter((m) => view.contains(m.getLatLng()))
        .sort((a, b) => a.getLatLng().distanceTo(target) - b.getLatLng().distanceTo(target))[0];
      (nearest?.getElement() ?? map.getContainer()).focus({ preventScroll: true });
    }
    function renderMarks() {
      const zoom = map.getZoom();
      markLayer.clearLayers();
      if (zoom >= POINT_ZOOM) {
        if (!map.hasLayer(pointLayer)) pointLayer.addTo(map);
        setLevel("points");
        restoreFocus();
        return;
      }
      map.removeLayer(pointLayer);
      const next: Level = zoom < COMMUNE_ZOOM ? "cantons" : "communes";
      const marks =
        next === "cantons" ? data.cantons : spreadMarks(data.communes, (lat, lon) => map.project([lat, lon], zoom), MARK_SPACING);
      for (const mark of marks) {
        const target = next === "cantons" ? CANTON_TARGET : COMMUNE_TARGET;
        const go = () => map.setView([mark.lat, mark.lon], target);
        L.marker([mark.lat, mark.lon], { icon: markIcon(mark, next), keyboard: true, riseOnHover: true })
          .on("click", go)
          .on("keydown", (event) => {
            const key = (event as L.LeafletKeyboardEvent).originalEvent.key;
            if (key === "Enter" || key === " ") {
              (event as L.LeafletKeyboardEvent).originalEvent.preventDefault();
              // Sans changement de zoom, la marque reste en place avec son focus : rien à rendre.
              if (map.getZoom() !== target) refocus = L.latLng(mark.lat, mark.lon);
              go();
            }
          })
          .addTo(markLayer);
      }
      setLevel(next);
      restoreFocus();
    }
    // zoomend est aussi émis par la première mise en place de la vue (fitBounds ou setView ci-dessous).
    map.on("zoomend", renderMarks);

    if (base) {
      const center = L.latLng(base.lat, base.lon);
      if (base.radiusKm) {
        L.circle(center, { radius: base.radiusKm * 1000, color: ink, weight: 1.5, dashArray: "6 4", fill: false, interactive: false }).addTo(map);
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

    if (focus) {
      // Autour d'un projet : cercle de 1 km au filet d'encre, sans remplissage, et un anneau autour du projet lui-même.
      const center = L.latLng(focus.lat, focus.lon);
      L.circle(center, { radius: 1000, color: ink, weight: 1.5, fill: false, interactive: false }).addTo(map);
      L.circleMarker(center, { radius: 9, color: ink, weight: 1.5, fill: false, interactive: false }).addTo(map);
    }

    const kept = savedView.current?.key === viewKey ? savedView.current : null;
    if (kept) map.setView(kept.center, kept.zoom, { animate: false });
    else if (focus) map.setView([focus.lat, focus.lon], FOCUS_ZOOM);
    else if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
    else map.setView(DEFAULT_CENTER, 9);
    map.on("moveend", () => {
      savedView.current = { key: viewKey, center: map.getCenter(), zoom: map.getZoom() };
    });

    // Le cadre change de taille (rotation du téléphone, fenêtre) : Leaflet doit recalculer ses tuiles. Jamais après le démontage :
    // un recalcul (ou une animation de cadrage encore en cours) sur une carte retirée lève « _leaflet_pos » de undefined.
    let montee = true;
    const observer = new ResizeObserver(() => {
      if (montee) map.invalidateSize({ animate: false });
    });
    observer.observe(container.current);

    return () => {
      montee = false;
      carte.current = null;
      observer.disconnect();
      map.stop();
      map.off();
      map.remove();
    };
  }, [data, base, focus, today, viewKey, affichage, soleil, themeKey]);

  // Une commune touchée dans la liste : la carte s'y rend, au zoom de ses chantiers ; au téléphone, elle remonte en vue.
  useEffect(() => {
    if (!vers || !carte.current) return;
    carte.current.setView([vers.lat, vers.lon], COMMUNE_TARGET);
    container.current?.scrollIntoView({ block: "nearest", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [vers]);

  return (
    <div className="space-y-3">
      <div
        ref={container}
        role="region"
        aria-label="Carte des chantiers"
        className="project-map isolate h-[60vh] min-h-[360px] w-full scroll-mt-4 overflow-hidden rounded-carte shadow-carte lg:h-[70vh] lg:min-h-[480px]"
      />
      <MapLegend level={level} days={days} base={base} toutes={toutes} />
    </div>
  );
}

/** Légende sous la carte : les points dès le zoom 12, sinon la lecture des marques. */
function MapLegend({ level, days, base, toutes }: { level: Level; days: number; base: MapBase | null; toutes: boolean }) {
  const item = "inline-flex items-center gap-2";
  return (
    <div className="space-y-2 px-1 text-second text-encre-2">
      <p>Chantiers publiés depuis {days} jours, avec leur position.</p>
      {noteAvecToutes(toutes) && <p>{noteAvecToutes(toutes)}</p>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {level === "points" ? (
          <>
            <span className={item}>
              <span className="size-3 rounded-full border-2 border-carte bg-presse-point ring-1 ring-filet-fort" aria-hidden />
              Ferme d&apos;ici 7 jours
            </span>
            <span className={item}>
              <span className="size-2.5 rounded-full bg-encre ring-1 ring-carte" aria-hidden />
              Noté 4 ou 5
            </span>
            <span className={item}>
              <span className="size-2.5 rounded-full bg-encre-3 ring-1 ring-carte" aria-hidden />
              Noté 3 ou moins, ou pas encore noté
            </span>
            <span className={item}>
              <span className="size-2 rounded-full bg-filet-fort ring-1 ring-carte" aria-hidden />
              Écarté, perdu ou fermé
            </span>
            <span className={item}>
              <span className="size-2.5 rounded-full border-2 border-encre bg-carte" aria-hidden />
              Appel d&apos;offres
            </span>
          </>
        ) : (
          <>
            <span className={item}>
              <span className="grid size-6 place-items-center rounded-full border-[1.5px] border-encre bg-carte text-second leading-none font-bold text-encre" aria-hidden>
                3
              </span>
              Nombre de chantiers
            </span>
            <span className={item}>
              <span className="size-2.5 rounded-full bg-presse-point ring-1 ring-carte" aria-hidden />
              Ferme d&apos;ici 7 jours
            </span>
            <span className={item}>
              <span className="map-legende-jour size-4 rounded-full" aria-hidden />
              Ferme aujourd&apos;hui
            </span>
          </>
        )}
        {base && (
          <span className="inline-flex min-w-0 items-center gap-2">
            <span className="size-3 shrink-0 rounded-full border-2 border-carte bg-encre ring-1 ring-filet-fort" aria-hidden />
            <span className="min-w-0">
              Base : <span className="text-encre">{base.label}</span>, {base.radiusKm ? `rayon de ${base.radiusKm} km à vol d'oiseau` : "sans rayon"}
            </span>
          </span>
        )}
      </div>
    </div>
  );
}
