"use client";

import dynamic from "next/dynamic";
import type { MapBase, MapProject } from "./types";

// Leaflet a besoin du navigateur (window) : la carte n'est chargée que côté client, et seulement sur cette page.
const ProjectMap = dynamic(() => import("./project-map"), {
  ssr: false,
  loading: () => <div className="h-[55vh] min-h-[360px] animate-pulse rounded-2xl border border-line bg-surface-2 lg:h-[70vh] lg:min-h-[420px]" />,
});

export function MapLoader({ projects, base }: { projects: MapProject[]; base: MapBase | null }) {
  return <ProjectMap projects={projects} base={base} />;
}
