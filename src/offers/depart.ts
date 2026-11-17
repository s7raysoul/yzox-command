import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { formulesAuDepart, regleDeLaLettre, texteSelonLaRegle } from "@/contacts/mise-en-page";
import { avecRepli } from "@/lib/repli";

// Ce qui part reste comme il est parti (relecture finale du lot 4, point 1 ; migration 20261117340000, formes-base.md § 15) :
// la formule d'appel et la formule de politesse telles qu'elles partent sont gardées sur la lettre (offer_drafts.depart_appel,
// depart_politesse), dans la même écriture que le départ (« Oui, postée », l'envoi, « Oui, il est parti ») ; la réimpression,
// l'aperçu et le Word les relisent. Une lettre partie avant ce code n'a rien de gardé : la règle d'avant vaut pour elle.
// La date imprimée sur une lettre partie par la poste : depart_date_lettre (posée par la base), sinon le jour de sent_at.
// Types écrits à la main tant que la migration n'est pas dans la branche.

type Client = SupabaseClient<Database>;

export type ColonnesDepart = {
  depart_appel: string | null;
  depart_politesse: string | null;
  depart_date_lettre: string | null;
  lettre_imprimee_le: string | null;
};

export { colonneAbsente } from "@/lib/repli";

/**
 * Les formules à garder au départ d'une lettre (prise de contact seulement : l'offre et ses questions n'ont pas de civilité),
 * calculées sur le texte qui part (l'e-mail, ou la lettre par la poste) avec la civilité choisie aujourd'hui.
 */
export function departAEcrire(
  d: { kind: string; content: unknown; recipient_name?: string | null; recipient_civilite?: string | null; projects?: { commune?: string | null } | null },
  texteQuiPart: "email" | "lettre",
): { depart_appel?: string; depart_politesse?: string } {
  if (d.kind !== "prise_de_contact") return {};
  const c = (d.content ?? {}) as { email_body?: unknown; cover_letter?: unknown };
  const texte = texteQuiPart === "email" ? c.email_body : c.cover_letter;
  if (typeof texte !== "string" || !texte.trim()) return {};
  const communes = d.projects?.commune?.trim() ? [d.projects.commune.trim()] : [];
  const f = formulesAuDepart(texte, d.recipient_name ?? null, d.recipient_civilite ?? null, communes);
  return { depart_appel: f.appel, depart_politesse: f.politesse };
}

/**
 * Une écriture qui porte les formules du départ ; si la base n'a pas encore les colonnes (rien n'est écrit dans ce cas : la
 * requête est refusée entière), la même écriture sans elles, pour ne jamais empêcher un départ.
 */
export const avecLeDepart = avecRepli;

/** Les colonnes du départ de lettres (une lecture à part, tolérante : base sans la migration, rien de gardé). */
export async function lireDeparts(supabase: Client, ids: readonly string[]): Promise<Map<string, ColonnesDepart>> {
  const lus = new Map<string, ColonnesDepart>();
  if (ids.length === 0) return lus;
  const { data, error } = await (supabase as unknown as { from: (t: string) => { select: (c: string) => { in: (c: string, v: string[]) => PromiseLike<{ data: unknown[] | null; error: { code?: string } | null }> } } })
    .from("offer_drafts")
    .select("id, depart_appel, depart_politesse, depart_date_lettre, lettre_imprimee_le")
    .in("id", [...ids]);
  if (error) return lus;
  for (const l of (data ?? []) as (ColonnesDepart & { id: string })[]) lus.set(l.id, l);
  return lus;
}

/** La date imprimée sur une lettre partie par la poste : celle gardée au départ, sinon le jour de son départ (avant ce code). */
export function dateDeDepart(d: { depart_date_lettre?: string | null; sent_at?: string | null }): string | null {
  return d.depart_date_lettre ?? d.sent_at ?? null;
}

/**
 * Le texte d'une lettre mis en page selon sa civilité, avec la même règle que le PDF (le Word : relecture finale, point 8) :
 * pas encore partie, la civilité choisie aujourd'hui ; partie depuis ce code, la formule gardée à son départ ; partie avant
 * ce code, la règle d'avant.
 */
export async function lettreSelonLeDepart(
  supabase: Client,
  draftId: string,
  d: { status: string; sent_at: string | null; recipient_name: string | null; recipient_civilite: string | null; projects: { commune: string | null } | null },
  texte: string,
): Promise<string> {
  if (typeof texte !== "string" || !texte.trim()) return texte;
  const partie = d.status === "envoye" || Boolean(d.sent_at);
  const departAppel = partie ? ((await lireDeparts(supabase, [draftId])).get(draftId)?.depart_appel ?? null) : null;
  const communes = d.projects?.commune?.trim() ? [d.projects.commune.trim()] : [];
  return texteSelonLaRegle(texte, d.recipient_name, d.recipient_civilite, communes, regleDeLaLettre({ partie, departAppel }));
}
