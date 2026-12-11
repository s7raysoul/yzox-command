import { Building2, CalendarDays, ChartColumn, Contact, Layers2, Map as MapIcon, ReceiptSwissFranc, Scale, Search, Settings, Sun, type LucideIcon } from "lucide-react";

// Navigation de la coque v4 (maquette D) : trois onglets au téléphone (Aujourd'hui, Chantiers, Chercher) ; sur ordinateur, les
// mêmes trois puis les outils (Délais, Architectes, Clients, Carte, Statistiques, Prix d'achat, Réglages). Chantiers mène à la liste par étape (lot 3).

export type EntreeNav = {
  href: string;
  label: string;
  icone: LucideIcon;
  /** Autres adresses dont cette entrée est la maison (l'entrée s'allume aussi sur elles, et leurs sous-pages). */
  aussi?: readonly string[];
  /** Réservée aux administrateurs : les autres membres ne la voient pas (« Devis à comparer », décision du 11.12.2026). */
  administrateurs?: boolean;
};

/** Adresses des outils rangés sous « Chercher » au téléphone. */
const OUTILS = ["/agenda", "/architectes", "/clients", "/carte", "/statistiques", "/entreprises", "/prix-achat", "/a-comparer", "/equipe", "/parametres", "/mot-de-passe"];

export const ONGLETS: readonly EntreeNav[] = [
  { href: "/", label: "Aujourd'hui", icone: Sun },
  {
    href: "/chantiers",
    label: "Chantiers",
    icone: Layers2,
    // Le message commun d'un chantier vit encore sous l'ancienne adresse (/projets/{id}/contact). Les autres anciennes
    // adresses (Tri, À valider, Suivi, Gagné, anciens devis) ne font plus que renvoyer : la coque ne s'y affiche jamais.
    aussi: ["/projets"],
  },
  { href: "/chercher", label: "Chercher", icone: Search, aussi: OUTILS },
];

export const OUTILS_MENU: readonly EntreeNav[] = [
  { href: "/agenda", label: "Délais", icone: CalendarDays },
  { href: "/architectes", label: "Architectes", icone: Building2 },
  // Lot 5 : le carnet de clients (régies, architectes, particuliers), sous les architectes.
  { href: "/clients", label: "Clients", icone: Contact },
  { href: "/carte", label: "Carte", icone: MapIcon },
  { href: "/statistiques", label: "Statistiques", icone: ChartColumn },
  // Lot « prix-achat » : ce que le groupe paie à ses fournisseurs, pour tout le groupe (jamais les prix posés des entreprises).
  { href: "/prix-achat", label: "Prix d'achat", icone: ReceiptSwissFranc },
  // Lot « devis reçus » : le devis d'une autre entreprise comparé à ses prix ; administrateurs seulement.
  { href: "/a-comparer", label: "Devis à comparer", icone: Scale, administrateurs: true },
  { href: "/parametres", label: "Réglages", icone: Settings, aussi: ["/mot-de-passe"] },
];

/** Sur ordinateur, Chercher ne garde que les outils absents du menu. */
export const ONGLETS_MENU: readonly EntreeNav[] = ONGLETS.map((o) => (o.href === "/chercher" ? { ...o, aussi: ["/entreprises", "/equipe"] } : o));

// Lot 5 : le nouveau devis v4 (feuille courte, sans plans obligatoires) ; les plans restent une aide depuis cette page.
export const NOUVEAU_DEVIS = { href: "/chantiers/devis/nouveau", label: "Nouveau devis", labelLong: "Nouveau devis" } as const;

// Lot « devis reçus » : le geste jumeau de « Nouveau devis », administrateurs seulement.
export const COMPARER_UN_DEVIS = { href: "/a-comparer/nouveau", label: "Comparer un devis" } as const;

/** Les outils du menu que ce membre voit (« Devis à comparer » : administrateurs seulement). */
export const outilsPour = (administrateur: boolean) => OUTILS_MENU.filter((o) => administrateur || !o.administrateurs);

function sous(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Force de la correspondance : le préfixe le plus long ; 0 si l'entrée ne correspond pas. */
function force(pathname: string, entree: EntreeNav): number {
  return Math.max(0, ...[entree.href, ...(entree.aussi ?? [])].filter((href) => sous(pathname, href)).map((href) => href.length));
}

/** Adresse de l'entrée allumée pour cette page, parmi ces entrées : une seule, ou aucune (page des pièces, connexion). */
export function entreeActive(pathname: string, entrees: readonly EntreeNav[]): string | null {
  let meilleure: string | null = null;
  let max = 0;
  for (const entree of entrees) {
    const f = force(pathname, entree);
    if (f > max) [meilleure, max] = [entree.href, f];
  }
  return meilleure;
}
