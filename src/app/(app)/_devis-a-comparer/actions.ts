"use server";

import { revalidatePath } from "next/cache";
import { addPriceItem } from "@/app/(app)/(plein-ecran)/entreprises/[id]/prix/actions";
import { preparerBrouillon } from "@/devis-recus/brouillon";
import { sansInterne } from "@/devis-recus/comparaison";
import { chargeLue, estRelancable, nomMontre, phraseDuResultat, refusDeLaBase, resultatLu, SEAU_DEVIS_RECUS, type Cible, type ResultatDevisRecu } from "@/devis-recus/depot";
import { prixPosePropose, relireGeste } from "@/devis-recus/gestes";
import { gestePourLaBase, ligneDeLaBase } from "@/devis-recus/de-la-base";
import { libelleDuDevis } from "@/devis-recus/lecture-devis";
import { postesDeLaCible } from "@/devis-recus/postes";
import { poserLeResume, resumeAReposer, resumeDe, resumeLu, verdictEnBref, type VerdictEnBref } from "@/devis-recus/resume";
import { displayHeading } from "@/lib/sentence-case";
import { lieuDeLaFiche } from "@/architects/carnet";
import { searchKey } from "@/architects/normalize";
import { declencherLaTache } from "@/jobs/run";
import { coutAuPireDUneLecture, effacerLesTachesDuDevis } from "@/devis-recus/tache";
import { ADMIN_ONLY, isAdmin, requireUser } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { IA_PAS_BRANCHEE } from "@/lib/ia";
import { supprimerDuStockage } from "@/lib/stockage";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { quoteTotals, SANS_REMISE } from "@/quotes/positions";
import { lireLesNoms, lireUneComparaison, tacheEnCours, type ComparaisonOuverte } from "./lire";
import { nomsRetenus } from "@/devis-recus/entreprises";

// « Devis à comparer » : les actions serveur des écrans (aucun écran encore : le designer les branchera). Toutes réservées
// aux administrateurs (décision du patron du 11.12.2026), vérifiées ici ET par la base (is_admin()). Aucun envoi : préparer
// un devis l'ouvre dans l'éditeur, le patron le relit. Le fichier ne passe jamais par ce serveur : le navigateur l'envoie
// lui-même au seau privé « devis-recus » sous « <md5>.<extension> » (comme les factures, src/achats/fichier-navigateur.ts),
// puis appelle lancerLaLecture. Chaque action est décrite en une ligne dans docs/devis-recus.md (§ 12).

type Erreur = { error: string };
const DEVIS_EFFACE = "Votre devis a été effacé : cette comparaison se lit seulement.";
type Session = Awaited<ReturnType<typeof requireUser>>["supabase"];

async function administrateur(): Promise<{ supabase: Session; userId: string } | Erreur> {
  const { supabase, user } = await requireUser();
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  return { supabase, userId: user.id };
}

const iaBranchee = () => Boolean(process.env.ANTHROPIC_API_KEY);
const uuid = (x: unknown): x is string => typeof x === "string" && UUID_RE.test(x);

function revalider(devisId?: string) {
  // « /a-comparer » : jamais une adresse interne qui commence par « /devis » (le proxy la range dans l'espace du client).
  revalidatePath("/a-comparer");
  if (devisId) revalidatePath(`/a-comparer/${devisId}`);
}

// ---------------------------------------------------------------------------------------------------------------------------
// Le dépôt.

export type Preparation = { etat: "a_envoyer" } | { etat: "deja"; devisId: string } | { etat: "en_lecture" };

/** Avant l'envoi du fichier : déjà déposé (rien n'est envoyé ni payé), en lecture, ou à envoyer ; et le plafond du mois. */
export async function preparerLeDepot(fichier: { md5: string }): Promise<(Preparation & { resteUsd: number | null }) | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!iaBranchee()) return { error: IA_PAS_BRANCHEE };
  const md5 = String(fichier?.md5 ?? "").toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(md5)) return { error: "Fichier illisible." };
  const [deja, taches, budget] = await Promise.all([
    moi.supabase.from("devis_recus").select("id").eq("empreinte_fichier", md5).maybeSingle(),
    moi.supabase.from("jobs").select("id").eq("type", "devis_recu").in("status", ["queued", "running"]).eq("payload->>md5", md5).limit(1),
    moi.supabase.rpc("devis_recus_budget"),
  ]);
  if (deja.error || taches.error) return { error: "La liste des devis n'a pas pu être lue : rien n'est envoyé, réessayez." };
  const resteUsd = budget.data ? Number((budget.data as { reste_usd?: number }).reste_usd ?? NaN) : null;
  // Refusé quand le reste ne couvre pas le pire coût d'une lecture (pas seulement à 0) : sinon le fichier partirait pour rien.
  if (resteUsd !== null && resteUsd < coutAuPireDUneLecture()) return { error: "Le plafond du mois des devis à comparer est atteint : rien n'est lu ni payé. Montez-le dans les Réglages, puis déposez le devis." };
  if (deja.data) return { etat: "deja", devisId: deja.data.id, resteUsd };
  if ((taches.data ?? []).length > 0) return { etat: "en_lecture", resteUsd };
  return { etat: "a_envoyer", resteUsd };
}

/**
 * Après l'envoi : la lecture (tâche « devis_recu »), pour une entreprise et une cible (ses prix posés, ou un de ses devis), et
 * un chantier s'il le relie. Rend la tâche, que l'écran suit par etatDesLectures.
 */
export async function lancerLaLecture(d: { md5: string; ext: string; nom: string; companyId: string; cible: Cible; quoteId?: string | null; projectId?: string | null; architecteId?: string | null }): Promise<{ jobId: string } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!iaBranchee()) return { error: IA_PAS_BRANCHEE };
  const charge = chargeLue({ sorte: "lire", ...d, quoteId: d.quoteId ?? null, projectId: d.projectId ?? null, architecteId: d.architecteId ?? null });
  if (!charge || charge.sorte !== "lire") return { error: "Dépôt illisible : choisissez l'entreprise, et un de ses devis si vous comparez à un devis." };
  const [company, quote, architecte] = await Promise.all([
    moi.supabase.from("companies").select("id").eq("id", charge.companyId).maybeSingle(),
    charge.quoteId ? moi.supabase.from("quotes").select("id, company_id").eq("id", charge.quoteId).maybeSingle() : Promise.resolve({ data: null }),
    charge.architecteId ? moi.supabase.from("architects").select("id").eq("id", charge.architecteId).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!company.data) return { error: "Entreprise introuvable." };
  if (charge.architecteId && !architecte.data) return { error: "Architecte introuvable." };
  if (charge.quoteId && (!quote.data || quote.data.company_id !== charge.companyId)) return { error: "Ce devis n'est pas un devis de cette entreprise." };
  const admin = createAdminClient();
  const { data, error } = await admin.from("jobs").insert({ type: "devis_recu", payload: charge as unknown as NonNullable<Json>, created_by: moi.userId }).select("id").single();
  if (error?.code === "23505") return { error: "Ce devis se lit déjà : attendez la fin de sa lecture." };
  if (error || !data) return { error: "La lecture n'a pas pu être créée : le fichier est déposé, réessayez." };
  await declencherLaTache(data.id, admin).catch((e) => console.error("Devis à comparer : déclenchement impossible", (e as Error).message));
  revalider();
  return { jobId: data.id };
}

export type LectureSuivie = { id: string; etat: "file" | "lit" | "finie" | "echec" | "interrompue"; nom: string | null; resultat: ResultatDevisRecu | null; phrase: { titre: string; detail: string } | null; erreur: string | null };

/** Où en sont ces lectures (une lecture de table légère, que l'écran répète toutes les cinq secondes). */
export async function etatDesLectures(ids: string[]): Promise<LectureSuivie[] | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  const valides = (Array.isArray(ids) ? ids : []).filter(uuid).slice(0, 40);
  if (valides.length === 0) return [];
  const { data, error } = await moi.supabase.from("jobs").select("id, status, created_at, started_at, error, payload, result").eq("type", "devis_recu").in("id", valides);
  if (error) return { error: "Les lectures n'ont pas pu être lues : réessayez." };
  const maintenant = Date.now();
  return (data ?? []).map((t) => {
    const r = resultatLu(t.result);
    const etat =
      t.status === "done" ? "finie" : t.status === "error" ? "echec" : estRelancable(t, maintenant) ? "interrompue" : t.status === "running" ? "lit" : "file";
    const nom = (t.payload as { nom?: unknown } | null)?.nom;
    return { id: t.id, etat, nom: typeof nom === "string" ? nomMontre(nom) : null, resultat: r, phrase: r ? phraseDuResultat(r) : null, erreur: t.status === "error" ? t.error : null };
  });
}

/** Relancer une lecture en échec ou interrompue : les lectures déjà payées, gardées dans la tâche, sont reprises. */
export async function relancerLaLecture(jobId: string): Promise<{ ok: true } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(jobId)) return { error: "Lecture introuvable." };
  const admin = createAdminClient();
  const { data: t } = await admin.from("jobs").select("id, status, started_at, created_at").eq("id", jobId).eq("type", "devis_recu").maybeSingle();
  if (!t) return { error: "Lecture introuvable." };
  // Relançable : en échec (le plafond atteint en est un), coupée en cours de route, ou restée en file (fonction de fond pas
  // déclenchée) depuis plus de LECTURE_BLOQUEE_MS.
  const relancable = estRelancable(t, Date.now());
  if (!relancable) return { error: "Cette lecture est en cours : attendez sa fin." };
  const { data, error } = await admin.from("jobs").update({ status: "queued", error: null, started_at: null, finished_at: null }).eq("id", jobId).eq("status", t.status).select("id");
  if (error?.code === "23505") return { error: "Ce fichier se lit déjà : attendez la fin de sa lecture." };
  if (error || !data?.length) return { error: "La lecture n'a pas pu être relancée : réessayez." };
  await declencherLaTache(jobId, admin).catch(() => undefined);
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------------------
// La liste et la comparaison.

export type DevisDeLaListe = {
  id: string;
  libelle: string;
  totaux: string;
  elements: number;
  monnaie: string;
  totalHt: number | null;
  deposeLe: string;
  /** L'architecte qui a remis ce devis, s'il l'a relié. */
  architecteId: string | null;
  /** Son nom, pour « Remis par … » sur la ligne du devis. */
  architecte: { id: string; nom: string } | null;
  /**
   * `devisEfface` : son devis cible effacé (la comparaison se lit seulement). `resume` : le verdict en bref gardé par la base ;
   * null tant qu'il n'est pas calculé (l'écran le demande alors à verdictsDesComparaisons, qui le pose).
   */
  comparaisons: { id: string; companyId: string; cible: string; quoteId: string | null; devisEfface: boolean; resume: VerdictDeLaListe | null }[];
};
export type GroupeDeLaListe = { chantier: { id: string; titre: string } | null; devis: DevisDeLaListe[] };

/** La liste « Devis à comparer », regroupée par chantier (les devis sans chantier à la fin). Cinq lectures de table simples (devis, comparaisons, chantiers, noms, architectes), aucune lourde. */
export async function listeDesDevis(): Promise<GroupeDeLaListe[] | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  return laListe(moi.supabase, {});
}

/** Les devis à comparer d'un chantier (sa fiche) : la même liste, ce chantier seul. Les mêmes lectures simples. */
export async function devisDuChantier(projectId: string): Promise<DevisDeLaListe[] | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(projectId)) return { error: "Chantier introuvable." };
  const groupes = await laListe(moi.supabase, { projectId });
  return "error" in groupes ? groupes : groupes.flatMap((g) => g.devis);
}

/** Les devis à comparer qu'un architecte a remis (sa fiche) : la même liste, cet architecte seul. Les mêmes lectures simples. */
export async function devisDeLArchitecte(architecteId: string): Promise<DevisDeLaListe[] | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(architecteId)) return { error: "Architecte introuvable." };
  const groupes = await laListe(moi.supabase, { architecteId });
  return "error" in groupes ? groupes : groupes.flatMap((g) => g.devis);
}

/** Le nom d'un chantier, composé comme partout dans l'application (displayHeading), jamais le seul titre. */
const COLONNES_DU_NOM = "id, title, description, nature, commune, project_analyses(summary)";

async function laListe(supabase: Session, filtre: { projectId?: string; architecteId?: string }): Promise<GroupeDeLaListe[] | Erreur> {
  let q = supabase
    .from("devis_recus")
    .select("id, entreprise, date_devis, nature, verdict_totaux, nombre_elements, monnaie, total_ht, depose_le, project_id, architect_id")
    .order("depose_le", { ascending: false })
    .limit(500);
  if (filtre.projectId) q = q.eq("project_id", filtre.projectId);
  if (filtre.architecteId) q = q.eq("architect_id", filtre.architecteId);
  const { data, error } = await q;
  if (error) return { error: "La liste n'a pas pu être lue : réessayez." };
  const ids = (data ?? []).map((d) => d.id);
  const projets = [...new Set((data ?? []).map((d) => d.project_id).filter((x): x is string => Boolean(x)))];
  const architectes = [...new Set((data ?? []).map((d) => d.architect_id).filter((x): x is string => Boolean(x)))];
  const [comps, titres, noms, remisPar] = await Promise.all([
    ids.length ? supabase.from("devis_recus_comparaisons").select("id, devis_id, company_id, cible, quote_id, devis_efface_le, resume").in("devis_id", ids).order("ordre") : Promise.resolve({ data: [] }),
    projets.length ? supabase.from("projects").select(COLONNES_DU_NOM).in("id", projets) : Promise.resolve({ data: [] }),
    // Une seule forme du nom par entreprise : retenue parmi tous les devis reçus, pas seulement ceux de cette liste.
    ids.length ? lireLesNoms(supabase) : Promise.resolve([]),
    architectes.length ? supabase.from("architects").select("id, name").in("id", architectes) : Promise.resolve({ data: [] }),
  ]);
  const nomDeLArchitecte = new Map(((remisPar.data ?? []) as { id: string; name: string }[]).map((a) => [a.id, a.name]));
  const nomDe = nomsRetenus(noms);
  const titreDe = new Map(((titres.data ?? []) as (Parameters<typeof displayHeading>[0] & { id: string })[]).map((p) => [p.id, displayHeading(p, { fallback: "Chantier" })]));
  const groupes = new Map<string, GroupeDeLaListe>();
  for (const d of data ?? []) {
    const cle = d.project_id ?? "";
    if (!groupes.has(cle)) groupes.set(cle, { chantier: d.project_id ? { id: d.project_id, titre: titreDe.get(d.project_id) ?? "Chantier" } : null, devis: [] });
    groupes.get(cle)!.devis.push({
      id: d.id,
      libelle: libelleDuDevis({ entreprise: nomDe.get(d.id) ?? d.entreprise, date: d.date_devis, nature: d.nature as never }),
      totaux: d.verdict_totaux,
      elements: d.nombre_elements,
      monnaie: d.monnaie,
      totalHt: d.total_ht === null ? null : Number(d.total_ht),
      deposeLe: d.depose_le,
      architecteId: d.architect_id,
      architecte: d.architect_id && nomDeLArchitecte.has(d.architect_id) ? { id: d.architect_id, nom: nomDeLArchitecte.get(d.architect_id)! } : null,
      comparaisons: ((comps.data ?? []) as { id: string; devis_id: string; company_id: string; cible: string; quote_id: string | null; devis_efface_le: string | null; resume: unknown }[])
        .filter((c) => c.devis_id === d.id)
        .map((c) => ({ id: c.id, companyId: c.company_id, cible: c.cible, quoteId: c.quote_id, devisEfface: Boolean(c.devis_efface_le), resume: resumeLu(c.id, c.resume) })),
    });
  }
  return [...groupes.values()].sort((a, b) => Number(a.chantier === null) - Number(b.chantier === null));
}

/** Lance le rapprochement d'une comparaison (tâche « devis_recu », sorte « rapprocher » : un appel payant, sur le plafond). */
async function lancerLeRapprochement(userId: string, comparaisonId: string): Promise<string | null> {
  const admin = createAdminClient();
  // Une seule tâche payante à la fois par comparaison : un rapprochement (ou la lecture qui le fera) déjà en file ou en cours
  // est rendu tel quel, rien n'est relancé ni payé deux fois.
  const { data: enCours } = await admin.from("jobs").select("id, payload").eq("type", "devis_recu").in("status", ["queued", "running"]).eq("payload->>comparaisonId", comparaisonId).limit(1);
  if (enCours?.length) return enCours[0].id;
  const { data, error } = await admin.from("jobs").insert({ type: "devis_recu", payload: { sorte: "rapprocher", comparaisonId } as unknown as NonNullable<Json>, created_by: userId }).select("id").single();
  if (error || !data) return null;
  await declencherLaTache(data.id, admin).catch((e) => console.error("Devis à comparer : rapprochement non déclenché", (e as Error).message));
  return data.id;
}

/**
 * Ouvre une comparaison : celle-ci (comparaisonId), ou celle d'un devis reçu pour une entreprise et une cible (créée si elle
 * n'existe pas, et rapprochée en tâche de fond). Rend la comparaison calculée.
 */
export async function ouvrirLaComparaison(d: { comparaisonId?: string; devisId?: string; companyId?: string; cible?: Cible; quoteId?: string | null }): Promise<(ComparaisonOuverte & { rapprochementLance: string | null }) | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  let id = uuid(d.comparaisonId) ? d.comparaisonId : null;
  let rapprochementLance: string | null = null;
  if (!id) {
    if (!uuid(d.devisId) || !uuid(d.companyId)) return { error: "Choisissez le devis reçu et l'entreprise." };
    const cible: Cible = d.cible === "devis" ? "devis" : "prix_poses";
    if (cible === "devis" && !uuid(d.quoteId)) return { error: "Choisissez un de vos devis." };
    const { data, error } = await moi.supabase.rpc("devis_recu_comparaison", { p_devis: d.devisId, p_company: d.companyId, p_cible: cible, p_quote: cible === "devis" ? d.quoteId! : undefined });
    if (error) return { error: refusDeLaBase(error) };
    const r = (data ?? {}) as { id?: string; action?: string };
    if (!r.id) return { error: "La comparaison n'a pas pu être ouverte : réessayez." };
    id = r.id;
    if (r.action === "cree") rapprochementLance = await lancerLeRapprochement(moi.userId, id);
  }
  const lu = await lireUneComparaison(moi.supabase, id!).catch((e) => ({ error: (e as Error).message }));
  if (!lu) return { error: "Comparaison introuvable : rechargez la page." };
  if ("error" in lu) return lu;
  // Le résumé pour la liste : à la création (ou au changement de cible), quand il manque, et quand il n'est plus celui qu'on
  // vient de calculer (un prix posé, son devis cible ou une liste de prix ont changé hors de tout geste). Le rapprochement le reposera.
  if (rapprochementLance || resumeAReposer(lu.resumeGarde, resumeDe(lu.ouverte.comparaison))) await poserLeResume(moi.supabase, id!, lu.ouverte.comparaison);
  return { ...lu.ouverte, rapprochementLance };
}

/** Changer de cible (ses prix posés, ou un de ses devis) : la comparaison de cette cible, ouverte ou créée et rapprochée. */
export async function changerDeCible(d: { devisId: string; companyId: string; cible: Cible; quoteId?: string | null }) {
  return ouvrirLaComparaison({ devisId: d.devisId, companyId: d.companyId, cible: d.cible, quoteId: d.quoteId ?? null });
}

/** Relancer le rapprochement d'une comparaison (après un plafond atteint ou une panne). */
export async function relancerLeRapprochement(comparaisonId: string): Promise<{ jobId: string } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(comparaisonId)) return { error: "Comparaison introuvable." };
  if (!iaBranchee()) return { error: IA_PAS_BRANCHEE };
  const { data } = await moi.supabase.from("devis_recus_comparaisons").select("id, devis_efface_le").eq("id", comparaisonId).maybeSingle();
  if (!data) return { error: "Comparaison introuvable." };
  if (data.devis_efface_le) return { error: DEVIS_EFFACE };
  const jobId = await lancerLeRapprochement(moi.userId, comparaisonId);
  return jobId ? { jobId } : { error: "Le rapprochement n'a pas pu être lancé : réessayez." };
}

/**
 * Un geste sur un élément : prix saisi (avec ses mots, et « aussi dans mes prix posés » coché d'office : l'action d'ajout d'un
 * prix qui existe, avec SA session), poste choisi, composition, aucun, confirmer, défaire (effacer, déconfirmer). Les postes
 * sont relus par le serveur (relireGeste) ; rien de ce qu'envoie l'écran n'est cru. Rend la comparaison recalculée.
 */
export async function faireUnGeste(comparaisonId: string, rang: number, geste: unknown): Promise<(ComparaisonOuverte & { prixPose: string | null }) | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(comparaisonId) || !Number.isInteger(rang) || rang < 0 || rang > 1499) return { error: "Élément introuvable." };
  const lu = await lireUneComparaison(moi.supabase, comparaisonId).catch(() => null);
  if (!lu) return { error: "Comparaison introuvable : rechargez la page." };
  if (lu.ouverte.devisEfface) return { error: DEVIS_EFFACE };
  const { data: ligne } = await moi.supabase.from("devis_recus_lignes").select("*").eq("devis_id", lu.ouverte.devisId).eq("rang", rang).maybeSingle();
  if (!ligne) return { error: "Élément introuvable." };
  const element = ligneDeLaBase(ligne);
  const relu = relireGeste(geste, element, lu.connus);
  if ("refus" in relu) return { error: relu.refus };
  const g = relu.geste;
  // « Aussi dans mes prix posés » : son geste, par l'action d'ajout qui existe (checkPriceItem refait, sa session). Jamais par nous.
  let priceItemId: string | null = null;
  let prixPose: string | null = null;
  if (g.sorte === "prix" && g.prixPoses) {
    const propose = prixPosePropose(g, element);
    if ("refus" in propose) return { error: propose.refus };
    const form = new FormData();
    form.set("cfc", "");
    form.set("designation", propose.prixPose.designation);
    form.set("unit", propose.prixPose.unit);
    form.set("unit_price", String(propose.prixPose.unit_price));
    form.set("notes", "");
    const ajout = await addPriceItem(lu.ouverte.companyId, null, form);
    if (!ajout || ajout.error || !ajout.id) return { error: `Votre prix posé n'a pas pu être ajouté : ${ajout?.error ?? "réessayez"}. Rien n'est enregistré.` };
    priceItemId = ajout.id;
    prixPose = ajout.message ?? "Prix ajouté.";
  }
  const { error } = await moi.supabase.rpc("devis_recu_geste", { p_comparaison: comparaisonId, p_rang: rang, p_geste: gestePourLaBase(g, priceItemId) as unknown as Json });
  if (error) {
    return { error: priceItemId ? `${refusDeLaBase(error)} Votre prix posé a été ajouté à vos prix : retirez-le de la page Prix s'il ne vous sert pas.` : refusDeLaBase(error) };
  }
  const apres = await lireUneComparaison(moi.supabase, comparaisonId).catch(() => null);
  if (!apres) return { error: "Le geste est enregistré, mais la comparaison n'a pas pu être relue : rechargez la page." };
  await poserLeResume(moi.supabase, comparaisonId, apres.ouverte.comparaison);
  revalider(apres.ouverte.devisId);
  return { ...apres.ouverte, prixPose };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Préparer mon devis, effacer, relier.

/**
 * « Préparer mon devis » : un brouillon avec SES postes, SES mots, SES prix et la quantité du devis reçu (preparerBrouillon),
 * écrit comme un devis tapé à la main (prêt, sans client, relié au chantier s'il l'est) ; rien n'est envoyé. Rend l'adresse de
 * l'éditeur et ce qui reste à compléter.
 */
export async function preparerMonDevis(comparaisonId: string, titre?: string): Promise<{ quoteId: string; adresse: string; aCompleter: { rang: number; raison: string }[] } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(comparaisonId)) return { error: "Comparaison introuvable." };
  const lu = await lireUneComparaison(moi.supabase, comparaisonId).catch(() => null);
  if (!lu) return { error: "Comparaison introuvable : rechargez la page." };
  const b = preparerBrouillon(lu.ouverte.comparaison.lignes.map(sansInterne), lu.connus);
  if (b.positions.length === 0) return { error: "Aucune ligne ne peut encore devenir un poste de votre devis : donnez vos prix, ou choisissez vos postes, d'abord." };
  let nomDuChantier: string | null = null;
  if (lu.ouverte.projectId) {
    const projet = (await moi.supabase.from("projects").select(COLONNES_DU_NOM).eq("id", lu.ouverte.projectId).maybeSingle()).data;
    nomDuChantier = projet ? displayHeading(projet, { max: 200 }) || null : null;
  }
  // Le titre : le sien, sinon le chantier, sinon la nature des travaux (des mots de la liste fermée) ; jamais leur texte.
  const nature = lu.ouverte.devis.nature.filter((x) => x !== "autre").join(", ");
  const leTitre = (String(titre ?? "").replace(/\s+/g, " ").trim() || nomDuChantier || (nature ? `Devis ${nature}` : "Devis")).slice(0, 200);
  const { data, error } = await moi.supabase
    .from("quotes")
    .insert({
      company_id: lu.ouverte.companyId,
      title: leTitre,
      description: "",
      files: [],
      positions: b.positions as unknown as NonNullable<Json>,
      total: quoteTotals(b.positions, new Set(), SANS_REMISE).net,
      status: "done",
      project_id: lu.ouverte.projectId,
      created_by: moi.userId,
    })
    .select("id")
    .single();
  if (error || !data) return { error: "Le devis n'a pas pu être créé : réessayez." };
  revalidatePath("/chantiers");
  return { quoteId: data.id, adresse: `/chantiers/devis/${data.id}`, aCompleter: b.aCompleter };
}

/** Effacer un devis reçu : la base (lignes, comparaisons, gestes), puis son fichier ; un fichier resté part au ménage du matin. */
export async function effacerUnDevis(devisId: string): Promise<{ ok: true } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(devisId)) return { error: "Devis introuvable." };
  // Avant : son empreinte et ses comparaisons, pour effacer aussi ses tâches (elles ne doivent rien garder de lui).
  const [d, comps] = await Promise.all([
    moi.supabase.from("devis_recus").select("empreinte_fichier").eq("id", devisId).maybeSingle(),
    moi.supabase.from("devis_recus_comparaisons").select("id").eq("devis_id", devisId),
  ]);
  const { data, error } = await moi.supabase.rpc("devis_recu_retirer", { p_devis: devisId });
  if (error) return { error: refusDeLaBase(error) };
  const admin = createAdminClient();
  if (typeof data === "string" && data) await supprimerDuStockage(admin.storage.from(SEAU_DEVIS_RECUS), [data], "devis à comparer effacé");
  if (d.data) {
    await effacerLesTachesDuDevis(admin, { devisId, md5: d.data.empreinte_fichier, comparaisons: (comps.data ?? []).map((c) => c.id) }).catch((e) =>
      console.error("Devis à comparer : tâches du devis effacé non effacées", (e as Error).message),
    );
  }
  revalider(devisId);
  return { ok: true };
}

/** Retirer une comparaison (ses rapprochements et ses gestes) ; le devis reçu reste. */
export async function retirerUneComparaison(comparaisonId: string): Promise<{ ok: true } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(comparaisonId)) return { error: "Comparaison introuvable." };
  const { error } = await moi.supabase.rpc("devis_recu_comparaison_retirer", { p_comparaison: comparaisonId });
  if (error) return { error: refusDeLaBase(error) };
  revalider();
  return { ok: true };
}

/** Relier un devis reçu à un chantier (ou le délier : null). */
export async function relierAuChantier(devisId: string, projectId: string | null): Promise<{ ok: true } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(devisId) || (projectId !== null && !uuid(projectId))) return { error: "Devis ou chantier introuvable." };
  const { error } = await moi.supabase.rpc("devis_recu_relier", { p_devis: devisId, p_project: projectId as string, p_lien: "chantier" });
  if (error) return { error: refusDeLaBase(error) };
  revalider(devisId);
  if (projectId) revalidatePath(`/chantiers/${projectId}`);
  return { ok: true };
}

export type ArchitecteTrouve = { id: string; nom: string; lieu: string | null };

/**
 * « Relier à un architecte » : les fiches du carnet (bureaux et personnes) dont le nom contient ce qui est tapé, 8 au plus.
 * Une lecture légère de table par recherche, jamais à l'ouverture ; rien sous deux lettres (comme « Son bureau »).
 */
export async function chercherArchitectes(texte: string): Promise<ArchitecteTrouve[] | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  const cle = searchKey(String(texte ?? "").slice(0, 100));
  if (cle.length < 2) return [];
  const { data, error } = await moi.supabase.from("architects").select("id, name, address, canton").ilike("name_key", `%${cle}%`).order("name").limit(8);
  if (error) return { error: "La recherche n'a pas pu se faire : réessayez." };
  return (data ?? []).map((a) => ({ id: a.id, nom: a.name, lieu: lieuDeLaFiche(a) }));
}

/** Relier un devis reçu à l'architecte qui l'a remis (ou le délier : null). Le chantier ne change pas. */
export async function relierAlArchitecte(devisId: string, architecteId: string | null): Promise<{ ok: true } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(devisId) || (architecteId !== null && !uuid(architecteId))) return { error: "Devis ou architecte introuvable." };
  const { error } = await moi.supabase.rpc("devis_recu_relier", { p_devis: devisId, p_architecte: architecteId as string, p_lien: "architecte" });
  if (error) return { error: refusDeLaBase(error) };
  revalider(devisId);
  if (architecteId) revalidatePath(`/architectes/${architecteId}`);
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Ce que les écrans demandent en plus (repris de `_devis-a-comparer-ecrans/appels-en-plus.ts`, 11.12.2026).

export type PosteAChoisir = { id: string; designation: string; unite: string | null; prix: number };

/**
 * Les postes de la cible d'une comparaison (sa bibliothèque, ou les postes d'un de ses devis), pour « Choisir un de mes
 * postes » et « Composer avec mes postes ». Léger : une ligne de la comparaison, puis ses postes (lectures de tables, la
 * bibliothèque par pages de 1000 lignes) ; rien du devis reçu n'est relu. Lu à l'ouverture du panneau seulement.
 */
export async function postesAChoisir(comparaisonId: string): Promise<PosteAChoisir[] | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(comparaisonId)) return { error: "Comparaison introuvable." };
  const { data: comp } = await moi.supabase.from("devis_recus_comparaisons").select("company_id, cible, quote_id, devis_efface_le").eq("id", comparaisonId).maybeSingle();
  if (!comp) return { error: "Comparaison introuvable : rechargez la page." };
  if (comp.devis_efface_le) return { error: DEVIS_EFFACE };
  try {
    return (await postesDeLaCible(moi.supabase, comp)).map((p) => ({ id: p.id, designation: p.designation, unite: p.unite, prix: p.prix }));
  } catch {
    return { error: "Vos postes n'ont pas pu être lus : réessayez." };
  }
}

export type DevisDuPatron = { id: string; titre: string; total: number | null; chantier: boolean };

/** Ses devis pour une entreprise (ceux du chantier d'abord), pour « Comparer à un de mes devis ». Une lecture de table. */
export async function vosDevisPour(companyId: string, projectId: string | null): Promise<DevisDuPatron[] | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(companyId) || (projectId !== null && !uuid(projectId))) return { error: "Entreprise introuvable." };
  const { data, error } = await moi.supabase
    .from("quotes")
    .select("id, title, total, project_id, updated_at")
    .eq("company_id", companyId)
    .order("updated_at", { ascending: false })
    .limit(30);
  if (error) return { error: "Vos devis n'ont pas pu être lus : réessayez." };
  return (data ?? [])
    .map((q) => ({ id: q.id, titre: q.title || "Devis sans titre", total: q.total === null ? null : Number(q.total), chantier: projectId !== null && q.project_id === projectId }))
    .sort((a, b) => Number(b.chantier) - Number(a.chantier));
}

/** Le verdict d'une comparaison, en bref, pour la liste (src/devis-recus/resume.ts). `phrase` seulement s'il vient d'être recalculé. */
export type VerdictDeLaListe = VerdictEnBref;

/** Au plus tant de comparaisons par appel : chacune se recalcule en code (aucune lecture lourde, mais des lectures de tables). */
const VERDICTS_MAX = 20;

/**
 * Rattrapage : le verdict des comparaisons dont le résumé n'est pas encore gardé (`resume` vide dans la liste), demandé APRÈS
 * l'affichage. Chacune est relue et recalculée en code, une à la fois (aucune lecture lourde), puis son résumé est posé : la
 * fois suivante, la liste le lit directement. Une comparaison en cours de rapprochement n'est pas posée (la tâche le fera).
 */
export async function verdictsDesComparaisons(ids: string[]): Promise<VerdictDeLaListe[] | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  const valides = [...new Set((Array.isArray(ids) ? ids : []).filter(uuid))].slice(0, VERDICTS_MAX);
  const postesLus = new Map();
  const out: VerdictDeLaListe[] = [];
  for (const id of valides) {
    const lu = await lireUneComparaison(moi.supabase, id, postesLus).catch(() => null);
    if (!lu) {
      out.push({ comparaisonId: id, verdict: null, partComparee: 0, sansPrix: 0, enAlerte: 0, enRapprochement: false });
      continue;
    }
    if (lu.resumeVide && !lu.ouverte.enRapprochement) await poserLeResume(moi.supabase, id, lu.ouverte.comparaison);
    out.push(verdictEnBref(id, lu.ouverte.comparaison, lu.ouverte.enRapprochement));
  }
  return out;
}

/** Une adresse vit une minute : le temps d'ouvrir le fichier, jamais gardée (ni en base, ni dans la page). */
const ADRESSE_DU_FICHIER_S = 60;

/**
 * Voir le fichier d'origine d'un devis reçu : une adresse signée du seau privé, valable une minute, fabriquée par la session
 * de l'administrateur (les règles du seau, is_admin(), décident ; jamais la clé de service). L'écran l'ouvre aussitôt.
 */
export async function adresseDuFichier(devisId: string): Promise<{ adresse: string } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(devisId)) return { error: "Devis introuvable." };
  const { data: d } = await moi.supabase.from("devis_recus").select("chemin_fichier").eq("id", devisId).maybeSingle();
  if (!d) return { error: "Devis introuvable : rechargez la page." };
  if (!d.chemin_fichier) return { error: "Le fichier d'origine n'est plus gardé." };
  const { data, error } = await moi.supabase.storage.from(SEAU_DEVIS_RECUS).createSignedUrl(d.chemin_fichier, ADRESSE_DU_FICHIER_S);
  if (error || !data?.signedUrl) return { error: "Le fichier n'a pas pu être ouvert : il a peut-être été effacé." };
  return { adresse: data.signedUrl };
}

export type EtatDuRapprochement = {
  /** Une tâche le fait en ce moment (ou la lecture qui le fera). */
  enCours: boolean;
  /** Les lignes rapprochées de ses postes, gardées en base. */
  rapproches: number;
  /** Ce qu'a dit le dernier rapprochement fini (ou la lecture qui l'a fait), s'il y en a un. */
  dernier: { trouves: number; elements: number; peuSurs: number } | { refus: string } | null;
  /** Le dernier a échoué : sa raison. */
  erreur: string | null;
  devisEfface: boolean;
};

/** Où en est le rapprochement d'une comparaison : léger (quatre lectures de tables, aucune lecture lourde), à répéter. */
export async function etatDuRapprochement(comparaisonId: string): Promise<EtatDuRapprochement | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(comparaisonId)) return { error: "Comparaison introuvable." };
  const { data: comp } = await moi.supabase.from("devis_recus_comparaisons").select("id, devis_id, devis_efface_le").eq("id", comparaisonId).maybeSingle();
  if (!comp) return { error: "Comparaison introuvable : rechargez la page." };
  const [d, enFile, compte, fini] = await Promise.all([
    moi.supabase.from("devis_recus").select("empreinte_fichier").eq("id", comp.devis_id).maybeSingle(),
    moi.supabase.from("jobs").select("payload").eq("type", "devis_recu").in("status", ["queued", "running"]).limit(50),
    moi.supabase.from("devis_recus_rapprochements").select("rang", { count: "exact", head: true }).eq("comparaison_id", comparaisonId),
    moi.supabase
      .from("jobs")
      .select("status, error, result")
      .eq("type", "devis_recu")
      .in("status", ["done", "error"])
      .or(`payload->>comparaisonId.eq.${comparaisonId},result->>comparaisonId.eq.${comparaisonId}`)
      .order("created_at", { ascending: false })
      .limit(1),
  ]);
  if (d.error || enFile.error || compte.error || fini.error) return { error: "L'état du rapprochement n'a pas pu être lu : réessayez." };
  const dernier = fini.data?.[0];
  const r = dernier ? resultatLu(dernier.result) : null;
  const rap = r && (r.issue === "lu" || r.issue === "deja" || r.issue === "rapproche") ? r.rapprochement : null;
  return {
    enCours: !comp.devis_efface_le && tacheEnCours((enFile.data ?? []).map((t) => t.payload), comp.id, d.data?.empreinte_fichier ?? ""),
    rapproches: compte.count ?? 0,
    dernier: rap,
    erreur: dernier?.status === "error" ? (dernier.error ?? "Le rapprochement a échoué.") : r?.issue === "plafond" ? r.message : null,
    devisEfface: Boolean(comp.devis_efface_le),
  };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Les prix des autres, le plafond.

export type PrixDesAutres = {
  articleId: string | null; designation: string; unite: string | null; monnaie: string; devis: number; lignes: number;
  prixMin: number; prixMedian: number; prixMax: number; facteurInconnu: number; premierLe: string | null; dernierLe: string | null;
};

/**
 * Les entreprises du patron qui ont au moins une comparaison vivante (« Les prix des autres » ne propose qu'elles, et en
 * choisit une d'office), dans l'ordre où les choisir : celui que rend `devis_recus_entreprises_comparees()` (lecture légère,
 * hors de la file commune, administrateurs seulement). L'écran n'appelle que cette action.
 */
export async function entreprisesAvecComparaison(): Promise<string[] | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  const { data, error } = await moi.supabase.rpc("devis_recus_entreprises_comparees");
  if (error) return { error: "Les entreprises comparées n'ont pas pu être lues : réessayez." };
  return (data ?? []).map((l) => l.company_id);
}

/** « Les prix des autres » pour un travail (une lecture lourde, par la file) : par article de sa bibliothèque, sinon par désignation. */
export async function prixDesAutres(d: { companyId: string; recherche?: string; page?: number }): Promise<{ lignes: PrixDesAutres[]; total: number } | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  if (!uuid(d.companyId)) return { error: "Choisissez l'entreprise." };
  const page = Math.max(0, Math.min(100, Math.floor(Number(d.page ?? 0)) || 0));
  const { data, error } = await moi.supabase.rpc("devis_recus_prix_par_travail", {
    p_company: d.companyId, p_recherche: String(d.recherche ?? "").slice(0, 100) || undefined, p_limite: 50, p_decalage: page * 50,
  });
  if (error) return { error: refusDeLaBase(error) };
  const lignes = (data ?? []) as unknown as Record<string, unknown>[];
  const num = (x: unknown) => Number(x ?? 0);
  return {
    total: lignes.length ? num(lignes[0].total) : 0,
    lignes: lignes.map((l) => ({
      articleId: (l.article_id as string | null) ?? null,
      designation: String(l.designation ?? ""),
      unite: (l.unite as string | null) ?? null,
      monnaie: String(l.monnaie ?? "CHF"),
      devis: num(l.devis),
      lignes: num(l.lignes),
      prixMin: num(l.prix_min),
      prixMedian: num(l.prix_median),
      prixMax: num(l.prix_max),
      facteurInconnu: num(l.facteur_inconnu),
      premierLe: (l.premier_le as string | null) ?? null,
      dernierLe: (l.dernier_le as string | null) ?? null,
    })),
  };
}

export type Plafond = { budgetUsd: number; depenseUsd: number; resteUsd: number; appels: number; enCours: number };

/** Le plafond du mois (léger : une ligne de réglages, les dépenses du mois). */
export async function lireLePlafond(): Promise<Plafond | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  const { data, error } = await moi.supabase.rpc("devis_recus_budget");
  if (error || !data) return { error: "Le plafond n'a pas pu être lu : réessayez." };
  const b = data as Record<string, unknown>;
  return { budgetUsd: Number(b.budget_usd), depenseUsd: Number(b.depense_usd), resteUsd: Number(b.reste_usd), appels: Number(b.appels ?? 0), enCours: Number(b.en_cours ?? 0) };
}

/** Régler le plafond du mois (0 à 10 000 dollars, au centime). */
export async function reglerLePlafond(budgetUsd: number): Promise<Plafond | Erreur> {
  const moi = await administrateur();
  if ("error" in moi) return moi;
  const v = Number(budgetUsd);
  if (!Number.isFinite(v) || v < 0 || v > 10_000 || Math.round(v * 100) !== v * 100) return { error: "Le plafond est un montant en dollars de 0 à 10 000, au centime." };
  const { error } = await moi.supabase.rpc("devis_recus_regler_budget", { p_budget_usd: v });
  if (error) return { error: refusDeLaBase(error) };
  return lireLePlafond();
}
