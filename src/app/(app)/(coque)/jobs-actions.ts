"use server";

import { revalidatePath } from "next/cache";
import { supprimerDuStockage } from "@/lib/stockage";
import { after } from "next/server";
import { depotValide } from "@/estimates/ajout-serie";
import { PRICE_BUCKET } from "@/estimates/library";
import { OFFRE_DEPOSEE_CHIFFRAGE, offreDeposee } from "@/estimates/run";
import { apresLeDepot, refusAvantLeDepot, rendreLaReservation, reserverChiffrage } from "@/estimates/reservation";
import { garderEtChoisirLeDepot } from "@/estimates/series";
import { ADMIN_ONLY, isAdmin, requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { copyDossierPlans } from "@/dossiers/plans";
import { MAX_DOSSIER_FILES, isDossierUpload } from "@/dossiers/process";
import { startJob, type JobType } from "@/jobs/run";
import { gardePourEntreprise } from "@/offers/create";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_QUOTE_COMPANIES, planFolder } from "@/quotes/limits";
import { clientACreer, poserClientDuDevis, preparerClientDuDevis, retirerFicheCreee, type ClientSaisi } from "@/quotes/carnet";
import { joindrePlans } from "@/quotes/plans-joints";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { resolveQuoteSite } from "@/quotes/site";
import { SITN_PLAN_UNAVAILABLE, hasPublishedPlan, storePublishedPlan } from "@/quotes/sitn-plan";
import { isPlanFolder, listPlans, removePlanFolder } from "@/quotes/storage";
import { retirerPlansRates } from "@/quotes/plans-rates";
import { UUID_RE, isEmail } from "@/lib/validation";
import { IA_PAS_BRANCHEE } from "@/lib/ia";
import { phrasePassageArchitectes, phraseRechercheUneFiche } from "@/architects/phrases";
import { fermerLesRecherchesEnFile } from "@/architects/relance";

export type JobStart = { jobId?: string; error?: string };
/**
 * L'état d'une tâche. sautee : finie sans rien faire (une rédaction déjà en cours pour cette lettre, un chantier plus gardé…) ;
 * message dit alors pourquoi, et l'écran ne dit jamais « prête ».
 */
export type JobStatus = { status: "queued" | "running" | "done" | "error"; message?: string; error?: string; sautee?: boolean };

// Tâches qui appellent l'IA : refusées sans sa clé (IA_PAS_BRANCHEE). La collecte et le récapitulatif s'en passent.
// « architects » n'exige pas la clé : l'étape sans IA (gratuite) se fait sans elle ; l'IA ne part que si elle est branchée (v4.13).
const NEEDS_AI: JobType[] = ["dossier", "draft", "drafts", "followups", "estimate", "quote", "contact"];

async function start(type: JobType, payload: Parameters<typeof startJob>[1]): Promise<JobStart> {
  const { supabase, user } = await requireUser();
  // La tâche est créée par la clé de service : un compte hors de l'équipe n'en lance aucune.
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  if (NEEDS_AI.includes(type) && !process.env.ANTHROPIC_API_KEY) return { error: IA_PAS_BRANCHEE };
  try {
    return { jobId: await startJob(type, payload, user.id) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// Une tâche par source, en parallèle : même la première collecte (30 jours) reste sous les 15 minutes par tâche.
export async function startCollect() {
  return start("daily", {});
}

/**
 * « Préparer la lettre », « Préparer l'offre », « Régénérer » : une entreprise, un chantier. Une lettre ou une offre ne naît que
 * d'un chantier gardé pour cette entreprise (décision du patron, 15.11.2026) ; régénérer celle qui existe déjà (pas mise de
 * côté) reste possible.
 */
export async function startDraft(projectId: string, companyId: string) {
  if (!UUID_RE.test(String(projectId)) || !UUID_RE.test(String(companyId))) return { error: "Chantier ou entreprise introuvable." };
  const { supabase } = await requireUser();
  const { data: existante, error } = await supabase.from("offer_drafts").select("status").eq("project_id", projectId).eq("company_id", companyId).maybeSingle();
  if (error) return { error: "Lecture impossible : réessayez." };
  if (!(existante && existante.status !== "ignore") && !(await gardePourEntreprise(supabase, projectId, companyId))) {
    return { error: "Gardez d'abord ce chantier pour cette entreprise : sa lettre se prépare alors d'elle-même." };
  }
  return start("draft", { projectId, companyId });
}

// Message commun d'un projet gardé au tri (« Régénérer le message », « Réessayer ») : rédigé en arrière-plan, jamais envoyé.
export async function startContact(projectId: string) {
  if (!UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  return start("contact", { projectId });
}

export async function startArchitects() {
  return start("architects", {});
}

export async function startArchitectSearch(architectId: string) {
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };
  // Une ancienne recherche de cette fiche restée en file ne partira plus après celle-ci (jamais payée deux fois : relance.ts).
  const { supabase, user } = await requireUser();
  if (!(await refusHorsEquipe(supabase, user.id))) await fermerLesRecherchesEnFile(createAdminClient(), architectId);
  return start("architects", { architectId });
}

/**
 * « Tout chercher sur ce bureau » (v4.13) : l'étape sans IA, le registre du commerce lu par le code, puis la recherche complète
 * par l'IA (coordonnées, registre, bureau, réalisations), sous le plafond. Le seul bouton de recherche de la fiche.
 */
export async function startToutChercher(architectId: string) {
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };
  const { supabase, user } = await requireUser();
  if (!(await refusHorsEquipe(supabase, user.id))) await fermerLesRecherchesEnFile(createAdminClient(), architectId);
  return start("architects", { architectId, complet: true });
}

// Envoi immédiat d'un récapitulatif sur les dernières 24 heures, avec les réglages enregistrés (administrateurs).
export async function startDigestTest() {
  const { supabase, user } = await requireUser();
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  return start("digest", { test: true });
}

export async function startDossier(projectId: string, paths: string[]) {
  const { supabase } = await requireUser();
  // Les chemins doivent être des fichiers déposés dans le dossier de ce projet : le serveur les supprime avec la clé de service.
  const list = Array.isArray(paths) ? paths.map(String) : [];
  if (!UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  if (list.length === 0 || list.length > MAX_DOSSIER_FILES || list.some((p) => !isDossierUpload(projectId, p))) {
    return { error: "Fichiers invalides." };
  }
  // Projet relu avec les droits de l'utilisateur : un compte hors de l'équipe ne peut pas remplacer les plans gardés.
  const { data: project } = await supabase.from("projects").select("id").eq("id", projectId).maybeSingle();
  if (!project) return { error: "Projet introuvable." };
  return start("dossier", { projectId, paths: list });
}

// Série de prix déjà déposée dans le stockage par le navigateur : <projet>/chiffrage/<uuid>/<nom du fichier>.
export async function startEstimate(projectId: string, companyId: string, path: string) {
  const { supabase, user } = await requireUser();
  // Tout ce qui suit passe par la clé de service (et retire le fichier en cas de refus) : un compte hors de l'équipe s'arrête ici.
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  if (!depotValide(projectId, path)) return { error: "Fichier invalide : déposez-le à nouveau." };
  // Une offre déposée : son chiffrage ne se relance plus ; un chiffrage déjà en cours : refusé (un seul à la fois), réservé
  // avant le départ de la tâche.
  const admin = createAdminClient();
  let result: JobStart;
  if (!UUID_RE.test(companyId)) result = { error: "Entreprise introuvable." };
  else if (await offreDeposee(admin, projectId, companyId)) result = { error: OFFRE_DEPOSEE_CHIFFRAGE };
  else {
    // M1 : un chiffrage en cours ou un délai passé refuse le dépôt AVANT que le choix de l'entreprise change.
    const avant = await refusAvantLeDepot(admin, projectId, companyId);
    // Le dépôt est lu, gardé et devient le choix de l'entreprise ; le chiffrage est réservé avec son empreinte (la base refuse
    // une autre série que la choisie), puis la tâche part sur cette série.
    const depot = avant ? { error: avant } : await garderEtChoisirLeDepot(admin, projectId, companyId, path, user.id);
    if ("error" in depot) result = { error: depot.error };
    else {
      const r = await reserverChiffrage(admin, projectId, companyId, depot.empreinte);
      // Refusée après coup (deux gestes en même temps) : la série est gardée et choisie, c'est dit.
      if ("error" in r) result = { error: apresLeDepot(r.error) };
      else {
        result = await start("estimate", { projectId, companyId, serieId: depot.serieId, reserveLe: r.reserveLe });
        if (result.error) await rendreLaReservation(admin, r, "Le chiffrage n'a pas pu démarrer : réessayez.");
      }
    }
  }
  // Tâche refusée : le fichier déposé ne sera jamais lu, on le retire tout de suite.
  if (result.error) await supprimerDuStockage(createAdminClient().storage.from(PRICE_BUCKET), [path], "dépôt de chiffrage refusé");
  return result;
}

export type QuoteInput = {
  title: string;
  clientName: string;
  clientAddress: string;
  clientEmail?: string;
  description: string;
  folder: string;
  // Projet trouvé d'où le devis a été ouvert (« Devis sur plans » de la fiche projet) : enregistré une fois pour toutes.
  projectId?: string;
  // Projet de Neuchâtel avec un plan publié par le SITN : le serveur le récupère et le joint aux plans déposés (facultatifs).
  publishedPlan?: boolean;
  // Plans gardés du dossier d'appel d'offres de ce projet (project_plan_files) : le serveur les copie avec les plans déposés.
  dossierPlans?: string[];
  // Client du carnet (troisième vague) : sa fiche est copiée sur chaque devis créé, qui lui est rattaché ; ou un nouveau
  // client tapé ici, créé dans le carnet.
  clientId?: string;
  nouveauClient?: ClientSaisi;
  // « Le mettre dans mon carnet de clients » (cochée d'avance) : le nom tapé entre au carnet, une fiche pour tous les devis.
  auCarnet?: boolean;
};

function checkQuoteInput(input: QuoteInput) {
  const title = String(input?.title ?? "").trim();
  if (!title) return "Indiquez le chantier.";
  if (title.length > 200) return "Le nom du chantier est trop long (200 caractères au maximum).";
  if (String(input.clientName ?? "").trim().length > 200) return "Le nom du client est trop long (200 caractères au maximum).";
  if (String(input.clientAddress ?? "").trim().length > 500) return "L'adresse du client est trop longue (500 caractères au maximum).";
  const clientEmail = String(input.clientEmail ?? "").trim();
  if (clientEmail.length > 320) return "L'e-mail du client est trop long (320 caractères au maximum).";
  if (clientEmail && !isEmail(clientEmail)) return "L'e-mail du client n'est pas valide.";
  const description = String(input.description ?? "").trim();
  if (!description) return "Décrivez les travaux à faire.";
  if (description.length > 10_000) return "La description des travaux est trop longue (10 000 caractères au maximum).";
  return null;
}

/**
 * Devis sur plans pour une ou plusieurs entreprises : les plans sont déjà dans le stockage, dans le dossier de la première
 * (plans/<entreprise>/<uuid>/…). Une seule entreprise : son devis lit ce dossier. Plusieurs : chacune reçoit sa copie des
 * plans et son devis « en cours » (reliés par group_id), puis les lectures partent et le dossier déposé est supprimé.
 * Avec publishedPlan, le plan publié par le SITN est d'abord ajouté au dossier déposé, qui peut alors être vide ; de même
 * pour les plans du dossier d'appel d'offres cochés (dossierPlans), copiés depuis le stockage.
 * Tout refus supprime les plans déposés, les copies et les devis déjà enregistrés. publishedPlanUnavailable : le refus vient du
 * plan publié, que le formulaire cesse alors de demander.
 */
export async function startQuotes(
  companyIds: string[],
  input: QuoteInput,
): Promise<{ quoteIds?: string[]; error?: string; publishedPlanUnavailable?: boolean }> {
  const { supabase, user } = await requireUser();
  const ids = Array.isArray(companyIds) ? companyIds.map(String) : [];
  const folder = String(input?.folder ?? "");
  // Chemin vérifié avant tout : un dossier qui n'est pas celui de la première entreprise n'est jamais supprimé.
  if (ids.length === 0 || !isPlanFolder(ids[0], folder)) return { error: "Plans invalides : déposez-les à nouveau." };
  // Avant la clé de service : le nettoyage final retirerait le dossier de plans même après un refus.
  const refus = await refusHorsEquipe(supabase, user.id);
  if (refus) return { error: refus };
  const admin = createAdminClient();
  const single = ids.length === 1;
  const copies: string[] = [];
  const created: { quoteId: string; folder: string }[] = [];
  // Devis gardés : lecture lancée, ou passés en échec quand une autre lecture du groupe était déjà partie.
  const kept = new Set<string>();
  // Fiche du carnet créée pour ces devis : retirée si aucun devis n'est gardé (jamais une fiche orpheline).
  let ficheCreee: string | null = null;

  try {
    if (ids.some((id) => !UUID_RE.test(id)) || new Set(ids).size !== ids.length) return { error: "Entreprise introuvable." };
    if (ids.length > MAX_QUOTE_COMPANIES) return { error: `${MAX_QUOTE_COMPANIES} entreprises au maximum.` };
    // Client du carnet, préparé sans rien écrire : une fiche choisie remplace ce qui a été tapé (nom, e-mail, adresse) avant
    // les contrôles ; une fiche à poser ne l'est qu'après eux (saisie, clé de l'IA, plans), juste avant les devis.
    const prepare = await preparerClientDuDevis(supabase, { clientId: input?.clientId, nouveauClient: clientACreer(input ?? {}) });
    if (prepare && "error" in prepare) return { error: prepare.error };
    if (prepare && "clientId" in prepare) input = { ...input, clientName: prepare.fiche.name, clientEmail: prepare.fiche.email ?? "", clientAddress: prepare.fiche.address ?? "" };
    const invalid = checkQuoteInput(input);
    if (invalid) return { error: invalid };
    // Vérifiée avant les copies : sans clé, aucune lecture ne partirait.
    if (!process.env.ANTHROPIC_API_KEY) return { error: IA_PAS_BRANCHEE };
    // Projet relu avec le client de l'utilisateur : un identifiant inconnu ou illisible pour lui n'est jamais enregistré.
    const projectId = input.projectId ? String(input.projectId) : null;
    let sitnRef: string | null = null;
    if (projectId) {
      const { data: project } = UUID_RE.test(projectId)
        ? await supabase.from("projects").select("id, source, source_ref, raw, inquiry_end").eq("id", projectId).maybeSingle()
        : { data: null };
      if (!project) return { error: "Projet introuvable : rouvrez le devis depuis la fiche du projet." };
      if (input.publishedPlan === true) {
        // Enquête close ou sans plan : refusé avant toute requête au SITN.
        if (!hasPublishedPlan(project)) return { error: SITN_PLAN_UNAVAILABLE, publishedPlanUnavailable: true };
        sitnRef = project.source_ref;
      }
    }
    const dossierPlans = Array.isArray(input.dossierPlans) ? input.dossierPlans.map(String) : [];
    if (dossierPlans.length > 0 && !projectId) return { error: "Plans du dossier invalides : rechargez la page." };

    const [{ data: companies }, counts] = await Promise.all([
      supabase.from("companies").select("id, name").in("id", ids),
      Promise.all(ids.map((id) => supabase.from("price_items").select("id", { count: "exact", head: true }).eq("company_id", id))),
    ]);
    const names = new Map((companies ?? []).map((c) => [c.id, c.name]));
    if (ids.some((id) => !names.has(id))) return { error: "Entreprise introuvable." };
    const empty = ids.findIndex((_, i) => !counts[i].count);
    if (empty >= 0) {
      return {
        error: single
          ? "Bibliothèque de prix vide : ajoutez d'abord les prix de l'entreprise."
          : `Bibliothèque de prix vide pour ${names.get(ids[empty])} : ajoutez d'abord ses prix ou décochez-la.`,
      };
    }

    // Récupéré après tous les contrôles : une seule requête au SITN par devis, et seulement s'il peut partir.
    if (sitnRef) {
      const fetched = await storePublishedPlan(admin, folder, sitnRef);
      if (fetched.error) return { error: fetched.error, publishedPlanUnavailable: fetched.unavailable };
    }
    if (projectId && dossierPlans.length > 0) {
      const copied = await copyDossierPlans(supabase, admin, projectId, dossierPlans, folder);
      if (copied.error) return { error: copied.error };
    }
    const listed = await listPlans(admin, folder);
    if ("error" in listed) return { error: listed.error };

    // Tous les contrôles sont passés : la fiche est posée (réutilisée si elle concorde, sinon créée), une pour tous les devis.
    const pose = prepare ? await poserClientDuDevis(supabase, user.id, prepare) : null;
    if (pose && "error" in pose) return { error: pose.error };
    if (pose?.cree) ficheCreee = pose.clientId;
    const carnet = pose;
    if (carnet) input = { ...input, clientName: carnet.fiche.name, clientEmail: carnet.fiche.email ?? "", clientAddress: carnet.fiche.address ?? "" };

    const storage = admin.storage.from(PRICE_BUCKET);
    const groupId = single ? null : crypto.randomUUID();
    for (const companyId of ids) {
      // Chaque lecture supprime son dossier dès qu'elle a fini : chaque entreprise lit donc sa propre copie.
      let target = folder;
      if (!single) {
        target = planFolder(companyId, crypto.randomUUID());
        copies.push(target);
        const copied = await Promise.all(listed.plans.map((p) => storage.copy(p.path, `${target}/${p.name}`)));
        if (copied.some((c) => c.error)) return { error: "Copie des plans impossible : réessayez." };
      }
      const { data: quote, error } = await supabase
        .from("quotes")
        .insert({
          company_id: companyId,
          title: String(input.title).trim(),
          client_name: String(input.clientName ?? "").trim() || null,
          client_address: String(input.clientAddress ?? "").trim() || null,
          client_email: String(input.clientEmail ?? "").trim() || null,
          description: String(input.description).trim(),
          plans_folder: target,
          files: listed.plans.map((p) => ({ name: p.name, size: p.size })),
          group_id: groupId,
          project_id: projectId,
          client_id: carnet?.clientId ?? null,
          ...(carnet?.fiche.phone ? { client_phone: carnet.fiche.phone } : {}),
          created_by: user.id,
        })
        .select("id")
        .single();
      if (error || !quote) return { error: "Enregistrement du devis impossible." };
      created.push({ quoteId: quote.id, folder: target });
    }

    // Seul l'identifiant du devis va dans la tâche : les noms des plans restent dans le devis, effacé avec lui.
    for (const { quoteId, folder: target } of created) {
      const result = await start("quote", { quoteId });
      if (!result.error) {
        kept.add(quoteId);
        continue;
      }
      if (kept.size === 0) return result;
      // Une lecture du groupe est déjà partie : ce devis reste, en échec, pour que l'équipe le voie parmi les devis liés.
      await admin.from("quotes").update({ status: "error", error: result.error, plans_folder: null }).eq("id", quoteId);
      await removePlanFolder(admin, target);
      kept.add(quoteId);
    }
    // Adresse localisée dès la création, après la réponse : l'aperçu et la fiche montrent le lieu que verra le client avant l'envoi.
    if (String(input.clientAddress ?? "").trim()) after(() => Promise.all(created.map((c) => resolveQuoteSite(admin, c.quoteId))));
    // Les nouveaux devis : l'étape Devis de Chantiers, l'accueil (« Vos devis ») et la page du chantier lié.
    revalidatePath("/chantiers");
    revalidatePath("/");
    if (projectId) revalidatePath(`/chantiers/${projectId}`);
    return { quoteIds: created.map((c) => c.quoteId) };
  } finally {
    // Devis non lancés : supprimés avec leurs plans, qui ne seront jamais lus. Le dossier déposé n'est gardé que s'il est lu.
    const dropped = created.filter((c) => !kept.has(c.quoteId)).map((c) => c.quoteId);
    if (dropped.length > 0) await supabase.from("quotes").delete().in("id", dropped);
    const live = new Set(created.filter((c) => kept.has(c.quoteId)).map((c) => c.folder));
    for (const f of new Set([folder, ...copies])) {
      if (!live.has(f)) await removePlanFolder(admin, f);
    }
    // Aucun devis gardé : la fiche créée pour eux part aussi (une fiche réutilisée, elle, reste).
    if (ficheCreee && kept.size === 0) await retirerFicheCreee(supabase, ficheCreee);
  }
}

/** Message lisible pour le résultat d'une tâche terminée. */
function describe(type: string, result: Record<string, unknown> | null) {
  if (!result) return undefined;
  if (type === "collect") {
    const summaries = (result.summaries ?? []) as { created: number; status: string; source: string }[];
    const created = summaries.reduce((sum, s) => sum + (s.created ?? 0), 0);
    const failed = summaries.filter((s) => s.status === "error").map((s) => s.source);
    const analyzed = (result.analysis as { analyzed?: number } | null)?.analyzed ?? 0;
    return [
      created > 0 ? `${created} nouveaux projets.` : "Aucun nouveau projet.",
      analyzed > 0 ? `${analyzed} analysés par l'IA.` : "",
      // Une autre collecte de la même source fait le tri (ancien chemin, base sans réservation des avis : uneAutreCollecteTrie,
      // src/jobs/run.ts).
      typeof result.triSaute === "string" ? result.triSaute : "",
      failed.length > 0 ? `Échec : ${failed.join(", ")}.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (type === "daily") {
    // Collecte du matin arrêtée (tâche planifiée seulement : un bouton collecte toujours).
    if (typeof result.skipped === "string") return result.skipped;
    const started = ((result.started ?? []) as string[]).length;
    return `Collecte lancée pour ${started} sources en parallèle : les résultats apparaissent dans quelques minutes.`;
  }
  // Brouillons d'office : plus jamais (une tâche restée en file le dit).
  if (type === "drafts") return typeof result.skipped === "string" ? result.skipped : "Plus de lettres préparées d'office : une lettre se prépare quand on garde un chantier.";
  // Une rédaction sautée (« Refaire » : une autre rédaction en cours pour cette lettre) : sa phrase, jamais « Terminé ».
  if (type === "draft" && typeof result.skipped === "string") return result.skipped;
  if (type === "followups") {
    const { created = 0, createdGranted = 0, remaining = 0, errors = [], skipped } = result as {
      created?: number;
      createdGranted?: number;
      remaining?: number;
      errors?: string[];
      skipped?: string;
    };
    if (skipped) return skipped;
    if (created === 0) return errors.length > 0 ? `Aucune relance préparée : ${errors[0]}` : "Aucune relance à préparer.";
    const s = created > 1 ? "s" : "";
    return [
      `${created} relance${s} préparée${s}${createdGranted > 0 ? ` (dont ${createdGranted} permis délivré${createdGranted > 1 ? "s" : ""})` : ""}.`,
      remaining > 0 ? `${remaining} autres au prochain clic.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (type === "architects" && typeof result.found === "boolean" && result.searched === undefined) {
    // Recherche d'une seule fiche (bouton de la fiche) : l'e-mail et le téléphone qui lui manquaient.
    return phraseRechercheUneFiche(result as Parameters<typeof phraseRechercheUneFiche>[0]);
  }
  if (type === "architects") {
    return phrasePassageArchitectes(result as Parameters<typeof phrasePassageArchitectes>[0]);
  }
  if (type === "digest") {
    const { sent = 0, test, skipped } = result as { sent?: number; test?: boolean; skipped?: string };
    if (skipped === "désactivé") return "Récapitulatif désactivé.";
    if (skipped) return "Rien à signaler : aucun e-mail envoyé.";
    return `Récapitulatif${test ? " de test" : ""} envoyé à ${sent} destinataire${sent > 1 ? "s" : ""}.`;
  }
  if (type === "estimate") {
    const { positions = 0, matched = 0, truncated, failedChunks = 0, skipped, reprisALaMain = 0, aRevoir = 0 } = result as {
      positions?: number;
      matched?: number;
      truncated?: boolean;
      failedChunks?: number;
      skipped?: string;
      reprisALaMain?: number;
      aRevoir?: number;
    };
    if (skipped) return skipped;
    return [
      `Chiffrage prêt : ${matched} position${matched > 1 ? "s" : ""} sur ${positions} retrouvée${matched > 1 ? "s" : ""} dans la bibliothèque${truncated ? " (fichier tronqué)" : ""}.`,
      failedChunks > 0 ? "Une partie des positions n'a pas pu être traitée : relancez plus tard." : "",
      // Les prix saisis à la main avant ce chiffrage (M4).
      reprisALaMain > 0 || aRevoir > 0 ? `${reprisALaMain} prix saisi${reprisALaMain > 1 ? "s" : ""} à la main repris, ${aRevoir} à revoir.` : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (type === "contact") {
    const { skipped } = result as { skipped?: string };
    return skipped ?? "Message commun prêt.";
  }
  if (type === "quote") {
    // Une consigne pour tout le devis : sa proposition se lit par lireLaConsigne (consigne-actions.ts).
    if ((result as { consigne?: unknown }).consigne === true) return "Proposition de l'IA prête : relisez-la avant de l'appliquer.";
    const { positions = 0, missing = 0, skipped } = result as { positions?: number; missing?: number; skipped?: string };
    if (skipped) return skipped;
    return `Devis prêt : ${positions} poste${positions > 1 ? "s" : ""}${missing > 0 ? `, dont ${missing} sans prix` : ""}.`;
  }
  return "Terminé.";
}

export async function getJobStatus(jobId: string): Promise<JobStatus> {
  const { supabase } = await requireUser();
  const { data: job } = await supabase.from("jobs").select("type, status, result, error").eq("id", jobId).maybeSingle();
  if (!job) return { status: "error", error: "Tâche introuvable." };
  if (job.status === "done") {
    revalidatePath("/", "layout");
    const resultat = job.result as Record<string, unknown> | null;
    return { status: "done", message: describe(job.type, resultat), ...(job.type === "draft" && resultat?.skipped ? { sautee: true } : {}) };
  }
  if (job.status === "error") return { status: "error", error: job.error ?? "Échec de la tâche." };
  return { status: job.status as JobStatus["status"] };
}

/**
 * Joindre des plans à un devis existant et lancer leur lecture (troisième vague) : les plans sont d'abord déposés par le
 * navigateur dans planFolder(entreprise du devis, uuid), comme pour un nouveau devis ; les postes déjà là restent, ceux des
 * nouveaux plans s'ajoutent. `confirmeCorrection` : devis déjà chez le client (avertissement rendu avec aConfirmer).
 */
export async function joindreDesPlans(
  quoteId: string,
  input: { version: number; folder: string; description?: string; confirmeCorrection?: boolean },
): Promise<{ error?: string; aConfirmer?: boolean; message?: string }> {
  const { supabase } = await requireUser();
  const admin = createAdminClient();
  const r = await joindrePlans(supabase, admin, String(quoteId), input ?? { version: NaN, folder: "" }, (id) =>
    start("quote", { quoteId: id, ajout: true }),
  );
  if ("error" in r) {
    // Refusé (pas l'avertissement « chez le client », qui reprend le même dossier) : les plans de cet essai ne seront jamais
    // lus, ils sont retirés tout de suite (seulement un dossier de plans valide, dont aucun devis ne se sert).
    const folder = String(input?.folder ?? "");
    if (!r.aConfirmer) await retirerPlansRates(supabase, admin, folder.split("/")[1] ?? "", folder);
    return r;
  }
  revalidatePath(lienDuDevis(String(quoteId)));
  return { message: "Plans joints : leur lecture a commencé. Les nouveaux postes s'ajouteront à ceux du devis." };
}
