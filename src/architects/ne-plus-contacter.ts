import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// « Ne plus contacter », côté application (20261207100000). La base refuse seulement de POSER comme destinataire l'adresse
// d'une fiche marquée (code YZ020) ; une lettre adressée avant la marque garde son adresse. L'application arrête donc aussi
// les envois (e-mail, messagerie, courrier, téléphone, relances), la rédaction des relances et la recherche des coordonnées.

type Client = SupabaseClient<Database>;

/** Le message de la base pour YZ020 (public.garde_ne_plus_contacter), repris tel quel quand l'erreur n'en porte pas. */
export const NE_PLUS_CONTACTER_BASE =
  "Ce destinataire a demandé à ne plus être contacté (fiche d'architecte marquée « ne plus contacter »).";

/** Un envoi arrêté par l'application : la lettre (ou la relance) vise une fiche marquée. */
export const ENVOI_NE_PLUS_CONTACTER =
  "Cet architecte a demandé à ne plus être contacté : rien n'est parti. Retirez la marque sur sa fiche si c'est une erreur.";

/** Une recherche des coordonnées refusée pour une fiche marquée. */
export const RECHERCHE_NE_PLUS_CONTACTER = "Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées.";

/** Le refus YZ020 de la base, avec son message tel quel ; null pour toute autre erreur. */
export function refusNePlusContacter(error: { code?: string | null; message?: string | null } | null | undefined): string | null {
  if (error?.code !== "YZ020") return null;
  return error.message?.trim() || NE_PLUS_CONTACTER_BASE;
}

/**
 * L'adresse e-mail est-elle celle d'une fiche marquée ? La même comparaison que la base (garde_ne_plus_contacter :
 * lower(btrim(…)) des deux côtés) : les adresses des fiches marquées (peu nombreuses) sont lues et ramenées à cette forme.
 * Une lecture impossible compte comme marquée : dans le doute, rien ne part.
 */
export async function adresseMarquee(client: Client, email: string | null | undefined): Promise<boolean> {
  const e = email?.trim().toLowerCase();
  if (!e) return false;
  const { data, error } = await client.from("architects").select("email").eq("ne_plus_contacter", true);
  if (error) return true;
  return (data ?? []).some((a) => (a.email as string | null)?.trim().toLowerCase() === e);
}

/** L'architecte relié au chantier est-il marqué ? Une lecture impossible compte comme marquée. */
export async function architecteDuChantierMarque(client: Client, projectId: string | null | undefined): Promise<boolean> {
  if (!projectId) return false;
  const { data, error } = await client.from("projects").select("architects(ne_plus_contacter)").eq("id", projectId).maybeSingle();
  if (error) return true;
  const a = (data as { architects?: { ne_plus_contacter?: boolean } | null } | null)?.architects;
  return a?.ne_plus_contacter === true;
}

/**
 * Le refus d'un envoi (ou d'une relance) qui viserait une fiche marquée ; null : rien ne s'y oppose.
 *   - l'adresse du destinataire est celle d'une fiche marquée (quel que soit le chantier) ;
 *   - ou la lettre s'adresse à l'architecte du chantier (destinataire « architecte », ou sans sorte connue : une lettre
 *     d'avant la v4.0) et cet architecte est marqué. Une lettre au requérant ou au propriétaire, elle, peut partir.
 * Une offre (appel d'offres) va à l'adjudicateur : seule son adresse compte.
 */
export async function refusEnvoiNePlusContacter(
  client: Client,
  l: { projectId?: string | null; kind?: string | null; recipientKind?: string | null; email?: string | null },
): Promise<string | null> {
  if (await adresseMarquee(client, l.email)) return ENVOI_NE_PLUS_CONTACTER;
  const versLArchitecte = l.kind !== "offre" && (l.recipientKind === "architecte" || !l.recipientKind);
  if (versLArchitecte && (await architecteDuChantierMarque(client, l.projectId))) return ENVOI_NE_PLUS_CONTACTER;
  return null;
}

/** Les adresses des fiches marquées, à plat (sans majuscules, sans espaces autour) ; une lecture impossible : null. */
export async function adressesMarquees(client: Client): Promise<Set<string> | null> {
  const { data, error } = await client.from("architects").select("email").eq("ne_plus_contacter", true);
  if (error) return null;
  return new Set((data ?? []).flatMap((a) => (a.email ? [String(a.email).trim().toLowerCase()] : [])));
}

/** Ce qui remplace, dans une ligne lue (la recherche générale), l'adresse d'une fiche marquée. */
export const ADRESSE_MASQUEE = "ne plus contacter";

/** Le texte, sans les adresses des fiches marquées (remplacées par « ne plus contacter »). */
export function masquerLesAdresses(texte: string | null, marquees: ReadonlySet<string>): string | null {
  if (!texte || marquees.size === 0) return texte;
  return texte.replace(/[^\s@·,;]+@[^\s@·,;]+/g, (e) => (marquees.has(e.trim().toLowerCase()) ? ADRESSE_MASQUEE : e));
}

/**
 * Les lignes de la recherche générale, sans l'adresse d'une fiche marquée dans leur détail (la base l'écrit : l'adresse d'un
 * architecte, le destinataire d'une lettre). Une lecture légère, seulement si une ligne porte une adresse ; illisible : les
 * adresses sont toutes retirées (dans le doute, rien en clair).
 */
export async function sansAdressesMarquees<T extends { detail: string | null }>(client: Client, lignes: T[]): Promise<T[]> {
  if (!lignes.some((l) => l.detail?.includes("@"))) return lignes;
  const marquees = await adressesMarquees(client);
  return lignes.map((l) => ({
    ...l,
    detail: marquees ? masquerLesAdresses(l.detail, marquees) : (l.detail ?? "").replace(/[^\s@·,;]+@[^\s@·,;]+/g, "").replace(/(?:\s*·\s*)+$/, "") || null,
  }));
}
