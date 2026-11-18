"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import {
  chercherClients,
  creerClient,
  lireFicheClient,
  modifierClient,
  rattacherAuCarnet,
  reprendreArchitecte,
  type ArchitecteConnu,
  type ClientSaisi,
  type FicheDuCarnet,
} from "@/quotes/carnet";
import { abandonnerDevis, annulerAbandon, remettreDevisEnCours, type AvantAbandon } from "@/quotes/abandon";
import { copierDevis } from "@/quotes/copie";
import { lireLesDevisParEtat, type DevisParEtat } from "@/quotes/par-etat";
import { articleDeLaReponse, avecPrix, avecReponse, corrigerLesPostes, ecarterQuestion, enOption, reglerLeDevis } from "@/quotes/postes";
import { remettreUnPoste, retirerUnPoste } from "@/quotes/retrait";
import type { PourCeDevis } from "@/quotes/pour-ce-devis";
import { lirePrixDeLEntreprise, meilleursPrix, type PrixPropose } from "@/quotes/propositions-prix";
import { abandonQuoteSend, confirmQuoteSent, resendQuote } from "@/quotes/send";
import { proposerEnvoi, type PropositionEnvoi } from "@/quotes/proposition-envoi";
import { lireSuivi, noterSigneSurPapier as noterSignePapier, noterSuivi } from "@/quotes/papier";
import { preparerRelance } from "@/quotes/relance";
import { redonnerLien } from "@/quotes/redonner-lien";
import { abandonnerReponse, adresseDeLaReponse, confirmerReponse, envoyerReponse, marquerTraitee, preparerReponse, renvoyerReponse, rouvrirQuestion } from "@/quotes/reponses";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { annulerLeLaisser, laisserLeDevis, poserLaRelanceDuDevis } from "@/quotes/rappel";
import { longDate, todayZurich } from "@/lib/format";
import { retirerPlansRates } from "@/quotes/plans-rates";
import { resolveQuoteSite } from "@/quotes/site";
import { creerDevisVide, type DevisVide } from "@/quotes/vide";
import { arreterLaPreparation, echouerLaPreparation, encoreEnPreparation, lancerLaLectureDuDevisNe } from "@/quotes/plans-joints";
import { startJob } from "@/jobs/run";
import { creerLesDevisSurPlans } from "@/quotes/sur-plans";
import { depotDuDossier, devisDuDepot, phraseDuDepotPris, type DevisDuDepot } from "@/quotes/depot-plans";
import { refusHorsEquipe } from "@/lib/equipe";
import { arreterLecture, BIBLIOTHEQUE_VIDE, entreprisesSansPrix, lireLaLecture, phraseDeLaLecture, titreDeLaLecture, refusBibliothequeVide, reprendreApresEchec, type EtatLecture } from "@/quotes/lecture-plans";
import { MAX_QUOTE_COMPANIES } from "@/quotes/limits";
import { copierLesPlans } from "@/quotes/plans-copie";
import { copyDossierPlans } from "@/dossiers/plans";
import { hasPublishedPlan, SITN_PLAN_UNAVAILABLE, storePublishedPlan } from "@/quotes/sitn-plan";
import { isPlanFolder, listPlans } from "@/quotes/storage";
import { IA_PAS_BRANCHEE } from "@/lib/ia";

// Actions serveur du devis pour les écrans v4 (lot 5). Chacune relit le devis avec la session de l'équipe et rend
// { error } ou { message } ; aucune ne redirige. Les anciens écrans gardent leurs actions (entreprises/[id]/devis/actions.ts).

/**
 * `aConfirmer` : le devis est chez le client ; `error` porte l'avertissement à montrer (« Ce devis est chez le client… ») et
 * l'écran rappelle la même action avec `confirmeCorrection: true` si le patron choisit « Corriger, puis le renvoyer ».
 */
export type ResultatDevis = { error?: string; message?: string; aConfirmer?: boolean };

/**
 * Un envoi de plans raté (un fichier n'est pas parti, ou la lecture n'a pas été lancée) : le dossier de cet essai est retiré
 * du dépôt par le serveur. Rend { supprimes } (0 : rien à retirer, ou un devis s'en sert), ou { error } quand rien n'a pu
 * être retiré (le rattrapage du matin le fera). À appeler par l'écran, sans attendre, après l'échec.
 */
export async function retirerLesPlansRates(companyId: string, folder: string): Promise<{ supprimes?: number; error?: string }> {
  const { supabase } = await requireUser();
  return retirerPlansRates(supabase, createAdminClient(), String(companyId), String(folder));
}

/** Ce que rend une écriture des postes qui peut garder la version (question écartée) : la version et l'empreinte à garder. */
export type ResultatPostes = ResultatDevis & { version?: number; empreinte?: string; poste?: number };

/** L'accueil (« Vos devis »), l'étape Devis de Chantiers et la page du devis. */
function rafraichir(quoteId: string) {
  revalidatePath("/");
  revalidatePath("/chantiers");
  // La page du devis elle-même (/chantiers/devis/<id>) : relue au prochain rafraîchissement de l'écran.
  revalidatePath(lienDuDevis(quoteId));
}

/** Poste sans prix, première issue : donner son prix. `poste` : rang du poste dans le devis ; `version` : celle de l'écran. */
export async function donnerLePrix(quoteId: string, input: { version: number; poste: number; prix: string; confirmeCorrection?: boolean }): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const r = await corrigerLesPostes(supabase, quoteId, input?.version, (positions) => avecPrix(positions, input?.poste, input?.prix), { confirme: input?.confirmeCorrection === true });
  if (!r.error) rafraichir(quoteId);
  return { error: r.error, message: r.message, aConfirmer: r.aConfirmer };
}

/** Poste sans prix, deuxième issue : le retirer du devis. Rend le jeton d'« Annuler » (retrait.ts). */
export async function retirerLePoste(
  quoteId: string,
  input: { version: number; poste: number; confirmeCorrection?: boolean },
): Promise<ResultatDevis & { annulation?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const r = await retirerUnPoste(supabase, quoteId, input);
  if (r.error) return { error: r.error, aConfirmer: r.aConfirmer };
  rafraichir(quoteId);
  return { message: r.message, ...(r.annulation ? { annulation: r.annulation } : {}) };
}

/**
 * « Annuler » après « Poste retiré du devis » : le poste revient tel qu'il était (même place, même article de la
 * bibliothèque, même marque « lu par l'IA »), seulement si le devis n'a pas changé depuis le retrait. `annulation` : le jeton
 * rendu par retirerLePoste, tel quel. La bibliothèque de prix n'est jamais écrite. Ses refus se lisent derrière
 * « Annulation impossible : » (le message de retour du kit) : refus-annulation.ts.
 */
export async function remettreLePoste(quoteId: string, input: { annulation: string; confirmeCorrection?: boolean }): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "devis introuvable." };
  const r = await remettreUnPoste(supabase, quoteId, input);
  if (r.error) return r.aConfirmer ? { error: r.error, aConfirmer: true } : { error: r.error };
  rafraichir(quoteId);
  return { message: r.message };
}

/** Poste sans prix, troisième issue : en faire une option, au choix du client ; une option est toujours chiffrée (`prix`). */
export async function faireUneOption(quoteId: string, input: { version: number; poste: number; prix?: string; confirmeCorrection?: boolean }): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const r = await corrigerLesPostes(supabase, quoteId, input?.version, (positions) => enOption(positions, input?.poste, input?.prix), { confirme: input?.confirmeCorrection === true });
  if (!r.error) rafraichir(quoteId);
  return { error: r.error, message: r.message, aConfirmer: r.aConfirmer };
}

/**
 * « En faire une copie » : le moyen de corriger un devis signé (le client signe la copie), ou de repartir d'un devis existant.
 * Même contenu et même titre, numéro neuf, sans envoi ni signature, lien avec l'original (quotes.copied_from). Rend le devis
 * créé et son entreprise ; l'écran l'ouvre.
 */
export async function copierLeDevis(quoteId: string): Promise<ResultatDevis & { quoteId?: string; companyId?: string }> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const admin = createAdminClient();
  const copie = await copierDevis(supabase, admin, user.id, quoteId);
  if ("error" in copie) return { error: copie.error };
  if (copie.aLocaliser) after(() => resolveQuoteSite(admin, copie.quoteId));
  rafraichir(copie.quoteId);
  if (copie.projectId) revalidatePath(`/chantiers/${copie.projectId}`);
  return { message: "Copie créée : corrigez-la, puis envoyez-la au client pour qu'il la signe.", quoteId: copie.quoteId, companyId: copie.companyId };
}

/** Devis lisible par l'équipe (session) : son entreprise ; null sinon. Contrôle d'accès avant la clé de service. */
async function entrepriseDuDevis(quoteId: string) {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return null;
  const { data } = await supabase.from("quotes").select("company_id").eq("id", quoteId).maybeSingle();
  return data?.company_id ?? null;
}

/** Envoi non confirmé, première réponse : « Oui, il est parti » (la copie est dans la boîte). Noté envoyé à la date de l'envoi. */
export async function confirmerLEnvoi(quoteId: string): Promise<ResultatDevis> {
  const companyId = await entrepriseDuDevis(quoteId);
  if (!companyId) return { error: "Devis introuvable." };
  const r = await confirmQuoteSent(quoteId);
  if (r.written) rafraichir(quoteId);
  return { error: r.error, message: r.message };
}

/**
 * Envoi non confirmé, deuxième réponse : « Renvoyer » le même e-mail (même lien, même PDF). L'écran demande d'abord
 * confirmation avec la phrase de avertissementRenvoi (« Si le premier e-mail est en fait parti, … le recevra deux fois. »).
 */
export async function renvoyerLeDevis(quoteId: string): Promise<ResultatDevis> {
  const companyId = await entrepriseDuDevis(quoteId);
  if (!companyId) return { error: "Devis introuvable." };
  const r = await resendQuote(quoteId, companyId);
  if (r.written) rafraichir(quoteId);
  return { error: r.error, message: r.message };
}

/** Envoi non confirmé, troisième réponse : « Non, il n'est pas parti » (rien dans la boîte) ; le devis peut changer ou repartir. */
export async function abandonnerLEnvoi(quoteId: string): Promise<ResultatDevis> {
  const companyId = await entrepriseDuDevis(quoteId);
  if (!companyId) return { error: "Devis introuvable." };
  const r = await abandonQuoteSend(quoteId);
  if (r.written) rafraichir(quoteId);
  return { error: r.error, message: r.message };
}

/**
 * Nouveau devis sans plans : un devis vide pour une entreprise, le patron tape ou dicte ses postes. Client et chantier
 * facultatifs (le titre est le chantier donné, sinon celui du chantier relié, sinon le nom du client). Aucun appel à l'IA.
 */
export async function creerUnDevisVide(input: DevisVide): Promise<ResultatDevis & { quoteId?: string; companyId?: string }> {
  const { supabase, user } = await requireUser();
  const r = await creerDevisVide(supabase, user.id, input);
  if ("error" in r) return { error: r.error };
  rafraichir(r.quoteId);
  if (r.projectId) revalidatePath(`/chantiers/${r.projectId}`);
  return { message: "Devis créé : ajoutez ses postes.", quoteId: r.quoteId, companyId: r.companyId };
}

/** Un devis à partir de plans déposés : ce que prend le devis sans plans, plus les plans et les travaux à chiffrer. */
export type DevisSurPlans = DevisVide & {
  /** Plusieurs entreprises à la fois (un devis chacune, comme « Partir des plans » d'avant) ; sinon `companyId`. */
  companyIds?: string[];
  /** Le dossier où le navigateur a déposé les plans : plans/<première entreprise>/<uuid> (planFolder). */
  folder: string;
  /** Les travaux à chiffrer sur ces plans : l'IA ne chiffre que ce qui est décrit (obligatoire). */
  description: string;
  /** Neuchâtel : joindre le plan publié par le SITN pour le chantier (`projectId`), comme l'ancien « Nouveau devis ». */
  publishedPlan?: boolean;
  /** Appel d'offres : les plans gardés du dossier du chantier (identifiants de project_plan_files) à joindre. */
  dossierPlans?: string[];
};

/**
 * « Partir des plans » dans le nouveau devis : un devis par entreprise (chantier, client du carnet, entreprise : comme le
 * devis sans plans, creerDevisVide), puis la lecture des plans lancée sur chacun (joindreDesPlans : une seule lecture par
 * devis, jamais deux fois les mêmes plans). Tout est contrôlé avant de créer quoi que ce soit (plans, travaux, clé de
 * l'IA, bibliothèque de prix). La lecture ne part que sur ce geste. Rend les devis créés et l'adresse du premier ; un devis
 * créé dont la lecture n'a pas pu partir reste, vide et prêt, et l'erreur le dit.
 */
export async function creerUnDevisSurPlans(input: DevisSurPlans): Promise<ResultatDevis & { quoteIds?: string[]; lien?: string }> {
  const { supabase, user } = await requireUser();
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  const ids = [...new Set((input?.companyIds?.length ? input.companyIds : [input?.companyId]).map((id) => String(id ?? "")))];
  if (ids.length === 0 || ids.some((id) => !UUID_RE.test(id))) return { error: "Choisissez l'entreprise qui fait le devis." };
  if (ids.length > MAX_QUOTE_COMPANIES) return { error: `${MAX_QUOTE_COMPANIES} entreprises au maximum.` };
  const folder = String(input?.folder ?? "");
  if (!isPlanFolder(ids[0], folder)) return { error: "Plans invalides : déposez-les à nouveau." };
  const description = typeof input?.description === "string" ? input.description.trim() : "";
  if (!description) return { error: "Décrivez les travaux à chiffrer sur ces plans : l'IA ne chiffre que ce qui est décrit." };
  if (description.length > 10_000) return { error: "La description est trop longue (10 000 caractères au maximum)." };
  // Sans clé, aucune lecture ne partirait : refusé avant de créer un devis.
  if (!process.env.ANTHROPIC_API_KEY) return { error: IA_PAS_BRANCHEE };
  // Une bibliothèque vide ne chiffrerait rien (lecture seule, comme l'ancien « Nouveau devis »).
  const vide = await refusBibliothequeVide(supabase, ids);
  if (vide) return { error: vide };
  const admin = createAdminClient();
  // Plans venus du chantier (plan publié du SITN, plans gardés du dossier d'appel d'offres) : contrôlés ici (lecture seule),
  // versés dans le dépôt seulement une fois le dossier réservé par le premier devis (preparer) : les mêmes fonctions que
  // l'ancien « Nouveau devis » (startQuotes).
  const projectId = input.projectId && UUID_RE.test(String(input.projectId)) ? String(input.projectId) : null;
  const dossierPlans = Array.isArray(input.dossierPlans) ? input.dossierPlans.map(String) : [];
  if ((input.publishedPlan === true || dossierPlans.length > 0) && !projectId) return { error: "Chantier introuvable : rouvrez le devis depuis le chantier." };
  let sitnRef: string | null = null;
  if (projectId && input.publishedPlan === true) {
    const { data: project } = await supabase.from("projects").select("id, source, source_ref, raw, inquiry_end").eq("id", projectId).maybeSingle();
    if (!project) return { error: "Chantier introuvable : rouvrez le devis depuis le chantier." };
    if (!hasPublishedPlan(project) || !project.source_ref) return { error: SITN_PLAN_UNAVAILABLE };
    sitnRef = project.source_ref;
  }
  const depot = depotDuDossier(folder)!;

  // Le dépôt d'abord (déjà servi ? réservé par le premier devis), puis toutes les copies, puis les devis et leurs lectures
  // (sur-plans.ts) : une lecture par l'IA ne part jamais deux fois pour un même dépôt.
  const cree = await creerLesDevisSurPlans(ids, folder, input.clientId, {
    dejaServi: () => devisDuDepot(admin, folder),
    phrase: phraseDuDepotPris,
    preparer: async () => {
      if (sitnRef) {
        const sitn = await storePublishedPlan(admin, folder, sitnRef);
        if (sitn.error) return { error: sitn.error };
      }
      if (projectId && dossierPlans.length > 0) {
        const copie = await copyDossierPlans(supabase, admin, projectId, dossierPlans, folder);
        if (copie.error) return { error: copie.error };
      }
      const plans = await listPlans(admin, folder);
      // Des plans illisibles : le premier devis passe en échec, puis les plans sont retirés (sur-plans.ts, étape 1b).
      return "error" in plans ? { error: plans.error } : {};
    },
    copier: (companyId) => copierLesPlans(admin, folder, companyId),
    creer: async (companyId, clientId, dossier) => {
      const r = await creerDevisVide(supabase, user.id, { ...input, companyId, clientId, auCarnet: clientId ? false : input.auCarnet }, { plansFolder: dossier, groupId: depot });
      return "error" in r ? { error: r.error, dejaPris: r.dejaPris } : { quoteId: r.quoteId, companyId: r.companyId };
    },
    echouer: async (quoteId, dossier, raison) => void (await echouerLaPreparation(admin, quoteId, dossier, raison)),
    encorePrepare: (quoteId, dossier) => encoreEnPreparation(admin, quoteId, dossier),
    arreter: (quoteId, dossier) => arreterLaPreparation(admin, quoteId, dossier),
    relire: async (quoteId) => {
      const { data: lu } = await supabase.from("quotes").select("version, client_id").eq("id", quoteId).maybeSingle();
      return { version: lu?.version ?? 0, clientId: lu?.client_id ?? null };
    },
    // La lecture d'un devis né en préparation : une seule fois, jamais après « Arrêter la lecture » (l'équipe et la clé de
    // l'IA déjà vérifiées plus haut ; la tâche est créée par la clé de service, comme startQuotes).
    joindre: (quoteId, dossier) =>
      lancerLaLectureDuDevisNe(admin, quoteId, dossier, description, async (id) => {
        try {
          await startJob("quote", { quoteId: id }, user.id);
          return {};
        } catch (e) {
          return { error: (e as Error).message };
        }
      }),
    retirer: async (companyId, dossier) => void (await retirerPlansRates(supabase, admin, companyId, dossier)),
    rafraichir,
  });
  // La préparation a échoué : le devis est en échec (« La préparation des plans a échoué »), on dit où il est.
  if ("error" in cree) return cree.enEchec ? { error: cree.error, quoteIds: [cree.enEchec], lien: lienDuDevis(cree.enEchec) } : { error: cree.error };
  const { quoteIds, erreurs } = cree;
  if (quoteIds.length === 0) return { error: erreurs[0] ?? "Création du devis impossible. Réessayez." };
  const lien = lienDuDevis(quoteIds[0]);
  if (erreurs.length > 0) return { quoteIds, lien, error: `${quoteIds.length > 1 ? "Les devis sont créés" : "Le devis est créé"}, mais : ${erreurs[0]}` };
  return {
    quoteIds,
    lien,
    message: quoteIds.length > 1 ? `${quoteIds.length} devis créés : l'IA lit les plans pour chacun.` : "Devis créé : l'IA lit les plans. Comptez quelques minutes.",
  };
}

/**
 * Après une coupure pendant « Partir des plans » : existe-t-il un devis pour ce dépôt de plans ? `{ quoteId, devis }` : le
 * premier devis né de ce dépôt (à ouvrir) et tous ceux des autres entreprises, avec leur état, même quand la lecture a fini
 * et libéré le dossier (la trace du dépôt, group_id) ; `{ aucun: true }` : aucun devis, rien n'a été créé ; null : on ne sait
 * pas (lecture impossible), ne rien deviner. Réservée à l'équipe ; lecture seule.
 */
export async function lireLeDevisDuDossier(
  premiereEntreprise: string,
  dossier: string,
): Promise<{ quoteId: string; devis: DevisDuDepot[] } | { aucun: true } | null> {
  const { supabase, user } = await requireUser();
  if (await refusHorsEquipe(supabase, user.id)) return null;
  if (!isPlanFolder(String(premiereEntreprise ?? ""), String(dossier ?? ""))) return null;
  const devis = await devisDuDepot(supabase, String(dossier));
  if (devis === null) return null;
  return devis.length > 0 ? { quoteId: devis[0].id, devis } : { aucun: true };
}

/**
 * « Partir des plans » : les entreprises à griser d'avance, dont la bibliothèque de prix est vide (le lancement les
 * refuserait). Lecture seule (entreprisesSansPrix) ; `illisibles` : on ne sait pas, ne pas griser.
 */
export async function lireLesEntreprisesSansPrix(companyIds: string[]): Promise<{ vides: string[]; illisibles: string[]; phrase: string }> {
  const { supabase } = await requireUser();
  const r = await entreprisesSansPrix(supabase, Array.isArray(companyIds) ? companyIds.map(String).slice(0, 50) : []);
  return { ...r, phrase: BIBLIOTHEQUE_VIDE };
}

/**
 * Où en est la lecture des plans d'un devis (l'écran la relit pendant qu'elle tourne) : l'état (`lecture.preparation` : les
 * plans se préparent encore, aucune lecture lancée), sa phrase, le titre de sa carte, la version.
 */
export async function suivreLaLecture(
  quoteId: string,
): Promise<{ error?: string; lecture?: EtatLecture & { version: number }; phrase?: string | null; titre?: string | null }> {
  const { supabase } = await requireUser();
  const r = await lireLaLecture(supabase, String(quoteId));
  if ("error" in r) return { error: r.error };
  return { lecture: r, phrase: phraseDeLaLecture(r), titre: titreDeLaLecture(r) };
}

/** « Arrêter la lecture » : le devis redevient prêt tel qu'il était, les plans sont effacés, rien de la lecture ne s'écrit. */
export async function arreterLaLecture(quoteId: string): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  const r = await arreterLecture(supabase, createAdminClient(), String(quoteId));
  if ("error" in r) return { error: r.error };
  rafraichir(String(quoteId));
  return { message: "Lecture arrêtée : vos postes restent, les plans sont effacés." };
}

/** Reprendre un devis après une lecture échouée ou interrompue : il redevient prêt, pour joindre les plans ou taper. */
export async function reprendreLeDevisApresEchec(quoteId: string): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  const r = await reprendreApresEchec(supabase, createAdminClient(), String(quoteId));
  if ("error" in r) return { error: r.error };
  rafraichir(String(quoteId));
  return { message: "Le devis est de nouveau prêt : joignez les plans à nouveau, ou tapez vos postes." };
}

/**
 * Prix de la bibliothèque de l'entreprise proposés pendant la frappe d'une désignation : quelques articles (8 par défaut,
 * 20 au plus) avec désignation, unité et prix. Lecture seule : la bibliothèque n'est jamais écrite.
 */
export async function proposerDesPrix(companyId: string, texte: string, limite = 8): Promise<{ prix: PrixPropose[] }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(companyId)) || typeof texte !== "string" || texte.trim().length < 2) return { prix: [] };
  return { prix: meilleursPrix(await lirePrixDeLEntreprise(supabase, companyId), texte.slice(0, 200), limite) };
}

/**
 * « Pour ce devis » : rabais (pour cent ou montant), escompte (pour cent, délai en jours), introduction, conditions propres,
 * validité en jours. Une clé absente ne change rien, `null` retire. Nouvelle version (comme toute correction de ce que voit
 * le client), total recalculé ; refusé pour un devis signé ou pendant un envoi en suspens.
 */
export async function reglerCeDevis(quoteId: string, input: { version: number; confirmeCorrection?: boolean } & PourCeDevis): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const { version, confirmeCorrection, ...reglages } = input ?? { version: NaN };
  const r = await reglerLeDevis(supabase, quoteId, version, reglages, { confirme: confirmeCorrection === true });
  if (!r.error) rafraichir(quoteId);
  return { error: r.error, message: r.message, aConfirmer: r.aConfirmer };
}

// ——— Carnet de clients (deuxième vague) ———

/**
 * Recherche pendant la frappe du nom d'un client : les fiches du carnet, puis les architectes connus pas encore repris
 * (« reprendreUnArchitecte » en fait un client). Lecture seule.
 */
export async function chercherDesClients(texte: string, limite = 8): Promise<{ clients: FicheDuCarnet[]; architectes: ArchitecteConnu[] }> {
  const { supabase } = await requireUser();
  return chercherClients(supabase, String(texte ?? ""), limite);
}

/** Nouvelle fiche du carnet (nom obligatoire ; e-mail, téléphone, adresse, sorte, notes facultatifs). */
export async function creerUnClient(input: ClientSaisi): Promise<ResultatDevis & { clientId?: string }> {
  const { supabase, user } = await requireUser();
  const r = await creerClient(supabase, user.id, input);
  if ("error" in r) return { error: r.error };
  revalidatePath("/clients");
  return { message: "Client ajouté au carnet.", clientId: r.clientId };
}

/** Modifie une fiche ; une clé absente ne change rien. Les devis déjà faits gardent le client tel qu'il les a reçus. */
export async function modifierUnClient(clientId: string, input: ClientSaisi): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  const r = await modifierClient(supabase, String(clientId), input);
  if (r.error) return r;
  revalidatePath("/clients");
  return { message: "Fiche enregistrée." };
}

/** Fait d'un architecte connu un client du carnet (une seule fois : sinon sa fiche existante). */
export async function reprendreUnArchitecte(architectId: string): Promise<ResultatDevis & { clientId?: string }> {
  const { supabase, user } = await requireUser();
  const r = await reprendreArchitecte(supabase, user.id, String(architectId));
  if ("error" in r) return { error: r.error };
  revalidatePath("/clients");
  return { message: "Architecte repris dans le carnet.", clientId: r.clientId };
}

/** La fiche d'un client et ses devis (rattachés au carnet), de l'entreprise choisie (`companyId`) ou de toutes (null). */
export async function lireUnClient(clientId: string, companyId: string | null = null) {
  const { supabase } = await requireUser();
  return lireFicheClient(supabase, String(clientId), companyId);
}

/** Rattache un devis existant (client en texte) à une fiche du carnet ; ce que le client a reçu ne change pas. */
export async function rattacherLeDevis(quoteId: string, clientId: string): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  const r = await rattacherAuCarnet(supabase, String(quoteId), String(clientId));
  if (r.error) return { error: r.error };
  rafraichir(String(quoteId));
  return { message: "Devis rattaché au client." };
}

/**
 * Les devis rangés par état (À finir, À relancer, Envoyés, Signés, Perdus) et leurs nombres, d'une seule lecture : pour
 * l'entreprise choisie (`companyId`) ou pour toutes (null). La même lecture pour l'étape Devis de Chantiers et la carte
 * « Vos devis » de l'accueil : les mêmes nombres. Les pages serveur peuvent aussi appeler lireLesDevisParEtat directement.
 */
export async function lireLesDevis(companyId: string | null = null): Promise<DevisParEtat> {
  const { supabase } = await requireUser();
  return lireLesDevisParEtat(supabase, { companyId: companyId && UUID_RE.test(companyId) ? companyId : null });
}

/**
 * « Abandonner ce devis » sur un devis envoyé (ou pas encore) : classé perdu, avec la raison facultative (interne) ; ni la
 * note ni le montant du suivi ne changent ; plus de relance. Rend `avant`, à passer à annulerLAbandonDuDevis.
 */
export async function abandonnerUnDevisEnvoye(quoteId: string, raison?: string | null): Promise<ResultatDevis & { avant?: AvantAbandon }> {
  const { supabase } = await requireUser();
  const r = await abandonnerDevis(supabase, String(quoteId), raison);
  if ("error" in r) return { error: r.error };
  rafraichir(String(quoteId));
  return { message: "Devis abandonné : il est classé perdu.", avant: r.avant };
}

/** « Annuler » l'abandon : le devis reprend exactement son état d'avant (résultat, date, raison, prochaine action). */
export async function annulerLAbandonDuDevis(quoteId: string, avant: AvantAbandon): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  const r = await annulerAbandon(supabase, String(quoteId), avant);
  if ("error" in r) return { error: r.error };
  rafraichir(String(quoteId));
  return { message: "Le devis revient parmi les devis en cours." };
}

/**
 * « Relancer » : prépare la relance d'un devis envoyé (texte fixe, aucun appel à l'IA), sans rien envoyer. Elle attend dans
 * À valider ; l'envoi reste le geste validé de sendFollowUp (réservation, refus des crochets). Une relance déjà à valider
 * pour ce devis est rendue telle quelle.
 */
export async function preparerLaRelance(quoteId: string): Promise<ResultatDevis & { followUpId?: string; telephone?: string; relire?: boolean }> {
  const { supabase } = await requireUser();
  const r = await preparerRelance(supabase, String(quoteId));
  // Sans e-mail : `telephone` (s'il est connu), pour que l'écran propose « L'appeler ». Un refus « après coup » de la base :
  // `relire`, l'écran dit sa phrase et se relit.
  if ("error" in r) {
    if (r.relire) rafraichir(String(quoteId));
    return { error: r.error, telephone: r.telephone, relire: r.relire };
  }
  rafraichir(String(quoteId));
  // La relance préparée attend dans « Vos lettres et offres » (À relancer).
  revalidatePath("/lettres-et-offres");
  return { message: "Relance préparée : relisez-la, puis envoyez-la.", followUpId: r.followUpId };
}

// ——— Questions des clients (troisième vague) ———

/** Prépare (ou change) la réponse à la question d'un client ; rien ne part. */
export async function preparerLaReponse(messageId: string, texte: string): Promise<ResultatDevis & { replyId?: string }> {
  const { supabase, user } = await requireUser();
  const r = await preparerReponse(supabase, user.id, String(messageId), texte);
  if ("error" in r) return { error: r.error };
  rafraichir(r.quoteId);
  return { message: "Réponse gardée.", replyId: r.replyId };
}

/** Sans la confirmation de l'écran (« Envoyer cette réponse à … ? »), rien ne part. */
const SANS_CONFIRMATION_REPONSE = "Confirmez l'envoi de la réponse : rien n'est parti.";

/**
 * Envoie la réponse préparée, après le geste du patron et sa confirmation (`{ confirme: true }`), par le chemin protégé
 * (boîte d'envoi de l'entreprise réglée, refus des crochets, réservation avant l'e-mail). ÉTEINT tant que
 * REPONSES_AUX_CLIENTS ne vaut pas « 1 » : la réponse reste gardée, le refus le dit.
 */
export async function repondreAuClient(replyId: string, input?: { confirme?: boolean }): Promise<ResultatDevis> {
  if (input?.confirme !== true) return { error: SANS_CONFIRMATION_REPONSE };
  const { supabase, user } = await requireUser();
  const r = await envoyerReponse(supabase, user.id, String(replyId));
  revalidatePath("/");
  revalidatePath("/chantiers", "layout");
  return r;
}

/** « Oui, elle est partie » pour une réponse dont l'envoi n'a jamais été confirmé. */
export async function confirmerLaReponse(replyId: string): Promise<ResultatDevis> {
  const { supabase, user } = await requireUser();
  const r = await confirmerReponse(supabase, user.id, String(replyId));
  revalidatePath("/");
  revalidatePath("/chantiers", "layout");
  return r;
}

/**
 * « Renvoyer » une réponse dont l'envoi n'est pas confirmé : la même réponse repart, une fois, après la confirmation de
 * l'écran (`{ confirme: true }`, avec la phrase avertissementRenvoiReponse). Éteint comme l'envoi.
 */
export async function renvoyerLaReponse(replyId: string, input?: { confirme?: boolean }): Promise<ResultatDevis> {
  if (input?.confirme !== true) return { error: SANS_CONFIRMATION_REPONSE };
  const { supabase, user } = await requireUser();
  const r = await renvoyerReponse(supabase, user.id, String(replyId));
  revalidatePath("/");
  revalidatePath("/chantiers", "layout");
  return r;
}

/**
 * Pour l'aperçu d'une réponse : { destinataire, preparee, changee } — l'adresse relue sur le devis maintenant ; `changee`
 * quand elle n'est plus celle notée à la préparation (l'écran le dit et montre la nouvelle).
 */
export async function lireLAdresseDeLaReponse(replyId: string) {
  const { supabase } = await requireUser();
  return adresseDeLaReponse(supabase, String(replyId));
}

/** « Non, elle n'est pas partie » : la réponse redevient à valider, la question reste à traiter. */
export async function abandonnerLaReponse(replyId: string): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  const r = await abandonnerReponse(supabase, String(replyId));
  revalidatePath("/chantiers", "layout");
  return r;
}

/** « Question traitée » : le patron a répondu autrement ; la question quitte les choses à faire. */
export async function marquerQuestionTraitee(messageId: string): Promise<ResultatDevis> {
  const { supabase, user } = await requireUser();
  const r = await marquerTraitee(supabase, user.id, String(messageId));
  if (r.error) return { error: r.error };
  revalidatePath("/");
  if (r.quoteId) revalidatePath(lienDuDevis(r.quoteId));
  return { message: "Question notée comme traitée." };
}

/**
 * « Annuler » après « Question traitée » : la question redevient en attente (« Répondre » revient), seulement si aucune
 * réponse par e-mail n'est partie entre-temps ; sinon le refus le dit (« Une réponse à cette question est déjà partie… »).
 */
export async function rouvrirLaQuestion(messageId: string): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  const r = await rouvrirQuestion(supabase, String(messageId));
  if (r.error) return { error: r.error };
  revalidatePath("/");
  revalidatePath("/chantiers", "layout");
  if (r.quoteId) revalidatePath(lienDuDevis(r.quoteId));
  return { message: "La question attend de nouveau votre réponse." };
}

/**
 * Répondre à la question de l'IA sur un poste (« L'IA a 3 questions ») : `choix` est le rang de la réponse choisie ; la
 * quantité et/ou l'article du poste en découlent, la question disparaît. Comme toute correction : nouvelle version,
 * avertissement pour un devis chez le client (confirmeCorrection).
 */
export async function repondreALaQuestion(
  quoteId: string,
  input: { version: number; poste: number; choix: number; confirmeCorrection?: boolean },
): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  // Le prix d'aujourd'hui de l'article du choix (lecture seule de la bibliothèque), pas celui de la lecture des plans.
  const actuel = await articleDeLaReponse(supabase, quoteId, input?.poste, input?.choix);
  if (actuel === "illisible") return { error: "La bibliothèque de prix n'a pas pu être lue : réessayez. Rien n'a été changé." };
  const r = await corrigerLesPostes(supabase, quoteId, input?.version, (positions) => avecReponse(positions, input?.poste, input?.choix, actuel), {
    confirme: input?.confirmeCorrection === true,
  });
  if (!r.error) rafraichir(quoteId);
  return { error: r.error, message: r.message, aConfirmer: r.aConfirmer };
}

/**
 * « Ignorer la question » (« Je ne sais pas ») : elle disparaît, rien d'autre ne change ; jamais d'avertissement « Ce devis
 * est chez le client », jamais aConfirmer. Rend { message, version, empreinte, poste } : l'écran retire la question du poste
 * `poste` et garde version et empreinte pour son prochain enregistrement. Un second appui rend la même réponse.
 */
export async function ignorerLaQuestion(quoteId: string, input: { version: number; poste: number }): Promise<ResultatPostes> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const r = await ecarterQuestion(supabase, quoteId, input?.version, input?.poste);
  if ("error" in r && r.error) return { error: r.error };
  rafraichir(quoteId);
  return { message: r.message, version: r.version, empreinte: r.empreinte, poste: r.poste };
}

/**
 * « Redonner le lien au client » : le lien d'un devis déjà parti, le même que celui que le client a reçu (jamais un nouveau :
 * il couperait le premier), par l'adresse des devis de l'entreprise, sans e-mail. Refus en clair : pas parti, remis en main
 * propre, corrigé depuis l'envoi, perdu, délai passé.
 */
export async function redonnerLeLien(quoteId: string): Promise<ResultatDevis & { url?: string }> {
  const { supabase } = await requireUser();
  const r = await redonnerLien(supabase, String(quoteId));
  if ("error" in r) return { error: r.error };
  return { url: r.url, message: r.signe ? "Le lien du devis signé : le client y retrouve son acceptation." : "Le lien du devis, le même que celui déjà reçu par le client." };
}

/**
 * La proposition d'envoi du moment (à appeler à chaque ouverture du panneau « Envoyer ») : destinataire, objet, message,
 * montant TTC, date que portera le devis, et la version lue (à renvoyer à sendQuoteAction). Rien n'est écrit.
 */
export async function proposerLEnvoi(quoteId: string): Promise<{ error?: string; proposition?: PropositionEnvoi }> {
  const { supabase } = await requireUser();
  const r = await proposerEnvoi(supabase, String(quoteId));
  return "error" in r ? { error: r.error } : { proposition: r };
}

/**
 * « Le remettre en cours » pour tout devis perdu non signé, envoyé ou pas : un devis parti revient « Envoyé » (relance à
 * dater), un devis jamais parti revient « À finir ». La raison de l'abandon est effacée.
 */
export async function remettreLeDevisEnCours(quoteId: string): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  const r = await remettreDevisEnCours(supabase, String(quoteId));
  if ("error" in r) return { error: r.error };
  rafraichir(String(quoteId));
  return { message: r.envoye ? "Le devis revient parmi les devis envoyés." : "Le devis revient parmi les devis à finir." };
}

/**
 * « Il l'a déjà signé sur le papier » : le devis passe en « Signés » et se verrouille comme un devis signé en ligne.
 * `date` : AAAA-MM-JJ (pas dans le futur) ; `montant` : montant final HT s'il diffère du devis (sinon le total).
 */
export async function noterSigneSurPapier(quoteId: string, input: { date: string; montant?: string | number | null }): Promise<ResultatDevis> {
  const { supabase, user } = await requireUser();
  const r = await noterSignePapier(supabase, user.id, String(quoteId), input);
  if ("error" in r) return { error: r.error };
  rafraichir(String(quoteId));
  return { message: "Noté : le devis est signé sur papier. Il ne se modifie plus." };
}

/** Le suivi d'un devis : { note, montantFinal, signeSurPapierLe } ; null si introuvable. */
export async function lireLeSuivi(quoteId: string) {
  const { supabase } = await requireUser();
  return lireSuivi(supabase, String(quoteId));
}

/** Écrit la note interne et/ou le montant final HT d'un devis (une clé absente ne change rien ; null ou "" efface). */
export async function noterLeSuivi(quoteId: string, input: { note?: string | null; montantFinal?: string | number | null }): Promise<ResultatDevis> {
  const { supabase } = await requireUser();
  const r = await noterSuivi(supabase, String(quoteId), input);
  if ("error" in r) return { error: r.error };
  rafraichir(String(quoteId));
  return { message: "Suivi enregistré." };
}

// ——— Le rappel d'un devis, un mois après « Ne pas relancer » (20261117550000) ———

/** Le refus d'un geste du rappel ; relire : la page se relit d'elle-même (la base a dit « rechargez la page »). */
export type ResultatRappel = ResultatDevis & { relire?: boolean };

/** « Le laisser » : le devis ne sera plus rappelé ; laisseLe, à rendre à annulerLeLaisserDuDevis pour « Annuler ». */
export async function laisserLeDevisRappele(quoteId: string, companyId: string): Promise<ResultatRappel & { laisseLe?: string }> {
  const { supabase } = await requireUser();
  const r = await laisserLeDevis(supabase, String(quoteId), String(companyId));
  if ("error" in r) return { error: r.error, relire: r.relire };
  rafraichir(String(quoteId));
  return { laisseLe: r.laisseLe };
}

/** « Annuler » de « Le laisser » : le rappel revient. */
export async function annulerLeLaisserDuDevis(quoteId: string, companyId: string, laisseLe: string): Promise<ResultatRappel> {
  const { supabase } = await requireUser();
  const r = await annulerLeLaisser(supabase, String(quoteId), String(companyId), String(laisseLe));
  if ("error" in r) return { error: r.error, relire: r.relire };
  rafraichir(String(quoteId));
  return { message: "Le rappel revient." };
}

/** « Poser une date » : la date de relance du devis ; la tâche du matin reprendra la relance ce jour-là. */
export async function poserLaRelanceDuDevisRappele(quoteId: string, jour: string): Promise<ResultatRappel> {
  const { supabase } = await requireUser();
  const r = await poserLaRelanceDuDevis(supabase, String(quoteId), jour, todayZurich());
  if ("error" in r) return { error: r.error, relire: r.relire };
  rafraichir(String(quoteId));
  return { message: `Relance prévue le ${longDate(r.date)}.` };
}
