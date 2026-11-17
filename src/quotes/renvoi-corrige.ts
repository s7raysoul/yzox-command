import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { readPositions } from "./positions";

// « Notre devis corrigé » (décision du patron du 17.11.2026, point B) se dit d'après le CONTENU, jamais d'après le seul
// numéro de version. Un poste retiré puis remis (« Annuler »), un réglage réenregistré tel quel : la version a monté (le lien
// du client ne vaut plus, le devis est à renvoyer), mais ce qu'il va recevoir est exactement ce qu'il a déjà reçu. Le
// journal des envois (quote_envois) garde ce contenu à chaque envoi : on compare avec lui.
// Les numéros de version, eux, ne bougent pas : ils restent la serrure des enregistrements (conflits), de la réservation
// d'envoi et d'« Annuler ». Revenir à la version envoyée ferait redescendre le numéro sous celui des écrans ouverts.

/** Colonnes du contenu que voit le client, lues aussi bien dans quotes que dans quote_envois. */
export const COLONNES_DU_CONTENU =
  "title, client_name, client_address, positions, remarks, discount_kind, discount_value, cash_discount_percent, cash_discount_days, intro_text, terms_text, validity_days" as const;

export type ContenuDuDevis = {
  title: string | null;
  client_name: string | null;
  client_address: string | null;
  positions: unknown;
  remarks?: string | null;
  discount_kind: string | null;
  discount_value: number | string | null;
  cash_discount_percent: number | string | null;
  cash_discount_days: number | null;
  intro_text: string | null;
  terms_text: string | null;
  validity_days: number | null;
};

const mot = (t: string | null | undefined) => (t ?? "").replace(/\r\n?/g, "\n").trim();
const nombre = (n: number | string | null | undefined) => (n === null || n === undefined || n === "" ? null : Number(n));

/** Le contenu en une chaîne comparable (les montants comparés en nombres, les textes sans blancs autour). */
export function empreinteDuContenu(c: ContenuDuDevis): string {
  return JSON.stringify({
    titre: mot(c.title),
    client: mot(c.client_name),
    adresse: mot(c.client_address),
    remarques: mot(c.remarks),
    postes: readPositions(c.positions).map((p) => [mot(p.cfc), mot(p.designation), nombre(p.quantity), mot(p.unit), nombre(p.unit_price), p.option === true]),
    rabais: [c.discount_kind ?? null, nombre(c.discount_value)],
    escompte: [nombre(c.cash_discount_percent), c.cash_discount_days ?? null],
    textes: [mot(c.intro_text), mot(c.terms_text), c.validity_days ?? null],
  });
}

export function memeContenu(a: ContenuDuDevis, b: ContenuDuDevis) {
  return empreinteDuContenu(a) === empreinteDuContenu(b);
}

/** Un envoi du journal : sa version et le contenu parti. */
export type EnvoiDuJournal = ContenuDuDevis & { version: number | null; sent_at: string };

/** Les deux derniers envois du journal, le plus récent d'abord ; null si le journal est illisible (on ne devine pas). */
export async function derniersEnvois(supabase: SupabaseClient<Database>, quoteId: string): Promise<EnvoiDuJournal[] | null> {
  try {
    const { data, error } = await supabase
      .from("quote_envois")
      .select(`version, sent_at, ${COLONNES_DU_CONTENU}`)
      .eq("quote_id", quoteId)
      .order("sent_at", { ascending: false })
      .limit(2);
    return error ? null : ((data ?? []) as EnvoiDuJournal[]);
  } catch {
    return null;
  }
}

/**
 * Le prochain envoi sera-t-il le renvoi d'un devis corrigé ? Déjà parti, une autre version depuis, ET un contenu différent
 * de celui du dernier envoi du journal. Journal illisible ou vide (envoi d'avant le journal) : le numéro de version décide,
 * comme avant.
 */
export function renvoiCorrige(
  q: ContenuDuDevis & { sent_at: string | null; sent_version: number | null; version: number },
  envois: EnvoiDuJournal[] | null | undefined,
): boolean {
  if (q.sent_at === null || q.sent_version === null || q.version === q.sent_version) return false;
  const dernier = envois?.[0];
  return dernier ? !memeContenu(q, dernier) : true;
}

/**
 * Le dernier envoi était-il le renvoi d'une version corrigée ? (« Redonner le lien au client » redit alors « corrigé ».)
 * Oui quand l'envoi d'avant portait une version plus ancienne et un autre contenu ; la même version renvoyée, ou un contenu
 * identique, non.
 */
export function dernierEnvoiCorrige(envois: EnvoiDuJournal[] | null | undefined): boolean {
  const [dernier, avant] = envois ?? [];
  if (!dernier || !avant || dernier.version === null || avant.version === null) return false;
  return dernier.version > avant.version && !memeContenu(dernier, avant);
}
