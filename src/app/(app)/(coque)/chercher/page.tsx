import {
  Building2,
  Landmark,
  CalendarDays,
  ChartColumn,
  Contact,
  FileText,
  Mail,
  Map as MapIcon,
  Printer,
  ReceiptSwissFranc,
  Scale,
  SearchX,
  Settings,
  Store,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import { titreAffiche } from "@/chantiers/aujourdhui";
import { lienChantier, nomLigne, titreEtat } from "@/chantiers/chantiers";
import { FAMILLES, rechercheValable, type Famille } from "@/chantiers/lecture";
import { adresseCommune, aLaCommune, communesCherchees, motTermine } from "@/chantiers/commune";
import { communeLue } from "@/chantiers/rail";
import { chercherPour, lireChantiers, type ChantierParCle, type FamilleLue, type Resultat } from "@/chantiers/lecture-recherche";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { estAdministrateur } from "../../_devis-a-comparer-ecrans/administrateur";
import { BoutonLien } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { LigneSuivi } from "@/kit/ligne-suivi";
import { ChampChercher } from "./champ-chercher";
import {
  adresseChercher,
  adresseDuDetail,
  compteurFamille,
  detailEnClair,
  LIMITE,
  LIMITE_PLUS,
  lienResultat,
  ordreDesFamilles,
  nomsEntreprises,
  objetLettre,
  ouverture,
  resteAVoir,
  resteFamille,
  rienTrouve,
  sorteLettre,
  texteCherche,
  TITRES,
} from "./resultats";
import { pourLeJournal } from "@/lib/journal";
import { texteDeLecture } from "@/lib/supabase/base-occupee";

export const metadata: Metadata = { title: "Chercher" };

// Chercher (onglet de la coque v4, maquette D, lot 7a). On vient y retrouver un chantier, un architecte, un client, une lettre
// ou un devis : un champ, et les résultats rangés par famille juste dessous, sur la page même (l'adresse garde le texte : le
// retour d'un chantier retrouve les mêmes résultats). Sans texte : les outils (Délais, Carte, Statistiques…).
//
// Une seule lecture fait les résultats (recherche_generale) ; l'étape de chaque chantier trouvé vient de sa ligne du rail
// (chantiers_page p_cles, deux lectures en tout), pour l'entreprise choisie en haut. Chaque famille dit son total, rendu par
// la base (« 6 sur 57 »).

type Outil = { href: string; titre: string; detail: string; icone: LucideIcon };

const OUTILS: Outil[] = [
  { href: "/agenda", titre: "Délais", detail: "Délais d'offre et fins d'enquête", icone: CalendarDays },
  { href: "/architectes", titre: "Architectes", detail: "Bureaux et personnes à contacter", icone: Building2 },
  { href: "/clients", titre: "Clients", detail: "Vos clients et leurs devis", icone: Contact },
  { href: "/carte", titre: "Carte des chantiers", detail: "Vaud, Fribourg, Genève, Neuchâtel", icone: MapIcon },
  { href: "/statistiques", titre: "Statistiques", detail: "Gardés, contactés, signés", icone: ChartColumn },
  { href: "/entreprises", titre: "Entreprises et prix", detail: "Coordonnées, métiers, prix posés", icone: Store },
  // Lot « prix-achat » : juste sous les prix des entreprises, à part (jamais mêlés).
  { href: "/prix-achat", titre: "Prix d'achat", detail: "Matériel payé aux fournisseurs, pour tout le groupe", icone: ReceiptSwissFranc },
  { href: "/parametres", titre: "Réglages", detail: "Mon compte, alertes, affichage", icone: Settings },
];

// Lot « devis reçus » : juste sous « Prix d'achat », pour les administrateurs seulement (décision du patron du 11.12.2026).
const DEVIS_A_COMPARER: Outil = { href: "/a-comparer", titre: "Devis à comparer", detail: "Le devis d'une autre entreprise face à vos prix", icone: Scale };

/** Les outils que ce membre voit : « Devis à comparer » sous « Prix d'achat », pour un administrateur. */
const outilsPour = (administrateur: boolean) =>
  administrateur ? OUTILS.flatMap((o) => (o.href === "/prix-achat" ? [o, DEVIS_A_COMPARER] : [o])) : OUTILS;

// Écrans qui servent moins souvent, gardés à portée (ils étaient sur l'ancienne page Chercher).
const AUSSI: Outil[] = [
  { href: "/lettres-a-imprimer", titre: "Lettres à imprimer", detail: "Les lettres qui partent par la poste", icone: Printer },
  { href: "/lettres-et-offres", titre: "Vos lettres et offres", detail: "À relire, à relancer, avant qu'elles partent", icone: Mail },
  // Lot 5 (choix du patron) : les devis vivent dans Chantiers › Devis, rangés par état.
  { href: "/chantiers?etape=devis", titre: "Vos devis", detail: "À finir, envoyés, signés, perdus", icone: FileText },
  { href: "/equipe", titre: "Équipe", detail: "Membres et invitations", icone: Users },
];

function Outils({ outils }: { outils: Outil[] }) {
  // Le détail en entier, sur deux lignes s'il le faut (contrôle d'ensemble, D15 : « avant qu'elles p… » était coupé).
  return outils.map(({ href, titre, detail, icone: Icone }) => <Ligne key={href} href={href} pastille={<Icone />} titre={titre} sousTitre={detail} sousTitreEntier fleche />);
}

type Lecture =
  | {
      ok: true;
      groupes: Record<Famille, FamilleLue>;
      devisIllisibles: boolean;
      /** null : les étapes n'ont pas pu être lues (les chantiers restent, sans étape). */
      chantiers: Map<string, ChantierParCle> | null;
      entrepriseDesDevis: Map<string, string>;
    }
  | { ok: false; erreur: unknown };

/**
 * Les résultats pour l'entreprise choisie (la base filtre clients, lettres et devis avant le classement, et rend le total de
 * chaque famille), l'étape de chaque chantier trouvé, et l'entreprise du dernier devis de chaque client.
 */
async function lire(texte: string, limite: number, entreprise: string | null): Promise<Lecture> {
  const { supabase } = await requireUser();
  let groupes: Record<Famille, FamilleLue>;
  try {
    groupes = await chercherPour(supabase, texte, limite, entreprise ? [entreprise] : null);
  } catch (error) {
    console.error("Chercher : recherche", pourLeJournal(error));
    return { ok: false, erreur: error };
  }
  const projets = groupes.chantier.lignes.map((r) => r.projectId ?? r.id);
  const clients = groupes.client.lignes.map((r) => r.id);
  const [lus, devis] = await Promise.all([
    // Deux lectures en tout (chantiers_page p_cles) : l'entreprise choisie, puis toutes pour ceux qui ne la concernent pas.
    // Une lecture ratée garde les résultats tels que la recherche les rend (sans étape) : jamais une étape devinée.
    lireChantiers(supabase, projets, entreprise ? [entreprise] : null).catch((error: unknown) => {
      console.error("Chercher : étapes des chantiers", pourLeJournal(error));
      return null;
    }),
    clients.length > 0
      ? supabase.from("quotes").select("id, company_id").in("id", clients)
      : Promise.resolve({ data: [] as { id: string; company_id: string }[], error: null }),
  ]);
  return {
    ok: true,
    groupes,
    // Les devis des clients n'ont pas pu être lus : leurs lignes restent, sans lien, et la carte le dit.
    devisIllisibles: Boolean(devis.error),
    chantiers: lus,
    entrepriseDesDevis: new Map((devis.data ?? []).map((d) => [d.id, d.company_id])),
  };
}

export default async function ChercherPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; plus?: string | string[] }>;
}) {
  const recherche = await searchParams;
  const texte = texteCherche(recherche.q);
  const plus = recherche.plus === "1";
  const valable = rechercheValable(texte);

  return (
    // Ordinateur : 1040 px au plus, alignés à gauche, comme le contenu d'Aujourd'hui (jamais étirés sur toute la largeur).
    <div className="space-y-3.5 lg:max-w-[1040px] lg:space-y-6">
      <h1 className="px-1 pt-1 text-titre lg:pt-0">Chercher</h1>
      <ChampChercher depart={texte} className="lg:max-w-[640px]" />
      {valable ? (
        <Resultats texte={texte} plus={plus} />
      ) : (
        <>
          {texte && <p className="px-1 text-courant text-encre-2">Tapez au moins deux lettres.</p>}
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-5">
            <Carte>
              <Outils outils={outilsPour(await estAdministrateur())} />
            </Carte>
            <Carte titre="Aussi">
              <Outils outils={AUSSI} />
            </Carte>
          </div>
        </>
      )}
    </div>
  );
}

async function Resultats({ texte, plus }: { texte: string; plus: boolean }) {
  const limite = plus ? LIMITE_PLUS : LIMITE;
  const [choix, lecture] = await Promise.all([getChoix(), getLectureEntreprises()]);
  const noms = new Map(lecture.actives.map((e) => [e.id, nomCourt({ name: e.name, short_name: e.short_name })]));
  const entrepriseChoisie = choix ? (noms.get(choix.id) ?? null) : null;
  const lu = await lire(texte, limite, choix?.id ?? null);

  if (!lu.ok) {
    return (
      <Carte className="lg:max-w-[640px]">
        <EtatVide
          icone={SearchX}
          titre="La recherche n'a pas abouti"
          action={
            <BoutonLien href={adresseChercher(texte, plus)} variante="secondaire">
              Réessayer
            </BoutonLien>
          }
        >
          {texteDeLecture(lu.erreur, "Rien n'est perdu : vérifiez la connexion, puis réessayez.")}
        </EtatVide>
      </Carte>
    );
  }

  const { groupes } = lu;
  if (rienTrouve(groupes)) {
    return (
      <div className="space-y-3.5 lg:space-y-5">
      <Carte className="lg:max-w-[640px]">
        {/* Espaces insécables dans les guillemets : « Toutes » ne se coupe jamais en fin de ligne. */}
        <EtatVide icone={SearchX} titre={`Rien pour « ${texte} »`}>
          {entrepriseChoisie
            ? `Aucun chantier ni architecte à ce nom, et aucun client, lettre ou devis de ${entrepriseChoisie}. Choisissez « Toutes » en haut pour chercher aussi chez les autres entreprises.`
            : "Essayez une commune, le nom d'un bureau ou d'un client, ou un numéro de devis."}
        </EtatVide>
      </Carte>
      {/* Un architecte qui n'est pas encore au carnet : la ligne qui mène au registre du commerce (aucune lecture ici). */}
      <ChercherDansLeRegistre texte={texte} />
      {/* Les prix d'achat ne sont pas cherchés ici : la ligne qui y mène, avec le même texte. */}
      <ChercherDansLesPrixDAchat texte={texte} />
      </div>
    );
  }

  // Un numéro de devis (« 2026-001 ») : les devis d'abord ; sinon l'ordre de la lecture (ordreDesFamilles).
  const familles = ordreDesFamilles(texte, FAMILLES.filter((f) => groupes[f].lignes.length > 0));
  const premiere = familles[0] === "devis" ? "devis" : "chantier";

  return (
    <div className="space-y-3.5 lg:space-y-5">
      {/* On sait toujours pour qui on regarde : clients, lettres et devis de l'entreprise choisie ; les chantiers de toutes, avec
          leur étape pour elle. */}
      {entrepriseChoisie && (
        <p className="px-1 text-courant text-encre-2">
          Clients, lettres et devis de <b className="font-bold text-encre">{entrepriseChoisie}</b>. Les chantiers sont tous là, avec leur étape pour elle.
        </p>
      )}
      {/* Ordinateur : les chantiers à gauche, les autres familles empilées à droite (jamais de trou entre deux cartes). */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-5">
        {/* Ordinateur : la première famille à gauche (les chantiers, ou les devis pour un numéro de devis), les autres à droite. */}
        {[familles.filter((f) => f === premiere), familles.filter((f) => f !== premiere)]
          .filter((colonne) => colonne.length > 0)
          .map((colonne) => (
            <div key={colonne[0]} className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
              {colonne.map((f) => (
                <Carte key={f} titre={TITRES[f]} compteur={compteurFamille(groupes[f].lignes.length, groupes[f].total)}>
                  {/* La commune tapée : la liste de tous ses chantiers, une par canton (Cressier NE, Cressier FR). */}
                  {f === "chantier" &&
                    communesCherchees(texte, groupes.chantier.lignes).map((c) => (
                      <LienCarte key={`${c.canton}:${c.commune}`} href={adresseCommune(c.commune, c.canton)} className="justify-start px-[18px]">
                        {`Tous les chantiers ${aLaCommune(c.commune)} (${c.canton})`}
                      </LienCarte>
                    ))}
                  {groupes[f].lignes.map((r) => (
                    <LigneResultat key={`${f}:${r.id}`} r={r} lu={lu} noms={noms} entrepriseChoisie={entrepriseChoisie} />
                  ))}
                  {f === "chantier" && lu.chantiers === null && (
                    <p role="status" className="px-[18px] pt-1 pb-2 text-second font-semibold text-erreur">
                      Les étapes de ces chantiers n&apos;ont pas pu être lues. Rechargez la page pour réessayer.
                    </p>
                  )}
                  {f === "client" && lu.devisIllisibles && (
                    <p role="status" className="px-[18px] pt-1 pb-2 text-second font-semibold text-erreur">
                      Les devis de ces clients n&apos;ont pas pu être ouverts. Rechargez la page pour réessayer.
                    </p>
                  )}
                  {groupes[f].total > groupes[f].lignes.length && (
                    <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">{resteFamille(groupes[f].lignes.length, groupes[f].total, plus)}</p>
                  )}
                </Carte>
              ))}
            </div>
          ))}
      </div>
      {!plus && resteAVoir(groupes) && (
        <Carte className="lg:max-w-[640px]">
          <LienCarte href={adresseChercher(texte, true)} scroll={false}>
            Voir plus de résultats
          </LienCarte>
        </Carte>
      )}
      <ChercherDansLesPrixDAchat texte={texte} />
    </div>
  );
}

/**
 * Le registre du commerce n'est pas lu ici (aucune lecture de plus) : une ligne mène à l'écran Architectes, où le nom tapé est
 * cherché dans le carnet puis dans le registre.
 */
function ChercherDansLeRegistre({ texte }: { texte: string }) {
  return (
    <Carte className="lg:max-w-[640px]">
      <Ligne href={`/architectes?q=${encodeURIComponent(texte)}`} pastille={<Landmark />} titre={`Chercher « ${texte} » dans le registre du commerce`} titreSurDeuxLignes fleche />
    </Carte>
  );
}

/**
 * Les prix d'achat ne sont pas lus ici (aucune lecture lourde de plus) : une ligne mène à leur liste, avec la même recherche.
 */
function ChercherDansLesPrixDAchat({ texte }: { texte: string }) {
  return (
    <Carte className="lg:max-w-[640px]">
      <Ligne href={`/prix-achat?q=${encodeURIComponent(texte)}`} pastille={<ReceiptSwissFranc />} titre={`Chercher « ${texte} » dans les prix d'achat`} titreSurDeuxLignes fleche />
    </Carte>
  );
}

function LigneResultat({
  r,
  lu,
  noms,
  entrepriseChoisie,
}: {
  r: Resultat;
  lu: Extract<Lecture, { ok: true }>;
  noms: Map<string, string>;
  entrepriseChoisie: string | null;
}) {
  switch (r.famille) {
    case "chantier": {
      const chantier = lu.chantiers?.get(r.projectId ?? r.id) ?? null;
      if (chantier) {
        const l = chantier.ligne;
        const etat = chantier.horsChoix
          ? `Pas pour ${entrepriseChoisie ?? "cette entreprise"}`
          : titreEtat(l, nomsEntreprises(l.entreprises, noms) ?? "");
        return (
          <LigneSuivi
            lieu={nomLigne(l)}
            canton={l.sorte === "devis_plans" ? null : l.canton}
            objet={titreAffiche(l)}
            etat={{ texte: etat, ton: l.etape === "signe" && !chantier.horsChoix ? "pret" : "neutre" }}
            href={lienChantier(l, "recherche") ?? lienResultat(r)}
          />
        );
      }
      // Sur aucune liste : la commune en tête et ce qui se fait dessous, comme les autres lignes (un titre long en tête
      // repoussait la flèche sur sa propre ligne). Étapes bien lues et chantier absent : il est terminé sans décision (la liste
      // de sa commune le dit avec les mêmes mots) ; lecture manquée : rien n'est dit de son état. L'adresse sous le titre :
      // deux chantiers au même titre (Rue des Prélards 5E, 5F) ne se ressemblent plus.
      const adresse = adresseDuDetail(r.detail);
      const objet =
        r.commune && r.titre ? (
          adresse ? (
            <>
              <span className="line-clamp-2">{r.titre}</span>
              <span className="block truncate">{adresse}</span>
            </>
          ) : (
            r.titre
          )
        ) : (
          detailEnClair(r.detail)
        );
      return (
        <LigneSuivi
          lieu={(r.commune && communeLue(r.commune)) || r.titre || "Chantier"}
          canton={r.canton}
          objet={objet}
          objetEntier={Boolean(r.commune && r.titre && adresse)}
          etat={lu.chantiers ? { texte: motTermine(r.sorte ?? ""), ton: "neutre" } : null}
          href={lienResultat(r)}
        />
      );
    }
    case "architecte":
      return <Ligne pastille={<Building2 />} titre={r.titre} titreSurDeuxLignes sousTitre={detailEnClair(r.detail)} sousTitreLong {...ouverture(lienResultat(r))} />;
    case "client":
      return (
        <Ligne
          pastille={<UserRound />}
          // Un nom saisi avec un tiret de trop à la fin (« Kuntzer - ») se lit sans lui.
          titre={r.titre.replace(/\s*[-–—]\s*$/, "") || r.titre}
          titreSurDeuxLignes
          sousTitre={[detailEnClair(r.detail), entrepriseChoisie ? null : nomsEntreprises(r.entreprises, noms)].filter(Boolean).join(", ")}
          {...ouverture(lienResultat(r, lu.entrepriseDesDevis.get(r.id) ?? null))}
        />
      );
    case "lettre":
      return (
        <Ligne
          pastille={<Mail />}
          titre={objetLettre(r.titre)}
          titreSurDeuxLignes
          sousTitreLong
          sousTitre={[sorteLettre(r.sorte), entrepriseChoisie ? null : nomsEntreprises(r.entreprises, noms), detailEnClair(r.detail)].filter(Boolean).join(", ")}
          {...ouverture(lienResultat(r))}
        />
      );
    case "devis":
      return (
        <Ligne
          pastille={<FileText />}
          titre={r.titre || "Devis"}
          titreSurDeuxLignes
          sousTitreLong
          sousTitre={[detailEnClair(r.detail), entrepriseChoisie ? null : nomsEntreprises(r.entreprises, noms)].filter(Boolean).join(", ")}
          {...ouverture(lienResultat(r))}
        />
      );
  }
}
