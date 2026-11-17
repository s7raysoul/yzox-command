import type { SupabaseClient } from "@supabase/supabase-js";
import { PRICE_BUCKET } from "@/estimates/library";
import type { Database } from "@/lib/database.types";
import { estSigne } from "./garde-envoi";
import { QUOTE_STALE_MS } from "./limits";
import { enPreparation } from "./plans-joints";
import { isPlanFolder, removePlanFolder } from "./storage";

type Admin = SupabaseClient<Database>;

// Plans déposés mais jamais lus (envoi interrompu, onglet fermé) : supprimés après ce délai.
const ORPHAN_MS = 2 * 60 * 60_000;

/**
 * Rattrapage quotidien des devis sur plans : une lecture interrompue (tâche de fond arrêtée par l'hébergeur) passe en
 * échec, et les plans restés dans le stockage sont supprimés. L'équipe n'a pas le droit de supprimer elle-même.
 */
/** Le devis existait avant cette lecture (plans joints) : enregistré (version au-delà de 0) ou déjà des postes. */
export function devisDejaLa(q: { version: number; positions: unknown }) {
  return q.version > 0 || (Array.isArray(q.positions) && q.positions.length > 0);
}

/** L'erreur d'un « Partir des plans » arrêté au milieu de sa préparation (lue par la page : « La lecture des plans a échoué : … »). */
export const PREPARATION_INTERROMPUE = "Préparation des plans interrompue avant la lecture (aucun plan n'a été lu)";

/**
 * Un devis né pour réserver un dépôt de plans (« Partir des plans », sur-plans.ts, étape 1) dont la préparation ne s'est
 * jamais terminée (serveur arrêté entre la naissance et la lecture) : prêt, neuf et vide, jamais envoyé, il tient encore son
 * dossier depuis plus que le délai des plans jamais lus. Un devis prêt ne tient un dossier que ces quelques secondes-là.
 */
export function preparationInterrompue(
  q: { status: string; plans_folder: string | null; sent_at: string | null; created_at: string; version: number; positions: unknown },
  maintenant: number,
): boolean {
  return q.status === "done" && q.plans_folder !== null && q.sent_at === null && !devisDejaLa(q) && maintenant - Date.parse(q.created_at) > ORPHAN_MS;
}

export async function cleanupQuotes(admin: Admin) {
  const now = Date.now();
  const limite = new Date(now - QUOTE_STALE_MS).toISOString();
  // Devis par devis : une écriture refusée (un devis signé pendant sa lecture, verrouillé par la base) n'arrête plus le
  // rattrapage des autres ; chaque erreur est lue et journalisée. Les devis signés ne sont pas touchés.
  const { data: candidats, error: lecture } = await admin
    .from("quotes")
    .select("id, company_id, plans_folder, version, positions, accepted_at, signed_on_paper_on, description")
    .eq("status", "processing")
    .lt("updated_at", limite);
  if (lecture) console.error("Rattrapage des devis : lecture des lectures interrompues impossible", lecture.message);
  const stale: { id: string; company_id: string; plans_folder: string | null }[] = [];
  const erreurs: string[] = [];
  for (const q of candidats ?? []) {
    if (estSigne(q)) {
      console.error(`Rattrapage des devis : devis ${q.id} signé pendant une lecture des plans, laissé tel quel`);
      continue;
    }
    // Plans joints à un devis déjà là (version au-delà de 0 : il a été enregistré ; ou des postes déjà là : un devis lu avant
    // ce lot, resté en version 0) : il redevient prêt, avec l'erreur, ses postes intacts ; jamais un devis perdu pour une
    // lecture interrompue. Sinon (devis neuf, rien de lu) : la lecture a échoué.
    const ajout = devisDejaLa(q);
    // Né pour « Partir des plans » et jamais lancé (serveur arrêté pendant la préparation) : la préparation a échoué, aucune
    // lecture n'a eu lieu (la page le dit : « La préparation des plans a été interrompue »). Rien n'est relancé.
    const preparation = !ajout && enPreparation({ status: "processing", description: q.description });
    const { data, error } = await admin
      .from("quotes")
      .update(
        preparation
          ? { status: "error", error: PREPARATION_INTERROMPUE }
          : ajout
            ? { status: "done", error: "Lecture des plans joints interrompue (délai dépassé) : réessayez avec moins de plans." }
            : { status: "error", error: "Lecture interrompue (délai dépassé) : réessayez avec moins de plans." },
      )
      .eq("id", q.id)
      .eq("status", "processing")
      .select("id");
    if (error) {
      console.error(`Rattrapage des devis : devis ${q.id} non rattrapé`, error.code ?? null, error.message);
      erreurs.push(q.id);
      continue;
    }
    if (data?.length) stale.push(q);
  }

  // Préparations interrompues : le devis passe en échec (la page le dit, avec « Joindre les plans à nouveau » et « Taper mes
  // postes ») ; jamais une lecture relancée toute seule. Ses plans partent avec ceux des lectures interrompues, plus bas.
  const { data: nes, error: lectureNes } = await admin
    .from("quotes")
    .select("id, company_id, status, plans_folder, sent_at, created_at, version, positions")
    .eq("status", "done")
    .not("plans_folder", "is", null)
    .is("sent_at", null)
    .lt("created_at", new Date(now - ORPHAN_MS).toISOString());
  if (lectureNes) console.error("Rattrapage des devis : lecture des préparations interrompues impossible", lectureNes.message);
  for (const q of (nes ?? []).filter((x) => preparationInterrompue(x, now))) {
    const { data, error } = await admin
      .from("quotes")
      .update({ status: "error", error: PREPARATION_INTERROMPUE })
      .eq("id", q.id)
      .eq("status", "done")
      .eq("plans_folder", q.plans_folder!)
      .eq("version", q.version)
      .is("sent_at", null)
      .select("id");
    if (error) {
      console.error(`Rattrapage des devis : préparation interrompue du devis ${q.id} non rattrapée`, error.code ?? null, error.message);
      erreurs.push(q.id);
      continue;
    }
    if (data?.length) stale.push(q);
  }

  const { data: active } = await admin.from("quotes").select("plans_folder").eq("status", "processing").not("plans_folder", "is", null);
  const busy = new Set((active ?? []).map((q) => q.plans_folder));
  const storage = admin.storage.from(PRICE_BUCKET);
  let removed = 0;

  const { data: companies } = await storage.list("plans", { limit: 1000 });
  for (const company of (companies ?? []).filter((o) => !o.id)) {
    const { data: folders } = await storage.list(`plans/${company.name}`, { limit: 1000 });
    for (const unique of (folders ?? []).filter((o) => !o.id)) {
      const folder = `plans/${company.name}/${unique.name}`;
      if (busy.has(folder)) continue;
      const { data: files } = await storage.list(folder, { limit: 1000 });
      const newest = Math.max(0, ...(files ?? []).map((f) => Date.parse(f.created_at ?? "") || 0));
      if (now - newest < ORPHAN_MS) continue;
      await removePlanFolder(admin, folder);
      removed++;
    }
  }
  // Les devis passés en échec n'ont plus de plans à lire : leurs plans sont supprimés tout de suite.
  for (const q of stale) {
    if (q.plans_folder && isPlanFolder(q.company_id, q.plans_folder)) await removePlanFolder(admin, q.plans_folder);
  }
  for (const q of stale) {
    const { error } = await admin.from("quotes").update({ plans_folder: null }).eq("id", q.id);
    if (error) console.error(`Rattrapage des devis : dossier des plans du devis ${q.id} non effacé`, error.message);
  }

  return { staleQuotes: stale.length, removedFolders: removed, errors: erreurs.length };
}
