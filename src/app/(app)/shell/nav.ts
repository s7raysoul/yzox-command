import {
  BellRing,
  Building2,
  CalendarDays,
  ChartColumn,
  DraftingCompass,
  FilePlus2,
  House,
  Inbox,
  KeyRound,
  LayoutList,
  Mailbox,
  Map as MapIcon,
  Settings,
  SquareKanban,
  SquareStack,
  Users,
  type LucideIcon,
} from "lucide-react";

// Pages du menu : barre latérale, barre d'onglets du téléphone, menu « Plus » et palette de commandes.

/** Compteurs affichés en pastille dans le menu et les onglets (day_counts, lus par la mise en page) : reste des 20 du Tri, À valider. */
export type NavBadge = "toValidate" | "toTriage";
export type NavCounts = Record<NavBadge, number>;

/** Texte lu après le nombre de la pastille (« 22 décisions de tri ») : « à trier » est le nom d'un état du registre de Projets. */
export const BADGE_LABELS: Record<NavBadge, string> = { toValidate: "à valider", toTriage: "décisions de tri" };

/** Texte lu après le nombre, accordé : « 1 décision de tri », « 22 décisions de tri » ; « à valider » ne varie pas. */
export function badgeLabel(badge: NavBadge, n: number): string {
  if (badge === "toTriage" && n < 2) return "décision de tri";
  return BADGE_LABELS[badge];
}

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Mots supplémentaires pour la palette (« tableau de bord » retrouve l'accueil). */
  keywords?: string;
  /** Compteur affiché en pastille à côté du libellé. */
  badge?: NavBadge;
};

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Au quotidien",
    items: [
      { href: "/", label: "Accueil", icon: House, keywords: "tableau de bord vue d'ensemble" },
      { href: "/tri", label: "Tri", icon: SquareStack, badge: "toTriage", keywords: "trier garder écarter chantiers du jour cartes" },
      { href: "/a-valider", label: "À valider", icon: Inbox, badge: "toValidate", keywords: "brouillons relances e-mails envoyer messages communs" },
      { href: "/suivi", label: "Suivi", icon: SquareKanban, keywords: "devis affaires gagnées perdues" },
      { href: "/agenda", label: "Agenda", icon: CalendarDays, keywords: "échéances délais calendrier" },
    ],
  },
  {
    label: "Prospection",
    items: [
      { href: "/projets", label: "Projets", icon: LayoutList, keywords: "mises à l'enquête appels d'offres opportunités" },
      { href: "/carte", label: "Carte", icon: MapIcon, keywords: "plan communes" },
      { href: "/architectes", label: "Architectes", icon: DraftingCompass, keywords: "bureaux contacts" },
    ],
  },
  {
    label: "Gestion",
    items: [
      { href: "/entreprises", label: "Entreprises", icon: Building2, keywords: "sociétés documents prix" },
      { href: "/statistiques", label: "Statistiques", icon: ChartColumn, keywords: "chiffres résultats" },
      { href: "/equipe", label: "Équipe", icon: Users, keywords: "membres comptes invitations" },
    ],
  },
];

export const SETTINGS_ITEM: NavItem = { href: "/parametres", label: "Paramètres", icon: Settings, keywords: "réglages récapitulatif" };

export const PASSWORD_ITEM: NavItem = { href: "/mot-de-passe", label: "Changer mon mot de passe", icon: KeyRound, keywords: "compte sécurité" };

/** Devis sur plans : tuile en tête de la feuille « Plus » et raccourci de la palette (pas une page du menu). */
export const NEW_QUOTE_ITEM: NavItem = { href: "/devis/nouveau", label: "Nouveau devis", icon: FilePlus2, keywords: "devis plans chiffrage" };

/** Raccourcis proposés par la palette avant toute saisie (tâches du quotidien). */
export const QUICK_ACTIONS: NavItem[] = [
  { href: "/tri", label: "Trier les chantiers", icon: SquareStack, keywords: "tri garder écarter plus tard chantiers du jour" },
  NEW_QUOTE_ITEM,
  { href: "/a-valider", label: "Relire les brouillons", icon: Inbox, keywords: "valider envoyer e-mails" },
  { href: "/a-valider#relances", label: "Voir les relances", icon: BellRing, keywords: "relancer sans réponse permis" },
  { href: "/tri/courrier", label: "Courrier à poster", icon: Mailbox, keywords: "lettres poster imprimer courrier enveloppes" },
];

/** Mots qui trouvent dans la palette les gestes « Travailler pour … » (choix d'entreprise de l'appareil), avec leur nom. */
export const ENTREPRISE_KEYWORDS = "je travaille pour entreprise choisir filtrer";

export const ALL_PAGES: NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), SETTINGS_ITEM];

/** Onglets du bas sur téléphone (le cinquième, « Plus », ouvre les autres pages, dont Projets). */
export const TAB_HREFS = ["/", "/tri", "/a-valider", "/suivi"];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
