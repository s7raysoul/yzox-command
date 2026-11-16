import { Building2, CalendarDays, ChartColumn, Inbox, Map as MapIcon, Settings, UserRound, FileText, Mailbox, Store, Users, type LucideIcon, Contact } from "lucide-react";
import type { Metadata } from "next";
import { Carte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { OuvrirRecherche } from "./ouvrir-recherche";

export const metadata: Metadata = { title: "Chercher" };

// Chercher (onglet de la coque v4) : la recherche existante, puis tous les outils, en attendant l'écran Chercher de la v4.
// Chaque ligne mène à l'écran actuel de cet outil.

type Outil = { href: string; titre: string; detail: string; icone: LucideIcon };

const CHAQUE_JOUR: Outil[] = [
  // Le courrier à poster n'existe encore que sur l'ancien écran du Tri (la nouvelle page de la lettre viendra au lot suivant).
  { href: "/tri/courrier", titre: "Courrier à poster", detail: "Lettres imprimées à poster", icone: Mailbox },
  { href: "/a-valider", titre: "À valider", detail: "Lettres et relances à relire avant l'envoi", icone: Inbox },
  // Lot 5 (choix du patron) : les devis vivent dans Chantiers › Devis, rangés par état ; l'ancien « Suivi des devis » reste
  // dans la palette de recherche.
  { href: "/chantiers?etape=devis", titre: "Vos devis", detail: "À finir, envoyés, signés, perdus", icone: FileText },
  { href: "/agenda", titre: "Délais", detail: "Délais d'offre et fins d'enquête", icone: CalendarDays },
];

const DOSSIERS: Outil[] = [
  { href: "/architectes", titre: "Architectes", detail: "Bureaux et personnes à contacter", icone: Building2 },
  { href: "/clients", titre: "Clients", detail: "Votre carnet : régies, architectes, particuliers", icone: Contact },
  { href: "/carte", titre: "Carte des chantiers", detail: "Vaud, Fribourg, Genève, Neuchâtel", icone: MapIcon },
  { href: "/statistiques", titre: "Statistiques", detail: "Envois et résultats", icone: ChartColumn },
  { href: "/entreprises", titre: "Entreprises et prix", detail: "Coordonnées, métiers, listes de prix", icone: Store },
  { href: "/equipe", titre: "Équipe", detail: "Membres et invitations", icone: Users },
  { href: "/parametres", titre: "Réglages", detail: "Mon compte, affichage, alertes, récapitulatif", icone: Settings },
];

function Lignes({ outils }: { outils: Outil[] }) {
  return outils.map(({ href, titre, detail, icone: Icone }) => (
    <Ligne key={href} href={href} pastille={<Icone />} titre={titre} sousTitre={detail} fleche />
  ));
}

export default function ChercherPage() {
  return (
    // Ordinateur : 1040 px au plus, alignés à gauche sous les pastilles, comme le contenu de l'écran Aujourd'hui de la maquette
    // (phrase et cartes lisibles, jamais étirées sur toute la largeur).
    <div className="space-y-3.5 lg:max-w-[1040px] lg:space-y-6">
      {/* Ordinateur : le titre et la recherche sur une ligne, puis les outils en deux colonnes (comme le tableau de la maquette). */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
        <h1 className="px-1 pt-1 text-titre lg:pt-0">Chercher</h1>
        {/* Sur ordinateur, la recherche est déjà dans l'en-tête. */}
        <OuvrirRecherche className="w-full lg:hidden" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-5">
        <Carte titre="Chaque jour">
          <Lignes outils={CHAQUE_JOUR} />
        </Carte>
        <div className="flex flex-col gap-3.5 lg:gap-5">
          <Carte titre="Dossiers et réglages">
            <Lignes outils={DOSSIERS} />
          </Carte>
          <Carte titre="Mon compte">
            <Ligne href="/parametres#compte" pastille={<UserRound />} titre="Mon compte" sousTitre="Mot de passe, déconnexion" fleche />
          </Carte>
        </div>
      </div>
    </div>
  );
}
