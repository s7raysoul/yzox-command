import {
  BellRing,
  Building2,
  CalendarDays,
  ChartColumn,
  FilePlus2,
  Inbox,
  KeyRound,
  Layers2,
  ListChecks,
  Mailbox,
  Map as MapIcon,
  ReceiptSwissFranc,
  Search,
  Settings,
  SquareKanban,
  Store,
  Sun,
  Users,
  type LucideIcon,
} from "lucide-react";

// Pages proposées par la palette de recherche (⌘K), avec les mots de la coque v4 : Aujourd'hui, Chantiers, Délais, Réglages.
// Le menu et les onglets de la coque ont leur propre liste (_coque/navigation.ts).

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Mots supplémentaires pour la palette (« accueil » retrouve Aujourd'hui, « projets » retrouve Chantiers). */
  keywords?: string;
};

export const ALL_PAGES: NavItem[] = [
  { href: "/", label: "Aujourd'hui", icon: Sun, keywords: "accueil tableau de bord vue d'ensemble" },
  { href: "/chantiers", label: "Chantiers", icon: Layers2, keywords: "projets mises à l'enquête appels d'offres opportunités gardés contactés devis signés" },
  { href: "/chercher", label: "Chercher", icon: Search, keywords: "outils recherche" },
  { href: "/chantiers?etape=nouveau", label: "Nouveaux chantiers à trier", icon: ListChecks, keywords: "tri trier garder écarter chantiers du jour" },
  { href: "/chantiers?liste=plus_tard", label: "Chantiers mis à plus tard", icon: ListChecks, keywords: "plus tard reportés mis de côté écartés retrouver" },
  { href: "/lettres-et-offres", label: "Vos lettres et offres", icon: Inbox, keywords: "lettres offres relances e-mails envoyer messages relire à valider brouillons" },
  { href: "/chantiers?etape=devis", label: "Vos devis", icon: SquareKanban, keywords: "suivi devis affaires gagnées perdues signés" },
  { href: "/agenda", label: "Délais", icon: CalendarDays, keywords: "agenda échéances calendrier fins d'enquête" },
  { href: "/carte", label: "Carte", icon: MapIcon, keywords: "plan communes" },
  { href: "/architectes", label: "Architectes", icon: Building2, keywords: "bureaux contacts" },
  { href: "/entreprises", label: "Entreprises et prix", icon: Store, keywords: "entreprises sociétés documents prix" },
  { href: "/prix-achat", label: "Prix d'achat fournisseurs", icon: ReceiptSwissFranc, keywords: "achats factures fournisseurs matériel offres" },
  { href: "/statistiques", label: "Statistiques", icon: ChartColumn, keywords: "chiffres résultats" },
  { href: "/equipe", label: "Équipe", icon: Users, keywords: "membres comptes invitations" },
  { href: "/parametres", label: "Réglages", icon: Settings, keywords: "paramètres affichage récapitulatif mon compte déconnexion" },
];

export const PASSWORD_ITEM: NavItem = { href: "/mot-de-passe", label: "Changer mon mot de passe", icon: KeyRound, keywords: "compte sécurité" };

/** Nouveau devis (lot 5) : raccourci de la palette vers la feuille courte du devis, avec ou sans plans (comme le « + »). */
export const NEW_QUOTE_ITEM: NavItem = { href: "/chantiers/devis/nouveau", label: "Nouveau devis", icon: FilePlus2, keywords: "devis plans chiffrage" };

/** Raccourcis proposés par la palette avant toute saisie (tâches du quotidien). */
export const QUICK_ACTIONS: NavItem[] = [
  { href: "/chantiers?etape=nouveau", label: "Trier les chantiers", icon: ListChecks, keywords: "tri garder écarter plus tard chantiers du jour" },
  NEW_QUOTE_ITEM,
  { href: "/lettres-et-offres?famille=lettres_a_relire", label: "Relire les lettres", icon: Inbox, keywords: "valider envoyer e-mails brouillons" },
  { href: "/lettres-et-offres?famille=a_relancer", label: "Voir les relances", icon: BellRing, keywords: "relancer sans réponse permis" },
  { href: "/lettres-a-imprimer", label: "Lettres à imprimer", icon: Mailbox, keywords: "lettres poster imprimer courrier enveloppes" },
];

/** Mots qui trouvent dans la palette les gestes « Travailler pour … » (choix d'entreprise de l'appareil), avec leur nom. */
export const ENTREPRISE_KEYWORDS = "je travaille pour entreprise choisir filtrer";
