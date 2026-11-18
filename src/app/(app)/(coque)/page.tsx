import { lireLesDevisParEtat } from "@/quotes/par-etat";
import { NOM_APPLICATION } from "@/brand/nom";
import { Building2, Plus } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import {
  ajouterJours,
  donneesPhrase,
  vueHorsLettres,
  listeNoms,
  phraseDuMatin,
  detailBloquees,
  manquesDesBloquees,
  montantProvisoire,
  rangerAujourdhui,
} from "@/chantiers/aujourdhui";
import { lireAujourdhui, lireNouveauParEntreprise } from "@/chantiers/lecture";
import { collectionHealth } from "@/collectors/health";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { lireCollecteDuMatin } from "@/jobs/collecte-du-matin";
import { requireUser } from "@/lib/auth";
import { enDernier } from "@/lib/supabase/file-lectures";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayZurich } from "@/lib/format";
import { BoutonLien } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { ColonnesEtapes } from "@/kit/colonnes-etapes";
import { EtatVide } from "@/kit/etat-vide";
import { Lueur } from "@/kit/lueur";
import { SansErreur } from "../shell/sans-erreur";
import { nombresDesChiffres, type NombresDuMatin } from "@/today/nombres-du-matin";
import { getRappels } from "@/today/request";
import { appartient } from "@/chantiers/rail";
import { texteSigneVide } from "@/chantiers/chantiers";
import { formatChf } from "@/offers/outcomes";
import type { Geste } from "@/today/types";
import { CarteADecider, CarteARelire, CarteATrier, ColonneNouveaux, LectureImpossible, TuileDevis } from "./_aujourdhui/a-trier";
import {
  aFaire,
  AussiAFaire,
  CarteARendre,
  ContenuEtape,
  PhraseDuMatin,
  pretsDesChiffres,
  Raccourcis,
  VIDE_COLONNE,
  VosChantiers,
  type EtatCollecte,
  type Noms,
} from "./_aujourdhui/cartes";
import { CollecteArretee } from "./_aujourdhui/collecte-arretee";
import { CarteVosDevis } from "./_aujourdhui/vos-devis";
import { devisDuMatin } from "@/quotes/etat-devis";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { Nouveautes } from "./_aujourdhui/nouveautes";
import { derniereReussie, instantDeLaRequete, raisonDeLEchec } from "@/today/collecte-vue";
import { NouveauParEntreprise } from "./chantiers/par-entreprise";
import { CarteVosLettres } from "./_aujourdhui/vos-lettres";
import { LettresQuiSePreparent } from "./_aujourdhui/lettres-qui-se-preparent";
import { lireAttestationsARenouveler, lireLettresEtOffres } from "@/lettres/lecture";
import { nombresParFamille, texteAttestation } from "@/lettres/vos-lettres";
import { Decisions, type EntrepriseCourte } from "../_decisions/decisions";
import { NOUVEAU_DEVIS } from "../_coque/navigation";
import { BoutonTour } from "../_tour/bouton-tour";
import { nombreDuTour } from "../_tour/tour-du-jour";
import { pourLeJournal } from "@/lib/journal";

// Le modèle « %s — nom de l'application » de la mise en page ne s'applique pas à la page de son propre segment : titre entier.
export const metadata: Metadata = { title: { absolute: `Aujourd'hui — ${NOM_APPLICATION}` } };

/**
 * Aujourd'hui (maquette D). Téléphone, de haut en bas : la date (et la collecte si elle a plus d'un jour), la phrase du matin,
 * « À décider » (appels d'offres qui ferment), « À rendre » (offres gardées), « À relire et envoyer », « À trier » (✕ ✓ sur la
 * ligne, les mieux notés d'abord), « Vos chantiers » (les cinq étapes), « Aussi à faire ». Ordinateur large : la phrase et
 * ses raccourcis à côté des cartes orange, puis le tableau des cinq étapes ; ordinateur moyen : les cartes sur deux colonnes.
 *
 * Deux sources, jamais mêlées. Le rail : une seule lecture de chantiers_page donne ses nombres et ses listes (la phrase, les
 * titres des cartes et les étapes ne peuvent pas se contredire). Le plan du jour (computeDayPlan, lu une fois) : les clients
 * qui ont écrit et « Aussi à faire ». Chaque décision rafraîchit la page (actions du Tri) : tout suit.
 */
export default async function AujourdhuiPage() {
  const { supabase } = await requireUser();
  const [choix, lecture] = await Promise.all([getChoix(), getLectureEntreprises()]);

  // Lecture des entreprises manquée : ce n'est pas « aucune entreprise ».
  if (!lecture.lu) {
    return <LectureImpossible titre="Les entreprises n'ont pas pu être lues" texte="Rien n'est perdu : vérifiez la connexion, puis réessayez." />;
  }
  const actives = lecture.actives;
  if (actives.length === 0) {
    return (
      <Carte className="lg:max-w-[640px]">
        <EtatVide
          icone={Building2}
          titre="Ajoutez vos entreprises"
          action={
            <BoutonLien href="/entreprises/nouvelle" icone={Plus}>
              Ajouter une entreprise
            </BoutonLien>
          }
        >
          Leurs métiers et leurs cantons servent à trier les chantiers.
        </EtatVide>
      </Carte>
    );
  }

  const entreprisesLues = choix ? [choix.id] : null;
  // « Aussi à faire », en bas de l'écran (18.11.2026) : ses lectures (rappels, attestations à renouveler) passent en dernier
  // dans la file et le bloc arrive à sa place quand elles sont faites ; le reste de l'écran ne les attend plus.
  const aussiLu = enDernier(() =>
    Promise.all([
      getRappels().catch((error: unknown) => {
        console.error("Aujourd'hui : rappels", pourLeJournal(error));
        return null;
      }),
      // Lot 4 : les attestations à renouveler ; lecture manquée (null) : les rappels d'avant (documents) restent.
      lireAttestationsARenouveler(supabase, entreprisesLues),
    ]),
  );
  const [rail, sante, reglage, parEntreprise, lettres, devisParEtat, nombreTour] = await Promise.all([
    lireAujourdhui(supabase, choix ? [choix.id] : null).catch((error: unknown) => {
      console.error("Aujourd'hui : lecture des chantiers", pourLeJournal(error));
      return null;
    }),
    collectionHealth(supabase).catch(() => null),
    // Réglage lu avec le client admin (table réservée au serveur) ; illisible, il compte comme « en marche ».
    lireCollecteDuMatin(createAdminClient()),
    // « Toutes » : Nouveau entreprise par entreprise (un appui ouvre la liste de l'entreprise).
    choix ? Promise.resolve([]) : lireNouveauParEntreprise(supabase, actives.map((e) => e.id)),
    // Lot 4 : « Vos lettres et offres » (une seule lecture : ses nombres et ceux de la phrase).
    lireLettresEtOffres(supabase, entreprisesLues),
    // Lot 5 : « Vos devis », de la même lecture que l'étape Devis de Chantiers (listes et nombres ensemble).
    lireLesDevisParEtat(supabase, { companyId: choix?.id ?? null }).catch((error: unknown) => {
      console.error("Aujourd'hui : lecture des devis", pourLeJournal(error));
      return null;
    }),
    // Lot 6 : le nombre de « Faire le tour », lu en même temps que le reste (tour_du_jour, le total seul).
    nombreDuTour(supabase, entreprisesLues),
  ]);
  // Les nombres du matin et l'état de la collecte (la même source que l'alerte et le récapitulatif) : ceux que la lecture
  // « À trier » a déjà rendus avec ses lignes (les nombres de chantiers_chiffres, pour les mêmes entreprises), sans les relire.
  let nombres: NombresDuMatin | null = null;
  try {
    nombres = rail ? nombresDesChiffres(rail.chiffresBruts) : null;
  } catch (error) {
    console.error("Aujourd'hui : nombres du matin", pourLeJournal(error));
  }
  const collecteArretee = !reglage.active || nombres?.collecte === "arretee";

  if (!rail) {
    return (
      <LectureImpossible
        titre="Les chantiers n'ont pas pu être lus"
        texte="L'écran ne peut pas dire ce qui vous attend tant que la lecture n'a pas réussi. Rien n'est perdu : réessayez dans un instant."
      />
    );
  }

  const { jour, chiffres: c } = rail;
  const vue = rangerAujourdhui(rail);
  const entreprises: EntrepriseCourte[] = actives.map((e) => ({
    id: e.id,
    court: nomCourt({ name: e.name, short_name: e.short_name }),
    nom: e.name,
    material: e.material,
  }));
  const court = new Map(entreprises.map((e) => [e.id, e.court]));
  const noms: Noms = (ids) => listeNoms(ids.flatMap((id) => (court.has(id) ? [court.get(id)!] : [])));
  const entrepriseChoisie = choix ? (court.get(choix.id) ?? null) : null;

  const phrases = phraseDuMatin(
    // La phrase courte (G14) : ce qui presse aujourd'hui, deux phrases au plus ; les notes de Nouveau sont dans son bloc.
    { ...donneesPhrase(jour, c, vue, { entreprise: entrepriseChoisie, lettres: lettres ? nombresParFamille(lettres) : null, lignesLettres: lettres }),
      // Lot 5 : les devis de la même lecture que « Vos devis » (et « Est-il parti ? »), les mêmes nombres.
      devis: devisParEtat && !devisParEtat.erreur ? devisDuMatin(devisParEtat) : null,
      court: true,
    },
  );
  // Les lettres (prêtes, bloquées) et les relances sont dans « Vos lettres et offres » quand elle a été lue : « À relire et
  // envoyer » ne garde que les clients, les devis et les questions (jamais deux nombres pour les mêmes lettres).
  // Une offre déjà dans « Vos lettres et offres » (offres à préparer) n'apparaît pas une seconde fois par ses questions (G13).
  // Étape 7 : les relances des devis et des messages communs restent (la famille « À relancer » ne compte que les lettres et les
  // offres) ; la phrase du haut compte les mêmes lignes (vueHorsLettres).
  const hors = lettres ? vueHorsLettres(vue, lettres) : null;
  // Lot 5 : les devis (à finir, à relancer, questions de clients) ont leur carte « Vos devis » ; « À relire et envoyer » ne les
  // compte plus (un seul nombre par sujet). Les relances des devis sont les lignes du rail qui portent un devis.
  const relancesDevis = (hors?.relances ?? vue.relances).filter((l) => Boolean(l.quoteId));
  const relancesAutres = (hors?.relances ?? vue.relances).filter((l) => !l.quoteId);
  const tousItems = aFaire({ devis: [], prets: vue.prets, questions: hors?.questions ?? vue.questions, relances: relancesAutres }, jour, noms);
  const items = lettres ? tousItems.filter((a) => a.icone !== "pret") : tousItems;
  const manquesLu = manquesDesBloquees(vue.enAttente);
  // Sous « 9 lettres et offres bloquées » : la phrase qui la relie à la bannière des Gardés (« Dont 5 offres qui attendent vos
  // coordonnées… »), B3.
  const manques = detailBloquees(vue.enAttente);
  // Une seule lecture par nombre : les devis de la base, les questions et les relances des lignes montrées (hors lettres).
  const prets = hors
    ? hors.questions.length + relancesAutres.length
    : Math.max(0, pretsDesChiffres(c) - c.devisAEnvoyer - c.devisACompleter - relancesDevis.length);
  const vosDevis = <CarteVosDevis devis={devisParEtat} jour={jour} noms={noms} />;
  const bloquees = lettres ? 0 : c.enAttenteInfos;
  // Huit lignes à trier : trois montrées (téléphone et ordinateur), et de quoi combler quand une ligne décidée part.
  const aTrier = vue.aTrier.slice(0, 8);
  const aRendre = c.offresGardeesARendre;

  // L'instant de la requête, lu une fois : la collecte du matin le compare à son heure prévue (src/today/collecte-vue.ts).
  const instant = instantDeLaRequete();
  // Collecte en retard : la dernière réussie date d'avant hier (plus d'un jour) ; lecture manquée : on dit qu'on ne sait pas.
  const derniere = sante?.lastSuccessAt ? todayZurich(new Date(sante.lastSuccessAt)) : null;
  // Collecte du matin arrêtée : son retard est attendu, la ligne « La collecte automatique est arrêtée » le dit déjà.
  const collecte: EtatCollecte =
    sante === null
      ? { inconnue: true }
      : !collecteArretee && (derniere === null || derniere < ajouterJours(jour, -1))
        ? { derniere }
        : null;
  // « Complétez les coordonnées » ne se répète pas quand les lettres bloquées le disent déjà.
  const sansCoordonnees = c.enAttenteInfos > 0 && Boolean(manquesLu?.includes("vos coordonnées"));

  // « Aussi à faire » arrive à sa place, en bas (rien ne bouge au-dessus). Si la réponse est coupée avant lui, il est absent,
  // et le reste de l'écran reste (SansErreur).
  const aussiAFaire = (
    <SansErreur>
      <Suspense fallback={null}>
        <AussiAFaireLu lecture={aussiLu} jour={jour} sansCoordonnees={sansCoordonnees} />
      </Suspense>
    </SansErreur>
  );

  const etape = (code: "garde" | "contacte" | "signe") =>
    c.etapes[code] > 0 ? <ContenuEtape etape={code} nombre={c.etapes[code]} lignes={vue.parEtape[code]} noms={noms} /> : undefined;
  const devisMontres = vue.parEtape.devis.slice(0, 4);
  const devisAutres = Math.max(0, c.etapes.devis - devisMontres.length);
  const lienDevis = (l: (typeof devisMontres)[number]) =>
    l.quoteId ? lienDuDevis(l.quoteId, "accueil") : l.projectId ? `/chantiers/${l.projectId}?depuis=accueil` : "/chantiers?etape=devis";

  return (
    // L'entreprise affichée va au module des décisions : la mise de côté en bloc lit la même liste que celle comptée ici.
    <Decisions key={choix?.id ?? "toutes"} jour={jour} entreprises={entreprises} entrepriseChoisie={entrepriseChoisie} idEntrepriseChoisie={choix?.id ?? null}>
      <Lueur />
      <div className="flex flex-col gap-3.5 lg:gap-6">
        {collecteArretee && <CollecteArretee />}
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(380px,460px)] xl:items-start xl:gap-8">
          <div>
            <PhraseDuMatin jour={jour} phrases={phrases} collecte={collecte} nouveautes={nombres ? <Nouveautes
                    nombres={nombres}
                    reglage={{
                      active: reglage.active,
                      derniereReussie: derniereReussie(nombres.derniereCollecte, sante?.lastSuccessAt),
                      raisonEchec: sante ? raisonDeLEchec([...sante.lastRuns.values()], instant) : null,
                      changeeLe: reglage.changeeLe ?? null,
                    }}
                    maintenant={instant}
                  /> : null} />
            {/* Lot 6 : « Faire le tour », facultatif, sous la phrase (maquette D) ; le nombre de la base, celui de l'écran du tour. */}
            <BoutonTour nombre={nombreTour ?? { bons: 0, malNotes: 0 }} jour={todayZurich()} choix={choix?.id ?? null} />
            {/* Ordinateur large : ce qui est prêt en raccourcis sous la phrase (place de « Faire le tour » en tête, lot 6). */}
            <div className="hidden xl:block">
              <Raccourcis items={items} prets={prets} enAttente={bloquees} manques={manques} />
            </div>
            {/* Ordinateur large (contrôle d'ensemble, G9) : sous la phrase, ce qui est à vous (devis, lettres) ; à droite, ce qui
                ferme (appels d'offres, offres à rendre). La moitié gauche ne reste plus vide sous « Faire le tour ». */}
            <div className="mt-6 hidden flex-col gap-3.5 xl:flex">
              <LettresQuiSePreparent dejaLa={(lettres ?? []).flatMap((l) => (l.project_id ? [l.project_id] : []))} />
              {vosDevis}
              <CarteVosLettres lignes={lettres} jour={jour} />
            </div>
          </div>
          <div className="hidden flex-col gap-3.5 xl:flex">
            <CarteADecider jour={jour} nombre={c.offresADecider} lignes={vue.aDecider} />
            <CarteARendre jour={jour} nombre={aRendre} lignes={vue.aRendre} noms={noms} />
          </div>
        </div>

        {/* Téléphone (une colonne) et ordinateur moyen (deux colonnes). */}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-2 lg:gap-5 xl:hidden">
          <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
            {/* Lot 4 : juste sous la phrase, au-dessus du pli (variante 1 choisie par le patron). */}
            <LettresQuiSePreparent dejaLa={(lettres ?? []).flatMap((l) => (l.project_id ? [l.project_id] : []))} />
            {vosDevis}
            <CarteVosLettres lignes={lettres} jour={jour} />
            <CarteADecider jour={jour} nombre={c.offresADecider} lignes={vue.aDecider} />
            <CarteARendre jour={jour} nombre={aRendre} lignes={vue.aRendre} noms={noms} />
            <CarteARelire clients={[]} items={items} prets={prets} enAttente={bloquees} manques={manques} />
          </div>
          <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
            <NouveauParEntreprise
              lignes={parEntreprise}
              entreprises={entreprises.map((e) => ({ id: e.id, court: e.court, nom: e.nom ?? e.court }))}
              href={(id) => `/chantiers?etape=nouveau&entreprise=${id}`}
              className="px-1"
            />
            <CarteATrier jour={jour} aTrier={c.aTrier} nouveau={c.etapes.nouveau} aDecider={c.offresADecider} lignes={aTrier} />
            {/* Les étapes et leurs nombres, sans phrase de plus (« Nouveau 1251 : 16 appels d'offres… » redisait la carte du dessus). */}
            <VosChantiers chiffres={c} detail={null} />
            {aussiAFaire}
          </div>
        </div>

        {/* Ordinateur large : les cinq étapes en colonnes. */}
        <ColonnesEtapes
          className="hidden xl:block"
          colonnes={[
            {
              nombre: c.etapes.nouveau,
              contenu:
                c.etapes.nouveau > 0 ? (
                  <ColonneNouveaux jour={jour} aTrier={c.aTrier} detail="Les mieux notés d'abord." lignes={aTrier} />
                ) : undefined,
              vide: VIDE_COLONNE.nouveau,
            },
            { nombre: c.etapes.garde, contenu: etape("garde"), vide: VIDE_COLONNE.garde },
            { nombre: c.etapes.contacte, contenu: etape("contacte"), vide: VIDE_COLONNE.contacte },
            {
              nombre: c.etapes.devis,
              contenu: c.etapes.devis > 0 && (
                <>
                  {devisMontres.map((l) => (
                    <TuileDevis
                      key={l.cle}
                      l={l}
                      href={lienDevis(l)}
                      qui={noms(l.entreprises)}
                      montant={l.devis?.ht != null ? montantProvisoire(formatChf(l.devis.ht), appartient(l, "devis_a_completer")) : null}
                    />
                  ))}
                  {devisAutres > 0 && (
                    <LienCarte href="/chantiers?etape=devis" className="min-h-12 justify-start px-1.5 text-[15px]">
                      {devisAutres === 1 ? "Et 1 autre" : `Et ${devisAutres} autres`}
                    </LienCarte>
                  )}
                  <LienCarte href={NOUVEAU_DEVIS.href} className="min-h-12 justify-start px-1.5 text-[15px]">
                    {NOUVEAU_DEVIS.labelLong}
                  </LienCarte>
                </>
              ),
              vide: VIDE_COLONNE.devis,
            },
            { nombre: c.etapes.signe, contenu: etape("signe"), vide: { titre: VIDE_COLONNE.signe.titre, texte: texteSigneVide(vue.parEtape.devis) } },
          ]}
        />
        <div className="hidden xl:block xl:max-w-[720px]">
          {aussiAFaire}
        </div>
      </div>
    </Decisions>
  );
}

/**
 * « Aussi à faire », à l'arrivée de ses lectures. Rappels de l'ancien calcul (autre source) : documents, coordonnées, suites
 * à donner, que le rail ne porte pas (les clients qui attendent une réponse viennent du rail : pas de doublon). L'attestation
 * qui expire le plus tôt, en une ligne (attestations_a_renouveler) ; lecture manquée : les rappels d'avant (documents) restent.
 */
async function AussiAFaireLu({
  lecture,
  jour,
  sansCoordonnees,
}: {
  lecture: Promise<[Geste[] | null, Awaited<ReturnType<typeof lireAttestationsARenouveler>>]>;
  jour: string;
  sansCoordonnees: boolean;
}) {
  const [rappels, attestations] = await lecture;
  const attestation =
    attestations && attestations.length > 0
      ? {
          texte: texteAttestation(attestations[0], jour) + (attestations.length > 1 ? ` (et ${attestations.length - 1} autre${attestations.length > 2 ? "s" : ""})` : ""),
          href: `/entreprises/${attestations[0].entreprise}#documents`,
        }
      : null;
  return <AussiAFaire gestes={rappels ?? []} erreur={rappels === null} sansCoordonnees={sansCoordonnees} attestation={attestations === null ? undefined : attestation} />;
}
