import {
  Building2,
  CalendarDays,
  ChartColumn,
  Inbox,
  KeyRound,
  LogOut,
  Map as MapIcon,
  Settings,
  SquareKanban,
  ListChecks,
  Store,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import { signOut } from "@/app/login/actions";
import { Carte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { OuvrirRecherche } from "./ouvrir-recherche";

export const metadata: Metadata = { title: "Chercher" };

// Chercher (onglet de la coque v4) : la recherche existante, puis tous les outils, en attendant l'écran Chercher de la v4.
// Chaque ligne mène à l'écran actuel de cet outil.

type Outil = { href: string; titre: string; detail: string; icone: LucideIcon };

const CHAQUE_JOUR: Outil[] = [
  { href: "/tri", titre: "Tri des chantiers", detail: "Garder ou écarter les nouveaux", icone: ListChecks },
  { href: "/a-valider", titre: "À valider", detail: "Lettres et relances à relire avant l'envoi", icone: Inbox },
  { href: "/suivi", titre: "Suivi des devis", detail: "Devis envoyés, réponses, chantiers signés", icone: SquareKanban },
  { href: "/agenda", titre: "Délais", detail: "Délais d'offre et fins d'enquête", icone: CalendarDays },
];

const DOSSIERS: Outil[] = [
  { href: "/architectes", titre: "Architectes", detail: "Bureaux et personnes à contacter", icone: Building2 },
  { href: "/carte", titre: "Carte des chantiers", detail: "Vaud, Fribourg, Genève, Neuchâtel", icone: MapIcon },
  { href: "/statistiques", titre: "Statistiques", detail: "Envois et résultats", icone: ChartColumn },
  { href: "/entreprises", titre: "Entreprises et prix", detail: "Coordonnées, métiers, listes de prix", icone: Store },
  { href: "/equipe", titre: "Équipe", detail: "Membres et invitations", icone: Users },
  { href: "/parametres", titre: "Réglages", detail: "Affichage, alertes, récapitulatif du matin", icone: Settings },
];

function Lignes({ outils }: { outils: Outil[] }) {
  return outils.map(({ href, titre, detail, icone: Icone }) => (
    <Ligne key={href} href={href} pastille={<Icone />} titre={titre} sousTitre={detail} fleche />
  ));
}

export default function ChercherPage() {
  return (
    <div className="max-w-[640px]">
      <h1 className="px-1 pt-1 text-titre">Chercher</h1>
      <OuvrirRecherche className="mt-3 w-full" />
      <div className="mt-3.5 flex flex-col gap-3.5">
        <Carte titre="Chaque jour">
          <Lignes outils={CHAQUE_JOUR} />
        </Carte>
        <Carte titre="Dossiers et réglages">
          <Lignes outils={DOSSIERS} />
        </Carte>
        <Carte titre="Mon compte">
          <Ligne href="/mot-de-passe" pastille={<KeyRound />} titre="Changer mon mot de passe" fleche />
          <form action={signOut}>
            <Ligne envoi pastille={<LogOut />} titre="Se déconnecter" sousTitre="Sur cet appareil" />
          </form>
        </Carte>
      </div>
    </div>
  );
}
