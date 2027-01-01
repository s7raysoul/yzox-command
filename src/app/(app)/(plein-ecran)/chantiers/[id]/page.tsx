import { lienDuDevis } from "@/quotes/lien-du-devis";
import { adresseNouveauDevis, motDuDevisDeChantier } from "@/quotes/etat-devis";
import { estAdministrateur } from "../../../_devis-a-comparer-ecrans/administrateur";
import { CarteDevisAComparerDuChantier } from "../../../_devis-a-comparer-ecrans/entrees";
import { Building2, CalendarClock, CalendarDays, ExternalLink, FilePlus2, FileText, Hammer, Mail, MapPin, Phone, Send, UserRound, Users } from "lucide-react";
import { dossierOfficiel } from "@/chantiers/dossier-officiel";
import { deNom, phraseEnRedaction } from "@/lettres/mots";
import { phraseHorsListe } from "@/chantiers/hors-liste";
import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { notFound } from "next/navigation";
import { retourCommune } from "@/chantiers/commune";
import { lireNoteChantier, lireTypeChantier, type FiltresChantiers } from "@/chantiers/type-chantier";
import { jourMois, majuscule, manquesEnClair, nomClient, titreAffiche } from "@/chantiers/aujourdhui";
import {
  actionSuivante,
  adresseEtLieu,
  communePropre,
  delaiEnClair,
  etatDevis,
  telephoneLisible,
  lienListe,
  lireAutreListe,
  lireEtape,
  phraseEtat,
  progression,
  RAISONS_ECART,
  titreEtat,
  type DecisionLue,
} from "@/chantiers/chantiers";
import { lireChantier } from "@/chantiers/lecture";
import { NON_COCHEES, type LigneChantier } from "@/chantiers/rail";
import { entrepriseAffichee, entrepriseDuLien } from "@/companies/choix";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { formatCount } from "@/estimates/numbers";
import { longDate, longDateTime, relativeDateTime, shortDate, todayZurich } from "@/lib/format";
import { lireDebutDeLEnvoi } from "@/offers/debut-envoi";
import { porteLeDebutDesTravaux } from "@/offers/envoi-gagne";
import { BoutonItineraire } from "@/app/(app)/_outils/itineraire";
import type { DebutVu } from "@/app/(app)/_outils/debut-travaux";
import { originHref } from "@/lib/origins";
import { officialReference, vaudFaoNumber } from "@/lib/references";
import { CFC_LABELS, SOURCE_LABELS } from "@/lib/referentiels";
import { displayHeading } from "@/lib/sentence-case";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { buildingSummary } from "@/places/regbl-codes";
import { displayName } from "@/team/rules";
import { boutonClass, rondClass } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { ProgressionChantier } from "@/kit/etapes";
import { NoteChiffre, notesTriees } from "@/kit/notes";
import { Pastille } from "@/kit/pastille";
import { lireReecritureDeLaLettre } from "@/app/(app)/_lettres/actions";
import { Repli } from "@/kit/repli";
import { Decisions, type EntrepriseCourte } from "@/app/(app)/_decisions/decisions";
import { LieuEntete } from "@/app/(app)/_lieu/lieu-entete";
import { LieuRefresh } from "@/app/(app)/_lieu/lieu-refresh";
import { BarreChantier, PreparerPour, RemettreATrier } from "./barre";
import { LaLettre } from "./la-lettre";
import { montantDeLaLigne, sansDevisPerduEnSigne } from "@/chantiers/montant-ligne";
import { DossierAppelOffres } from "./dossier-ao";
import { DepotVersDevis, LienDepotVersDevis, SansOuvrirLesFichiers } from "./depot-vers-devis";
import { entreprisesPourLeChiffrage } from "./chiffrage-pour";
import { phraseResultat } from "@/app/(app)/_offre/resultat";
import { phraseSigne } from "@/offers/signe";
import { texteFacon } from "@/offres/bordereau";
import { lireFiche, lireProjet, type Fiche } from "./lectures";
import { Notes } from "./notes";
import { envoiEnSuspens, etatEnvoi, texteEnvoi } from "@/offers/texte-envoi";
import { EnvoiNonConfirme } from "@/app/(app)/_lettres/envoi-non-confirme";
import { OuvrirAncre } from "./ancre";
import { lireReprises } from "@/app/(app)/_decisions/reprise-lecture";
import { etatRedactions, type EtatRedactions } from "./redactions";
import { ARCHITECTE_NE_PLUS_CONTACTER_ECRAN, commentPart, coordonneesAMontrer, versArchitecteMarque } from "./destinataires";
import { repriseDe, type Reprise } from "@/app/(app)/_decisions/reprise";
import { decisionDuChantier, decisionPour, decisionsParEntreprise, texteDecision, type DecisionDuChantier } from "@/app/(app)/_decisions/decision-entreprise";
import { pourLeJournal } from "@/lib/journal";

// Page d'un chantier (lot 3, maquette D) : en haut, une phrase qui dit l'état en clair et la progression par étapes ; puis ce
// qui se fait, où, pour quelles entreprises, quand ça ferme ; qui contacter ; la lettre ou l'offre de chaque entreprise ; les
// devis ; et, repliés, le projet, le lieu, les notes et les détails de l'avis. Un seul bouton principal, en bas, qui fait
// l'étape suivante (barre.tsx), par le module commun des décisions.
//
// Deux sources : la ligne du chantier dans le rail (lireChantier : étape, état, ce qui bloque, entreprises cochées, délai), qui
// dit la même chose que la liste et qu'Aujourd'hui ; et les lectures de l'ancienne fiche (lectures.ts) pour ce que le rail ne
// rend pas encore (brouillons par entreprise, devis, notes, décision enregistrée, lieu).

type Params = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Partial<Record<"depuis" | "entreprise" | "type" | "note", string | string[]>>>;
};

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const projet = UUID_RE.test(id) ? await lireProjet(id) : null;
  if (!projet) return { title: "Page introuvable" };
  return { title: projet.commune?.trim() ? `Chantier à ${projet.commune.trim()}` : displayHeading(projet, { max: 50 }) };
}

/** D'où l'on vient : Aujourd'hui, une liste de Chantiers (« chantiers:garde »), un autre écran ; sinon la liste de son étape. */
function retourDe(
  depuis: string | null,
  ligne: LigneChantier | null,
  lien: string | null,
  lieu: { commune: string | null; canton: string | null },
  filtres: FiltresChantiers,
): { href: string; label: string; arriere?: boolean; marque?: string } {
  // Lot 7a : venu de la liste d'une commune, le retour y ramène, même sans historique (nouvel onglet).
  const commune = retourCommune(depuis, lieu, lien, filtres);
  if (commune) return commune;
  if (depuis === "accueil") return { href: "/", label: "Aujourd'hui", arriere: true };
  // Ouvert depuis une carte du tour (lot 6) : le retour ramène au tour, à la même carte (les passées du jour sont gardées sur
  // l'appareil, celle-ci n'étant ni décidée ni passée revient en premier).
  if (depuis === "tour") return { href: "/tour", label: "le tour", arriere: true };
  // Venu d'un résultat de la recherche (ouverte par-dessus n'importe quelle page) : revenir en arrière, aux résultats.
  if (depuis === "recherche") return { href: "/chercher", label: "la recherche", arriere: true, marque: "recherche:retour" /* clé lue par la palette (shell/command-palette.tsx, CLE_RETOUR) */ };
  if (depuis?.startsWith("chantiers")) {
    const cible = depuis.slice("chantiers:".length);
    const etape = lireEtape(cible);
    const autre = lireAutreListe(cible);
    // Venu de la liste : un vrai retour en arrière quand c'est possible (la liste retrouve sa position, B1).
    // Sans historique, le retour garde l'entreprise, le type et la note de la liste d'où l'on vient.
    const href = autre ? lienListe({ liste: autre, ...filtres }, lien) : lienListe({ etape: etape ?? "nouveau", ...filtres }, lien);
    return { href, label: "Chantiers", arriere: true };
  }
  const origine = originHref(depuis);
  if (origine) return { href: origine.href, label: origine.label };
  if (ligne?.etape) return { href: lienListe({ etape: ligne.etape, ...filtres }, lien), label: "Chantiers" };
  const autre = lireAutreListe(ligne?.horsRail);
  return { href: autre ? lienListe({ liste: autre, ...filtres }, lien) : lienListe({ etape: "nouveau", ...filtres }, lien), label: "Chantiers" };
}

type Raw = Record<string, unknown>;

/** Un champ de l'annonce simap (textes pris en français), comme l'ancienne fiche. */
function rawValue(raw: unknown, path: string): string | null {
  let value: unknown = raw;
  for (const key of path.split(".")) {
    if (value == null || typeof value !== "object") return null;
    value = (value as Raw)[key];
  }
  if (value && typeof value === "object" && "fr" in (value as Raw)) {
    const m = value as Record<string, string | null>;
    value = m.fr ?? m.de ?? m.it ?? m.en;
  }
  if (typeof value === "string") return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || null;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

/**
 * L'état d'une lettre ou d'une offre, dit sans jamais contredire ce qui lui manque (G2) : « Prête » seulement pour la lettre
 * dont la base dit qu'il ne lui manque rien (celle de la ligne) ; « marquée prête » pour une autre (on ne sait pas ce qui lui
 * manque) ; jamais de nombre (l'écran de la lettre compte autrement que la base : aucun nombre plutôt que deux différents).
 */
/** Une rédaction en file ou en cours : un seul mot partout, « se rédige » (« à préparer » ne se dit que s'il faut un geste). */
const SE_REDIGE = "Se rédige";

/** Le mot du bouton du bas dans l'en-tête : « La lettre se réécrit… » → « la lettre se réécrit ». */
function motDuBouton(libelle: string): string {
  return `${libelle.charAt(0).toLowerCase()}${libelle.slice(1)}`.replace(/…$/, "");
}

function etatLettre(status: string, manque: string | null, connue: boolean, canal: string | null = null): string {
  if (manque) return manque.replace(/^Il manque /, "À compléter : il manque ");
  // Par la poste : « Mettre au courrier à poster » se fait sur la page de la lettre ; dans le courrier : « à poster » ; partie :
  // « Postée » (la date suit, à part). Jamais « Envoyer » ni « Relire ».
  if (canal === "courrier") {
    if (status === "brouillon") return "Écrite, à mettre au courrier à poster";
    if (status === "pret") return "Au courrier, à poster";
    if (status === "envoye") return "Postée";
  }
  switch (status) {
    case "preparation":
      return SE_REDIGE;
    case "brouillon":
      // Une lettre « brouillon » est écrite (la rédaction en cours se dit « se rédige ») : jamais « en préparation ».
      return "Écrite, à relire";
    case "pret":
      return connue ? "Prête à relire" : "Marquée prête";
    case "a_imprimer":
      return "Imprimée, à poster";
    case "erreur":
      return "La rédaction a échoué";
    case "envoye":
      return "Partie";
    case "ignore":
      return "Mise de côté";
    default:
      return status;
  }
}

/**
 * Les rédactions par l'IA de ce chantier, entreprise par entreprise (dernière tâche « draft » de chacune) : en cours, ou
 * n'ayant pas abouti. Une lecture qui échoue lève (jamais « rien en cours » en silence).
 */
async function lireRedactions(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], id: string): Promise<EtatRedactions> {
  const { data, error } = await supabase
    .from("jobs")
    .select("payload, status, created_at, started_at")
    .eq("type", "draft")
    .eq("payload->>projectId", id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(`Lecture des rédactions impossible : ${error.message}`);
  return etatRedactions(data ?? [], Date.now());
}

export default async function ChantierPage({ params, searchParams }: Params) {
  const [{ id }, recherche] = await Promise.all([params, searchParams]);
  if (!UUID_RE.test(id)) notFound();
  const depuis = (Array.isArray(recherche.depuis) ? recherche.depuis[0] : recherche.depuis) ?? null;
  const [appareil, lecture] = await Promise.all([getChoix(), getLectureEntreprises()]);
  // Une seule vérité par écran : ouverte depuis une liste montrée par un lien ?entreprise= (§ 2.9), la page montre la même
  // entreprise que la liste (le lien l'emporte, sans changer le choix de l'appareil) ; sinon le choix de l'appareil.
  const lien = entrepriseDuLien(recherche.entreprise, lecture.actives);
  const idMontre = entrepriseAffichee(lien, appareil?.id ?? null);
  const choix = idMontre ? { id: idMontre } : null;
  const { supabase } = await requireUser();
  const [lu, fiche, redactions] = await Promise.all([
    lireChantier(supabase, id, choix ? [choix.id] : null).catch((error: unknown) => {
      console.error("Chantier : lecture du rail", pourLeJournal(error));
      return undefined;
    }),
    lireFiche(id, choix?.id ?? null),
    lireRedactions(supabase, id).catch((error: unknown) => {
      console.error("Chantier : lecture des rédactions", { projectId: id, erreur: (error as Error).message });
      return "illisible" as const;
    }),
  ]);
  const redigees = redactions === "illisible" ? new Set<string>() : redactions.enCours;
  const echouees = redactions === "illisible" ? new Set<string>() : redactions.echouees;
  const reecritures = redactions === "illisible" ? new Set<string>() : redactions.reecritures;
  if (!fiche) notFound();
  const ligne = lu?.ligne ?? null;
  // La décision que la page montre : celle de l'entreprise choisie (lectures.ts), sinon, en « Toutes », celle tirée de
  // decisions[] de la ligne (revenu compris) ; plus l'ancien résumé project_triage, qui faisait paraître « pas trié » un
  // chantier écarté par une seule entreprise.
  const decisionVue = choix ? fiche.decision : decisionDuChantier(ligne);
  // Trois lectures qui ne dépendent que de la fiche et de la ligne lues, en même temps (avant : l'une après l'autre) : les
  // lettres réécrites au « Garder » (lireReecritureDeLaLettre), pour le dire une fois ; les lettres signées sans devis, leur
  // début des travaux (lireDebutDeLEnvoi), posé dans « Sa réponse » ; ce qu'un « Remettre à trier » ferait (lireReprises).
  const reecrites = new Map<string, { le: string; texte: string }>();
  const debuts = new Map<string, DebutVu>();
  const [, , lectureReprise] = await Promise.all([
    Promise.all(
      fiche.brouillons
        .filter((b) => b.kind === "prise_de_contact" && (b.status === "brouillon" || b.status === "pret"))
        .map(async (b) => {
          const r = await lireReecritureDeLaLettre(b.id).catch(() => null);
          if (r && "le" in r) reecrites.set(b.id, { le: r.le, texte: r.texte });
        }),
    ),
    Promise.all(
      fiche.brouillons
        .filter((b) => b.kind === "prise_de_contact" && porteLeDebutDesTravaux(b))
        .map(async (b) => {
          const vu = await lireDebutDeLEnvoi(supabase, b.id, todayZurich()).catch(() => null);
          if (vu) debuts.set(b.id, vu);
        }),
    ),
    decisionVue
      ? lireReprises(supabase, [id], choix?.id ?? null).catch((error: unknown) => {
          console.error("Chantier : lecture de la remise à trier", { projectId: id, erreur: (error as Error).message });
          return "illisible" as const;
        })
      : null,
  ]);
  const parEntreprise = choix ? [] : decisionsParEntreprise(ligne);
  const jour = lu?.jour ?? fiche.jour;
  const { projet } = fiche;
  const entreprises: EntrepriseCourte[] = lecture.actives.map((e) => ({ id: e.id, court: nomCourt({ name: e.name, short_name: e.short_name }), nom: e.name, material: e.material }));
  const court = new Map(fiche.entreprises.map((e) => [e.id, nomCourt({ name: e.name, short_name: e.short_name })]));
  const noms = (ids: readonly string[]) => ids.flatMap((i) => (court.has(i) ? [court.get(i)!] : []));
  const listeNoms = (ids: readonly string[]) => {
    const n = noms(ids);
    return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} et ${n[n.length - 1]}`;
  };
  const retour = retourDe(depuis, ligne, lien, fiche.projet, {
    type: lireTypeChantier(recherche.type),
    note: lireNoteChantier(Array.isArray(recherche.note) ? recherche.note[0] : recherche.note),
  });
  const offre = projet.kind === "appel_offres";
  const decision: DecisionLue = decisionVue
    ? { decision: decisionVue.decision, raison: decisionVue.reason, jusqua: decisionVue.snooze_until, permis: decisionVue.snooze_until_permit }
    : null;

  // Les adresses des anciens écrans gardés (lettre, offre, message commun) : leur retour ramène ici (retour=chantier).
  const suite = new URLSearchParams({ retour: "chantier", ...(depuis ? { depuis } : {}) }).toString();
  const message = fiche.message && fiche.message.status !== "ignore" ? fiche.message : null;
  const brouillonDe = new Map(fiche.brouillons.map((d) => [d.company_id, d]));
  // Lot 4 : une lettre de prise de contact s'ouvre sur l'écran « La lettre », une offre d'appel d'offres sur « L'offre », sous
  // le chantier. L'ancien éditeur reste joignable depuis « ⋯ » (« Modifier le texte »).
  const lienOffre = (companyId: string) =>
    `/chantiers/${id}/${offre ? "offre" : "lettre"}/${companyId}${depuis ? `?depuis=${encodeURIComponent(depuis)}` : ""}`;
  const lienMessage = `/projets/${id}/contact?${suite}`;
  const lettreHref = ligne
    ? ligne.lettre?.sorte === "message_commun" || (!ligne.lettre && message)
      ? lienMessage
      : (ligne.entreprises[0] ?? fiche.brouillons.find((d) => d.status !== "ignore")?.company_id)
        ? lienOffre((ligne.entreprises[0] ?? fiche.brouillons.find((d) => d.status !== "ignore")?.company_id)!)
        : null
    : null;
  const devisLigne = ligne?.quoteId ? fiche.devis.find((q) => q.id === ligne.quoteId) : null;
  // Jamais « /entreprises/undefined/… » : sans entreprise connue pour ce devis, pas de lien.
  const entrepriseDevis = devisLigne?.company_id ?? ligne?.entreprises[0];
  // Signé par une lettre ou une offre avec un devis perdu sur la ligne : pas de « Ouvrir le devis » vers ce devis perdu
  // (sansDevisPerduEnSigne, vu au navigateur, finitions du lot 8).
  const quoteIdDeLaLigne = ligne ? sansDevisPerduEnSigne(ligne).quoteId : null;
  const devisHref = quoteIdDeLaLigne && entrepriseDevis ? lienDuDevis(quoteIdDeLaLigne) : null;
  // Une entreprise dont l'IA écrit déjà la lettre n'est pas « à préparer » : le bouton du bas dit que la rédaction est en cours.
  const aPreparer =
    ligne?.etape === "garde" && !ligne.lettre && !message
      ? ligne.entreprises.find((c) => !redigees.has(c) && (!brouillonDe.has(c) || brouillonDe.get(c)!.status === "ignore"))
      : undefined;
  const enRedaction = ligne?.etape === "garde" && !ligne.lettre && ligne.entreprises.some((c) => redigees.has(c));
  // « Remettre à trier » : proposé seulement si le serveur le juge possible (une décision du Tri, rien de parti ni d'engagé).
  // Une lecture manquée se dit à l'écran (carte « Décision ») : le bouton ne disparaît jamais en silence.
  const bilan = lectureReprise && lectureReprise !== "illisible" ? (lectureReprise.get(id) ?? null) : null;
  const aReprendre: Reprise | null = bilan?.ok ? repriseDe(bilan) : null;
  const refusReprise =
    lectureReprise === "illisible"
      ? "Ce qu'on peut remettre à trier n'a pas pu être lu : le bouton « Remettre à trier » manque. Rechargez la page dans un instant."
      : bilan && !bilan.ok && bilan.raison === "refus"
        ? bilan.message
        : null;
  const action = ligne
    ? actionSuivante(ligne, {
        reprise: aReprendre !== null,
        lettre: lettreHref,
        devis: devisHref,
        aPoster: message?.status === "a_imprimer" ? message.id : null,
        preparer: aPreparer ? { companyId: aPreparer, href: lienOffre(aPreparer) } : null,
        enRedaction,
        redactionEchouee: aPreparer !== undefined && echouees.has(aPreparer),
      })
    : null;

  // Lot 4 : un chantier contacté par une lettre (pas une offre) dont on attend la réponse : « Noter sa réponse » (la carte « La
  // lettre », en tête de page), et « Relancer » à côté quand la relance est due (le chemin existant des relances, À valider) ;
  // plus « Ouvrir le suivi » vers l'ancien écran.
  const lettrePartie =
    !offre && ligne?.etape === "contacte"
      ? fiche.brouillons.find((d) => d.kind === "prise_de_contact" && (d.status === "envoye" || d.sent_at !== null) && !envoiEnSuspens(d) && !d.group_member && (!d.outcome || d.outcome === "en_attente"))
      : undefined;
  // La lettre partie (ou l'appel fait) et sa réponse, s'il y en a une : une visite se dit « Visite mercredi 18 novembre » (G5),
  // un appel « Rappeler le … » (G6).
  const suiviLettre =
    !offre && ligne?.etape === "contacte"
      ? fiche.brouillons.find((d) => d.kind === "prise_de_contact" && (d.status === "envoye" || d.sent_at !== null) && !envoiEnSuspens(d) && !d.group_member)
      : undefined;
  const parAppel = suiviLettre?.sent_via === "telephone";
  const repondu = suiviLettre && suiviLettre.outcome && suiviLettre.outcome !== "en_attente" && suiviLettre.outcome !== "pas_joint" && suiviLettre.outcome !== "perdu";
  // Le geste du bas : noter la réponse (un appel : noter le rappel, avec le téléphone, jamais l'enveloppe) ; une réponse notée
  // (il a répondu, une visite) : faire le devis, plutôt qu'« Ouvrir le suivi » qui doublait « Voir la lettre envoyée ».
  // Étape 9 : une lettre par téléphone pas encore faite (N3) : « Préparer l'appel », ou, si personne n'a répondu, « Rappeler
  // le 000… » (téléphone, jamais l'enveloppe ni « Compléter la lettre ») ; une lettre qui se réécrit (N4) : « La lettre se
  // réécrit… », inactif.
  const appelAFaire =
    !offre && ligne?.etape === "garde"
      ? fiche.brouillons.find((d) => d.kind === "prise_de_contact" && d.channel === "telephone" && (d.status === "brouillon" || d.status === "pret") && !d.group_member && (!choix || d.company_id === choix.id))
      : undefined;
  const enReecriture = !offre && ligne?.etape === "garde" && ligne.entreprises.some((c) => reecritures.has(c));
  // Une offre déposée (N9) : le bas de page mène à elle (le résultat, ou retirer le dépôt).
  const offreDeposeeVue = offre ? fiche.brouillons.find((d) => d.kind === "offre" && d.depose_le && (!choix || d.company_id === choix.id)) : undefined;
  const actionVue: typeof action = enReecriture
    ? { sorte: "redaction", libelle: "La lettre se réécrit…" }
    : offreDeposeeVue && (!action || action.sorte === "ouvrir")
      ? { sorte: "ouvrir", libelle: "Ouvrir l'offre", href: lienOffre(offreDeposeeVue.company_id), icone: "offre" }
    : appelAFaire && action?.sorte === "ouvrir"
      ? versArchitecteMarque(fiche.architecte?.ne_plus_contacter, appelAFaire.recipient_kind)
        ? { sorte: "ouvrir", libelle: "Ouvrir la lettre", href: lienOffre(appelAFaire.company_id), icone: "lettre" }
        : appelAFaire.outcome === "pas_joint" && appelAFaire.recipient_phone?.trim()
        ? { sorte: "ouvrir", libelle: `Rappeler le ${appelAFaire.recipient_phone.trim()}`, href: `tel:${appelAFaire.recipient_phone.replace(/[^\d+]/g, "")}`, icone: "appel" }
        : { sorte: "ouvrir", libelle: "Préparer l'appel", href: lienOffre(appelAFaire.company_id), icone: "appel" }
      : action?.sorte === "ouvrir" && action.icone !== "relance"
        ? lettrePartie
          ? { sorte: "ouvrir", libelle: parAppel ? "Noter le rappel" : "Noter sa réponse", href: "#sa-reponse", icone: parAppel ? "appel" : "lettre" }
          : repondu
            ? { sorte: "ouvrir", libelle: "Faire le devis", href: adresseNouveauDevis({ projet: id, entreprise: suiviLettre?.company_id ?? ligne?.entreprises[0] }), icone: "devis" }
            : action
        : action;
  // La relance d'une lettre se fait sur l'écran de la lettre (étape 9, N6).
  const relancer = lettrePartie && ligne && (ligne.relanceAFaire || ligne.blocage === "relance_due") ? lienOffre(lettrePartie.company_id) : null;

  const nomsLigne = ligne ? listeNoms(ligne.entreprises) : "";
  const titre = communePropre(projet.commune) || (ligne ? titreAffiche(ligne) : null) || displayHeading(projet, { fallback: "Chantier" });
  // Ce qui a eu lieu, d'après les lectures de la fiche : gardé (décision « garder », une lettre ou une offre, un message commun),
  // contacté (une lettre ou un message parti). Une étape franchie sans avoir eu lieu s'affiche « sautée », jamais faite.
  // « Gardé : fait » seulement sur des faits sûrs : la décision « garder », un envoi, ou un message commun. Un brouillon ne
  // suffit pas : created_by ne distingue pas un brouillon fait à la main d'une rédaction lancée en lot par un membre, et sa date
  // de modification bouge à chaque écriture automatique (adresse, prochaine action, lien vidé, mise de côté, régénération).
  // Une offre réservée dont l'envoi n'a jamais été confirmé ne compte pas comme partie.
  const envoye = fiche.brouillons.some((d) => (d.status === "envoye" || d.sent_at !== null) && !envoiEnSuspens(d)) || fiche.message?.status === "envoye";
  // Lot 13 : l'étape « Gardé » ne vient que d'une décision « garder », ou d'une lettre partie sans confirmation (sous-état
  // envoi_en_cours) ; une lettre préparée seule ne la fait jamais. Sans décision, un chantier contacté montre « Gardé » sauté.
  const envoiEnCours = ligne?.sousEtat === "envoi_en_cours";
  // Un appel d'offres dont l'offre est déposée a fait son contact (D8) : « Contacté » n'est pas un oubli.
  const offreDeposee = offre && fiche.brouillons.some((d) => d.kind === "offre" && d.depose_le);
  const faits = {
    garde: decisionVue?.decision === "garder" || envoiEnCours,
    contacte: envoye || offreDeposee,
  };
  const prog = ligne ? progression(ligne, decision, faits) : null;
  // Contacté pour la base, mais le seul envoi n'est pas confirmé : la phrase le dit (« Envoi en cours… », puis « Envoi non
  // confirmé »), au lieu de « Questions envoyées ».
  const suspendu = (ligne?.etape === "contacte" || envoiEnCours) && !envoye ? fiche.brouillons.find((d) => envoiEnSuspens(d)) : undefined;
  const enSuspens = suspendu ? texteEnvoi(etatEnvoi(suspendu)) : null;
  // « Gardé » sans décision : seule une lettre ou une offre préparée automatiquement l'y range (B1). La page dit pourquoi il
  // est là ; la barre du bas propose « Écarter ».
  // Pour « Changer » : les offres de ce chantier réservées mais pas confirmées (« Envoi en cours… », « Envoi non confirmé »).
  const envoisEnSuspens = Object.fromEntries(
    fiche.brouillons.flatMap((d) => {
      const etat = etatEnvoi(d);
      return etat ? [[`${fiche.projet.id}:${d.company_id}`, etat] as const] : [];
    }),
  );
  const sansDecision = ligne?.etape === "garde" && !envoiEnCours && !decisionVue && !envoye && !fiche.message;
  // Lot 4 : une offre déposée (offre_deposer) range le chantier en « Devis » (sous-état offre_deposee) : la phrase le dit.
  const deposee = ligne?.sousEtat === "offre_deposee" ? fiche.brouillons.find((d) => d.kind === "offre" && d.depose_le && (!choix || d.company_id === choix.id)) : undefined;
  const phraseDepot = deposee?.depose_le ? `Offre déposée le ${longDate(deposee.depose_le)}${deposee.depose_par ? ` ${texteFacon(deposee.depose_par)}` : ""}` : null;
  // Pendant la réécriture (N4), la phrase ne dit pas ce qui manque à l'ancienne lettre ; un appel manqué dit son rappel (N3).
  const phraseLettre = enReecriture
    ? `Gardé${nomsLigne ? ` pour ${nomsLigne}` : ""}, la lettre se réécrit avec la nouvelle mise en forme`
    : appelAFaire
      ? appelAFaire.outcome === "pas_joint"
        ? `Gardé${nomsLigne ? ` pour ${nomsLigne}` : ""}, appel manqué${appelAFaire.next_action_on ? `, à rappeler le ${jourLongPastille(appelAFaire.next_action_on)}` : ""}`
        : `Gardé${nomsLigne ? ` pour ${nomsLigne}` : ""}, appel à préparer`
      : // La rédaction en file ou en cours (les tâches lues ici, comme le bouton du bas) : l'en-tête reprend le mot du bouton
        // (« La lettre se rédige… », « La lettre se réécrit… ») ; jamais un autre. La base ne lit pas les tâches et dirait encore
        // « lettre à préparer » (aucune lettre n'existe avant la fin de la rédaction).
        actionVue?.sorte === "redaction"
        ? `Gardé${nomsLigne ? ` pour ${nomsLigne}` : ""}, ${motDuBouton(actionVue.libelle)}`
        : null;
  const pourquoiLa = sansDecision ? `${ligne?.sorte === "appel_offres" ? "Offre préparée" : "Lettre préparée"} automatiquement${nomsLigne ? ` pour ${nomsLigne}` : ""}, pas encore décidé` : null;
  const delai = ligne ? delaiEnClair(ligne, jour) : null;
  // « Préparer la lettre » n'est proposé que pour une entreprise active que l'analyse dit concernée (PourVosEntreprises).
  const preparable = fiche.matches.some((m) => m.company_id && fiche.entreprises.some((e) => e.id === m.company_id && e.is_active));
  const horsListe = phraseHorsListe(projet, new Date(), preparable);
  const choisie = choix ? (court.get(choix.id) ?? null) : null;

  return (
    <Decisions jour={jour} entreprises={entreprises} entrepriseChoisie={choisie} idEntrepriseChoisie={choix?.id ?? null} envoisEnSuspens={envoisEnSuspens}>
      <EnTeteSousPage
        retour={retour}
        titre={ligne ? titreEtat(ligne, nomsLigne) : "Chantier"}
        action={
          projet.official_url ? (
            <a href={projet.official_url} target="_blank" rel="noreferrer" aria-label="Ouvrir l'avis officiel (nouvel onglet)" title="Ouvrir l'avis officiel" className={rondClass({ variante: "flottant" })}>
              <ExternalLink aria-hidden />
            </a>
          ) : undefined
        }
      />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre [overflow-wrap:anywhere]">{titre}</h1>
        {ligne ? (
          <p className="mt-1.5 text-[18px] leading-[1.4] font-medium text-encre text-pretty">{insecable(enSuspens ? enSuspens.replace(/…$/, "") : phraseDepot ?? pourquoiLa ?? phraseLettre ?? phraseEtat(ligne, jour, nomsLigne, decision, (r) => RAISONS_ECART[r] ?? null, Boolean(delai?.presse)))}.</p>
        ) : (
          lu === undefined ? (
            <p className="mt-1.5 text-courant text-encre-2">L&apos;état de ce chantier n&apos;a pas pu être lu : rechargez la page dans un instant.</p>
          ) : (
            // Sur aucune liste : terminé sans décision, on le dit avec sa date et ce qu'on peut encore faire (relecture finale du
            // lot 4 : « sur aucune liste » était flou).
            <>
              <p className="mt-1.5 text-[18px] leading-[1.4] font-medium text-encre text-pretty">{horsListe.etat}</p>
              {horsListe.suite && <p className="mt-1 text-courant text-encre-2">{horsListe.suite}</p>}
            </>
          )
        )}
        {/* Page d'un devis : son montant en haut (hors taxe, dit provisoire tant qu'un prix manque), comme sur la liste. */}
        {/* En Signé, le montant gagné (signe_ht, lettre ou offre gagnée comprise) ; en Devis, celui du devis : montantDeLaLigne. */}
        {ligne && (ligne.etape === "devis" || ligne.etape === "signe") && montantDeLaLigne(ligne) && (
          <p className="mt-1 text-[18px] font-bold text-encre">{montantDeLaLigne(ligne)}</p>
        )}
        {/* Pour qui la page agit, toujours dit : l'entreprise du lien ou de l'appareil, ou toutes (un ✓ vaut pour elle). */}
        {lu?.horsChoix && choisie ? (
          <p className="mt-1.5 text-second text-encre-2">{`Ce chantier ne concerne pas ${choisie} : il est montré pour toutes vos entreprises.`}</p>
        ) : (
          <p className="mt-1.5 text-second text-encre-2">
            {choix ? (
              <>
                {"Pour "}
                <b className="font-bold text-encre">{lecture.actives.find((e) => e.id === choix.id)?.name ?? choisie}</b>
              </>
            ) : (
              "Pour toutes vos entreprises"
            )}
          </p>
        )}
        {/* Le délai en pastille seulement quand il presse (deux jours au plus) ; sinon il est dit dans « Le chantier ». */}
        {suiviLettre?.outcome === "visite" && suiviLettre.next_action_on ? (
          <Pastille ton={delai?.presse ? "presse" : "neutre"} icone={CalendarDays} className="mt-3 whitespace-normal py-1.5 text-left">
            {insecable(`Visite ${jourLongPastille(suiviLettre.next_action_on)}`)}
          </Pastille>
        ) : (
          delai?.presse && (
            <Pastille ton="presse" icone={CalendarClock} className="mt-3 whitespace-normal py-1.5 text-left">
              {insecable(parAppel && suiviLettre?.next_action_on && /^Relancer/.test(delai.texte) ? `Rappeler le ${jourLongPastille(suiviLettre.next_action_on)}` : delai.texte)}
            </Pastille>
          )
        )}
      </div>
      {prog && <ProgressionChantier etape={prog.etape} arret={prog.arret} sautees={prog.sautees} className="mt-2" />}

      <div className="flex flex-col gap-3.5 px-3 pt-5">
        {/* Lot 4 : la lettre de chaque entreprise en tête d'un chantier gardé ou contacté (elle s'écrit, elle est là, elle est
            partie, sa réponse). Les offres gardent leur carte « Les offres » plus bas. */}
        {/* Lot 8 : signée sans devis (« C'est signé »), la lettre reste en tête, avec « Sa réponse » (montant, « Changer »). */}
        {!offre && ligne && (ligne.etape === "garde" || ligne.etape === "contacte" || (ligne.etape === "signe" && ligne.sousEtat === "gagne")) && (
          <LaLettre ligne={ligne} fiche={fiche} noms={court} redigees={redigees} lienLettre={lienOffre} jour={jour} reecritures={reecritures} reecrites={reecrites} debuts={debuts} />
        )}
        <LeChantier ligne={ligne} fiche={fiche} noms={court} offre={offre} garde={decisionVue?.decision === "garder"} />
        {!offre && <LeDossierOfficiel fiche={fiche} jour={jour} projectId={id} entreprise={choix?.id ?? null} />}
        <NotesParEntreprise ligne={ligne} />
        <QuiContacter
          fiche={fiche}
          offre={offre}
          client={ligne?.devis ? nomClient(ligne.client) : null}
          entreprise={choix?.id ?? null}
          noms={court}
          // La recherche de qui contacter a eu lieu dès qu'une entreprise a gardé le chantier, même vu par celle qui l'a écarté.
          garde={decisionVue?.decision === "garder" || fiche.gardePourUneEntreprise === true}
        />
        <PourVosEntreprises
          ligne={ligne}
          fiche={fiche}
          noms={court}
          offre={offre}
          lienOffre={lienOffre}
          lienMessage={lienMessage}
          ouvert={Boolean(ligne && ligne.etape && ligne.etape !== "nouveau")}
          jour={jour}
          redigees={redigees}
          echouees={echouees}
          reecritures={reecritures}
        />
        <Devis fiche={fiche} noms={court} jour={jour} projectId={id} />
        {/* Lot « devis reçus » : administrateurs seulement (aucune lecture de plus que le rôle, déjà lu pour la requête). */}
        {(await estAdministrateur()) && <CarteDevisAComparerDuChantier projectId={id} />}
        <LeProjet fiche={fiche} ouvert={!ligne || ligne.etape === "nouveau" || ligne.horsRail === "reserve"} deja={(ligne && titreAffiche(ligne)) || displayHeading(fiche.projet, { fallback: "Chantier" })} />
        <LeLieu fiche={fiche} projectId={id} />
        <Repli id="notes" titre="Notes de l'équipe" apercu={fiche.notes.length || undefined}>
          <Notes
            projectId={id}
            userId={fiche.userId}
            notes={fiche.notes.map((n) => ({
              id: n.id,
              body: n.body,
              created_at: n.created_at,
              author_id: n.author_id,
              auteur: n.author_id ? displayName(n.profiles?.full_name) : "Ancien membre",
              quand: relativeDateTime(n.created_at, jour) ?? "",
            }))}
          />
        </Repli>
        {/* Lot 8 : le dossier d'appel d'offres se dépose ici, avant de choisir l'entreprise ; puis l'aide au chiffrage, pour qui. */}
        {offre && (
          <DossierAppelOffres
            projectId={id}
            dossier={fiche.dossier}
            jour={jour}
            // D'abord les entreprises qui ont une offre ou qui ont gardé le chantier (decisions[]), puis celles de la ligne. Avec
            // « Toutes », la ligne ne porte que les entreprises de son étape (vu au navigateur : une entreprise gardée, ou qui
            // avait déjà son offre, passait après les autres).
            entreprises={entreprisesPourLeChiffrage(
              [
                // Celles qui ont déjà une offre pour ce chantier, puis celles qui l'ont gardé.
                ...fiche.brouillons.filter((b) => b.kind === "offre" && b.status !== "ignore").map((b) => b.company_id),
                ...(ligne?.decisions ?? []).flatMap((x) => (x.decision === "garder" && !x.revenu ? (x.entreprise ? [x.entreprise] : x.cochees) : [])),
                ...(ligne?.entreprises ?? []),
              ],
              // Puis les concernées, jamais cachées : celles de la ligne, et celles de l'analyse (project_matches, par note), lues
              // même quand le chantier a quitté le rail (délai de remise passé : plus de ligne).
              [...(ligne?.entreprisesChantier ?? []), ...fiche.matches.filter((m) => m.company_id).map((m) => ({ id: m.company_id as string, active: true }))],
              fiche.entreprises,
            )}
            noms={court}
            lienOffre={lienOffre}
          />
        )}
        <DetailsAvis fiche={fiche} offre={offre} jour={jour} />
        {decisionVue && ligne && (
          <Decision
            d={decisionVue}
            parEntreprise={parEntreprise}
            noms={court}
            ligne={ligne}
            jour={jour}
            aReprendre={aReprendre}
            refus={refusReprise}
            // « …retirez d'abord le dépôt » (ou « effacez d'abord le résultat, puis retirez le dépôt ») : le lien vers l'offre
            // déposée, où se font les deux gestes.
            lienRefus={refusReprise && /retirez (d'abord )?le dépôt/.test(refusReprise) ? (fiche.brouillons.find((b) => b.kind === "offre" && b.depose_le) ? lienOffre(fiche.brouillons.find((b) => b.kind === "offre" && b.depose_le)!.company_id) : null) : null}
          />
        )}
      </div>

      <OuvrirAncre />
      {fiche.lieu.planifie && <LieuRefresh />}
      {ligne && (
        <BarreChantier
          ligne={ligne}
          action={actionVue}
          relancer={relancer}
          aReprendre={aReprendre}
          sansDecision={sansDecision}
          avisRedaction={
            redactions === "illisible"
              ? "L'état de la rédaction n'a pas pu être lu : rechargez la page dans un instant."
              : action?.sorte === "preparer" && echouees.has(action.companyId)
                ? `La rédaction ${offre ? "de l'offre" : "de la lettre"} n'a pas abouti : vous pouvez la relancer.`
                : null
          }
        />
      )}
    </Decisions>
  );
}

/** « 12 h 00 », « 20 novembre » : une heure ou une date ne se coupe jamais en fin de ligne. */
function insecable(texte: string) {
  return texte.replace(/(\d) h (\d)/g, "$1\u00a0h\u00a0$2").replace(/(\d|1er) (janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/g, "$1\u00a0$2");
}

/** La source officielle, en un mot (simap.ch, ou le canton dont l'avis vient). */
const SOURCE_COURTE: Record<string, string> = { simap: "simap.ch", vd_camac: "Vaud", fr_fo: "Fribourg", ge_sitg: "Genève", ne_sitn: "Neuchâtel", vs_amtsblatt: "Valais" };

/** Une ligne d'information : une icône grise, puis le texte. */
function Info({ icone: Icone, children, className }: { icone: typeof MapPin; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start gap-3.5 px-[18px] py-2.5", className)}>
      <Icone aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
      <div className="min-w-0 flex-1 text-courant text-encre [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

/**
 * « Notes par entreprise » (lot 13) : la note sur 5 de chaque entreprise active et sa raison, telle que la base l'écrit, de la
 * mieux notée à la moins bien notée. Rien n'est caché : c'est sur ces notes que le patron décide pour qui garder le chantier.
 */
const LEGENDE_NOTES = ["5 : son métier, sûr", "4 : probable", "3 : possible", "2 : un métier voisin", "1 : un autre métier", "0 : rien pour elle"];

function NotesParEntreprise({ ligne }: { ligne: LigneChantier | null }) {
  if (!ligne || ligne.notes.length === 0) return null;
  return (
    <Carte titre="Notes par entreprise" id="notes-entreprises" className="scroll-mt-20">
      <ul>
        {notesTriees(ligne.notes).map((n) => (
          <li key={n.entreprise} data-ligne className="border-b border-filet px-[18px] py-3 last:border-b-0">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-courant font-semibold">{n.nomCourt}</p>
              <NoteChiffre note={n.note} />
            </div>
            {n.raison && <p className="mt-0.5 text-second text-encre-2">{n.raison}</p>}
            {n.horsZone && <p className="mt-0.5 text-second font-semibold text-encre-2">Hors de sa zone de travail</p>}
            {n.horsChoix && <p className="mt-0.5 text-second font-semibold text-encre-2">Hors de ses choix de chantiers</p>}
            {(() => {
              // Elle a déjà décidé : dit ici (la ligne de Nouveau ne montre que les entreprises encore à décider).
              const d = decisionPour(ligne, n.entreprise);
              return d ? <p className="mt-0.5 text-second font-bold text-encre">{texteDecision(d)}</p> : null;
            })()}
          </li>
        ))}
      </ul>
      <p className="border-t border-filet px-[18px] pt-2.5 pb-3 text-second text-encre-2">
        {LEGENDE_NOTES.map((t, i) => (
          <Fragment key={t}>
            {i > 0 && " · "}
            <span className="whitespace-nowrap">{t}</span>
          </Fragment>
        ))}
      </p>
    </Carte>
  );
}

/** Ce qui se fait, où, pour quelles entreprises, quand ça ferme : dans cet ordre, en mots courts. */
function LeChantier({ ligne, fiche, noms, offre, garde: gardeDecide }: { ligne: LigneChantier | null; fiche: Fiche; noms: Map<string, string>; offre: boolean; garde: boolean }) {
  const { projet } = fiche;
  const fait = (ligne && titreAffiche(ligne)) || displayHeading(projet, { fallback: "Chantier" });
  const lots = ligne?.lots ?? [];
  const ou = adresseEtLieu(projet.address, projet.commune, projet.canton);
  const concernees = (ligne?.entreprisesChantier ?? []).filter((e) => e.active && noms.has(e.id));
  const pour = new Set(ligne?.entreprises ?? []);
  // Une offre déposée n'est plus « à rendre » (G10) : la ligne du délai ne s'affiche plus.
  const deposee = offre && fiche.brouillons.some((d) => d.kind === "offre" && d.depose_le);
  const quand = offre
    ? projet.offer_deadline
      ? deposee
        ? null
        : `Offre à rendre au plus tard le ${longDateTime(projet.offer_deadline)}`
      : null
    : projet.inquiry_end
      ? `Enquête publique jusqu'au ${jourMois(projet.inquiry_end) ?? projet.inquiry_end}`
      : null;
  return (
    <Carte titre="Le chantier">
      <Info icone={Hammer}>
        <p className="text-[17px] leading-snug font-semibold">{majuscule(fait)}</p>
        {lots.length > 0 && (
          <ul className="mt-1 text-second text-encre-2">
            {lots.map((l) => (
              <li key={l}>{`Lot ${l}`}</li>
            ))}
          </ul>
        )}
        {ligne?.logements ? <p className="mt-0.5 text-second text-encre-2">{`${ligne.logements} logement${ligne.logements > 1 ? "s" : ""}`}</p> : null}
      </Info>
      {ou && <Info icone={MapPin}>{ou}</Info>}
      {/* Nouveau : les notes par entreprise disent à qui il pourrait aller ; une fois gardé : pour qui. */}
      {concernees.length > 0 && ligne?.etape && ligne.etape !== "nouveau" && (
        // En mots, pas en couleurs (M1) : pour qui le chantier est gardé, puis qui pourrait aussi.
        <Info icone={Users}>
          {(() => {
            const decide = gardeDecide || ligne?.sousEtat === "envoi_en_cours" || fiche.brouillons.some((d) => d.status === "envoye" && !envoiEnSuspens(d));
            const principales = concernees.filter((e) => pour.has(e.id));
            const aussi = concernees.filter((e) => !principales.includes(e));
            const liste = (es: typeof concernees) => es.map((e) => noms.get(e.id)!).join(", ");
            return (
              <>
                {principales.length > 0 && (
                  <p>
                    {/* « Gardé pour » seulement si quelqu'un l'a gardé (décision, envoi, lettre commune) ; une lettre préparée
                        automatiquement ne dit que pour qui elle est (B1). */}
                    <b className="font-semibold">{decide ? "Gardé pour : " : "Préparé pour : "}</b>
                    {liste(principales)}
                  </p>
                )}
                {aussi.length > 0 && <p className="text-second text-encre-2">{`Aussi possible : ${liste(aussi)}`}</p>}
              </>
            );
          })()}
        </Info>
      )}
      {quand && (
        <Info icone={CalendarClock}>
          {quand}
          {ligne?.questions && <span className="block text-second text-encre-2">{`Questions à poser d'ici le ${jourMois(ligne.questions)}`}</span>}
        </Info>
      )}
    </Carte>
  );
}

/** « Qui contacter » : l'architecte ou le pouvoir adjudicateur, et ce qu'on a pour le joindre. */
function QuiContacter({
  fiche,
  offre,
  client,
  entreprise,
  noms,
  garde = false,
}: {
  fiche: Fiche;
  offre: boolean;
  client: string | null;
  /** L'entreprise affichée (null : toutes) : ses lettres seulement. */
  entreprise: string | null;
  noms: Map<string, string>;
  /** Le chantier est gardé : avant, on n'a pas encore cherché à qui écrire (la phrase le dit, elle ne dit pas « personne »). */
  garde?: boolean;
}) {
  const { projet, architecte, message } = fiche;
  // Chaque lettre de l'entreprise affichée (ou de chacune) dit comment elle part et à qui (lettres par la poste au requérant…).
  const lettres = fiche.brouillons
    .filter((d) => !entreprise || d.company_id === entreprise)
    .flatMap((d) => {
      const c = commentPart(d, { architecteMarque: !offre && architecte?.ne_plus_contacter === true });
      return c ? [{ id: d.id, entreprise: d.company_id, ...c }] : [];
    });
  const plusieurs = new Set(lettres.map((x) => x.entreprise)).size > 1 || !entreprise;
  const detail = (projet.raw as Raw | null)?.detail;
  const nom = offre ? projet.contracting_authority : (message?.recipient_name ?? architecte?.name ?? projet.architect);
  // « Ne plus contacter » : aucune coordonnée de l'architecte marqué (une phrase le dit à la place).
  const montrees = coordonneesAMontrer({
    marque: !offre && architecte?.ne_plus_contacter === true,
    message: message ?? null,
    email: offre ? projet.contact_email : (message?.recipient_email ?? architecte?.email ?? projet.contact_email),
    tel: offre ? rawValue(detail, "project-info.procOfficeAddress.phone") : (message?.recipient_phone ?? architecte?.phone ?? null),
    adresse: offre
      ? adresseEtLieu(rawValue(detail, "project-info.procOfficeAddress.street"), rawValue(detail, "project-info.procOfficeAddress.city"), null)
      : (message?.recipient_address ?? architecte?.address ?? projet.architect_contact),
  });
  const { email, tel, adresse } = montrees;
  return (
    <Carte titre="Qui contacter">
      {/* Le client du devis d'abord (M6) : c'est à lui que le devis est adressé. */}
      {client && (
        <Info icone={UserRound}>
          <p className="font-semibold">{client}</p>
          <p className="text-second text-encre-2">Client du devis</p>
        </Info>
      )}
      {lettres.map((x) => {
        const Icone = x.canal === "courrier" ? Send : x.canal === "telephone" ? Phone : Mail;
        return (
          <Info key={x.id} icone={Icone}>
            <p className="font-semibold">{x.texte}</p>
            {x.detail && <p>{x.detail}</p>}
            {(plusieurs || x.qui) && (
              <p className="text-second text-encre-2">
                {/* Un appel n'est pas une lettre (étape 10) : « Appel d'Essai Ergonome ». */}
                {[plusieurs ? `${x.canal === "telephone" ? "Appel" : "Lettre"} ${deNom(noms.get(x.entreprise) ?? "l'entreprise")}` : null, x.qui].filter(Boolean).join(" · ")}
              </p>
            )}
          </Info>
        );
      })}
      {lettres.length > 0 && !nom && !email && !adresse ? null : !nom && !email && !adresse ? (
        <p className="px-[18px] pb-3 text-courant text-encre-2">
          {/* Avant « Garder », on n'a pas encore cherché (contrôle d'ensemble, a) : jamais « personne » à ce moment. */}
          {offre
            ? "L'annonce ne donne pas le pouvoir adjudicateur."
            : garde
              ? "Personne à joindre pour l'instant : l'avis ne donne ni architecte ni adresse."
              : "On cherchera à qui écrire quand vous le garderez."}
        </p>
      ) : (
        <>
          {nom && (
            <Info icone={Building2}>
              <p className="font-semibold">{nom}</p>
              <p className="text-second text-encre-2">{offre ? "Pouvoir adjudicateur" : "Architecte ou auteur des plans"}</p>
              {montrees.nePlusContacter && <p className="text-second font-semibold text-presse">{ARCHITECTE_NE_PLUS_CONTACTER_ECRAN}</p>}
              {!offre && projet.architect_id && (
                <Link href={`/architectes/${projet.architect_id}`} className="mt-1 inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
                  Voir sa fiche
                </Link>
              )}
            </Info>
          )}
          {email && (
            <Info icone={Mail}>
              <a href={`mailto:${email}`} className="-my-3 inline-flex min-h-12 items-center font-semibold text-action-texte hover:underline">
                {email}
              </a>
            </Info>
          )}
          {tel && (
            <Info icone={Phone}>
              <a href={`tel:${tel.replace(/\s+/g, "")}`} className="-my-3 inline-flex min-h-12 items-center font-semibold text-action-texte hover:underline">
                {telephoneLisible(tel)}
              </a>
            </Info>
          )}
          {adresse && (
            <Info icone={Send}>
              <p>{adresse}</p>
              {!email && <p className="text-second text-encre-2">Par la poste, pas d&apos;e-mail connu</p>}
            </Info>
          )}
        </>
      )}
    </Carte>
  );
}

/** La lettre ou l'offre de chaque entreprise concernée : sa pertinence, où elle en est, l'ouvrir ou la préparer. */
function PourVosEntreprises({
  ligne,
  fiche,
  noms,
  offre,
  lienOffre,
  lienMessage,
  ouvert,
  jour,
  redigees,
  echouees,
  reecritures,
}: {
  ligne: LigneChantier | null;
  fiche: Fiche;
  noms: Map<string, string>;
  offre: boolean;
  lienOffre: (id: string) => string;
  lienMessage: string;
  ouvert: boolean;
  jour: string;
  /** Les entreprises dont l'IA rédige en ce moment la lettre ou l'offre. */
  redigees: ReadonlySet<string>;
  /** Celles dont la dernière rédaction n'a pas abouti. */
  echouees: ReadonlySet<string>;
  /** Celles dont la lettre se réécrit en ce moment (N4). */
  reecritures: ReadonlySet<string>;
}) {
  const score = new Map(fiche.matches.map((m) => [m.company_id, m]));
  const noteDe = new Map((ligne?.notes ?? []).map((n) => [n.entreprise, n.note]));
  const actives = new Set(fiche.entreprises.filter((e) => e.is_active).map((e) => e.id));
  const brouillon = new Map(fiche.brouillons.map((d) => [d.company_id, d]));
  // Concernées : celles de l'analyse, celles qui ont une lettre ou une offre, et celles qui ont fait un devis pour ce chantier.
  // Et celles dont l'IA rédige la lettre ou l'offre en ce moment (relecture finale du lot 4 : un appel d'offres gardé dont
  // l'offre se rédige ne dit plus « Aucune de vos entreprises n'est identifiée comme concernée »).
  const ids = [...new Set([...fiche.matches.map((m) => m.company_id), ...fiche.brouillons.map((d) => d.company_id), ...fiche.devis.map((q) => q.company_id), ...redigees])]
    .filter((cid): cid is string => Boolean(cid) && actives.has(cid!))
    .sort((a, b) => (noteDe.get(b) ?? -1) - (noteDe.get(a) ?? -1) || (score.get(b)?.score ?? 0) - (score.get(a)?.score ?? 0));
  // Les mieux notées d'abord (la raison de la note est dans « Notes par entreprise »).
  const desactivees = fiche.matches.filter((m) => m.company_id && !actives.has(m.company_id) && fiche.entreprises.some((e) => e.id === m.company_id));
  const message = fiche.message && fiche.message.status !== "ignore" ? fiche.message : null;
  const ferme = ligne?.horsRail === "clos" || ligne?.horsRail === "delai_passe" || ligne?.horsRail === "perdu";
  const titre = offre ? "Les offres" : "Les lettres";
  const contenu = (
    <>
      {message && (
        <div data-ligne className="border-b border-filet px-[18px] py-3">
          {/* « Lettre » (pas « message commun ») : le mot du patron ; une seule lettre, signée pour ces entreprises. */}
          <p className="text-courant font-semibold">{`Lettre${message.company_ids?.length ? ` pour ${message.company_ids.map((c) => noms.get(c)).filter(Boolean).join(", ")}` : ""}`}</p>
          <p className="text-second text-encre-2">
            {etatLettre(message.status, ligne?.lettre?.id === message.id ? manquesEnClair(ligne.lettre.manques) : null, ligne?.lettre?.id === message.id)}
            {message.sent_at ? `, le ${shortDate(message.sent_at, jour)}` : ""}
          </p>
          <Link href={lienMessage} className="mt-1 inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
            Ouvrir la lettre
          </Link>
        </div>
      )}
      {ids.length === 0 && <p className="px-[18px] pb-3 text-courant text-encre-2">Aucune de vos entreprises n&apos;est identifiée comme concernée.</p>}
      {ids.map((cid) => {
        const d = brouillon.get(cid);
        const e = ligne?.entreprisesChantier.find((x) => x.id === cid);
        const pourquoi = e?.nonCochee && e.nonCochee !== "peu_pertinente" ? NON_COCHEES[e.nonCochee] : null;
        const connue = Boolean(d && ligne?.lettre?.id === d.id);
        // Un appel n'est pas une lettre partie (étape 7) : « Appel : il a répondu » ; une offre déposée le dit avec sa date.
        const appel = Boolean(d && d.status === "envoye" && d.sent_via === "telephone");
        // Un appel pas encore fait (N3) : « Appel : à préparer », ou « Appel : pas joint, à rappeler le … » ; une lettre qui se
        // réécrit (N4) : « Lettre : se réécrit… », jamais « il manque ».
        const appelOuvert = Boolean(d && d.channel === "telephone" && (d.status === "brouillon" || d.status === "pret"));
        const seReecrit = Boolean(d && !offre && reecritures.has(cid) && (d.status === "brouillon" || d.status === "pret"));
        const quoi = appel || appelOuvert ? "Appel" : offre ? "Offre" : "Lettre";
        // Le résultat d'une offre déposée se dit tel quel (« Offre gagnée, CHF 128'500.00 HT ») : jamais mis en minuscules.
        const resultat = d?.depose_le ? phraseResultat({ outcome: d.outcome, outcome_amount: d.outcome_amount, outcome_note: null }) : null;
        // Une lettre partie puis notée « C'est signé » (lot 8) : « Signé, CHF 36'800.00 HT », pas seulement « partie ».
        const signee = d && !offre && !appel && d.status === "envoye" && d.outcome === "gagne" ? phraseSigne(d.outcome_amount) : null;
        const statut = d
          ? d.depose_le
            ? // Le résultat d'une offre déposée (lot 8) : gagnée, perdue, sinon la date du dépôt.
              (resultat ?? `Déposée le ${shortDate(d.depose_le, jour)}`)
            : seReecrit
              ? "Se réécrit avec la nouvelle mise en forme…"
            : appelOuvert
              ? d.outcome === "pas_joint"
                ? `Pas joint${d.next_action_on ? `, à rappeler le ${jourLongPastille(d.next_action_on)}` : ", à rappeler"}`
                : "À préparer"
            : appel
              ? (REPONSE_APPEL[d.outcome ?? ""] ?? "à rappeler")
              : d.status === "envoye" && d.contact_id
            ? "Partie avec la lettre commune"
            : d.status === "envoye" && d.channel === "courrier" && d.sent_at
              ? `Postée le ${shortDate(d.sent_at, jour)}`
              : etatLettre(d.status, connue ? manquesEnClair(ligne!.lettre!.manques) : null, connue, d.channel)
          : null;
        return (
          <div key={cid} data-ligne className="border-b border-filet px-[18px] py-3 last:border-b-0">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-courant font-semibold">{noms.get(cid)}</p>
              {noteDe.has(cid) && <NoteChiffre note={noteDe.get(cid) ?? null} />}
            </div>
            {/* « Déjà contacté par elle » ne s'affiche pas à côté d'un envoi qui n'est pas confirmé. */}
            {pourquoi && !(d && envoiEnSuspens(d) && e?.nonCochee === "deja_envoye") && <p className="text-second font-semibold text-presse">{pourquoi}</p>}
            {fiche.devis
              .filter((q) => q.company_id === cid)
              .map((q) => (
                // Le devis de la ligne dit ce que dit la base (« Il manque 1 prix ») ; un autre, seulement s'il est parti.
                <p key={q.id} className="mt-1 text-second font-bold text-action-texte">{`Devis n° ${q.number} : ${(ligne?.quoteId === q.id && ligne ? etatDevis(ligne, jour).texte : STATUT_DEVIS(q, jour)).toLowerCase()}`}</p>
              ))}
            {d && etatEnvoi(d) ? (
              <div className="mt-2">
                <EnvoiNonConfirme draftId={d.id} nom={noms.get(cid) ?? "L'offre"} etat={etatEnvoi(d)!} destinataire={d.recipient_email} reserveLe={d.sent_at} />
              </div>
            ) : null}
            {statut && !(d && envoiEnSuspens(d)) && (
              <>
                {/* « Offre à compléter : il manque … » ; « Offre : en rédaction » ; la date de mise à jour à part, en gris. */}
                <p className="mt-1 text-second font-bold text-action-texte">
                  {signee
                    ? signee
                    : resultat
                    ? `${quoi} ${resultat.charAt(0).toLowerCase()}${resultat.slice(1)}`
                    : statut.startsWith("À compléter")
                      ? `${quoi} à${statut.slice(1)}`
                      : statut === SE_REDIGE
                        ? `${quoi === "Offre" ? "L'offre" : quoi === "Appel" ? "L'appel" : "La lettre"} se rédige`
                        : `${quoi} : ${statut.toLowerCase()}`}
                </p>
                <p className="text-second text-encre-2">{`Mise à jour ${relativeDateTime(d!.updated_at, jour)}`}</p>
              </>
            )}
            <div className="mt-1">
              {d && d.status !== "ignore" ? (
                <Link href={lienOffre(cid)} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
                  {offre ? "Ouvrir l'offre" : appel ? "Voir l'appel" : appelOuvert ? (d.outcome === "pas_joint" ? "Préparer le rappel" : "Préparer l'appel") : "Ouvrir la lettre"}
                </Link>
              ) : !d && redigees.has(cid) ? (
                <p className="inline-flex min-h-12 items-center text-courant font-semibold text-encre-2">{phraseEnRedaction(offre, noms.get(cid) ?? "votre entreprise")}</p>
              ) : !ferme && !d && !(message && !offre) && ligne?.etape !== "devis" && ligne?.etape !== "signe" ? (
                // Au devis (ou signé), plus de lettre à préparer : le chantier a dépassé ce stade.
                <>
                  {echouees.has(cid) && <p className="text-second font-semibold text-erreur">{`La rédaction ${offre ? "de l'offre" : "de la lettre"} n'a pas abouti.`}</p>}
                  <PreparerPour projectId={fiche.projet.id} companyId={cid} nom={noms.get(cid) ?? ""} href={lienOffre(cid)} offre={offre} />
                </>
              ) : null}
            </div>
          </div>
        );
      })}
      {desactivees.length > 0 && (
        <p className="px-[18px] pt-2 pb-1 text-second text-encre-2">
          {`Aussi pertinent pour des entreprises désactivées : ${desactivees.map((m) => fiche.entreprises.find((e) => e.id === m.company_id)?.name).join(", ")}.`}
        </p>
      )}
    </>
  );
  return (
    <Repli id="offres" titre={titre} apercu={ids.length > 0 ? `${ids.length} entreprise${ids.length > 1 ? "s" : ""}` : undefined} ouvert={ouvert}>
      {contenu}
    </Repli>
  );
}

// Hors de la ligne, on ne sait pas s'il manque des prix : « À finir », jamais « prêt ». Un mot par état (lot 5).
const STATUT_DEVIS = (q: Parameters<typeof motDuDevisDeChantier>[0], jour: string) => motDuDevisDeChantier(q, jour);

/** Les devis sur plans établis depuis ce chantier, et en faire un nouveau. */
function Devis({ fiche, noms, jour, projectId }: { fiche: Fiche; noms: Map<string, string>; jour: string; projectId: string }) {
  return (
    <Carte titre="Devis" compteur={fiche.devis.length || undefined} id="plans" className="scroll-mt-20">
      {fiche.devis.map((q) => (
        <Link
          key={q.id}
          href={lienDuDevis(q.id)}
          className="flex min-h-14 items-center gap-3.5 px-[18px] py-2.5 hover:bg-carte-2/60"
        >
          <FileText aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
          <span className="min-w-0 flex-1">
            {/* Sous le lieu (titre de la page) : « Devis n° 2026-001, Jean-Pierre Kuntzer », la forme de partout (nomDevis). */}
            <span className="block text-courant font-semibold">{[`Devis n° ${q.number}`, nomClient(q.client_name)].filter(Boolean).join(", ")}</span>
            <span className="block text-second text-encre-2">{[noms.get(q.company_id), `${STATUT_DEVIS(q, jour)}, créé le ${shortDate(q.created_at, jour)}`].filter(Boolean).join(", ")}</span>
          </span>
        </Link>
      ))}
      {fiche.devis.length === 0 && <p className="px-[18px] pb-1 text-courant text-encre-2">Aucun devis pour ce chantier. Vous tapez vos postes ; les plans, s&apos;il y en a, sont une aide.</p>}
      <LienCarte href={adresseNouveauDevis({ projet: projectId })} className="justify-start gap-2">
        <FilePlus2 aria-hidden className="size-5 stroke-2" />
        Nouveau devis
      </LienCarte>
    </Carte>
  );
}

/**
 * « Le dossier officiel » : la page publique du dossier chez l'autorité, que le patron ouvre lui-même (dossierOfficiel : un
 * lien, jamais une lecture par l'application), puis le dépôt des plans téléchargés, qui crée le devis et lance la lecture
 * (« Partir des plans » de la feuille du nouveau devis, ouvert d'office). Mis en avant tant qu'aucun devis n'a reçu de plans.
 */
function LeDossierOfficiel({ fiche, jour, projectId, entreprise }: { fiche: Fiche; jour: string; projectId: string; entreprise: string | null }) {
  const dossier = dossierOfficiel(fiche.projet, jour);
  if (!dossier) return null;
  const avecPlans = fiche.devis.some((q) => q.plans_folder);
  const deposer = adresseNouveauDevis({ projet: projectId, entreprise, plans: true });
  return (
    // Un fichier lâché à côté du cadre n'est jamais ouvert par le navigateur à la place de l'application.
    <SansOuvrirLesFichiers>
      <Carte titre="Le dossier officiel" id="dossier-officiel" className="scroll-mt-20">
        <div className="flex flex-col gap-3 px-[18px] pb-2">
          {dossier.adresse && (
            <a href={dossier.adresse} target="_blank" rel="noopener noreferrer" className={boutonClass({ variante: "secondaire", large: true })}>
              <ExternalLink aria-hidden />
              {dossier.libelle}
              <span className="sr-only"> (nouvel onglet)</span>
            </a>
          )}
          <p className="text-second text-encre-2 text-pretty">{dossier.aide}</p>
          {dossier.prudence && <p className="text-second font-semibold text-encre text-pretty">{dossier.prudence}</p>}
          {avecPlans ? (
            <LienDepotVersDevis href={deposer} projet={projectId} membre={fiche.userId} />
          ) : (
            // Le même cadre pointillé que le dépôt de la feuille du devis : un appui l'ouvre, prêt à recevoir les plans ; sur
            // ordinateur, les plans lâchés ici y sont repris.
            <DepotVersDevis href={deposer} projet={projectId} membre={fiche.userId} plansEnLigne={dossier.plansEnLigne} />
          )}
        </div>
      </Carte>
    </SansOuvrirLesFichiers>
  );
}

/** Le projet lu par l'IA : son résumé, puis les métiers qu'elle a reconnus. */
function LeProjet({ fiche, ouvert, deja = null }: { fiche: Fiche; ouvert: boolean; deja?: string | null }) {
  const a = fiche.analyse;
  // Le résumé qui redit mot pour mot « Le chantier » ne se répète pas (contrôle d'ensemble, D2) : restent les métiers.
  const plat = (t: string) => t.toLowerCase().replace(/[\s.,;:!?«»"'’-]+/g, " ").trim();
  const repete = Boolean(a?.resume && deja && plat(a.resume) === plat(deja));
  return (
    <Repli titre="Le projet" apercu={a?.resume ? undefined : "Pas encore lu"} ouvert={ouvert && Boolean(a?.resume) && !repete}>
      <div className="px-[18px] pb-2">
        {a?.resume ? (
          repete ? null : <p className="text-[17px] leading-[1.5] text-encre">{a.resume}</p>
        ) : (
          <p className="text-courant text-encre-2">L&apos;IA n&apos;a pas encore lu ce chantier.</p>
        )}
        {a && a.metiers.length > 0 && (
          // Repliés : un chantier en compte parfois plus de vingt.
          <details className="group/metiers mt-2">
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 text-courant font-bold text-action-texte [&::-webkit-details-marker]:hidden">
              {a.metiers.length === 1 ? "Le métier relevé dans l'avis" : `Les ${a.metiers.length} métiers relevés dans l'avis`}
            </summary>
            <ul className="mt-1 flex flex-col gap-1.5">
              {a.metiers.map((t) => (
                <li key={t.cfc} className="text-second text-encre">
                  <b className="font-semibold">{CFC_LABELS[t.cfc] ?? `Métier ${t.cfc}`}</b>
                  {t.reason ? <span className="text-encre-2">{` : ${t.reason}`}</span> : null}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </Repli>
  );
}

/** Le lieu : la vue aérienne et la parcelle, ce qui existe déjà, ce qui se dépose autour, la carte. */
function LeLieu({ fiche, projectId }: { fiche: Fiche; projectId: string }) {
  const { geo, point, faits, enLecture, voisins } = fiche.lieu;
  if (!geo || !point) return null;
  const commune = fiche.projet.commune?.trim() || null;
  const batiment = faits?.building ? buildingSummary(faits.building) : null;
  return (
    <Repli titre="Le lieu" apercu={faits?.parcel ? `Parcelle ${faits.parcel.number}` : undefined}>
      <div className="flex flex-col gap-3 px-[18px] pb-2">
        <LieuEntete geo={geo} point={point} commune={commune} parcel={faits?.parcel ?? null} pending={enLecture} />
        {batiment && <p className="text-courant text-encre">{`Sur la parcelle aujourd'hui : ${batiment.charAt(0).toLowerCase()}${batiment.slice(1)}`}</p>}
        {voisins && (
          <p className="text-courant text-encre">
            {voisins.within === 0
              ? "Aucun autre dossier publié à moins de 1 km ces 30 derniers jours."
              : `${formatCount(voisins.within)} dossier${voisins.within > 1 ? "s" : ""} publié${voisins.within > 1 ? "s" : ""} à moins de 1 km ces 30 derniers jours${voisins.relevant > 0 ? `, dont ${formatCount(voisins.relevant)} pour vos entreprises` : ""}.`}
          </p>
        )}
        {/* « Itinéraire » à côté, la position connue (geo) : la même pièce que la page d'un devis signé, dans un nouvel onglet. */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2" data-lieu-gestes>
          <Link href={`/carte?autour=${projectId}`} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
            Voir sur la carte
          </Link>
          <BoutonItineraire lat={geo.lat} lon={geo.lon} />
        </div>
      </div>
    </Repli>
  );
}

/** Détails de l'avis officiel : son titre, son numéro, la parcelle, les dates, la source, et l'ancienne fiche complète. */
function DetailsAvis({ fiche, offre, jour }: { fiche: Fiche; offre: boolean; jour: string }) {
  const { projet } = fiche;
  const detail = (projet.raw as Raw | null)?.detail;
  const reference = officialReference(projet);
  const faits: [string, string | null][] = offre
    ? [
        [reference?.label ?? "N° simap", reference?.value ?? null],
        ["Code CPV", projet.nature],
        ["Délai de remise des offres", longDateTime(projet.offer_deadline)],
        ["Sous-traitance", { yes: "Oui", no: "Non" }[rawValue(detail, "terms.subContractorAllowed") ?? ""] ?? null],
        ["Variantes", { yes: "Oui", no: "Non" }[rawValue(detail, "procurement.variants") ?? ""] ?? null],
        ["Remise de l'offre", rawValue(detail, "project-info.offerSpecificNote")],
      ]
    : [
        [reference?.label ?? "N° de dossier", reference?.value ?? null],
        ["N° de dossier communal", projet.source === "vd_camac" ? vaudFaoNumber(projet.raw) : null],
        ["Parcelle", projet.parcel],
        ["Nature des travaux", projet.nature],
        ["Requérant", projet.applicant],
        ["Propriétaire", projet.owner],
        ["Enquête publique", projet.inquiry_start ? `du ${shortDate(projet.inquiry_start, jour)} au ${shortDate(projet.inquiry_end, jour) ?? "?"}` : null],
      ];
  return (
    <Repli id="avis" titre="Détails de l'avis" apercu={SOURCE_COURTE[projet.source]}>
      <div className="px-[18px] pb-2">
        <p className="text-second font-semibold text-encre-2">Titre officiel</p>
        <p className="text-courant text-encre">{displayHeading(projet, { fallback: "Sans titre" })}</p>
        {projet.description && <p className="mt-2 max-w-[68ch] text-second whitespace-pre-line text-encre-2">{projet.description}</p>}
        <dl className="mt-3 flex flex-col gap-2">
          {faits
            .filter(([, v]) => v)
            .map(([label, valeur]) => (
              <div key={label}>
                <dt className="text-second font-semibold text-encre-2">{label}</dt>
                <dd className="text-courant text-encre [overflow-wrap:anywhere]">{valeur}</dd>
              </div>
            ))}
          {projet.published_on && (
            <div>
              <dt className="text-second font-semibold text-encre-2">Publié</dt>
              <dd className="text-courant text-encre">{`le ${shortDate(projet.published_on, jour)}`}</dd>
            </div>
          )}
        </dl>
        <div className="mt-2 flex flex-col">
          {projet.official_url && (
            <a href={projet.official_url} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center gap-2 text-courant font-bold text-action-texte hover:underline">
              <ExternalLink aria-hidden className="size-5 stroke-2" />
              Avis officiel ({SOURCE_LABELS[projet.source]})<span className="sr-only"> (nouvel onglet)</span>
            </a>
          )}
        </div>
      </div>
    </Repli>
  );
}

/** « Carrelage », « Carrelage et Chauffage », « Carrelage, Chauffage et Plâtrerie ». */
function listeDesNoms(n: string[]) {
  return n.length <= 1 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} et ${n[n.length - 1]}`;
}

/** La décision enregistrée (qui la défait : « Remettre à trier » ; un chantier écarté ou reporté le fait par la barre). */
function Decision({
  d,
  parEntreprise,
  noms,
  ligne,
  jour,
  aReprendre,
  refus,
  lienRefus = null,
}: {
  d: NonNullable<Fiche["decision"]> | DecisionDuChantier;
  /** « Toutes » : la décision de chaque entreprise (tout le chantier : entreprise nulle) ; vide avec une entreprise choisie. */
  parEntreprise: { entreprise: string | null; cochees: string[]; texte: string }[];
  noms: Map<string, string>;
  ligne: LigneChantier;
  jour: string;
  aReprendre: Reprise | null;
  refus: string | null;
  /** Où agir pour lever le refus (l'offre déposée). */
  lienRefus?: string | null;
}) {
  const quand = d.decided_at ? shortDate(d.decided_at, jour) : null;
  const texte =
    d.decision === "garder"
      ? `Gardé${quand ? ` le ${quand}` : ""}`
      : d.decision === "ecarter"
        ? `Écarté${quand ? ` le ${quand}` : ""}${d.reason && RAISONS_ECART[d.reason] ? ` : ${RAISONS_ECART[d.reason].toLowerCase()}` : ""}`
        : d.snooze_until_permit
          ? "Mis à plus tard : revient quand le permis est délivré"
          : `Mis à plus tard${d.snooze_until ? ` : revient le ${shortDate(d.snooze_until, jour)}` : ""}`;
  return (
    <Carte titre="Décision">
      <div className="flex flex-col gap-2 px-[18px] pb-3">
        {/* « Toutes » avec des décisions par entreprise : chacune dite (jamais « pas trié » quand une seule a décidé). */}
        {parEntreprise.length > 1 || (parEntreprise.length === 1 && (parEntreprise[0].entreprise || parEntreprise[0].cochees.length > 0)) ? (
          <ul className="flex flex-col gap-1 text-courant text-encre">
            {parEntreprise.map((x, i) => (
              <li key={`${x.entreprise ?? "tout"}-${i}`}>
                {`${x.entreprise ? (noms.get(x.entreprise) ?? "Une entreprise") : x.cochees.length > 0 ? listeDesNoms(x.cochees.map((c) => noms.get(c) ?? "une entreprise")) : "Tout le groupe"} : ${x.texte}`}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-courant text-encre">{texte}</p>
        )}
        {d.note && <p className="text-second text-encre-2">{`« ${d.note} »`}</p>}
        {/* Gardé : « Remettre à trier » à part (le bouton principal fait l'étape suivante) ; ailleurs, c'est le bouton principal. */}
        {d.decision === "garder" && ligne.etape === "garde" && aReprendre && <RemettreATrier ligne={ligne} aReprendre={aReprendre} />}
        {refus && <p className={cn("text-second", refus.startsWith("Ce qu'on peut") ? "font-semibold text-erreur" : "text-encre-2")}>{refus}</p>}
        {refus && lienRefus && (
          <Link href={lienRefus} className="inline-flex min-h-12 items-center text-courant font-bold text-action-texte hover:underline">
            Ouvrir l&apos;offre déposée
          </Link>
        )}
      </div>
    </Carte>
  );
}


/** « mercredi 18 novembre » (une date AAAA-MM-JJ). */
function jourLongPastille(jour: string) {
  return new Intl.DateTimeFormat("fr-CH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${jour}T00:00:00Z`)).replace(/ 1 /, " 1er ");
}

/** Ce qu'un appel a donné, en mots (le suivi de la lettre par téléphone). */
const REPONSE_APPEL: Record<string, string> = { reponse: "il a répondu", visite: "une visite", devis: "devis envoyé", gagne: "gagné", perdu: "pas intéressé", pas_joint: "personne n'a répondu", en_attente: "à rappeler" };
