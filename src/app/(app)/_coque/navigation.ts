import { Building2, CalendarDays, ChartColumn, Layers2, Map as MapIcon, Search, Settings, Sun, type LucideIcon } from "lucide-react";

// Navigation de la coque v4 (maquette D) : trois onglets au téléphone (Aujourd'hui, Chantiers, Chercher) ; sur ordinateur, les
// mêmes trois puis les outils (Délais, Architectes, Carte, Statistiques, Réglages). Tant que les écrans v4 ne sont pas
// construits, chaque entrée mène à l'ancien écran qui fait ce travail (Aujourd'hui : l'ancien accueil ; Chantiers : Projets).

export type EntreeNav = {
  href: string;
  label: string;
  icone: LucideIcon;
  /** Autres adresses dont cette entrée est la maison (l'entrée s'allume aussi sur elles). */
  aussi?: readonly string[];
};

/** Adresses des outils rangés sous « Chercher » au téléphone. */
const OUTILS = ["/agenda", "/architectes", "/carte", "/statistiques", "/entreprises", "/equipe", "/parametres", "/mot-de-passe"];

export const ONGLETS: readonly EntreeNav[] = [
  { href: "/", label: "Aujourd'hui", icone: Sun },
  { href: "/projets", label: "Chantiers", icone: Layers2, aussi: ["/tri", "/a-valider", "/suivi", "/gagne"] },
  { href: "/chercher", label: "Chercher", icone: Search, aussi: OUTILS },
];

export const OUTILS_MENU: readonly EntreeNav[] = [
  { href: "/agenda", label: "Délais", icone: CalendarDays },
  { href: "/architectes", label: "Architectes", icone: Building2 },
  { href: "/carte", label: "Carte", icone: MapIcon },
  { href: "/statistiques", label: "Statistiques", icone: ChartColumn },
  { href: "/parametres", label: "Réglages", icone: Settings, aussi: ["/mot-de-passe"] },
];

/** Sur ordinateur, Chercher ne garde que les outils absents du menu. */
export const ONGLETS_MENU: readonly EntreeNav[] = ONGLETS.map((o) => (o.href === "/chercher" ? { ...o, aussi: ["/entreprises", "/equipe"] } : o));

export const NOUVEAU_DEVIS = { href: "/devis/nouveau", label: "Nouveau devis", labelLong: "Nouveau devis sur plans" } as const;

function sous(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** L'entrée est-elle celle de la page affichée ? */
export function estActive(pathname: string, entree: EntreeNav) {
  return sous(pathname, entree.href) || (entree.aussi ?? []).some((href) => sous(pathname, href));
}
