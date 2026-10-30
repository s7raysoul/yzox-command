import {
  BellRing,
  Building2,
  CalendarDays,
  ChartColumn,
  DraftingCompass,
  House,
  Inbox,
  KeyRound,
  LayoutList,
  Map as MapIcon,
  Settings,
  Sparkles,
  SquareKanban,
  Users,
  type LucideIcon,
} from "lucide-react";

// Pages du menu : barre latérale, barre d'onglets du téléphone, menu « Plus » et palette de commandes.

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Mots supplémentaires pour la palette (« tableau de bord » retrouve l'accueil). */
  keywords?: string;
  /** Affiche le nombre d'éléments à valider. */
  badge?: boolean;
};

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Au quotidien",
    items: [
      { href: "/", label: "Accueil", icon: House, keywords: "tableau de bord vue d'ensemble" },
      { href: "/a-valider", label: "À valider", icon: Inbox, badge: true, keywords: "brouillons relances e-mails envoyer" },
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

/** Raccourcis proposés par la palette avant toute saisie (tâches du quotidien). */
export const QUICK_ACTIONS: NavItem[] = [
  { href: "/a-valider", label: "Relire les brouillons", icon: Inbox, keywords: "valider envoyer e-mails" },
  { href: "/a-valider#relances", label: "Voir les relances", icon: BellRing, keywords: "relancer sans réponse permis" },
  { href: "/#opportunites", label: "Voir les nouvelles opportunités", icon: Sparkles, keywords: "projets pertinents semaine" },
];

export const ALL_PAGES: NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), SETTINGS_ITEM];

/** Onglets du bas sur téléphone (le cinquième, « Plus », ouvre les autres pages). */
export const TAB_HREFS = ["/", "/projets", "/a-valider", "/suivi"];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
