"use client";

import dynamic from "next/dynamic";
import type { MapBase, MapData, MapFocus } from "./types";

// Leaflet a besoin du navigateur (window) : la carte n'est chargée que côté client, et seulement sur cette page.
const ProjectMap = dynamic(() => import("./project-map"), {
  ssr: false,
  loading: () => (
    <div
      role="status"
      className="grid h-[60vh] min-h-[360px] place-items-center rounded-panel border border-line bg-surface-2 text-small text-muted lg:h-[72vh] lg:min-h-[480px]"
    >
      Chargement de la carte…
    </div>
  ),
});

export function MapLoader(props: { data: MapData; base: MapBase | null; focus: MapFocus | null; today: string; days: number }) {
  return <ProjectMap {...props} />;
}
