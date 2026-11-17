"use client";

import dynamic from "next/dynamic";
import type { MapBase, MapData, MapFocus } from "./types";

// Leaflet a besoin du navigateur (window) : la carte n'est chargée que côté client, et seulement sur cette page.
const ProjectMap = dynamic(() => import("./project-map"), {
  ssr: false,
  loading: () => (
    <div role="status" className="grid h-[60vh] min-h-[360px] place-items-center rounded-carte bg-carte-2 text-courant text-encre-2 lg:h-[70vh] lg:min-h-[480px]">
      Chargement de la carte…
    </div>
  ),
});

export function MapLoader(props: {
  data: MapData;
  base: MapBase | null;
  focus: MapFocus | null;
  today: string;
  days: number;
  vers?: { lat: number; lon: number; cle: number } | null;
  toutes?: boolean;
}) {
  return <ProjectMap {...props} />;
}
