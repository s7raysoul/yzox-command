import { lireLesDevisParEtat, type DevisParEtat } from "@/quotes/par-etat";
import { Building2, FilePlus2, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AUTRES_LISTES,
  autresProposees,
  nombreAutre,
  adresseDepuisAncienFiltre,
  ecartsEtapes,
  rangerChantiers,
  texteSigneVide,
  lienListe,
  lireAutreListe,
  lireEtape,
  VIDE_ETAPE,
  type AutreListe,
} from "@/chantiers/chantiers";
import { lireChiffresDuJour, lireJusqua, nombresParEntrepriseGardes, type NouveauDUneEntreprise, type PageChantiers } from "@/chantiers/lecture";
import { lancerEcranChantiers, nouveauParEntrepriseDeLEcran } from "@/chantiers/lecture-ecran";
import { ETAPES, type Etape, type LigneChantier } from "@/chantiers/rail";
import { entrepriseAffichee, entrepriseDuLien } from "@/companies/choix";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { getProfile, requireUser } from "@/lib/auth";
import { BoutonLien } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { ColonnesEtapes } from "@/kit/colonnes-etapes";
import { cn } from "@/kit/cn";
import { ETAPES as ETAPES_KIT } from "@/kit/etapes";
import { lireEnvoisEnSuspens, type EtatsEnvoi } from "@/chantiers/envois-suspens";
import { lireEntreprisesDesLettres } from "@/chantiers/lettres-entreprises";
import { EtatVide } from "@/kit/etat-vide";
import { RetenirDefilement } from "@/kit/memoire-liste";
import { Decisions, EnvoisEnSuspensRecus, type EntrepriseCourte } from "../../_decisions/decisions";
import { Attente, AttenteCarte, Bloc } from "../_aujourdhui/bloc";
import { LectureImpossible } from "../_aujourdhui/a-trier";
import { NOUVEAU_DEVIS } from "../../_coque/navigation";
import { bilanReprise, repriseDe, type Reprise } from "../../_decisions/reprise";
import { lireLignesReprise } from "../../_decisions/reprise-lecture";
import { LignesADecider } from "../_aujourdhui/a-trier";
import { EcartsEnBloc } from "./ecarter-sous-note";
import { NouveauParEntreprise } from "./par-entreprise";
import { BarreCollee } from "./barre-collee";
import { ListeCommune } from "./commune";
import { communeDemandee } from "@/chantiers/commune";
import { lireEcartsEnBloc, type EcartEnBloc } from "@/triage/sous-note";
import { phraseDesNombresDevis } from "@/quotes/etat-devis";
import { AutresListesTelephone, ColonneNouveau, LignesAutres, LignesSuivies, ListeDevis, ListeNouveau, ListeOffresDeposees, NombreEtape, RailChantiers, TableauDevis, type SuiteNouveau } from "./listes";
import { cleDemandee, departDepuisNote, EnTeteNouveau, lienNouveau as lienNouveauBrut, noteDeDepart, NOUVEAU_MAX, positionValable, pourDe, suiteNouveau as suiteNouveau_ } from "./en-tete-nouveau";
import { pourLeJournal } from "@/lib/journal";
import { texteDeLecture } from "@/lib/supabase/base-occupee";

export const metadata: Metadata = { title: "Chantiers" };

/** Lignes lues d'abord dans une liste hors des étapes, puis à chaque « Voir la suite » (?n=). */
const PAR_PAGE = 50;
const N_MAX = 2500;

type Recherche = {
  /** Clé de place (suite_cle) après laquelle Nouveau reprend. */
  apres?: string | string[];
  /** Après une clé : la place du premier avis montré (« Avis 501 à 550 »), affichage seulement. */
  p?: string | string[];
  /** Pour quelle liste vaut la position de l'adresse (pourDe). */
  pour?: string | string[];
  /** Où commencer Nouveau, dit par la note (« 443 notés 4 » touché) : 4, 3, 2 (en dessous) ou « sans ». */
  dn?: string | string[];
  etape?: string | string[];
  liste?: string | string[];
  etat?: string | string[];
  n?: string | string[];
  entreprise?: string | string[];
  /** Lot 13 : filtre de note choisi par le patron (« 4 » : 4 et 5 ; « 3 » : 3 et plus) ; absent : tout. */
  note?: string | string[];
  /** Lot 13 : Nouveau commence à cette position (le premier avis d'une note : « 443 notés 4 » mène à la position 456). */
  a?: string | string[];
  /** Lot 7a : la liste d'une commune, toujours avec son canton (commune.tsx). */
  commune?: string | string[];
  canton?: string | string[];
};

/** Le filtre de note de l'adresse : 4 ou 3, sinon tout (null). Par défaut, tout est montré. */
function noteDemandee(valeur: string | undefined): 3 | 4 | null {
  return valeur === "4" ? 4 : valeur === "3" ? 3 : null;
}

/** La position de départ de Nouveau dans l'adresse (0 par défaut). */
function departDemande(valeur: string | undefined) {
  return /^\d{1,5}$/.test(valeur ?? "") ? Number(valeur) : 0;
}



const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Combien de lignes lire dans une liste hors des étapes : un multiple de 50, de 50 à 2 500. */
function nombreDemande(valeur: string | undefined) {
  const n = /^\d{1,4}$/.test(valeur ?? "") ? Number(valeur) : PAR_PAGE;
  return Math.min(N_MAX, Math.max(PAR_PAGE, Math.ceil(n / PAR_PAGE) * PAR_PAGE));
}

/**
 * Chantiers (maquette D) : le rail des cinq étapes sert de sélecteur (?etape=, Nouveau par défaut), la liste de l'étape choisie
 * dessous, et les listes hors des étapes juste sous le rail (?liste=plus_tard…). Ordinateur large : les cinq étapes en
 * colonnes qui défilent chacune, avec les mêmes lignes.
 *
 * Une seule lecture lourde pour les étapes (chantiers_ecran, 22.11.2026) : Nouveau par pages de 50 avec les nombres du jour,
 * chaque étape de Gardé à Signé (300 lignes au plus) ; la liste demandée (lireJusqua, ?n= lignes) pour une liste hors des
 * étapes. Le nombre d'une étape est chiffres.etapes[étape], et sa liste les lignes du rail à cette étape : la base compte
 * exactement ces lignes-là. Avec une entreprise choisie en haut, la lecture ne vise qu'elle : nombres et listes la suivent.
 */
export default async function ChantiersPage({ searchParams }: { searchParams: Promise<Recherche> }) {
  const recherche = await searchParams;
  const { supabase, user } = await requireUser();
  const [choix, lecture] = await Promise.all([getChoix(), getLectureEntreprises()]);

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

  // ?entreprise= (lien d'un récapitulatif) montre cette entreprise-là, ou toutes, sans changer le choix de l'appareil ; il est
  // gardé dans chaque lien de la page. Les anciens liens de la liste des projets (?etat=gardes…) sont menés à l'adresse de la
  // liste qui fait ce travail.
  const lien = entrepriseDuLien(recherche.entreprise, actives);
  const ancienne = adresseDepuisAncienFiltre({ etat: un(recherche.etat), etape: un(recherche.etape), liste: un(recherche.liste) }, lien);
  if (ancienne) redirect(ancienne);
  const autre: AutreListe | null = lireAutreListe(un(recherche.liste));
  const etapeDemandee = lireEtape(un(recherche.etape));
  const etape: Etape = etapeDemandee ?? "nouveau";
  const idChoisi = entrepriseAffichee(lien, choix?.id ?? null);
  const entreprisesLues = idChoisi ? [idChoisi] : null;
  // Lot 7a : ?commune=…&canton=… (Chercher, recherche rapide, Carte) : la liste de cette commune, à part (commune.tsx).
  const communeVue = communeDemandee(un(recherche.commune), un(recherche.canton));
  if (communeVue) {
    // Une commune de plus de 500 avis : la page suivante reprend après la clé de suite (?apres=…, ?p= : la place, affichée).
    const suite = cleDemandee(un(recherche.apres));
    return <ListeCommune supabase={supabase} {...communeVue} idChoisi={idChoisi} actives={actives} lien={lien} apresCle={suite} position={suite ? departDemande(un(recherche.p)) : 0} />;
  }
  const n = nombreDemande(un(recherche.n));

  const noteMin = noteDemandee(un(recherche.note));
  // Après une clé de place (« Voir la suite » au-delà de 500 avis) : elle prime sur la position chiffrée.
  const apresCle = cleDemandee(un(recherche.apres));
  const departLu = apresCle ? 0 : departDemande(un(recherche.a));
  // Après une clé : la place du premier avis montré, portée par l'adresse (affichage seulement).
  const positionCle = apresCle ? departDemande(un(recherche.p)) || null : null;
  // Une position de Nouveau (a, n, apres) prise dans une autre liste (autre entreprise, autre filtre : pastille touchée,
  // ?entreprise= changé) ne vaut rien ici : Nouveau repart du début, sans elle.
  const pour = pourDe(idChoisi, noteMin);
  const surNouveau = !autre && (etape === "nouveau" || !etapeDemandee);
  if (surNouveau && !positionValable({ a: departLu, apres: apresCle, n }, un(recherche.pour), pour)) {
    redirect(lienNouveauBrut({ note: noteMin }, lien));
  }
  // Une place dite par la note (« 443 notés 4 » touché) : changée en position d'après les nombres de ce moment, jamais
  // d'après ceux de la page d'où vient le lien (des avis décidés entre-temps la décaleraient).
  const dn = surNouveau && !apresCle && departLu === 0 ? noteDeDepart(un(recherche.dn)) : null;
  const depart = dn
    ? await lireChiffresDuJour(supabase, { entreprises: entreprisesLues })
        .then((ch) => (ch.nouveauParNote ? departDepuisNote(ch.nouveauParNote, dn, noteMin) : 0))
        .catch(() => 0)
    : departLu;
  // Lot 13 : une lecture par liste, au lieu de tout le rail. Nouveau : ses 50 premiers avis (trié par note, filtre et position
  // de l'adresse) avec les nombres du jour ; Gardé à Signé sans les nombres (la base ne relit pas Nouveau).
  // Avec un filtre, les nombres sans filtre en plus (« 418 avis sous la note 3 ne sont pas affichés »).
  //
  // L'écran arrive morceau par morceau (18.11.2026 : la base de production fait passer les lectures lourdes une par une). La
  // page n'attend que Nouveau et les nombres du jour (le titre, le sélecteur des étapes, les autres listes et la liste Nouveau
  // s'affichent alors) ; ce qui dépend de Gardé à Signé (la liste d'une de ces étapes, le tableau de l'ordinateur large, les
  // envois en suspens) arrive à sa place, après les lectures légères qui en dépendent. Depuis le 22.11.2026, Nouveau et Gardé
  // à Signé viennent de la même lecture (chantiers_ecran) ; sans elle (base sans la fonction), Gardé à Signé sont lus après
  // Nouveau, comme avant. Une liste hors des étapes n'a qu'une lecture lourde : elle est attendue en entier, comme avant.
  //
  // Lot 5 : l'étape Devis est l'écran des devis, rangés par état, d'une seule lecture (listes et nombres ensemble). Lancée en même
  // temps que les listes (elle ne dépend que de l'entreprise montrée), attendue avec elles ; une panne lève là où elle est
  // attendue (le .catch vide ne sert qu'à ne pas la signaler deux fois si la page s'arrête avant).
  const devisPromesse = !autre && etape === "devis" ? lireLesDevisParEtat(supabase, { companyId: idChoisi }) : Promise.resolve(null);
  devisPromesse.catch(() => undefined);
  // Sur Gardé, Contacté, Devis ou Signé, aucune ligne de Nouveau ne s'affiche (ni au téléphone, ni dans le tableau de
  // l'ordinateur large, qui montre Gardé à Signé) : seuls ses nombres servent (le sélecteur des étapes, les colonnes). La
  // même lecture, sans ligne : les mêmes nombres, sans trier ni écrire les avis de Nouveau. Une étape que ces nombres disent
  // vide n'est pas lue.
  //
  // 22.11.2026 : tout cela en une seule lecture lourde (chantiers_ecran, lecture-ecran.ts) : Nouveau et les nombres du jour,
  // Gardé à Signé, les nombres sans filtre (avec une note minimale) et, en « Toutes », les nombres par entreprise. Si la base
  // ne connaît pas encore la fonction, les lectures d'avant, une par une.
  //
  // « Toutes » : Nouveau entreprise par entreprise (la rangée « Par entreprise »). Gardé une minute (il ne repart pas après
  // chaque décision) : déjà gardé, il n'est pas redemandé ; sinon, il vient avec la lecture de l'écran, puis il est gardé.
  const veutParEntreprise = !idChoisi && surNouveau;
  const parEntrepriseGardes = veutParEntreprise ? nombresParEntrepriseGardes() : null;
  const etapesLues = autre
    ? null
    : lancerEcranChantiers(supabase, {
        entreprises: entreprisesLues,
        limite: surNouveau ? Math.min(n, NOUVEAU_MAX) : 0,
        apres: depart,
        apresCle,
        noteMin,
        parEntreprise: veutParEntreprise && !parEntrepriseGardes,
      });
  // Attendue juste après Nouveau : une panne lève là.
  const sansFiltreLu = etapesLues ? etapesLues.sansFiltre : Promise.resolve(null);
  const parEntrepriseLu = veutParEntreprise
    ? getProfile(supabase, user.id).then((profil) =>
        nouveauParEntrepriseDeLEcran(
          supabase,
          actives.map((e) => e.id),
          { membre: Boolean(profil), deLEcran: etapesLues?.parEntreprise ?? Promise.resolve({ etat: "a_lire" as const }), gardes: parEntrepriseGardes },
        ),
      )
    : Promise.resolve([]);
  const luBrut = await Promise.all([etapesLues ? etapesLues.nouveau : lireJusqua(supabase, { entreprises: entreprisesLues, liste: autre, nombre: n }), sansFiltreLu])
    .then(([premiere, sansFiltre]) => ({ page: premiere, sansFiltre }))
    .catch((error: unknown) => {
      console.error("Chantiers : lecture", pourLeJournal(error));
      return { echec: true as const, cleRefusee: (error as { cleRefusee?: boolean }).cleRefusee === true, erreur: error };
    });
  // Seule une clé de place refusée par la base (22023 : illisible) ramène au début de Nouveau ; toute autre panne se dit
  // (« Les chantiers n'ont pas pu être lus »), jamais masquée par un retour au début.
  if ("echec" in luBrut && luBrut.cleRefusee && !autre) redirect(lienNouveauBrut({ note: noteMin }, lien));
  const lu = "echec" in luBrut ? null : luBrut;
  // La première lecture : Nouveau et les nombres du jour, ou la liste hors des étapes.
  const page: PageChantiers | null = lu?.page ?? null;
  if (!page) {
    return (
      <LectureImpossible
        titre="Les chantiers n'ont pas pu être lus"
        texte={texteDeLecture("echec" in luBrut ? luBrut.erreur : null, "La liste ne peut pas s'afficher tant que la lecture n'a pas réussi. Rien n'est perdu : réessayez dans un instant.")}
      />
    );
  }

  const { jour, chiffres: c } = page;
  /**
   * Ce qui dépend de tout ce que la page lit (complete : Nouveau puis Gardé à Signé, ou la liste hors des étapes) : les offres
   * réservées mais pas confirmées, pour la liste Contacté (entreprise montrée) et pour « Changer » (chantiers dont une
   * entreprise a « déjà écrit » pour la base) ; et, pour Gardé, l'entreprise de la lettre de chaque ligne (la bannière des
   * coordonnées nomme la bonne fiche, B4). « Finissent dans 7 jours » mêle des lignes Nouveau et des lignes déjà en route
   * (Gardé…) : celles-ci se lisent comme dans leur étape.
   */
  const resteDe = async (complete: PageChantiers) => {
    const enRoute = autre === "fin_proche" || autre === "nouveaux_du_matin" ? rangerChantiers(complete).parEtape : null;
    const contactes = (autre ? (enRoute?.contacte ?? []) : rangerChantiers(complete).parEtape.contacte).flatMap((l) => (l.projectId ? [l.projectId] : []));
    const dejaEcrit = complete.lignes.flatMap((l) => (l.projectId && l.entreprisesChantier.some((e) => e.nonCochee === "deja_envoye") ? [l.projectId] : []));
    const aLire = [...new Set([...contactes, ...dejaEcrit])];
    // Les deux lectures (des tables, légères) ne dépendent que de la page lue : en même temps.
    const [suspens, entreprisesDesLettres] = await Promise.all([
      aLire.length > 0 ? lireEnvoisEnSuspens(supabase, aLire, idChoisi) : { parChantier: {}, parEntreprise: {} },
      autre && !enRoute ? {} : lireEntreprisesDesLettres(supabase, (enRoute ?? rangerChantiers(complete).parEtape).garde),
    ]);
    return { page: complete, suspens, envois: suspens.parChantier, entreprisesDesLettres };
  };
  // Les étapes : le reste arrive quand Gardé à Signé sont lues ; null : une de ces étapes n'a pas pu être lue (le bloc le dit).
  // L'erreur des étapes manquées, gardée à part : « La base est occupée » si la file commune les a refusées (base-occupee.ts).
  const resteEtErreur = etapesLues
    ? etapesLues.page
        .then((complete) => {
          // La promesse de l'écran : le nombre d'une étape est le nombre de ses lignes. Un écart (base et écran désaccordés) se
          // signale. Nouveau se lit par pages de 50 (son nombre est celui de toute la liste) : seules les étapes de Gardé à
          // Signé se comparent.
          for (const e of ecartsEtapes(complete).filter((x) => x.etape !== "nouveau")) console.error(`Chantiers : l'étape ${e.etape} annonce ${e.nombre} chantiers et en montre ${e.lignes}`);
          return resteDe(complete);
        })
        .then(
          (reste) => ({ reste, erreur: null as unknown }),
          (error: unknown) => {
            console.error("Chantiers : lecture des étapes", pourLeJournal(error));
            return { reste: null, erreur: error };
          },
        )
    : null;
  const resteLu = resteEtErreur ? resteEtErreur.then((x) => x.reste) : null;
  // Une liste hors des étapes : tout est attendu ici, comme avant.
  const resteAutre = autre ? await resteDe(page) : null;
  // Listes qui portent une décision : ce qu'un « Remettre à trier » ferait, chantier par chantier (proposé seulement si possible),
  // et la décision enregistrée (« Mis de côté » en contient d'écartés et de reportés).
  const reprises: Record<string, Reprise> = {};
  const decisions: Record<string, { decision: string; raison: string | null }> = {};
  // Écartés : les écarts en bloc encore en place (lot 13, étape 2), chacun avec « Annuler ». Une lecture manquée se dit.
  const ecartsEnBloc =
    autre === "ecarte"
      ? await lireEcartsEnBloc(supabase, idChoisi).catch((error: unknown) => {
          console.error("Chantiers : lecture des écarts en bloc", pourLeJournal(error));
          return null;
        })
      : [];
  const lecturesReprise = { lu: true };
  const avecReprise = Boolean(autre && AUTRES_LISTES.find((l) => l.code === autre)?.reprendre);
  if (avecReprise) {
    // Lu par tranches de 100 (reprise-lecture.ts) : une liste de plusieurs centaines de chantiers passe. Un échec se dit à
    // l'écran (les boutons « Remettre à trier » ne disparaissent pas en silence) et dans les journaux.
    // Pour l'entreprise affichée (elle seule), sinon pour tout le groupe : la portée que le geste aura.
    const lues = await lireLignesReprise(
      supabase,
      page.lignes.flatMap((l) => (l.projectId ? [l.projectId] : [])),
      idChoisi,
    ).catch((error: unknown) => {
      console.error("Chantiers : lecture des remises à trier", pourLeJournal(error));
      return null;
    });
    lecturesReprise.lu = lues !== null;
    for (const [id, lue] of lues ?? []) {
      const bilan = bilanReprise(lue.lignes, null);
      if (bilan.ok) reprises[id] = repriseDe(bilan);
      if (lue.lignes.decision) decisions[id] = { decision: lue.lignes.decision.decision, raison: lue.lignes.decision.reason ?? null };
    }
  }
  const entreprises: EntrepriseCourte[] = actives.map((e) => ({ id: e.id, court: nomCourt({ name: e.name, short_name: e.short_name }), nom: e.name, material: e.material }));
  const nomChoisi = idChoisi ? (entreprises.find((e) => e.id === idChoisi)?.court ?? null) : null;
  // Un seul nombre pour Nouveau : avec un filtre de note, le rail garde le total (le bandeau du filtre dit ce qui est affiché).
  const nombres = ETAPES.map((e) => (e.code === "nouveau" && lu?.sansFiltre ? lu.sansFiltre.etapes.nouveau : c.etapes[e.code]));
  const indexEtape = ETAPES.findIndex((e) => e.code === etape);
  const autres = autresProposees(c, autre);
  // Nouveau lu par pages (lot 13) : ce qui reste après les avis montrés, et l'adresse de la page suivante (50 de plus ; au-delà de
  // 500 d'un coup, la suite repart de la position atteinte).
  const nouveauLu = autre ? [] : lignesDe(page, "nouveau");
  // Après une clé, la position n'est pas connue : « Voir la suite » sans « sur N ».
  const suiteLue = autre ? { suite: false, cle: null } : { suite: page.suite, cle: page.suiteCle ?? null };
  const resteNouveau = autre ? 0 : apresCle ? (suiteLue.suite ? null : 0) : Math.max(0, c.etapes.nouveau - depart - nouveauLu.length);
  // La page suivante : par la clé de place de la dernière ligne lue (suite par clé), jamais par un compte d'avis décidés.
  const suivante = suiteNouveau_({ a: depart, apres: apresCle, n, lues: nouveauLu.length, suiteCle: suiteLue.cle });
  // La place du premier avis montré (1 pour le début) : connue par la position, ou par l'adresse après une clé.
  const debutNouveau = apresCle ? positionCle : depart + 1;
  const nouvelleCle = Boolean(suivante.apres) && suivante.apres !== apresCle;
  const positionSuivante = nouvelleCle ? (debutNouveau !== null ? debutNouveau + nouveauLu.length : null) : positionCle;
  const plage = !autre && nouveauLu.length > 0 && debutNouveau !== null && (apresCle || depart > 0) ? { de: debutNouveau, a: debutNouveau + nouveauLu.length - 1, total: c.etapes.nouveau } : null;
  const suiteNouveau: SuiteNouveau =
    resteNouveau === null || resteNouveau > 0
      ? {
          href: lienNouveauBrut({ note: noteMin, pour, ...suivante, position: positionSuivante }, lien),
          reste: resteNouveau,
          // Au-delà de 500 lignes, la suite repart d'une nouvelle clé : le début de la liste se replie (et se dit).
          repli: nouvelleCle,
        }
      : null;

  // Le sélecteur des étapes : ses nombres, et les clés des lignes de chaque étape (celles de la page donnée ; null : aucune).
  const rail = (lue: PageChantiers | null) => (
    <RailChantiers
      nombres={nombres}
      cles={ETAPES.map((e) => (autre || !lue ? [] : lignesDe(lue, e.code).map((l) => l.cle)))}
      choisie={autre ? undefined : indexEtape}
      liens={ETAPES.map((e) => lienListe({ etape: e.code }, lien))}
      tenir={!autre && etape === "nouveau"}
      className="mx-2"
    />
  );
  const enTeteNouveau = (parEntreprise: readonly NouveauDUneEntreprise[]) => (
    <EnTeteNouveau
      chiffres={lu?.sansFiltre ?? c}
      noteMin={noteMin}
      depart={depart}
      reprise={Boolean(apresCle)}
      plage={plage}
      proposees={parEntreprise.flatMap((l) => {
        const e = entreprises.find((x) => x.id === l.id);
        return e ? [{ id: e.id, nom: e.nom ?? e.court, court: e.court, sousTrois: l.sousTrois }] : [];
      })}
      entreprise={lien}
      choisie={(() => {
        const e = idChoisi ? entreprises.find((x) => x.id === idChoisi) : undefined;
        return e ? { id: e.id, nom: e.nom ?? e.court, court: e.court } : null;
      })()}
    />
  );
  // Avec l'erreur des étapes quand elle est connue.
  const etapesPasLues = (erreurEtapes: unknown = null) => (
    <LectureImpossible
      titre="Les chantiers n'ont pas pu être lus"
      texte={texteDeLecture(erreurEtapes, "La liste ne peut pas s'afficher tant que la lecture n'a pas réussi. Rien n'est perdu : réessayez dans un instant.")}
    />
  );

  return (
    // Une autre entreprise affichée : un état neuf (aucune ligne décidée d'avant ne reste tenue ni ne compte).
    <Decisions key={idChoisi ?? "toutes"} jour={jour} entreprises={entreprises} entrepriseChoisie={nomChoisi} idEntrepriseChoisie={idChoisi} envoisEnSuspens={resteAutre?.suspens.parEntreprise}>
      {/* Les envois en suspens (fenêtre « Changer ») : avec la page pour une liste hors des étapes ; pour les étapes, dès que
          Gardé à Signé sont lues (ils remplacent ceux d'avant). */}
      {resteAutre ? (
        <EnvoisEnSuspensRecus etats={resteAutre.suspens.parEntreprise} />
      ) : (
        resteLu && <Bloc lecture={resteLu}>{(reste) => reste && <EnvoisEnSuspensRecus etats={reste.suspens.parEntreprise} />}</Bloc>
      )}
      {/* Le retour depuis un chantier retrouve la ligne quittée, même quand la page a été relue entre-temps (G7). */}
      <RetenirDefilement nom="page" fenetre />
      <div className="flex flex-col gap-2 lg:gap-5">
        {/* Au téléphone, « Autres listes » tient sur la ligne du titre : une ligne de gagnée au-dessus de la liste. */}
        <header className="flex items-start justify-between gap-3 px-1 lg:px-0">
          <div className="min-w-0">
          <h1 className="text-titre">Chantiers</h1>
          {/* On sait toujours pour qui on regarde : l'entreprise choisie en haut, ou toutes. */}
          <p className="mt-0.5 text-courant text-encre-2">
            {nomChoisi ? (
              // « Pour » et le nom complet de l'entreprise (« Pour FS Chauffage Sàrl »), jamais « Ceux de Chauffage ».
              <>
                {"Pour "}
                <b className="font-bold text-encre">{actives.find((e) => e.id === idChoisi)?.name ?? nomChoisi}</b>
              </>
            ) : (
              "Toutes vos entreprises"
            )}
          </p>
          </div>
          <AutresListesTelephone
            forme="pastille"
            autres={autres.map((l) => ({ code: l.code, titre: l.titre, nombre: l.nombre, href: lienListe({ liste: l.code }, lien), detail: l.explication }))}
            choisie={autre}
          />
        </header>

        {/* Le sélecteur des étapes, partout : sur ordinateur large aussi, en bandeau compact au-dessus de la liste Nouveau pleine
            largeur ou du tableau de Gardé à Signé (ergonome, 16.11.2026). */}
        <div className="flex flex-col gap-3 lg:max-w-[760px]">
          {/* py-1! : la carte a py-2 d'office ; ici, plus serrée (de la place pour deux lignes de liste au téléphone). */}
          <Carte as="div" className="py-1!">
            {/* Les nombres dès la première lecture ; les lignes de Gardé à Signé (qui ajustent ces nombres pendant qu'une ligne
                décidée reste tenue à sa place) dès que ces étapes sont lues : rien ne change à l'œil. */}
            {resteLu ? (
              <Bloc lecture={resteLu} attente={rail(page)}>
                {(reste) => rail(reste?.page ?? page)}
              </Bloc>
            ) : (
              rail(null)
            )}
          </Carte>
        </div>
        {/* « Délai manqué » en évidence seulement sur Nouveau et Gardé, là où un chantier peut laisser filer son délai. */}
        <AutresListes autres={autres} choisie={autre} entreprise={lien} montrerManque={!autre && (etape === "nouveau" || etape === "garde")} />

        <Bloc
          lecture={parEntrepriseLu}
          attente={
            !idChoisi && surNouveau && actives.length > 1 ? (
              <Attente className="hidden flex-col gap-1.5 px-1 sm:flex lg:max-w-[760px] lg:px-0 xl:max-w-none">
                <span className="h-[19px] w-28 rounded-full bg-carte-2" />
                <span className="grid grid-cols-3 gap-1.5 xl:grid-cols-5">
                  {actives.map((e) => (
                    <span key={e.id} className="h-12 rounded-tuile bg-carte-2" />
                  ))}
                </span>
              </Attente>
            ) : null
          }
        >
          {(parEntreprise) =>
            parEntreprise.length > 1 && (
              <NouveauParEntreprise
                lignes={parEntreprise}
                entreprises={entreprises.map((e) => ({ id: e.id, court: e.court, nom: e.nom ?? e.court }))}
                href={(id) => lienNouveauBrut({ note: null }, id)}
                className="px-1 lg:max-w-[760px] lg:px-0 xl:max-w-none"
              />
            )
          }
        </Bloc>
        {surNouveau && <BarreCollee pour={nomChoisi ? (actives.find((e) => e.id === idChoisi)?.name ?? nomChoisi) : "toutes vos entreprises"} />}
        {/* Le filtre de note tout de suite ; les entreprises que le geste en bloc propose en « Toutes » avec les nombres par
            entreprise (le même en-tête, sans elles, en attendant). */}
        {!autre && (etape === "nouveau" || !etapeDemandee) && (
          <Bloc lecture={parEntrepriseLu} attente={enTeteNouveau([])}>
            {(parEntreprise) => enTeteNouveau(parEntreprise)}
          </Bloc>
        )}
        {autre ? (
          <ListeAutre
            liste={autre}
            jour={jour}
            page={page}
            nombre={nombreAutre(c, autre)}
            n={n}
            entreprise={lien}
            reprises={reprises}
            decisions={decisions}
            repriseIllisible={!lecturesReprise.lu}
            ecartsEnBloc={ecartsEnBloc}
            noms={Object.fromEntries(entreprises.map((e) => [e.id, e.court]))}
            envois={resteAutre?.envois ?? {}}
            entreprisesDesLettres={resteAutre?.entreprisesDesLettres ?? {}}
          />
        ) : etape === "nouveau" || !resteLu ? (
          // Nouveau : la même liste partout, pleine largeur sur ordinateur large (une rangée par avis) ; elle n'attend que la
          // première lecture.
          <div className="flex flex-col gap-3.5 lg:max-w-[760px] lg:gap-5 xl:max-w-none">
            <ListeEtape etape="nouveau" jour={jour} page={page} suite={suiteNouveau} envois={{}} entreprisesDesLettres={{}} devis={null} />
          </div>
        ) : (
          // Gardé à Signé : la liste de l'étape jusqu'à l'ordinateur moyen, le tableau de ces quatre étapes sur ordinateur large ;
          // à leur place quand ces étapes sont lues (et les devis, pour l'étape Devis). Une étape qui n'a pas pu être lue, ou
          // une réponse coupée avant elle, se dit ici, avec « Réessayer ».
          <Bloc
            key={etape}
            lecture={Promise.all([resteLu, devisPromesse, resteEtErreur])}
            attente={<AttenteCarte titre={TITRES[etape]} lignes={Math.min(6, Math.max(1, c.etapes[etape]))} className="lg:max-w-[760px] xl:max-w-none" />}
            coupe={etapesPasLues()}
          >
            {([reste, devisParEtat, etapesEtErreur]) =>
              reste ? (
                <>
                  <div className={cn("flex flex-col gap-3.5 lg:max-w-[760px] lg:gap-5", "xl:hidden")}>
                    <ListeEtape etape={etape} jour={jour} page={reste.page} suite={suiteNouveau} envois={reste.envois} entreprisesDesLettres={reste.entreprisesDesLettres} devis={devisParEtat} />
                  </div>
                  {/* Lot 5, maquette écran 5 : l'étape Devis ouvre, sur ordinateur large, le tableau des devis rangé par état (les
                      mêmes devis, mots et montants TVA comprise que la liste du téléphone) au lieu des colonnes des étapes. */}
                  {etape === "devis" && devisParEtat && !devisParEtat.erreur && devisParEtat.nombres.a_finir + devisParEtat.nombres.a_relancer + devisParEtat.nombres.envoye + devisParEtat.nombres.signe + devisParEtat.nombres.perdu > 0 ? (
                    <div className="hidden flex-col gap-3.5 xl:flex">
                      {phraseDesNombresDevis(c.etapes.devis, tousLesDevis(devisParEtat)) && (
                        <p className="text-second text-encre-2">{phraseDesNombresDevis(c.etapes.devis, tousLesDevis(devisParEtat))}</p>
                      )}
                      <TableauDevis jour={jour} devis={devisParEtat} />
                      <ListeOffresDeposees jour={jour} offres={lignesDe(reste.page, "devis").filter((l) => !l.devis && l.sousEtat === "offre_deposee")} />
                      {/* « Nouveau devis » : le bouton du menu de gauche, toujours visible à cette largeur. */}
                    </div>
                  ) : (
                    <Tableau jour={jour} page={reste.page} suite={suiteNouveau} choisie={indexEtape} envois={reste.envois} entreprisesDesLettres={reste.entreprisesDesLettres} />
                  )}
                </>
              ) : (
                etapesPasLues(etapesEtErreur?.erreur)
              )
            }
          </Bloc>
        )}
      </div>
    </Decisions>
  );
}

/** Les listes hors des étapes, en pastilles sous le rail : on y retrouve ce qui a été reporté, mis de côté ou écarté. */
function AutresListes({
  autres,
  choisie,
  entreprise,
  montrerManque,
}: {
  autres: ReturnType<typeof autresProposees>;
  choisie: AutreListe | null;
  entreprise: string | null;
  montrerManque: boolean;
}) {
  return (
    // Au téléphone : une seule ligne « Autres listes › » qui ouvre un panneau (et « Délai manqué » bien visible s'il compte).
    // Sur ordinateur : toutes les listes en pastilles, sur une ou deux lignes.
    <>
    {/* Au téléphone, le bouton est sur la ligne du titre ; ici, la seule bande « Délai manqué » quand elle compte. */}
    <AutresListesTelephone
      forme="bande"
      autres={autres.map((l) => ({ code: l.code, titre: l.titre, nombre: l.nombre, href: lienListe({ liste: l.code }, entreprise) }))}
      choisie={choisie}
      montrerManque={montrerManque}
    />
    <nav aria-label="Autres listes" className="hidden lg:block">
      <ul className="flex flex-wrap items-center gap-2">
        {/* Le même nom qu'au téléphone. */}
        <li aria-hidden className="shrink-0 pr-0.5 text-second font-semibold text-encre-2">
          Autres listes
        </li>
        {autres.map((l) => {
          const prise = choisie === l.code;
          return (
            <li key={l.code} className="shrink-0">
              <Link
                href={lienListe({ liste: l.code }, entreprise)}
                aria-current={prise ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-12 items-center gap-1.5 rounded-full px-3.5 text-[15px] font-semibold whitespace-nowrap",
                  prise ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte",
                )}
              >
                {l.titre}
                <span className={cn("font-bold", prise ? "text-fond" : "text-encre-2")}>{l.nombre}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
    </>
  );
}

/** Tous les devis de la liste, dans ses cinq états (le nombre que la liste montre, carte par carte). */
function tousLesDevis(d: { nombres: Record<"a_finir" | "a_relancer" | "envoye" | "signe" | "perdu", number> }) {
  return d.nombres.a_finir + d.nombres.a_relancer + d.nombres.envoye + d.nombres.signe + d.nombres.perdu;
}

/** Les lignes du rail à une étape, dans l'ordre de la lecture (le même qu'Aujourd'hui) : celles comptées par chiffres.etapes. */
function lignesDe(page: PageChantiers, etape: Etape): LigneChantier[] {
  return rangerChantiers(page).parEtape[etape];
}

/** Lecture coupée (plus de 300 chantiers à une étape de Gardé à Signé) : on dit qu'il en reste, on ne fait pas croire que la liste est entière. */
function Coupee({ page }: { page: PageChantiers }) {
  if (!page.suite) return null;
  return <p className="px-[18px] py-2 text-second text-encre-2">La liste est très longue : seuls les premiers chantiers sont montrés ici.</p>;
}

/** Ce que l'étape vide propose de faire, sans reproche. */
function ActionVide({ etape, page }: { etape: Etape; page: PageChantiers }) {
  const c = page.chiffres;
  if (etape === "nouveau" && c.etapes.garde > 0) return <BoutonLien variante="secondaire" href="/chantiers?etape=garde">Voir les chantiers gardés</BoutonLien>;
  if (etape === "garde" && c.etapes.nouveau > 0) return <BoutonLien variante="secondaire" href="/chantiers?etape=nouveau">Trier les nouveaux</BoutonLien>;
  if (etape === "contacte" && c.etapes.garde > 0) return <BoutonLien variante="secondaire" href="/chantiers?etape=garde">Voir les chantiers gardés</BoutonLien>;
  // Rien de gardé non plus : le geste d'avant, comme Gardé vide (contrôle d'ensemble, D14).
  if (etape === "contacte" && c.etapes.nouveau > 0) return <BoutonLien variante="secondaire" href="/chantiers?etape=nouveau">Trier les nouveaux</BoutonLien>;
  if (etape === "devis") {
    return (
      <BoutonLien variante="secondaire" href={NOUVEAU_DEVIS.href} icone={FilePlus2}>
        {NOUVEAU_DEVIS.labelLong}
      </BoutonLien>
    );
  }
  if (etape === "signe" && c.etapes.devis > 0) return <BoutonLien variante="secondaire" href="/chantiers?etape=devis">Voir les devis en cours</BoutonLien>;
  return null;
}

/** Le texte d'une étape vide ; Signé dit quel devis est le plus proche de l'être. */
function texteVide(etape: Etape, page: PageChantiers) {
  if (etape === "signe") return texteSigneVide(lignesDe(page, "devis"));
  return VIDE_ETAPE[etape].texte;
}

const TITRES: Record<Exclude<Etape, "nouveau">, string> = {
  garde: "Gardés",
  contacte: "Attendent une réponse",
  devis: "Devis en cours",
  signe: "Signés",
};

/**
 * Le titre d'une étape ; en Devis, une offre déposée n'est pas un « devis en cours » (étape 4, D10) : « Offres déposées »
 * quand il n'y a qu'elles, « Devis et offres déposées » quand les deux se côtoient.
 */
function titreEtape(etape: Exclude<Etape, "nouveau">, lignes: readonly LigneChantier[]): string {
  if (etape !== "devis") return TITRES[etape];
  const offres = lignes.filter((l) => !l.devis && l.sousEtat === "offre_deposee").length;
  if (offres === 0) return TITRES.devis;
  return offres === lignes.length ? "Offres déposées" : "Devis et offres déposées";
}

/** La liste d'une étape, au téléphone et sur ordinateur moyen. */
function ListeEtape({
  etape,
  jour,
  page,
  suite,
  envois,
  entreprisesDesLettres,
  devis,
}: {
  etape: Etape;
  jour: string;
  page: PageChantiers;
  suite: SuiteNouveau;
  envois: EtatsEnvoi;
  entreprisesDesLettres: Record<string, string>;
  devis: DevisParEtat | null;
}) {
  const c = page.chiffres;
  const lignes = lignesDe(page, etape);
  if (etape === "nouveau") {
    return <ListeNouveau jour={jour} lignes={lignes} total={c.etapes.nouveau} parNote={c.nouveauParNote} suite={suite} vide={<Vide etape={etape} page={page} />} />;
  }
  // Lot 5 : l'étape Devis est l'écran des devis, rangés par état (à finir, à relancer, envoyés), chacun ouvre son devis.
  if (etape === "devis" && devis && (devis.erreur || devis.nombres.a_finir + devis.nombres.a_relancer + devis.nombres.envoye + devis.nombres.signe + devis.nombres.perdu > 0)) {
    return (
      <>
        <ListeDevis
          jour={jour}
          devis={devis}
          offres={lignes.filter((l) => !l.devis && l.sousEtat === "offre_deposee")}
          nombres={phraseDesNombresDevis(c.etapes.devis, tousLesDevis(devis))}
        />
        <Coupee page={page} />
        <Carte as="div" className="py-0!">
          <LienCarte href={NOUVEAU_DEVIS.href}>{NOUVEAU_DEVIS.labelLong}</LienCarte>
        </Carte>
      </>
    );
  }
  if (c.etapes[etape] === 0) return <Vide etape={etape} page={page} />;
  return (
    <Carte titre={titreEtape(etape, lignes)} compteur={c.etapes[etape]} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {/* Une seule étape à l'écran, sans Nouveau : une ligne qu'on vient de décider s'y montre tout de suite. */}
      <LignesSuivies etape={etape} jour={jour} lignes={lignes} envois={envois} entreprisesDesLettres={entreprisesDesLettres} tenir={false} />
      <Coupee page={page} />
    </Carte>
  );
}

function Vide({ etape, page }: { etape: Etape; page: PageChantiers }) {
  const Icone = ETAPES_ICONES[etape];
  return (
    <Carte>
      <EtatVide icone={Icone} titre={VIDE_ETAPE[etape].titre} action={<ActionVide etape={etape} page={page} />}>
        {texteVide(etape, page)}
      </EtatVide>
    </Carte>
  );
}

const ETAPES_ICONES = Object.fromEntries(ETAPES_KIT.map((e) => [e.cle, e.icone])) as Record<Etape, (typeof ETAPES_KIT)[number]["icone"]>;

/** Ordinateur large : les cinq étapes en colonnes qui défilent chacune ; les mêmes lignes et les mêmes nombres. */
function Tableau({ jour, page, suite, choisie, envois, entreprisesDesLettres }: { jour: string; page: PageChantiers; suite: SuiteNouveau; choisie?: number; envois: EtatsEnvoi; entreprisesDesLettres: Record<string, string> }) {
  const c = page.chiffres;
  const nouveau = lignesDe(page, "nouveau");
  const colonne = (etape: Exclude<Etape, "nouveau">) => ({
    nombre: <NombreEtape nombre={c.etapes[etape]} cles={lignesDe(page, etape).map((l) => l.cle)} />,
    contenu:
      c.etapes[etape] > 0 ? (
        <LignesSuivies
          etape={etape}
          jour={jour}
          lignes={lignesDe(page, etape)}
          surTuile
          envois={envois}
          entreprisesDesLettres={entreprisesDesLettres}
          vide={{ titre: VIDE_ETAPE[etape].titre, texte: texteVide(etape, page) }}
        />
      ) : undefined,
    vide: { titre: VIDE_ETAPE[etape].titre, texte: texteVide(etape, page) },
  });
  return (
    <>
      {page.suite && (
        <p className="hidden px-1 text-courant text-encre-2 xl:block">
          Une étape compte plus de 300 chantiers : seuls les premiers sont montrés dans sa colonne. Choisissez une entreprise en haut pour raccourcir la liste.
        </p>
      )}
      <ColonnesEtapes
      className="hidden xl:block"
      defile
      egales
      sansNouveau
      choisie={choisie}
      colonnes={[
        {
          nombre: <NombreEtape nombre={c.etapes.nouveau} cles={nouveau.map((l) => l.cle)} />,
          contenu: c.etapes.nouveau > 0 ? <ColonneNouveau jour={jour} lignes={nouveau} suite={suite} /> : undefined,
          vide: VIDE_ETAPE.nouveau,
        },
        colonne("garde"),
        colonne("contacte"),
        {
          ...colonne("devis"),
          contenu: (
            <>
              {colonne("devis").contenu}
              <LienCarte href={NOUVEAU_DEVIS.href} className="min-h-12 justify-start px-1.5 text-[15px]">
                {NOUVEAU_DEVIS.labelLong}
              </LienCarte>
            </>
          ),
        },
        colonne("signe"),
      ]}
    />
    </>
  );
}

/** Une liste hors des étapes : ce qu'elle contient, ses chantiers (lus par 50), « Voir la suite » par l'adresse. */
function ListeAutre({
  liste,
  jour,
  page,
  nombre,
  n,
  entreprise,
  reprises,
  decisions,
  repriseIllisible,
  ecartsEnBloc,
  noms,
  envois,
  entreprisesDesLettres,
}: {
  liste: AutreListe;
  jour: string;
  page: PageChantiers;
  nombre: number;
  n: number;
  entreprise: string | null;
  reprises: Record<string, Reprise>;
  decisions: Record<string, { decision: string; raison: string | null }>;
  repriseIllisible: boolean;
  /** Écartés : les écarts en bloc encore en place (null : lecture manquée). */
  ecartsEnBloc: EcartEnBloc[] | null;
  noms: Record<string, string>;
  envois: EtatsEnvoi;
  entreprisesDesLettres: Record<string, string>;
}) {
  const def = AUTRES_LISTES.find((l) => l.code === liste)!;
  const reste = Math.max(0, page.total - page.lignes.length);
  return (
    <Carte titre={def.titre} compteur={nombre} className="lg:max-w-[760px] [&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      <p className="px-[18px] pb-2 text-second text-encre-2">{def.explication}</p>
      {repriseIllisible && (
        <p className="px-[18px] pb-2 text-courant font-semibold text-erreur">
          Ce qu&apos;on peut remettre à trier n&apos;a pas pu être lu : les boutons « Remettre à trier » manquent. Rechargez la page dans un instant.
        </p>
      )}
      {ecartsEnBloc === null ? (
        <p className="px-[18px] pb-2 text-courant font-semibold text-erreur">Les écarts en bloc n&apos;ont pas pu être lus : rechargez la page dans un instant.</p>
      ) : (
        <EcartsEnBloc ecarts={ecartsEnBloc} noms={noms} />
      )}
      {page.lignes.length === 0 ? (
        <p className="px-[18px] pt-1 pb-3 text-courant text-encre-2">{def.vide}</p>
      ) : liste === "fin_proche" || liste === "nouveaux_du_matin" ? (
        // ✕ ✓ seulement sur les lignes de l'étape Nouveau ; une ligne déjà en route (Gardé, Contacté…) s'affiche comme dans
        // son étape, avec sa suite à faire, sans geste de tri.
        <>
          {(() => {
            const parEtape = rangerChantiers(page).parEtape;
            return (
              <>
                <LignesADecider jour={jour} lignes={parEtape.nouveau} max="toutes" liste="trier" avecDelai depuis={`chantiers:${liste}`} />
                {(["garde", "contacte", "devis", "signe"] as const).map((etape) =>
                  parEtape[etape].length > 0 ? (
                    <LignesSuivies key={etape} etape={etape} jour={jour} lignes={parEtape[etape]} envois={envois} entreprisesDesLettres={entreprisesDesLettres} tenir={false} />
                  ) : null,
                )}
              </>
            );
          })()}
        </>
      ) : (
        <LignesAutres liste={liste} jour={jour} lignes={page.lignes} reprises={reprises} decisions={decisions} />
      )}
      {reste > 0 &&
        (n < N_MAX ? (
          <LienCarte href={lienListe({ liste }, entreprise, Math.min(N_MAX, n + PAR_PAGE))} scroll={false}>
            {reste === 1 ? "Voir le dernier" : `Voir la suite (${reste} de plus)`}
          </LienCarte>
        ) : (
          // Au-delà de 2 500 lignes, la page n'en lit pas plus : on le dit, sans faire croire que la liste est entière.
          <p className="px-[18px] py-3 text-courant text-encre-2">{`La liste s'arrête ici : ${N_MAX} chantiers montrés sur ${page.total}. Choisissez une entreprise en haut pour la raccourcir.`}</p>
        ))}
    </Carte>
  );
}
