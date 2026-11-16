import type { SupabaseClient } from "@supabase/supabase-js";
import { sleep } from "@/collectors/http";
import type { Database } from "@/lib/database.types";
import { RECHECK_DAYS, RETRY_FAILED_DAYS, SearchUnavailableError, findArchitectEmail } from "./find-email";
import { linkProjectArchitects } from "./link";
import { fillDraftRecipients } from "./recipients";

type Admin = SupabaseClient<Database>;

const MAX_PER_RUN = 30;
const CONCURRENCY = 3;
const CHUNK = 200;

/**
 * Architectes à rechercher : ceux des projets dont une prise de contact à valider n'a pas de destinataire,
 * sans e-mail, pas vérifiés depuis 90 jours ni en échec depuis 7 jours. Les bureaux qui ont le plus de brouillons en attente d'abord.
 */
/**
 * Les bureaux des projets dont une prise de contact à valider n'a pas de destinataire : ceux à rechercher (sans e-mail, pas
 * vérifiés depuis 90 jours ni en échec depuis 7 jours, les plus attendus d'abord), et ceux dont l'e-mail est déjà connu (le
 * report dans les lettres a échoué, ou une lettre attendait sa réécriture au « Garder ») : le matin reporte leur e-mail.
 */
async function architectesEnAttente(admin: Admin) {
  const draftsByProject = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("offer_drafts")
      .select("project_id")
      .eq("kind", "prise_de_contact")
      .in("status", ["brouillon", "pret"])
      .is("recipient_email", null)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const d of data ?? []) draftsByProject.set(d.project_id, (draftsByProject.get(d.project_id) ?? 0) + 1);
    if (!data || data.length < 1000) break;
  }

  const draftsByArchitect = new Map<string, number>();
  const projectIds = [...draftsByProject.keys()];
  for (let i = 0; i < projectIds.length; i += CHUNK) {
    const { data, error } = await admin
      .from("projects")
      .select("id, architect_id")
      .in("id", projectIds.slice(i, i + CHUNK))
      .not("architect_id", "is", null);
    if (error) throw new Error(error.message);
    for (const p of data ?? []) {
      draftsByArchitect.set(p.architect_id!, (draftsByArchitect.get(p.architect_id!) ?? 0) + (draftsByProject.get(p.id) ?? 0));
    }
  }

  const since = new Date(Date.now() - RECHECK_DAYS * 86_400_000).toISOString();
  const failedSince = new Date(Date.now() - RETRY_FAILED_DAYS * 86_400_000).toISOString();
  const architectIds = [...draftsByArchitect.keys()];
  const todo: string[] = [];
  for (let i = 0; i < architectIds.length; i += CHUNK) {
    const { data, error } = await admin
      .from("architects")
      .select("id")
      .in("id", architectIds.slice(i, i + CHUNK))
      .is("email", null)
      .or(`email_checked_at.is.null,email_checked_at.lt.${since}`)
      .or(`email_search_failed_at.is.null,email_search_failed_at.lt.${failedSince}`);
    if (error) throw new Error(error.message);
    todo.push(...(data ?? []).map((a) => a.id));
  }
  const avecEmail: string[] = [];
  for (let i = 0; i < architectIds.length; i += CHUNK) {
    const { data, error } = await admin.from("architects").select("id").in("id", architectIds.slice(i, i + CHUNK)).not("email", "is", null);
    if (error) throw new Error(error.message);
    avecEmail.push(...(data ?? []).map((a) => a.id));
  }
  const parAttente = (a: string, b: string) => (draftsByArchitect.get(b) ?? 0) - (draftsByArchitect.get(a) ?? 0);
  return { sansEmail: todo.sort(parAttente), avecEmail: avecEmail.sort(parAttente) };
}

/** Au plus, par matin : les bureaux à l'e-mail connu, et les lettres où leur e-mail est reporté. */
const MAX_REPORTS_PAR_MATIN = 200;
export const MAX_LETTRES_PAR_MATIN = 300;

/**
 * Tâche « architects ».
 * - Avec `architectId` (bouton « Chercher l'e-mail ») : nouvelle recherche pour ce bureau seulement.
 * - Sinon (chaque matin) : relie les projets à leurs architectes, puis cherche les e-mails qui manquent aux
 *   prises de contact à valider (30 bureaux par passage, budget de 11 minutes) et complète les destinataires.
 */
export async function runArchitectsJob(admin: Admin, { architectId }: { architectId?: string }) {
  if (architectId) return findArchitectEmail(admin, architectId, { force: true });

  const deadline = Date.now() + 11 * 60_000;
  const { linked, created } = await linkProjectArchitects(admin);
  // D'abord, sans l'IA : l'e-mail déjà connu, reporté dans les lettres encore sans destinataire et jamais écrites depuis leur
  // rédaction (une lettre qui attendait sa réécriture au « Garder », une lettre créée avant que l'e-mail soit trouvé).
  const enAttente = await architectesEnAttente(admin);
  let reportes = 0;
  const reportsRates: string[] = [];
  for (const id of enAttente.avecEmail.slice(0, MAX_REPORTS_PAR_MATIN)) {
    if (Date.now() >= deadline || reportes >= MAX_LETTRES_PAR_MATIN) break;
    try {
      // Seulement les lettres jamais écrites depuis leur rédaction (une adresse effacée à la main ne revient pas), au plus
      // MAX_LETTRES_PAR_MATIN par passage.
      reportes += await fillDraftRecipients(admin, id, { matin: true, max: MAX_LETTRES_PAR_MATIN - reportes });
    } catch (e) {
      reportsRates.push((e as Error).message);
    }
  }
  if (!process.env.ANTHROPIC_API_KEY) return { skipped: "Clé API Anthropic manquante.", linked, created, reportes };

  const todo = enAttente.sansEmail;
  const queue = todo.slice(0, MAX_PER_RUN);
  let attempted = 0;
  let searched = 0;
  let found = 0;
  let filled = 0;
  let searches = 0;
  const errors: string[] = [];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (queue.length > 0 && Date.now() < deadline) {
        const id = queue.shift()!;
        attempted++;
        try {
          const result = await findArchitectEmail(admin, id);
          if (!result.skipped) searched++;
          if (result.found) found++;
          filled += result.filled;
          searches += result.searches;
        } catch (e) {
          errors.push((e as Error).message);
          // Recherche web non activée : les bureaux suivants échoueraient de la même façon.
          if (e instanceof SearchUnavailableError) queue.length = 0;
        }
        await sleep(500);
      }
    }),
  );

  return { linked, created, reportes, searched, found, filled, searches, remaining: todo.length - attempted, errors: [...reportsRates, ...errors].slice(0, 5) };
}
