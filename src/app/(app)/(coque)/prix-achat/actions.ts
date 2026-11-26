"use server";

import { revalidatePath } from "next/cache";
import { SEAU_ACHATS, DEPOT_MAX_FICHIERS, LECTURE_BLOQUEE_MS, LECTURE_EN_ATTENTE_MS, LECTURES_PAR_JOUR, PLAFOND_DU_JOUR, chargeLue, cheminDuFichier, debutDuJourAZurich, type ChargeAchat, type TacheLue } from "@/achats/depot";
import { doublureAchatsDemandee } from "@/achats/doublure";
import { COLONNES_TACHE, tacheDe } from "@/achats/lecture";
import { verifierLigne, type LigneImprimee } from "@/achats/lecture-facture";
import { placesLibres } from "@/achats/tache";
import { requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { supprimerDuStockage } from "@/lib/stockage";
import { IA_PAS_BRANCHEE } from "@/lib/ia";
import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import { declencherLaTache } from "@/jobs/run";

// Déposer des factures (lot « prix-achat ») : les gestes de l'écran. Le fichier ne passe jamais par le serveur : le navigateur
// l'envoie lui-même dans le seau privé « achats », sous « <md5>.<extension> » (règles du seau) ; ici, on dit d'abord ce qui
// est déjà connu (rien n'est envoyé pour ce fichier), puis on crée une lecture par fichier (tâche « achats ») et on en
// déclenche quatre au plus (les autres attendent leur tour dans la file : src/jobs/run.ts). Les gestes sur un document
// (garder quand même, une ligne mise de côté, retirer) passent par les fonctions de la base, la seule porte d'écriture.
// Aucun prix d'achat n'atteint la bibliothèque de prix (price_items) ni ce que voit un client.

type Erreur = { error: string };
async function equipe(): Promise<{ supabase: Awaited<ReturnType<typeof requireUser>>["supabase"]; userId: string } | Erreur> {
  const { supabase, user } = await requireUser();
  const refus = await refusHorsEquipe(supabase, user.id);
  return refus ? { error: refus } : { supabase, userId: user.id };
}

/** L'IA est-elle branchée (sa clé, ou la doublure en développement) ? */
function iaBranchee() {
  const d = doublureAchatsDemandee();
  return Boolean(process.env.ANTHROPIC_API_KEY) || Boolean(d && "fichier" in d);
}

function chargesLues(fichiers: unknown): ChargeAchat[] | null {
  if (!Array.isArray(fichiers) || fichiers.length === 0 || fichiers.length > DEPOT_MAX_FICHIERS) return null;
  const charges = fichiers.map(chargeLue);
  return charges.every((c): c is ChargeAchat => c !== null) ? charges : null;
}

export type Preparation = { md5: string; etat: "a_envoyer" | "deja" | "en_lecture"; deposeLe?: string };

/**
 * Avant tout envoi : ce qui est déjà connu (un document a cette empreinte : rien n'est envoyé, la lecture dira « Déjà
 * connue » sans rien lire), ce qui se lit déjà (une lecture en file ou en cours pour ce fichier : rien de plus), le reste à
 * envoyer. Deux lectures de table légères.
 */
export async function preparerLeDepot(fichiers: { md5: string; ext: string; nom: string }[]): Promise<{ fichiers: Preparation[] } | Erreur> {
  const moi = await equipe();
  if ("error" in moi) return moi;
  if (!iaBranchee()) return { error: IA_PAS_BRANCHEE };
  const charges = chargesLues(fichiers);
  if (!charges) return { error: `Fichiers illisibles : ${DEPOT_MAX_FICHIERS} au plus par dépôt, en PDF ou en photo.` };
  const md5s = [...new Set(charges.map((c) => c.md5))];
  const [docs, taches] = await Promise.all([
    moi.supabase.from("prix_achat_documents").select("empreinte_fichier, depose_le").in("empreinte_fichier", md5s),
    moi.supabase.from("jobs").select("payload->>md5, status").eq("type", "achats").in("status", ["queued", "running"]).in("payload->>md5", md5s),
  ]);
  if (docs.error || taches.error) return { error: "La liste des factures n'a pas pu être lue : rien n'est envoyé, réessayez." };
  const connus = new Map((docs.data ?? []).map((d) => [d.empreinte_fichier, d.depose_le]));
  const enLecture = new Set((taches.data as unknown as { md5: string }[]).map((t) => t.md5));
  return {
    fichiers: md5s.map((md5) =>
      connus.has(md5) ? { md5, etat: "deja", deposeLe: connus.get(md5) } : enLecture.has(md5) ? { md5, etat: "en_lecture" } : { md5, etat: "a_envoyer" },
    ),
  };
}

/**
 * Après l'envoi : une lecture par fichier (tâche « achats »), toutes en file ; quatre au plus partent tout de suite (moins si
 * d'autres lisent déjà), les autres sont prises une à une par les lectures qui finissent. Rend les lectures créées.
 */
export async function lancerLesLectures(fichiers: { md5: string; ext: string; nom: string }[]): Promise<{ taches: TacheLue[]; plafond?: string } | Erreur> {
  const moi = await equipe();
  if ("error" in moi) return moi;
  if (!iaBranchee()) return { error: IA_PAS_BRANCHEE };
  const charges = chargesLues(fichiers);
  if (!charges) return { error: `Fichiers illisibles : ${DEPOT_MAX_FICHIERS} au plus par dépôt, en PDF ou en photo.` };
  const admin = createAdminClient();
  // Un fichier qui se lit déjà n'a pas de seconde lecture (deux appuis, deux onglets).
  const { data: enCours } = await admin.from("jobs").select("payload->>md5").eq("type", "achats").in("status", ["queued", "running"]).in("payload->>md5", charges.map((c) => c.md5));
  const dejaEnLecture = new Set(((enCours ?? []) as unknown as { md5: string }[]).map((t) => t.md5));
  const aLire = charges.filter((c, i) => !dejaEnLecture.has(c.md5) && charges.findIndex((x) => x.md5 === c.md5) === i);
  if (aLire.length === 0) return { taches: [] };
  // Le plafond du jour (LECTURES_PAR_JOUR fichiers pour toute l'équipe, depuis minuit à Zurich) : au-delà, rien n'est créé ni payé.
  const { count: duJour, error: e } = await admin.from("jobs").select("id", { count: "exact", head: true }).eq("type", "achats").gte("created_at", debutDuJourAZurich());
  if (e || duJour === null) return { error: "Le nombre de lectures du jour n'a pas pu être lu : rien n'est lancé, réessayez." };
  const reste = Math.max(0, LECTURES_PAR_JOUR - duJour);
  if (reste === 0) return { error: PLAFOND_DU_JOUR };
  // Une à une : un fichier déjà en lecture (index unique de la base, 23505, deux onglets à la fois) n'empêche pas les autres.
  const creees: TacheLue[] = [];
  for (const c of aLire.slice(0, reste)) {
    const { data, error } = await admin
      .from("jobs")
      .insert({ type: "achats", payload: { md5: c.md5, ext: c.ext, nom: c.nom } as unknown as NonNullable<Json>, created_by: moi.userId })
      .select("id, status, created_at, started_at, error")
      .single();
    if (error?.code === "23505") continue;
    if (error || !data) return { error: "Les lectures n'ont pas pu être créées : les fichiers sont déposés, réessayez." };
    creees.push(tacheDe({ ...data, nom: c.nom } as unknown as Record<string, string | null>));
  }
  const places = await placesLibres(admin);
  for (const t of creees.slice(0, places)) {
    await declencherLaTache(t.id, admin).catch((err) => console.error("Dépôt des factures : déclenchement impossible", (err as Error).message));
  }
  revalidatePath("/prix-achat");
  return { taches: creees, ...(aLire.length > reste ? { plafond: PLAFOND_DU_JOUR } : {}) };
}

/** Où en sont ces lectures : une lecture de table légère (le suivi de l'écran, une question toutes les cinq secondes). */
export async function etatDesLectures(ids: string[]): Promise<TacheLue[] | null> {
  const { supabase } = await requireUser();
  const valides = (Array.isArray(ids) ? ids : []).filter((id) => UUID_RE.test(String(id))).slice(0, 60);
  if (valides.length === 0) return [];
  const { data, error } = await supabase
    .from("jobs")
    .select(COLONNES_TACHE)
    .eq("type", "achats")
    .in("id", valides);
  if (error) return null;
  return (data as unknown as Record<string, string | null>[]).map(tacheDe);
}

/**
 * Relancer une lecture en échec, interrompue, ou restée en file sans partir : elle repart de la file (sa lecture déjà payée,
 * gardée dans son résultat, est reprise : l'IA n'est pas payée deux fois).
 */
export async function relancerLaLecture(jobId: string): Promise<{ ok: true } | Erreur> {
  const moi = await equipe();
  if ("error" in moi) return moi;
  if (!UUID_RE.test(String(jobId))) return { error: "Lecture introuvable." };
  const admin = createAdminClient();
  const { data: t } = await admin.from("jobs").select("id, status, created_at, started_at, payload").eq("id", jobId).eq("type", "achats").maybeSingle();
  if (!t || !chargeLue(t.payload)) return { error: "Lecture introuvable." };
  const maintenant = Date.now();
  const relancable =
    t.status === "error" ||
    (t.status === "running" && maintenant - Date.parse(t.started_at ?? t.created_at) > LECTURE_BLOQUEE_MS) ||
    (t.status === "queued" && maintenant - Date.parse(t.created_at) > LECTURE_EN_ATTENTE_MS);
  if (!relancable) return { error: "Cette lecture est en cours : attendez sa fin." };
  // Une écriture conditionnelle (le même état qu'à la lecture) : deux appuis ne la relancent qu'une fois.
  const { data, error } = await admin
    .from("jobs")
    .update({ status: "queued", error: null, started_at: null, finished_at: null })
    .eq("id", jobId)
    .eq("status", t.status)
    .select("id");
  // Une autre lecture du même fichier est déjà en file ou en cours (index unique de la base) : rien de plus.
  if (error?.code === "23505") return { error: "Ce fichier se lit déjà : attendez la fin de sa lecture." };
  if (error || !data?.length) return { error: "La lecture n'a pas pu être relancée : réessayez." };
  if ((await placesLibres(admin)) > 0) await declencherLaTache(jobId, admin).catch(() => undefined);
  revalidatePath("/prix-achat");
  revalidatePath("/prix-achat/factures");
  return { ok: true };
}

/**
 * « Laisser tomber ce fichier » : une lecture en échec (ou interrompue, ou restée en file) part de l'écran, et son fichier
 * quitte le seau, sauf si un document s'en sert. Rien n'est lu ni payé.
 */
export async function laisserTomberLaLecture(jobId: string): Promise<{ ok: true } | Erreur> {
  const moi = await equipe();
  if ("error" in moi) return moi;
  if (!UUID_RE.test(String(jobId))) return { error: "Lecture introuvable." };
  const admin = createAdminClient();
  const { data: t } = await admin.from("jobs").select("id, status, created_at, started_at, payload").eq("id", jobId).eq("type", "achats").maybeSingle();
  const c = t ? chargeLue(t.payload) : null;
  if (!t || !c) return { error: "Lecture introuvable." };
  const maintenant = Date.now();
  const enCours =
    (t.status === "running" && maintenant - Date.parse(t.started_at ?? t.created_at) <= LECTURE_BLOQUEE_MS) ||
    (t.status === "queued" && maintenant - Date.parse(t.created_at) <= LECTURE_EN_ATTENTE_MS) ||
    t.status === "done";
  if (enCours) return { error: "Cette lecture n'est pas en échec : rien à laisser tomber." };
  const { data, error } = await admin.from("jobs").delete().eq("id", jobId).eq("status", t.status).select("id");
  if (error || !data?.length) return { error: "La lecture n'a pas pu être retirée : réessayez." };
  const chemin = cheminDuFichier(c);
  const { data: doc } = await admin.from("prix_achat_documents").select("id").eq("chemin_fichier", chemin).maybeSingle();
  if (!doc) await supprimerDuStockage(admin.storage.from(SEAU_ACHATS), [chemin], "lecture laissée tomber");
  revalidatePath("/prix-achat");
  revalidatePath("/prix-achat/factures");
  return { ok: true };
}

const MOTS_DES_GESTES: Record<string, string> = {
  absent: "Ce document n'existe plus : il a peut-être été retiré.",
};

function phraseDuRefus(e: { code?: string; message: string }): string {
  if (e.code === "42501") return "Réservé à l'équipe.";
  if (e.code === "PGRST202" || e.code === "42883") return "La base n'a pas encore ce geste : il arrive avec la prochaine mise à jour.";
  return `La base a refusé : ${e.message.slice(0, 200)}`;
}

function revaliderDocument(id: string) {
  revalidatePath("/prix-achat");
  revalidatePath("/prix-achat/factures");
  revalidatePath(`/prix-achat/document`);
  void id;
}

/** « Garder quand même » un total différent : ses prix comptent désormais. */
export async function garderLeDocument(id: string): Promise<{ ok: true; deja: boolean } | Erreur> {
  const moi = await equipe();
  if ("error" in moi) return moi;
  if (!UUID_RE.test(String(id))) return { error: MOTS_DES_GESTES.absent };
  const { data, error } = await moi.supabase.rpc("prix_achat_garder", { p_document: id });
  if (error) return { error: phraseDuRefus(error) };
  const action = (data as { action?: string } | null)?.action;
  if (action === "absent") return { error: MOTS_DES_GESTES.absent };
  revaliderDocument(id);
  return { ok: true, deja: action === "deja" };
}

/** Ce que le patron tape pour une ligne mise de côté : des textes, contrôlés comme une ligne lue (lecture-facture.ts). */
export type LigneTapee = { designation: string; article?: string; quantite: string; unite?: string; prix: string; prixPour?: string; montant: string };

/**
 * Une ligne mise de côté : « Laisser de côté », ou « Taper le prix » (la ligne tapée est contrôlée par le même code que les
 * lignes lues : quantité × prix = montant, sinon refusée avec la raison ; rien n'est deviné ni complété).
 */
export async function ligneDeCote(id: string, rang: number, action: "laisser" | "saisir", tapee?: LigneTapee): Promise<{ ok: true; verdict?: string } | Erreur> {
  const moi = await equipe();
  if ("error" in moi) return moi;
  if (!UUID_RE.test(String(id)) || !Number.isInteger(rang) || rang < 1) return { error: MOTS_DES_GESTES.absent };
  let ligne: unknown = undefined;
  if (action === "saisir") {
    if (!tapee) return { error: "Tapez la quantité, le prix et le montant." };
    const imprimee: LigneImprimee = {
      rubrique: "",
      commande: "",
      position: "",
      article: String(tapee.article ?? ""),
      designation: String(tapee.designation ?? ""),
      complement: "",
      quantite: String(tapee.quantite ?? ""),
      unite: String(tapee.unite ?? ""),
      prix_brut: "",
      rabais: "",
      majoration: "",
      prix_net: String(tapee.prix ?? ""),
      prix_pour: String(tapee.prixPour ?? ""),
      montant: String(tapee.montant ?? ""),
      nature: "article",
      hors_total: false,
    };
    if (!imprimee.quantite.trim() || !imprimee.prix_net.trim() || !imprimee.montant.trim()) return { error: "Tapez la quantité, le prix et le montant, tels qu'imprimés." };
    const issue = verifierLigne(imprimee);
    if (issue.sorte !== "lue") return { error: issue.sorte === "de côté" ? `Cette ligne ne tombe pas juste : ${issue.miseDeCote.raison}.` : "Tapez le prix et le montant." };
    ligne = issue.ligne;
  } else if (action !== "laisser") return { error: "Geste inconnu." };
  const { data, error } = await moi.supabase.rpc("prix_achat_ligne_de_cote", { p_document: id, p_rang: rang, p_action: action, ...(ligne ? { p_ligne: ligne as Json } : {}) });
  if (error) return { error: phraseDuRefus(error) };
  revaliderDocument(id);
  return { ok: true, verdict: (data as { verdict?: string } | null)?.verdict };
}

/** Retirer un document déposé par erreur, et son fichier du seau (pas de fichier orphelin). */
export async function retirerLeDocument(id: string): Promise<{ ok: true } | Erreur> {
  const moi = await equipe();
  if ("error" in moi) return moi;
  if (!UUID_RE.test(String(id))) return { error: MOTS_DES_GESTES.absent };
  const { data, error } = await moi.supabase.rpc("prix_achat_retirer", { p_document: id });
  if (error) return { error: phraseDuRefus(error) };
  if (data === null) return { error: MOTS_DES_GESTES.absent };
  if (typeof data === "string" && data) {
    // Un chemin du seau, rien d'autre (« <empreinte>.<extension> ») : le fichier du document retiré.
    if (/^([0-9a-f]{32}|[0-9a-f]{64})\.(pdf|jpg|jpeg|png|webp|heic)$/.test(data)) {
      // Resté (une panne) : noté au journal ; le ménage du matin retire tout fichier sans document.
      await supprimerDuStockage(createAdminClient().storage.from(SEAU_ACHATS), [data], "retrait d'un document d'achat");
    }
  }
  revaliderDocument(id);
  return { ok: true };
}

