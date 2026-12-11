import { lireLesDevisParEtat } from "@/quotes/par-etat";
import { NOM_APPLICATION } from "@/brand/nom";
import { Building2, FilePlus2, Plus, Scale } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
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
import { lignesADecider, lireNouveauParEntreprise } from "@/chantiers/lecture";
import { collectionHealth, sourcesPartiellesDuJour } from "@/collectors/health";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { lireCollecteDuMatin } from "@/jobs/collecte-du-matin";
import { getProfile, requireUser } from "@/lib/auth";
import { enDernier } from "@/lib/supabase/file-lectures";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayZurich } from "@/lib/format";
import { BoutonLien } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { ColonnesEtapes } from "@/kit/colonnes-etapes";
import { EtatVide } from "@/kit/etat-vide";
import { Lueur } from "@/kit/lueur";
import { nombresDesChiffres, type NombresDuMatin } from "@/today/nombres-du-matin";
import { getAccueil, getRappels } from "@/today/request";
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
  EnTeteDuMatin,
  pretsDesChiffres,
  Raccourcis,
  TitreDuMatin,
  VIDE_COLONNE,
  VosChantiers,
  type EtatCollecte,
  type Noms,
} from "./_aujourdhui/cartes";
import { Attente, AttenteCarte, AttenteComme, AttentePhrase, AttenteTitre, AttenteTuiles, Bloc, LIGNE_A_DECIDER } from "./_aujourdhui/bloc";
import { CollecteArretee } from "./_aujourdhui/collecte-arretee";
import { CarteVosDevis } from "./_aujourdhui/vos-devis";
import { devisDuMatin } from "@/quotes/etat-devis";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { Nouveautes } from "./_aujourdhui/nouveautes";
import { derniereReussie, instantDeLaRequete, raisonDeLEchec } from "@/today/collecte-vue";
import { NouveauParEntreprise } from "./chantiers/par-entreprise";
import { CarteVosLettres } from "./_aujourdhui/vos-lettres";
import { LettresQuiSePreparent } from "./_aujourdhui/lettres-qui-se-preparent";
import { nombresParFamille, texteAttestation } from "@/lettres/vos-lettres";
import { Decisions, type EntrepriseCourte } from "../_decisions/decisions";
import { COMPARER_UN_DEVIS, NOUVEAU_DEVIS } from "../_coque/navigation";
import { estAdministrateur } from "../_devis-a-comparer-ecrans/administrateur";
import { BoutonTour } from "../_tour/bouton-tour";
import { TOUR_LIMITE_DEFAUT } from "@/chantiers/lecture-tour";
import { pourLeJournal } from "@/lib/journal";
import { texteDeLecture } from "@/lib/supabase/base-occupee";
import { pushConfigured } from "@/push/send";
import { COOKIE_ALERTES_ACCUEIL, lireMemoireAccueil } from "../_alertes/etat";
import { AlertesAccueil } from "./_aujourdhui/alertes-accueil";

// Le modèle « %s — nom de l'application » de la mise en page ne s'applique pas à la page de son propre segment : titre entier.
export const metadata: Metadata = { title: { absolute: `Aujourd'hui — ${NOM_APPLICATION}` } };

/**
 * Aujourd'hui (maquette D). Téléphone, de haut en bas : la date (et la collecte si elle a plus d'un jour), la phrase du matin,
 * « À décider » (appels d'offres qui ferment), « À rendre » (offres gardées), « À relire et envoyer », « À trier » (✕ ✓ sur la
 * ligne, les mieux notés d'abord), « Vos chantiers » (les cinq étapes), « Aussi à faire ». Ordinateur large : la phrase et
 * ses raccourcis à côté des cartes orange, puis le tableau des cinq étapes ; ordinateur moyen : les cartes sur deux colonnes.
 *
 * Deux sources, jamais mêlées. Le rail : la lecture « À trier » donne ses nombres, les listes donnent ses lignes (la phrase,
 * les titres des cartes et les étapes ne peuvent pas se contredire). Le plan du jour (computeRappels, lu une fois) : « Aussi
 * à faire ». Chaque décision rafraîchit la page (actions du Tri) : tout suit.
 *
 * Une seule lecture lourde (19.11.2026 : la fonction accueil de la base, src/chantiers/lecture-accueil.ts ; la base de
 * production fait passer les lectures lourdes une par une, chaque lecture économisée compte en entier). La page attend cette
 * lecture, puis tout l'écran arrive d'un bloc : pas de deuxième temps, il n'y a plus rien à attendre après elle. Chaque bloc
 * garde pourtant sa place réservée (Bloc) : si la base ne connaît pas encore la fonction, l'écran retombe sur ses lectures
 * d'avant, lancées dans l'ordre de l'écran, et chaque bloc arrive à son tour à sa place, gardée en gris ; et un bloc dont le
 * rendu échoue ne retire jamais le reste de l'écran. Une fois tout arrivé, l'écran est le même dans les deux cas.
 */
export default async function AujourdhuiPage() {
  const { supabase, user } = await requireUser();
  const [choix, lecture, administrateur] = await Promise.all([getChoix(), getLectureEntreprises(), estAdministrateur()]);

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

  // ——— Les lectures ———
  // L'accueil en UNE lecture (19.11.2026, fonction accueil de la base, src/chantiers/lecture-accueil.ts) : « À trier » et les
  // nombres du jour, les appels d'offres qui ferment, Gardé à Signé, le nombre du tour, « Vos lettres et offres », les choses
  // à faire et les attestations de « Aussi à faire », les décomptes. Lancée une fois par
  // requête (getAccueil : la mise en page y prend aussi les décomptes de la pastille). Si la base ne connaît pas encore la
  // fonction, les mêmes blocs viennent des lectures d'avant, lancées dans l'ordre de l'écran et affichées chacune à son tour.
  const rail = await getAccueil();
  // Lot 4 : « Vos lettres et offres » (ses nombres et ceux de la phrase du haut).
  const lettresLues = rail.lettres;
  // Lectures de tables, légères : elles ne passent pas par la file. Lot 5 : « Vos devis », de la même lecture que l'étape Devis
  // de Chantiers (listes et nombres ensemble) ; la santé de la collecte ; son réglage, lu avec le client admin (table réservée
  // au serveur ; illisible, il compte comme « en marche »).
  const devisLus = lireLesDevisParEtat(supabase, { companyId: choix?.id ?? null }).catch((error: unknown) => {
    console.error("Aujourd'hui : lecture des devis", pourLeJournal(error));
    return null;
  });
  const santeLue = collectionHealth(supabase).catch(() => null);
  const reglageLu = lireCollecteDuMatin(createAdminClient());
  // Lot 6 : le nombre de « Faire le tour » (tour_du_jour, le total seul), de la même lecture que le reste (aucune attente
  // ajoutée après coup).
  const tourLu = rail.tour;
  // « Aussi à faire », en bas de l'écran : les rappels (les choses à faire et les décomptes de la lecture de l'accueil, puis le
  // détail des devis et des envois qu'ils visent, lu dans les tables) et les attestations à renouveler.
  const rappelsLus = getRappels().catch((error: unknown) => {
    console.error("Aujourd'hui : rappels", pourLeJournal(error));
    return null;
  });
  const attestationsLues = rail.attestations;
  // La page attend la lecture de l'accueil (et deux lectures de tables) : tout l'écran arrive alors d'un bloc ; dans le repli sur
  // les lectures d'avant, elle n'attend que la première, et chaque bloc arrive à sa place.
  // L'erreur de la lecture manquée, gardée avec elle : l'écran dit « La base est occupée » si la file commune l'a refusée
  // (base-occupee.ts).
  const [{ trier, erreurTrier }, sante, reglage] = await Promise.all([
    rail.trier.then(
      (lu) => ({ trier: lu, erreurTrier: null as unknown }),
      (error: unknown) => {
        console.error("Aujourd'hui : lecture des chantiers", pourLeJournal(error));
        return { trier: null, erreurTrier: error };
      },
    ),
    santeLue,
    reglageLu,
  ]);

  const entreprises: EntrepriseCourte[] = actives.map((e) => ({
    id: e.id,
    court: nomCourt({ name: e.name, short_name: e.short_name }),
    nom: e.name,
    material: e.material,
  }));
  const court = new Map(entreprises.map((e) => [e.id, e.court]));
  const noms: Noms = (ids) => listeNoms(ids.flatMap((id) => (court.has(id) ? [court.get(id)!] : [])));
  const entrepriseChoisie = choix ? (court.get(choix.id) ?? null) : null;

  // ——— Les blocs qui ne dépendent pas du rail : chacun attend sa lecture, à sa place ———
  // Lot 6 : « Faire le tour », facultatif, sous la phrase (maquette D) ; le nombre de la base, celui de l'écran du tour.
  // `attendus` : les chantiers pressés que la première lecture annonce (0 : pas de place gardée). La place a la taille du
  // bouton qu'ils donneront (son texte dit leur nombre), à toutes les largeurs.
  const boutonTour = (attendus: number) => (
    <Bloc
      lecture={tourLu}
      attente={
        attendus > 0 ? (
          <AttenteComme forme="inset-x-1 top-4 bottom-1 lg:inset-x-0">
            <BoutonTour nombre={{ bons: Math.min(attendus, TOUR_LIMITE_DEFAUT), malNotes: 0 }} jour={todayZurich()} choix={choix?.id ?? null} />
          </AttenteComme>
        ) : null
      }
    >
      {(nombreTour) => <BoutonTour nombre={nombreTour ?? { bons: 0, malNotes: 0 }} jour={todayZurich()} choix={choix?.id ?? null} />}
    </Bloc>
  );
  const lettresQuiSePreparent = <Bloc lecture={lettresLues}>{(lettres) => <LettresQuiSePreparent dejaLa={(lettres ?? []).flatMap((l) => (l.project_id ? [l.project_id] : []))} />}</Bloc>;
  const vosDevis = (jour: string, carte: boolean) => (
    <Bloc lecture={devisLus} attente={carte ? <AttenteCarte titre="Vos devis" lignes={2} hauteurLigne={92} /> : <AttentePhrase />}>
      {(devisParEtat) => <CarteVosDevis devis={devisParEtat} jour={jour} noms={noms} />}
    </Bloc>
  );
  // `familles` : les familles de lettres que la première lecture laisse attendre (0 : la phrase « Aucune lettre ni offre en
  // cours… », dont la place a exactement la taille).
  const vosLettres = (jour: string, familles: number) => (
    <Bloc
      lecture={lettresLues}
      attente={
        familles > 0 ? (
          <AttenteCarte titre="Vos lettres et offres" lignes={familles} hauteurLigne={76} />
        ) : (
          <AttenteComme forme="inset-x-2 inset-y-0.5">
            <CarteVosLettres lignes={[]} jour={jour} />
          </AttenteComme>
        )
      }
    >
      {(lettres) => <CarteVosLettres lignes={lettres} jour={jour} />}
    </Bloc>
  );
  // « Aussi à faire » : les rappels de l'ancien calcul (autre source : documents, coordonnées, suites à donner, que le rail ne
  // porte pas), et l'attestation qui expire le plus tôt, en une ligne (attestations_a_renouveler) ; lecture manquée : les
  // rappels d'avant (documents) restent. En bas de l'écran : rien ne saute quand il arrive.
  const aussiAFaire = (jour: string, sansCoordonneesLu: Promise<boolean>) => (
    <Bloc lecture={Promise.all([rappelsLus, attestationsLues, sansCoordonneesLu])}>
      {([rappels, attestations, sansCoordonnees]) => {
        const gestes: Geste[] = rappels ?? [];
        const attestation =
          attestations && attestations.length > 0
            ? {
                texte: texteAttestation(attestations[0], jour) + (attestations.length > 1 ? ` (et ${attestations.length - 1} autre${attestations.length > 2 ? "s" : ""})` : ""),
                href: `/entreprises/${attestations[0].entreprise}#documents`,
              }
            : null;
        return <AussiAFaire gestes={gestes} erreur={rappels === null} sansCoordonnees={sansCoordonnees} attestation={attestations === null ? undefined : attestation} />;
      }}
    </Bloc>
  );

  // La lecture a manqué : l'écran ne peut dire ni les nombres ni les chantiers, et le dit, avec « Réessayer ». « Vos devis » (lu
  // à part, dans les tables) reste. Dans le repli sur les lectures d'avant, ce qui ne dépend pas de la première (le tour, les
  // lettres, « Aussi à faire ») reste aussi, chacun à l'arrivée de sa lecture ; avec l'accueil en une lecture, tout cela a
  // manqué avec elle : un seul message, pas quatre.
  if (!trier) {
    const jour = todayZurich();
    const repli = await rail.repli;
    return (
      <Decisions key={choix?.id ?? "toutes"} jour={jour} entreprises={entreprises} entrepriseChoisie={entrepriseChoisie} idEntrepriseChoisie={choix?.id ?? null}>
        <div className="flex flex-col gap-3.5 lg:max-w-[640px] lg:gap-5">
          <LectureImpossible
            titre="Les chantiers n'ont pas pu être lus"
            texte={texteDeLecture(erreurTrier, "L'écran ne peut pas dire ce qui vous attend tant que la lecture n'a pas réussi. Rien n'est perdu : réessayez dans un instant.")}
          />
          {repli && boutonTour(0)}
          {/* Une lettre qui se rédige après un « Garder » reste dite, même quand la lecture a manqué. */}
          {lettresQuiSePreparent}
          {vosDevis(jour, false)}
          {repli && vosLettres(jour, 0)}
          {repli && aussiAFaire(jour, Promise.resolve(false))}
        </div>
      </Decisions>
    );
  }

  const { jour, chiffres: c } = trier;
  // « Toutes » : Nouveau entreprise par entreprise. Sa propre lecture (une pour toutes les entreprises, gardée une minute), en
  // dernier dans la file : la lecture de l'accueil ne calcule pas ces nombres, qui la ralentissaient pour une rangée que le
  // téléphone et le grand écran ne montrent pas. La rangée arrive à sa place, gardée en gris. Lancée seulement ici, une fois
  // l'accueil lu : rien ne part derrière une base qui ne répond pas.
  const parEntrepriseLu = choix
    ? Promise.resolve([])
    : getProfile(supabase, user.id).then((profil) => enDernier(() => lireNouveauParEntreprise(supabase, actives.map((e) => e.id), { membre: Boolean(profil) })));
  // Les nombres du matin et l'état de la collecte (la même source que l'alerte et le récapitulatif) : ceux que la lecture
  // « À trier » a déjà rendus avec ses lignes (les nombres de chantiers_chiffres, pour les mêmes entreprises), sans les relire.
  let nombres: NombresDuMatin | null = null;
  try {
    nombres = nombresDesChiffres(trier.chiffresBruts);
  } catch (error) {
    console.error("Aujourd'hui : nombres du matin", pourLeJournal(error));
  }
  const collecteArretee = !reglage.active || nombres?.collecte === "arretee";
  // Alertes de cet appareil (téléphone) : un cookie de l'appareil, aucune lecture de la base. Rangée, la carte reste montée
  // (sans rien montrer) : une relecture de la page après « Pas sur cet appareil » ne retire pas la ligne « Annuler ».
  const alertesConfigurees = pushConfigured();
  const memoireAlertes = alertesConfigurees ? lireMemoireAccueil((await cookies()).get(COOKIE_ALERTES_ACCUEIL)?.value) : null;

  // ——— Le rail entier (les appels d'offres qui ferment, Gardé à Signé), rangé comme avant ; null : une liste n'a pas pu être lue ———
  // L'erreur gardée à part : « La base est occupée » si la file commune a refusé la lecture.
  const railEtErreur = rail.tout.then(
    (lu) => ({ lu, erreur: null as unknown }),
    (error: unknown) => {
      console.error("Aujourd'hui : lecture des chantiers", pourLeJournal(error));
      return { lu: null, erreur: error };
    },
  );
  const railLu = railEtErreur.then((x) => x.lu);
  const vueLue = railLu.then((lu) => (lu ? rangerAujourdhui(lu) : null));
  // Les appels d'offres qui ferment bientôt : dès que leur liste est lue (les mêmes lignes que le rangement de tout le rail).
  const aDeciderLu = rail.decider
    .then((liste) => lignesADecider(trier, liste))
    .catch(() => null)
    .then((lignes) => lignes ?? vueLue.then((vue) => vue?.aDecider ?? null));
  // La phrase courte (G14) : ce qui presse aujourd'hui, deux phrases au plus ; les notes de Nouveau sont dans son bloc. Elle
  // compte avec le rail, « Vos lettres et offres » et, lot 5, les devis de la même lecture que « Vos devis » (les mêmes nombres).
  const phrasesLues = Promise.all([vueLue, lettresLues, devisLus]).then(([vue, lettres, devisParEtat]) =>
    vue
      ? phraseDuMatin({
          ...donneesPhrase(jour, c, vue, { entreprise: entrepriseChoisie, lettres: lettres ? nombresParFamille(lettres) : null, lignesLettres: lettres }),
          devis: devisParEtat && !devisParEtat.erreur ? devisDuMatin(devisParEtat) : null,
          court: true,
        })
      : null,
  );
  // Les lettres (prêtes, bloquées) et les relances sont dans « Vos lettres et offres » quand elle a été lue : « À relire et
  // envoyer » ne garde que les clients, les devis et les questions (jamais deux nombres pour les mêmes lettres).
  // Une offre déjà dans « Vos lettres et offres » (offres à préparer) n'apparaît pas une seconde fois par ses questions (G13).
  // Étape 7 : les relances des devis et des messages communs restent (la famille « À relancer » ne compte que les lettres et les
  // offres) ; la phrase du haut compte les mêmes lignes (vueHorsLettres).
  const aRelireLu = Promise.all([vueLue, lettresLues]).then(([vue, lettres]) => {
    if (!vue) return null;
    const hors = lettres ? vueHorsLettres(vue, lettres) : null;
    // Lot 5 : les devis (à finir, à relancer, questions de clients) ont leur carte « Vos devis » ; « À relire et envoyer » ne les
    // compte plus (un seul nombre par sujet). Les relances des devis sont les lignes du rail qui portent un devis.
    const relancesDevis = (hors?.relances ?? vue.relances).filter((l) => Boolean(l.quoteId));
    const relancesAutres = (hors?.relances ?? vue.relances).filter((l) => !l.quoteId);
    const tousItems = aFaire({ devis: [], prets: vue.prets, questions: hors?.questions ?? vue.questions, relances: relancesAutres }, jour, noms);
    return {
      items: lettres ? tousItems.filter((a) => a.icone !== "pret") : tousItems,
      // Sous « 9 lettres et offres bloquées » : la phrase qui la relie à la bannière des Gardés (« Dont 5 offres qui attendent vos
      // coordonnées… »), B3.
      manques: detailBloquees(vue.enAttente),
      // Une seule lecture par nombre : les devis de la base, les questions et les relances des lignes montrées (hors lettres).
      prets: hors ? hors.questions.length + relancesAutres.length : Math.max(0, pretsDesChiffres(c) - c.devisAEnvoyer - c.devisACompleter - relancesDevis.length),
      bloquees: lettres ? 0 : c.enAttenteInfos,
    };
  });
  // « Complétez les coordonnées » ne se répète pas quand les lettres bloquées le disent déjà.
  const sansCoordonneesLu = c.enAttenteInfos > 0 ? vueLue.then((vue) => Boolean(vue && manquesDesBloquees(vue.enAttente)?.includes("vos coordonnées"))) : Promise.resolve(false);

  // Huit lignes à trier : trois montrées (téléphone et ordinateur), et de quoi combler quand une ligne décidée part. Ce sont les
  // lignes de la première lecture (les huit premières de « À trier » : celles que le rangement de tout le rail met en tête).
  const aTrier = trier.lignes.filter((l) => appartient(l, "a_trier")).slice(0, 8);
  const aRendre = c.offresGardeesARendre;
  // De quoi garder la bonne place en gris : ce que les nombres de la première lecture disent déjà de chaque bloc.
  // « À relire et envoyer » : les questions et les relances (les lettres ont leur carte, les devis la leur).
  const aRelireAttendu = c.questionsAEnvoyer + c.relances > 0;
  // « Vos lettres et offres » : une ligne par famille que les nombres laissent attendre (à relire, bloquées, à relancer, offres à préparer).
  const famillesAttendues = [c.aRelire, c.enAttenteInfos, c.relances, c.offresGardeesARendre].filter((n) => n > 0).length;
  // La phrase du matin telle que la première lecture la laisse prévoir (sans les lettres ni les listes) : jamais affichée,
  // elle donne sa taille à la place grise du titre (une ou deux lignes selon la largeur et l'entreprise choisie).
  let phrasesPrevues: ReturnType<typeof phraseDuMatin> | null = null;
  try {
    phrasesPrevues = phraseDuMatin({ ...donneesPhrase(jour, c, rangerAujourdhui({ lignes: trier.lignes, suite: true }), { entreprise: entrepriseChoisie }), court: true });
  } catch {
    // Pas de phrase prévue : la place grise de deux lignes.
  }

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

  // Une liste du rail n'a pas pu être lue, ou la réponse a été coupée avant la phrase : dit une fois, en haut, avec « Réessayer ».
  // Avec l'erreur de la lecture manquée quand elle est connue (« La base est occupée » si la file l'a refusée).
  const chantiersPasLus = (erreurRail: unknown = null) => (
    <div className="mt-2">
      <LectureImpossible
        titre="Les chantiers n'ont pas pu être lus"
        texte={texteDeLecture(erreurRail, "L'écran ne peut pas dire ce qui vous attend tant que la lecture n'a pas réussi. Rien n'est perdu : réessayez dans un instant.")}
      />
    </div>
  );

  const carteADecider = (
    <Bloc lecture={aDeciderLu} attente={c.offresADecider > 0 ? <AttenteCarte titre="Appels d'offres qui ferment bientôt" ton="presse" lignes={Math.min(3, c.offresADecider)} classeLigne={choix ? LIGNE_A_DECIDER.entreprise : LIGNE_A_DECIDER.toutes} pied={c.offresADecider > 3} /> : null}>
      {(lignes) => lignes && <CarteADecider jour={jour} nombre={c.offresADecider} lignes={lignes} />}
    </Bloc>
  );
  const carteARendre = (
    <Bloc lecture={vueLue} attente={aRendre > 0 ? <AttenteCarte titre="À rendre" ton="presse" lignes={aRendre} /> : null}>
      {(vue) => vue && <CarteARendre jour={jour} nombre={aRendre} lignes={vue.aRendre} noms={noms} />}
    </Bloc>
  );
  // Le tableau de l'ordinateur large : les nombres et la colonne Nouveau dès la première lecture ; les tuiles de Gardé à Signé à
  // l'arrivée du rail (« attente » : leur place en gris ; null : le rail n'a pas pu être lu, les colonnes ne gardent que leur
  // nombre, sans dire qu'elles sont vides).
  type Vue = NonNullable<Awaited<typeof vueLue>>;
  const lienDevis = (l: Vue["parEtape"]["devis"][number]) =>
    l.quoteId ? lienDuDevis(l.quoteId, "accueil") : l.projectId ? `/chantiers/${l.projectId}?depuis=accueil` : "/chantiers?etape=devis";
  const tableau = (vue: Vue | "attente" | null) => {
    const tuiles = (nombre: number, contenu: (vue: Vue) => React.ReactNode) =>
      nombre === 0 || vue === null ? undefined : vue === "attente" ? <AttenteTuiles nombre={Math.min(4, nombre)} /> : contenu(vue);
    // Une colonne vide dit ce qui arrivera ; une colonne qui compte des chantiers qu'on n'a pas pu lire ne dit rien de tel.
    const vide = (nombre: number, texte: { titre: string; texte?: string }) => (nombre > 0 ? undefined : texte);
    const etape = (code: "garde" | "contacte" | "signe") =>
      tuiles(c.etapes[code], (v) => <ContenuEtape etape={code} nombre={c.etapes[code]} lignes={v.parEtape[code]} noms={noms} />);
    // Signé vide dit le devis le plus proche de l'être : connu avec la liste des devis (sans devis en cours, sa phrase d'office).
    const devisPourSigne = c.etapes.devis === 0 ? [] : vue === "attente" || vue === null ? null : vue.parEtape.devis;
    return (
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
          { nombre: c.etapes.garde, contenu: etape("garde"), vide: vide(c.etapes.garde, VIDE_COLONNE.garde) },
          { nombre: c.etapes.contacte, contenu: etape("contacte"), vide: vide(c.etapes.contacte, VIDE_COLONNE.contacte) },
          {
            nombre: c.etapes.devis,
            contenu: tuiles(c.etapes.devis, (v) => {
              const devisMontres = v.parEtape.devis.slice(0, 4);
              const devisAutres = Math.max(0, c.etapes.devis - devisMontres.length);
              return (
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
              );
            }),
            vide: vide(c.etapes.devis, VIDE_COLONNE.devis),
          },
          {
            nombre: c.etapes.signe,
            contenu: etape("signe"),
            vide: vide(c.etapes.signe, { titre: VIDE_COLONNE.signe.titre, texte: devisPourSigne ? texteSigneVide(devisPourSigne) : undefined }),
          },
        ]}
      />
    );
  };

  return (
    // L'entreprise affichée va au module des décisions : la mise de côté en bloc lit la même liste que celle comptée ici.
    <Decisions key={choix?.id ?? "toutes"} jour={jour} entreprises={entreprises} entrepriseChoisie={entrepriseChoisie} idEntrepriseChoisie={choix?.id ?? null}>
      <Lueur />
      <div className="flex flex-col gap-3.5 lg:gap-6">
        {collecteArretee && <CollecteArretee />}
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(380px,460px)] xl:items-start xl:gap-8">
          <div>
            <EnTeteDuMatin jour={jour} collecte={collecte} nouveautes={nombres ? <Nouveautes
                    nombres={nombres}
                    reglage={{
                      active: reglage.active,
                      derniereReussie: derniereReussie(nombres.derniereCollecte, sante?.lastSuccessAt),
                      raisonEchec: sante ? raisonDeLEchec([...sante.lastRuns.values()], instant) : null,
                      partielles: sante ? sourcesPartiellesDuJour(sante.lastRuns.values(), instant) : [],
                      changeeLe: reglage.changeeLe ?? null,
                    }}
                    maintenant={instant}
                  /> : null}>
              {/* La phrase du matin, le titre de la page : à l'arrivée du rail, des lettres et des devis. Une liste du rail qui n'a
                  pas pu être lue se dit ici, en haut, une seule fois (les cartes qui en dépendent ne s'affichent pas). */}
              <Bloc
                lecture={Promise.all([phrasesLues, railEtErreur])}
                attente={
                  phrasesPrevues ? (
                    <AttenteComme>
                      <TitreDuMatin phrases={phrasesPrevues} balise="p" />
                    </AttenteComme>
                  ) : (
                    <AttenteTitre />
                  )
                }
                coupe={chantiersPasLus()}
              >
                {([phrases, { erreur }]) => (phrases ? <TitreDuMatin phrases={phrases} /> : chantiersPasLus(erreur))}
              </Bloc>
            </EnTeteDuMatin>
            {boutonTour(c.offresADecider)}
            {/* Téléphone, administrateurs : « Comparer un devis » à côté de « Nouveau devis » (lot « devis reçus », 11.12.2026). Sur
                ordinateur, les deux sont en bas du menu de gauche. */}
            {administrateur && (
              <div className="mt-3.5 grid grid-cols-2 gap-2.5 lg:hidden">
                <BoutonLien href={NOUVEAU_DEVIS.href} icone={FilePlus2} variante="secondaire" taille="compacte" className="px-3">
                  {NOUVEAU_DEVIS.label}
                </BoutonLien>
                <BoutonLien href={COMPARER_UN_DEVIS.href} icone={Scale} variante="secondaire" taille="compacte" className="px-3">
                  {COMPARER_UN_DEVIS.label}
                </BoutonLien>
              </div>
            )}
            {/* Ordinateur large : ce qui est prêt en raccourcis sous la phrase (place de « Faire le tour » en tête, lot 6). */}
            <div className="hidden xl:block">
              <Bloc lecture={aRelireLu} attente={aRelireAttendu ? <Attente className="mt-5 h-[104px] rounded-tuile bg-carte-2" /> : null}>
                {(r) => r && <Raccourcis items={r.items} prets={r.prets} enAttente={r.bloquees} manques={r.manques} />}
              </Bloc>
            </div>
            {/* Ordinateur large (contrôle d'ensemble, G9) : sous la phrase, ce qui est à vous (devis, lettres) ; à droite, ce qui
                ferme (appels d'offres, offres à rendre). La moitié gauche ne reste plus vide sous « Faire le tour ». */}
            <div className="mt-6 hidden flex-col gap-3.5 xl:flex">
              {lettresQuiSePreparent}
              {vosDevis(jour, c.etapes.devis > 0)}
              {vosLettres(jour, famillesAttendues)}
            </div>
          </div>
          <div className="hidden flex-col gap-3.5 xl:flex">
            {carteADecider}
            {carteARendre}
          </div>
        </div>

        {/* Téléphone : l'accès direct aux alertes, tant qu'elles ne sont pas actives ici (sous la phrase, avant les cartes). */}
        {alertesConfigurees && <AlertesAccueil publicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} memoire={memoireAlertes} />}

        {/* Téléphone (une colonne) et ordinateur moyen (deux colonnes). */}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-2 lg:gap-5 xl:hidden">
          <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
            {/* Lot 4 : juste sous la phrase, au-dessus du pli (variante 1 choisie par le patron). */}
            {lettresQuiSePreparent}
            {vosDevis(jour, c.etapes.devis > 0)}
            {vosLettres(jour, famillesAttendues)}
            {carteADecider}
            {carteARendre}
            <Bloc lecture={aRelireLu} attente={aRelireAttendu ? <AttenteCarte titre="À relire et envoyer" lignes={1} /> : null}>
              {(r) => r && <CarteARelire clients={[]} items={r.items} prets={r.prets} enAttente={r.bloquees} manques={r.manques} />}
            </Bloc>
          </div>
          <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
            {/* « Toutes » : Nouveau entreprise par entreprise (un appui ouvre la liste de l'entreprise) ; sa lecture passe en dernier,
                après tout le reste de l'écran. Montré seulement à partir de la largeur d'une tablette : sa place y est gardée
                en gris, une case par entreprise. */}
            <Bloc
              lecture={parEntrepriseLu}
              attente={
                !choix && actives.length > 1 ? (
                  <Attente className="hidden flex-col gap-1.5 px-1 sm:flex">
                    <span className="h-[19px] w-28 rounded-full bg-carte-2" />
                    <span className="grid grid-cols-3 gap-1.5">
                      {actives.map((e) => (
                        <span key={e.id} className="h-12 rounded-tuile bg-carte-2" />
                      ))}
                    </span>
                  </Attente>
                ) : null
              }
            >
              {(parEntreprise) => (
                <NouveauParEntreprise
                  lignes={parEntreprise}
                  entreprises={entreprises.map((e) => ({ id: e.id, court: e.court, nom: e.nom ?? e.court }))}
                  href={(id) => `/chantiers?etape=nouveau&entreprise=${id}`}
                  className="px-1"
                />
              )}
            </Bloc>
            <CarteATrier jour={jour} aTrier={c.aTrier} nouveau={c.etapes.nouveau} aDecider={c.offresADecider} lignes={aTrier} />
            {/* Les étapes et leurs nombres, sans phrase de plus (« Nouveau 1251 : 16 appels d'offres… » redisait la carte du dessus). */}
            <VosChantiers chiffres={c} detail={null} />
            {aussiAFaire(jour, sansCoordonneesLu)}
          </div>
        </div>

        {/* Ordinateur large : les cinq étapes en colonnes. */}
        <Bloc lecture={vueLue} attente={tableau("attente")}>
          {(vue) => tableau(vue)}
        </Bloc>
        <div className="hidden xl:block xl:max-w-[720px]">{aussiAFaire(jour, sansCoordonneesLu)}</div>
      </div>
    </Decisions>
  );
}
