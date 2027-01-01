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
  lienSuiteEtape,
  lireAutreListe,
  lireEtape,
  VIDE_ETAPE,
  type AutreListe,
} from "@/chantiers/chantiers";
import { lirePage, nombresParEntrepriseGardes, type NouveauDUneEntreprise, type PageChantiers } from "@/chantiers/lecture";
import { lancerEcranChantiers, LIGNES_PAR_ETAPE, nouveauParEntrepriseDeLEcran } from "@/chantiers/lecture-ecran";
import { ETAPES, type Etape, type LigneChantier } from "@/chantiers/rail";
import { lireNoteChantier, lireTypeChantier, type FiltresChantiers, type TypeChantier } from "@/chantiers/type-chantier";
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
import { EcartsEnBloc } from "./ecarter-sous-note";
import { NouveauParEntreprise } from "./par-entreprise";
import { BarreCollee } from "./barre-collee";
import { ListeCommune } from "./commune";
import { aucunDuType, ChoixType, RetourTout } from "./choix-type";
import { communeDemandee } from "@/chantiers/commune";
import { lireEcartsEnBloc, type EcartEnBloc } from "@/triage/sous-note";
import { phraseDesNombresDevis } from "@/quotes/etat-devis";
import { AutresListesTelephone, ColonneNouveau, LienSuite, LignesAutres, LignesAvecSuivi, LignesSuivies, ListeDevis, ListeNouveau, ListeSuivisDevis, NombreEtape, RailChantiers, TableauDevis, type SuiteNouveau } from "./listes";
import { cleDemandee, EnTeteNouveau, lienNouveau, noteDeDepart, NOUVEAU_MAX, paginationListe, PAR_PAGE, placeApresCle, positionValable, pourDe, textePlage } from "./en-tete-nouveau";
import { pourLeJournal } from "@/lib/journal";
import { texteDeLecture } from "@/lib/supabase/base-occupee";

export const metadata: Metadata = { title: "Chantiers" };

type Selection = FiltresChantiers & { entreprise: string | null; avisSousLaNote: boolean };

type Recherche = {
  /** Clé de place (suite_cle) après laquelle la liste reprend. */
  apres?: string | string[];
  /** Après une clé : la place du premier avis montré (« Avis 501 à 550 »), affichage seulement. */
  p?: string | string[];
  /** Suite des dépôts et des devis signalés en complément du tableau par état. */
  suivis?: string | string[];
  /** Pour quelle liste vaut la position de l'adresse (pourDe). */
  pour?: string | string[];
  /** Où commencer Nouveau, dit par la note (« 443 notés 4 » touché) : 4, 3, 2 (en dessous) ou « sans ». */
  dn?: string | string[];
  etape?: string | string[];
  liste?: string | string[];
  etat?: string | string[];
  type?: string | string[];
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

/** La position de départ dans l'adresse (0 par défaut). */
function departDemande(valeur: string | undefined) {
  return /^\d{1,9}$/.test(valeur ?? "") ? Number(valeur) : 0;
}

const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Une seule lecture de 50 à 500 lignes. Au-delà, le lien reprend après la dernière ligne lue. */
function nombreDemande(valeur: string | undefined) {
  const n = /^\d{1,4}$/.test(valeur ?? "") ? Number(valeur) : PAR_PAGE;
  return Math.min(NOUVEAU_MAX, Math.max(PAR_PAGE, Math.ceil(n / PAR_PAGE) * PAR_PAGE));
}

/**
 * Chantiers (maquette D) : le rail des cinq étapes sert de sélecteur (?etape=, Nouveau par défaut), la liste de l'étape choisie
 * dessous, et les listes hors des étapes juste sous le rail (?liste=plus_tard…). Ordinateur large : les cinq étapes en
 * colonnes qui défilent chacune, avec les mêmes lignes.
 *
 * Une seule lecture lourde pour les étapes (chantiers_ecran, 22.11.2026) : Nouveau par pages de 50 avec les nombres du jour,
 * chaque étape de Gardé à Signé (300 lignes au plus) ; la liste demandée (lirePage, ?n= lignes) pour une liste hors des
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
  const ancienne = adresseDepuisAncienFiltre({ ...recherche, etat: un(recherche.etat), note: un(recherche.note) }, lien);
  if (ancienne) redirect(ancienne);
  const type = lireTypeChantier(recherche.type);
  const noteMin = lireNoteChantier(un(recherche.note));
  const filtres = { type, note: noteMin };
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
    return <ListeCommune supabase={supabase} {...communeVue} {...filtres} idChoisi={idChoisi} actives={actives} lien={lien} apresCle={suite} position={suite ? departDemande(un(recherche.p)) : 0} />;
  }
  const cible = autre ? { liste: autre } : { etape };
  const adresseType = (type: TypeChantier) => lienListe({ ...cible, type, note: noteMin }, lien);
  const surNouveau = !autre && (etape === "nouveau" || !etapeDemandee);
  const n = nombreDemande(un(recherche.n));

  // Après les 300 premiers chantiers d'une colonne, ouvrir la suite de cette seule étape.
  // La base vérifie la clé pour l'étape, le type et les entreprises. Une clé prime sur la position chiffrée.
  const apresCle = cleDemandee(un(recherche.apres));
  const suiteEtape = !autre && etape !== "nouveau" && apresCle ? etape : null;
  const suiteSuivis = suiteEtape === "devis" && !type && recherche.suivis === "1";
  const departLu = (surNouveau || autre) && !apresCle ? departDemande(un(recherche.a)) : 0;
  // Après une clé : la place du premier avis montré, portée par l'adresse (affichage seulement).
  const positionCle = apresCle ? departDemande(un(recherche.p)) || null : null;
  // Les anciennes adresses des autres listes ne portaient que ?n=, sans « pour ». Elles ne sautent aucun avis.
  const pour = pourDe(idChoisi, noteMin, type, autre);
  const ancienNombre = autre && !recherche.pour && !apresCle && !departLu;
  if ((surNouveau || autre) && !ancienNombre && !positionValable({ a: departLu, apres: apresCle, n }, un(recherche.pour), pour)) {
    redirect(adresseType(type));
  }
  // Le serveur calcule la position de la note dans la même lecture que les lignes et les nombres.
  const dn = surNouveau && !apresCle && departLu === 0 ? noteDeDepart(un(recherche.dn)) : null;

  // Le tableau par état contient aussi les devis autonomes. Sous un type, seules les lignes de l'étape Devis font foi,
  // offres déposées comprises. Dans « Tout », la lecture des devis part toujours en parallèle et est attendue dans son bloc.
  const tableauParEtat = !type && !autre && !suiteEtape && etape === "devis";
  const devisPromesse = tableauParEtat ? lireLesDevisParEtat(supabase, { companyId: idChoisi }) : Promise.resolve(null);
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
  const parEntrepriseGardes = veutParEntreprise ? nombresParEntrepriseGardes({ type }) : null;
  const etapesLues = autre || suiteEtape
    ? null
    : lancerEcranChantiers(supabase, {
        entreprises: entreprisesLues,
        limite: surNouveau ? Math.min(n, NOUVEAU_MAX) : 0,
        ...(tableauParEtat ? { devisParEtat: true } : {}),
        type,
        apres: departLu,
        apresCle,
        departNote: dn,
        noteMin: surNouveau ? noteMin : null,
        parEntreprise: veutParEntreprise && !parEntrepriseGardes,
      });
  // Attendue juste après Nouveau : une panne lève là.
  const sansFiltreLu = etapesLues ? etapesLues.sansFiltre : Promise.resolve(null);
  const parEntrepriseLu = veutParEntreprise
    ? getProfile(supabase, user.id).then((profil) =>
        nouveauParEntrepriseDeLEcran(
          supabase,
          actives.map((e) => e.id),
          { type, membre: Boolean(profil), deLEcran: etapesLues?.parEntreprise ?? Promise.resolve({ etat: "a_lire" as const }), gardes: parEntrepriseGardes },
        ),
      )
    : Promise.resolve([]);
  const luBrut = await Promise.all([
    etapesLues
      ? etapesLues.nouveau
      : lirePage(supabase, { entreprises: entreprisesLues, liste: suiteSuivis ? "suivis_devis" : autre ?? suiteEtape, type, limite: suiteEtape ? LIGNES_PAR_ETAPE : n, apres: departLu, apresCle }),
    sansFiltreLu,
  ])
    .then(([premiere, sansFiltre]) => ({ page: premiere, sansFiltre }))
    .catch((error: unknown) => {
      console.error("Chantiers : lecture", pourLeJournal(error));
      return { echec: true as const, cleRefusee: (error as { cleRefusee?: boolean }).cleRefusee === true, erreur: error };
    });
  // Seule une clé de place refusée par la base (22023 : illisible) ramène au début de la liste ; toute autre panne se dit
  // (« Les chantiers n'ont pas pu être lus »), jamais masquée par un retour au début.
  if ("echec" in luBrut && luBrut.cleRefusee && apresCle) redirect(adresseType(type));
  const lu = "echec" in luBrut ? null : luBrut;
  // La première lecture : Nouveau et les nombres du jour, ou la liste hors des étapes.
  const page: PageChantiers | null = lu?.page ?? null;
  if (!page) {
    return (
      <div className="flex flex-col gap-2 lg:gap-5">
        <h1 className="text-titre">Chantiers</h1>
        <ChoixType type={type} href={adresseType} />
        <LectureImpossible
          titre="Les chantiers n'ont pas pu être lus"
          texte={texteDeLecture("echec" in luBrut ? luBrut.erreur : null, "La liste ne peut pas s'afficher tant que la lecture n'a pas réussi. Rien n'est perdu : réessayez dans un instant.")}
        />
      </div>
    );
  }

  const { jour, chiffres: c } = page;
  const premierEtape = suiteEtape ? placeApresCle(page.premierRang ?? positionCle, page.lignes.length, page.total, page.suite) : null;
  const selection = { ...filtres, entreprise: lien, avisSousLaNote: (lu?.sansFiltre?.etapes.nouveau ?? 0) > c.etapes.nouveau };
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
  // Une liste hors des étapes ou la suite d'une colonne ne demande qu'une seule page.
  const resteAutre = autre || suiteEtape ? await resteDe(page) : null;
  // Listes qui portent une décision : ce qu'un « Remettre à trier » ferait, chantier par chantier (proposé seulement si possible),
  // et la décision enregistrée (« Mis de côté » en contient d'écartés et de reportés).
  const reprises: Record<string, Reprise> = {};
  const decisions: Record<string, { decision: string; raison: string | null }> = {};
  // Écartés : les écarts en bloc encore en place (lot 13, étape 2), chacun avec « Annuler ». Une lecture manquée se dit.
  const ecartsEnBloc =
    autre === "ecarte" && !type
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
  // La note filtre seulement Nouveau. Le lien « Arrivés ce matin » ou « Finissent dans 7 jours » donne
  // le total du type choisi, comme la liste qu'il ouvre, même quand la note masque des avis dans Nouveau.
  const autres = autresProposees(lu?.sansFiltre ?? c, autre).map((l) => ({
    code: l.code,
    titre: l.titre,
    nombre: l.nombre,
    href: lienListe({ liste: l.code, ...filtres }, lien),
    detail: l.explication,
  }));
  const { suite, plage } = surNouveau || autre
    ? paginationListe(page, { liste: autre, entreprise: lien, filtres, pour, n, apresCle, positionCle })
    : { suite: null, plage: null };

  // Le sélecteur des étapes : ses nombres, et les clés des lignes de chaque étape (celles de la page donnée ; null : aucune).
  const rail = (lue: PageChantiers | null) => (
    <RailChantiers
      nombres={nombres}
      cles={ETAPES.map((e) => (autre || !lue ? [] : lignesDe(lue, e.code).map((l) => l.cle)))}
      choisie={autre ? undefined : indexEtape}
      liens={ETAPES.map((e) => lienListe({ etape: e.code, ...filtres }, lien))}
      tenir={surNouveau}
      className="min-[360px]:mx-2"
    />
  );
  const enTeteNouveau = (parEntreprise: readonly NouveauDUneEntreprise[]) => (
    <EnTeteNouveau
      chiffres={lu?.sansFiltre ?? c}
      type={type}
      noteMin={noteMin}
      depart={page.apres}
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
    // Un autre type, une autre liste ou une autre entreprise : aucune ligne décidée d'avant ne reste tenue ni ne compte.
    <Decisions key={pour} jour={jour} entreprises={entreprises} entrepriseChoisie={nomChoisi} idEntrepriseChoisie={idChoisi} envoisEnSuspens={resteAutre?.suspens.parEntreprise}>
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
          <h1 className="text-titre max-[360px]:text-[24px]">Chantiers</h1>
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
          <AutresListesTelephone forme="pastille" autres={autres} choisie={autre} />
        </header>

        <ChoixType type={type} href={adresseType} />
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
        <AutresListes autres={autres} choisie={autre} montrerManque={!autre && (etape === "nouveau" || etape === "garde")} />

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
                href={(id) => lienNouveau(filtres, id)}
                className="px-1 lg:max-w-[760px] lg:px-0 xl:max-w-none"
              />
            )
          }
        </Bloc>
        {surNouveau && <BarreCollee pour={nomChoisi ? (actives.find((e) => e.id === idChoisi)?.name ?? nomChoisi) : "toutes vos entreprises"} />}
        {/* Le filtre de note tout de suite ; les entreprises que le geste en bloc propose en « Toutes » avec les nombres par
            entreprise (le même en-tête, sans elles, en attendant). */}
        {surNouveau && (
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
            selection={selection}
            suite={suite}
            plage={plage}
            reprise={Boolean(apresCle || page.apres)}
            reprises={reprises}
            decisions={decisions}
            repriseIllisible={!lecturesReprise.lu}
            ecartsEnBloc={ecartsEnBloc}
            noms={Object.fromEntries(entreprises.map((e) => [e.id, e.court]))}
            envois={resteAutre?.envois ?? {}}
            entreprisesDesLettres={resteAutre?.entreprisesDesLettres ?? {}}
          />
        ) : suiteEtape && resteAutre ? (
          <Carte titre={titreEtape(suiteEtape, page)} compteur={page.total} className="lg:max-w-[760px] [&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
            <p className="flex flex-wrap items-center gap-x-3 px-[18px] text-courant text-encre-2">
              {page.lignes.length === 0
                ? "Il ne reste plus de chantier après cette position."
                : premierEtape && textePlage({ de: premierEtape, a: premierEtape + page.lignes.length - 1, total: page.total })}
              <Link href={adresseType(type)} prefetch={false} className="inline-flex min-h-12 items-center font-bold text-action-texte hover:underline">
                Revenir au début
              </Link>
            </p>
            <LignesSuivies
              etape={suiteEtape}
              jour={jour}
              lignes={page.lignes}
              envois={resteAutre.envois}
              entreprisesDesLettres={resteAutre.entreprisesDesLettres}
              tenir={false}
              suiteEtape={page.suite ? lienSuiteEtape(suiteEtape, selection, page.suiteCle, premierEtape ? premierEtape + page.lignes.length : null, suiteSuivis) : null}
            />
          </Carte>
        ) : etape === "nouveau" || !resteLu ? (
          // Nouveau : la même liste partout, pleine largeur sur ordinateur large (une rangée par avis) ; elle n'attend que la
          // première lecture.
          <div className="flex flex-col gap-3.5 lg:max-w-[760px] lg:gap-5 xl:max-w-none">
            <ListeEtape etape="nouveau" jour={jour} page={page} selection={selection} suite={suite} envois={{}} entreprisesDesLettres={{}} devis={null} />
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
                    <ListeEtape etape={etape} jour={jour} page={reste.page} selection={selection} suite={suite} envois={reste.envois} entreprisesDesLettres={reste.entreprisesDesLettres} devis={devisParEtat} />
                  </div>
                  {/* Lot 5, maquette écran 5 : l'étape Devis ouvre, sur ordinateur large, le tableau des devis rangé par état (les
                      mêmes devis, mots et montants TVA comprise que la liste du téléphone) au lieu des colonnes des étapes. */}
                  {etape === "devis" && devisParEtat && (devisParEtat.erreur || tousLesDevis(devisParEtat) > 0) ? (
                    <div className="hidden flex-col gap-3.5 xl:flex">
                      {phraseDesNombresDevis(c.etapes.devis, tousLesDevis(devisParEtat)) && (
                        <p className="text-second text-encre-2">{phraseDesNombresDevis(c.etapes.devis, tousLesDevis(devisParEtat))}</p>
                      )}
                      {devisParEtat.erreur && <p className="rounded-carte bg-presse-fond px-4 py-3 text-courant font-semibold text-presse">{devisParEtat.erreur}</p>}
                      <TableauDevis jour={jour} devis={devisParEtat} />
                      <SuivisDevis page={reste.page} selection={selection} />
                      {/* « Nouveau devis » : le bouton du menu de gauche, toujours visible à cette largeur. */}
                    </div>
                  ) : (
                    <Tableau jour={jour} page={reste.page} selection={selection} suite={suite} choisie={indexEtape} envois={reste.envois} entreprisesDesLettres={reste.entreprisesDesLettres} />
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
  montrerManque,
}: {
  autres: React.ComponentProps<typeof AutresListesTelephone>["autres"];
  choisie: AutreListe | null;
  montrerManque: boolean;
}) {
  return (
    // Au téléphone : une seule ligne « Autres listes › » qui ouvre un panneau (et « Délai manqué » bien visible s'il compte).
    // Sur ordinateur : toutes les listes en pastilles, sur une ou deux lignes.
    <>
    {/* Au téléphone, le bouton est sur la ligne du titre ; ici, la seule bande « Délai manqué » quand elle compte. */}
    <AutresListesTelephone
      forme="bande"
      autres={autres}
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
                href={l.href}
                prefetch={false}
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

/** La suite du tableau par état ne répète jamais ses devis. Une colonne ordinaire continue sur toute son étape. */
function suiteDeLaColonne(etape: Exclude<Etape, "nouveau">, page: PageChantiers, selection: Selection) {
  return lienSuiteEtape(etape, selection, page.suitesEtapes?.[etape], LIGNES_PAR_ETAPE + 1, page.totalSuivisDevis !== undefined);
}

/** Les suivis sans devis actif complètent le tableau par état sur les deux formats d’écran. */
function SuivisDevis({ page, selection }: { page: PageChantiers; selection: Selection }) {
  const lignes = lignesDe(page, "devis");
  if (!lignes.length) return null;
  const href = suiteDeLaColonne("devis", page, selection);
  const titre = titreEtape("devis", page);
  return (
    <>
      <ListeSuivisDevis jour={page.jour} lignes={lignes} titre={titre} total={page.totalSuivisDevis ?? lignes.length} />
      {href && <LienCarte href={href} prefetch={false}>{`Voir la suite des ${titre.toLowerCase()}`}</LienCarte>}
    </>
  );
}

/** Ce que l'étape vide propose de faire, sans reproche. */
function ActionVide({ etape, page, selection }: { etape: Etape; page: PageChantiers; selection: Selection }) {
  const c = page.chiffres;
  const { entreprise, type, note } = selection;
  const vers = (etape: Etape) => lienListe({ etape, type, note }, entreprise);
  if (etape === "nouveau" && selection.avisSousLaNote) {
    return <BoutonLien variante="secondaire" href={lienNouveau({ type, note: null }, entreprise)} prefetch={false}>Voir toutes les notes</BoutonLien>;
  }
  if ((etape === "nouveau" || etape === "contacte") && c.etapes.garde > 0) {
    return <BoutonLien variante="secondaire" href={vers("garde")} prefetch={false}>Voir les chantiers gardés</BoutonLien>;
  }
  if ((etape === "garde" || etape === "contacte") && c.etapes.nouveau > 0) {
    return <BoutonLien variante="secondaire" href={vers("nouveau")} prefetch={false}>Trier les nouveaux</BoutonLien>;
  }
  if (etape === "devis" && !type) {
    return (
      <BoutonLien variante="secondaire" href={NOUVEAU_DEVIS.href} icone={FilePlus2}>
        {NOUVEAU_DEVIS.labelLong}
      </BoutonLien>
    );
  }
  if (etape === "signe" && c.etapes.devis > 0) {
    const titre = type ? titreEtape("devis", page) : TITRES.devis;
    return <BoutonLien variante="secondaire" href={vers("devis")} prefetch={false}>Voir les {titre.toLowerCase()}</BoutonLien>;
  }
  return null;
}

/** Le texte d'une étape vide ; Signé dit quel devis est le plus proche de l'être. */
function motsVide(etape: Etape, page: PageChantiers, { type, avisSousLaNote }: Selection) {
  if (etape === "nouveau" && avisSousLaNote) {
    return { titre: `${type ? aucunDuType(type) : "Aucun avis"} à trier avec ces notes`, texte: "Essayez avec toutes les notes." };
  }
  if (type) {
    return { titre: `${aucunDuType(type)} ${etape === "nouveau" ? "à trier" : "à cette étape"}`, texte: "Sélectionnez « Tout » pour voir tous les types de chantiers." };
  }
  if (etape === "signe") return { titre: VIDE_ETAPE.signe.titre, texte: texteSigneVide(lignesDe(page, "devis")) };
  return VIDE_ETAPE[etape];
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
function titreEtape(etape: Exclude<Etape, "nouveau">, page: PageChantiers): string {
  if (etape !== "devis") return TITRES[etape];
  // Les nombres décrivent la liste entière, même si la page visible n’a que des dépôts ou que des devis.
  const suivis = page.totalSuivisDevis !== undefined || page.liste === "suivis_devis";
  const total = page.totalSuivisDevis ?? (suivis || page.liste === "devis" ? page.total : page.chiffres.etapes.devis);
  const offres = page.offresDeposees ?? lignesDe(page, "devis").filter((l) => l.sousEtat === "offre_deposee").length;
  if (offres === 0) return suivis ? "Devis signalés comme envoyés" : TITRES.devis;
  return offres === total ? "Offres déposées" : "Devis et offres déposées";
}

/** La liste d'une étape, au téléphone et sur ordinateur moyen. */
function ListeEtape({
  etape,
  jour,
  page,
  selection,
  suite,
  envois,
  entreprisesDesLettres,
  devis,
}: {
  etape: Etape;
  jour: string;
  page: PageChantiers;
  selection: Selection;
  suite: SuiteNouveau;
  envois: EtatsEnvoi;
  entreprisesDesLettres: Record<string, string>;
  devis: DevisParEtat | null;
}) {
  const c = page.chiffres;
  const lignes = lignesDe(page, etape);
  if (etape === "nouveau") {
    return <ListeNouveau jour={jour} lignes={lignes} total={c.etapes.nouveau} parNote={c.nouveauParNote} suite={suite} vide={<Vide etape={etape} page={page} selection={selection} />} />;
  }
  // Lot 5 : l'étape Devis est l'écran des devis, rangés par état (à finir, à relancer, envoyés), chacun ouvre son devis.
  if (etape === "devis" && devis && (devis.erreur || tousLesDevis(devis) > 0)) {
    return (
      <>
        <ListeDevis
          jour={jour}
          devis={devis}
          nombres={phraseDesNombresDevis(c.etapes.devis, tousLesDevis(devis))}
        />
        <SuivisDevis page={page} selection={selection} />
        <Carte as="div" className="py-0!">
          <LienCarte href={NOUVEAU_DEVIS.href}>{NOUVEAU_DEVIS.labelLong}</LienCarte>
        </Carte>
      </>
    );
  }
  if (c.etapes[etape] === 0) return <Vide etape={etape} page={page} selection={selection} />;
  return (
    <Carte titre={titreEtape(etape, page)} compteur={c.etapes[etape]} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {/* Une seule étape à l'écran, sans Nouveau : une ligne qu'on vient de décider s'y montre tout de suite. */}
      <LignesSuivies
        etape={etape}
        jour={jour}
        lignes={lignes}
        envois={envois}
        entreprisesDesLettres={entreprisesDesLettres}
        tenir={false}
        suiteEtape={suiteDeLaColonne(etape, page, selection)}
      />
    </Carte>
  );
}

function Vide({ etape, page, selection }: { etape: Etape; page: PageChantiers; selection: Selection }) {
  const Icone = ETAPES_ICONES[etape];
  const { titre, texte } = motsVide(etape, page, selection);
  return (
    <Carte>
      <EtatVide
        icone={Icone}
        titre={titre}
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            {selection.type && <RetourTout href={lienListe({ etape, note: selection.note }, selection.entreprise)} />}
            <ActionVide etape={etape} page={page} selection={selection} />
          </div>
        }
      >
        {texte}
      </EtatVide>
    </Carte>
  );
}

const ETAPES_ICONES = Object.fromEntries(ETAPES_KIT.map((e) => [e.cle, e.icone])) as Record<Etape, (typeof ETAPES_KIT)[number]["icone"]>;

/** Ordinateur large : les cinq étapes en colonnes qui défilent chacune ; les mêmes lignes et les mêmes nombres. */
function Tableau({ jour, page, selection, suite, choisie, envois, entreprisesDesLettres }: { jour: string; page: PageChantiers; selection: Selection; suite: SuiteNouveau; choisie: number; envois: EtatsEnvoi; entreprisesDesLettres: Record<string, string> }) {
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
          suiteEtape={suiteDeLaColonne(etape, page, selection)}
          surTuile
          envois={envois}
          entreprisesDesLettres={entreprisesDesLettres}
          vide={motsVide(etape, page, selection)}
        />
      ) : selection.type && ETAPES[choisie].code === etape ? (
        <div className="flex flex-col items-start gap-2 px-1.5 py-1.5">
          <p className="text-second font-semibold">{motsVide(etape, page, selection).titre}</p>
          <RetourTout href={lienListe({ etape, note: selection.note }, selection.entreprise)} />
        </div>
      ) : undefined,
    vide: motsVide(etape, page, selection),
  });
  return (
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
        selection.type ? colonne("devis") : {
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
  );
}

/** Une liste hors des étapes : ce qu'elle contient, ses chantiers (lus par 50), « Voir la suite » par l'adresse. */
function ListeAutre({
  liste,
  jour,
  page,
  nombre,
  selection,
  suite,
  plage,
  reprise,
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
  selection: Selection;
  suite: SuiteNouveau;
  plage: Parameters<typeof textePlage>[0] | null;
  reprise: boolean;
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
  const { type, note, entreprise } = selection;
  return (
    <Carte titre={def.titre} compteur={nombre} className="lg:max-w-[760px] [&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      <p className="px-[18px] pb-2 text-second text-encre-2">{def.explication}</p>
      {reprise && (
        <p id="autre-plage" className="flex scroll-mt-3 flex-wrap items-center gap-x-3 px-[18px] text-courant text-encre-2">
          <b className="font-bold text-encre">{plage ? textePlage(plage) : "Début de la liste replié"}</b>
          <Link href={lienListe({ liste, type, note }, entreprise)} prefetch={false} className="inline-flex min-h-12 items-center font-bold text-action-texte hover:underline">
            Revenir au début
          </Link>
        </p>
      )}
      {repriseIllisible && (
        <p className="px-[18px] pb-2 text-courant font-semibold text-erreur">
          Ce qu&apos;on peut remettre à trier n&apos;a pas pu être lu : les boutons « Remettre à trier » manquent. Rechargez la page dans un instant.
        </p>
      )}
      {type && liste === "ecarte" ? (
        <p className="px-[18px] pb-2 text-second text-encre-2">
          Les écarts en bloc concernent les deux types d’avis. Pour les annuler, choisissez « Tout ».
        </p>
      ) : ecartsEnBloc === null ? (
        <p className="px-[18px] pb-2 text-courant font-semibold text-erreur">Les écarts en bloc n&apos;ont pas pu être lus : rechargez la page dans un instant.</p>
      ) : (
        ecartsEnBloc.length > 0 && <EcartsEnBloc ecarts={ecartsEnBloc} noms={noms} />
      )}
      {page.lignes.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-[18px] pt-1 pb-3 text-courant text-encre-2">
          <p>{reprise && page.total > 0 ? "Il ne reste plus de chantier après cette position." : type ? `${aucunDuType(type)} dans cette liste.` : def.vide}</p>
          {type && <RetourTout href={lienListe({ liste, note }, entreprise)} />}
        </div>
      ) : liste === "fin_proche" || liste === "nouveaux_du_matin" ? (
        // ✕ ✓ seulement sur les lignes de l'étape Nouveau ; une ligne déjà en route (Gardé, Contacté…) s'affiche comme dans
        // son étape, avec sa suite à faire, sans geste de tri.
        <LignesAvecSuivi liste={liste} jour={jour} lignes={page.lignes} envois={envois} entreprisesDesLettres={entreprisesDesLettres} />
      ) : (
        <LignesAutres liste={liste} jour={jour} lignes={page.lignes} reprises={reprises} decisions={decisions} />
      )}
      {suite && <LienSuite suite={suite} dans="autre" />}
    </Carte>
  );
}
