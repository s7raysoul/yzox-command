import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { UUID_RE } from "@/lib/validation";
import { relanceChoisie } from "@/offers/relance";
import { signePourLaRelance } from "./garde-envoi";
import { phraseDuRefus } from "./refus-de-la-base";

// Le rappel unique d'un devis, un mois après « Ne pas relancer » (20261117550000, décision du 18.11.2026) : ses issues qui
// passent par le serveur. « Le laisser » et son « Annuler » sont deux fonctions de la base (devis_laisser,
// devis_annuler_laisser), pour l'équipe connectée seulement (la session de l'utilisateur, jamais la clé de service). « Poser
// une date » redonne au devis sa date de relance : la tâche du matin reprendra la relance ce jour-là. Gagné et perdu passent par
// les gestes existants du devis (« Il l'a déjà signé sur le papier », « Abandonner ce devis »).

type Client = SupabaseClient<Database>;
type Erreur = { code?: string | null; message?: string | null } | null | undefined;

const IMPOSSIBLE = "Enregistrement impossible : réessayez.";
const BASE_PAS_A_JOUR = "La base n'est pas encore à jour pour ce geste : réessayez plus tard.";

/** Un refus dit en clair, et s'il faut relire la page (une phrase de la base qui finit par « rechargez la page. »). */
export type RefusDuRappel = { error: string; relire: boolean };

/**
 * Le refus d'un geste du rappel, tel que la base le rend (public.refuser : 404 et 409, code et phrase intacts) : sa phrase
 * quand c'est une phrase écrite pour le patron, sinon un mot sûr. Jamais un autre message brut.
 */
export function refusDuRappel(e: Erreur): RefusDuRappel {
  const message = (e?.message ?? "").trim();
  const phrase = /^[A-ZÀ-Ý][^\n]{0,200}\.$/.test(message) ? message : null;
  switch (e?.code) {
    case "55000":
    case "P0002":
      return phrase ? { error: phrase, relire: /rechargez la page\.$/.test(phrase) } : { error: IMPOSSIBLE, relire: true };
    case "42501":
      return { error: "Réservé aux membres de l'équipe.", relire: false };
    case "42883":
    case "42703":
    case "PGRST202":
    case "PGRST204":
      return { error: BASE_PAS_A_JOUR, relire: false };
    default:
      return { error: phraseDuRefus(e as { code?: string } | null) ?? IMPOSSIBLE, relire: false };
  }
}

/** « Le laisser » : le devis ne sera plus rappelé ; laisseLe, à rendre à annulerLeLaisser pour « Annuler ». */
export async function laisserLeDevis(supabase: Client, quoteId: string, companyId: string): Promise<{ laisseLe: string } | RefusDuRappel> {
  if (!UUID_RE.test(quoteId) || !UUID_RE.test(companyId)) return { error: "Devis introuvable.", relire: false };
  const { data, error } = await supabase.rpc("devis_laisser", { p_devis: quoteId, p_entreprise: companyId });
  if (error) return refusDuRappel(error);
  const laisseLe = (data as { laisse_le?: unknown } | null)?.laisse_le;
  return typeof laisseLe === "string" ? { laisseLe } : { error: IMPOSSIBLE, relire: true };
}

/** « Annuler » de « Le laisser » : seulement le « laisser » posé par ce geste (laisseLe), sinon la base refuse. */
export async function annulerLeLaisser(supabase: Client, quoteId: string, companyId: string, laisseLe: string): Promise<{ ok: true } | RefusDuRappel> {
  if (!UUID_RE.test(quoteId) || !UUID_RE.test(companyId) || typeof laisseLe !== "string" || !Number.isFinite(Date.parse(laisseLe))) {
    return { error: "Ce devis a changé depuis : rechargez la page.", relire: true };
  }
  const { error } = await supabase.rpc("devis_annuler_laisser", { p_devis: quoteId, p_entreprise: companyId, p_laisse_le: laisseLe });
  return error ? refusDuRappel(error) : { ok: true };
}

/**
 * « Poser une date » : la date de relance du devis, de demain à six mois (les bornes d'une date choisie, relanceChoisie). Le
 * devis redevient daté ; la tâche du matin reprendra la relance ce jour-là. Seulement un devis parti, en attente (ni signé, en
 * ligne ou sur papier, ni gagné, ni perdu), vérifié dans l'écriture même.
 */
export async function poserLaRelanceDuDevis(supabase: Client, quoteId: string, jour: unknown, aujourdhui: string): Promise<{ date: string; companyId: string } | RefusDuRappel> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable.", relire: false };
  const choisie = relanceChoisie(jour, aujourdhui);
  if ("error" in choisie) return { error: choisie.error, relire: false };
  if (!choisie.date) return { error: "Choisissez une date de relance.", relire: false };
  const { data: q, error: lecture } = await supabase
    .from("quotes")
    .select("company_id, sent_at, outcome, accepted_at, accepted_version, sent_version, signed_on_paper_on")
    .eq("id", quoteId)
    .maybeSingle();
  if (lecture) return { error: IMPOSSIBLE, relire: false };
  if (!q) return { error: "Devis introuvable.", relire: false };
  if (!q.sent_at) return { error: "Ce devis n'est pas encore parti : il n'y a rien à relancer.", relire: false };
  if (q.outcome === "gagne" || signePourLaRelance(q)) return { error: "Ce devis est signé : il n'y a plus de relance à prévoir.", relire: false };
  if (q.outcome === "perdu") return { error: "Ce devis est perdu : il n'y a plus de relance à prévoir.", relire: false };
  const ecriture = supabase
    .from("quotes")
    .update({ next_action_on: choisie.date })
    .eq("id", quoteId)
    .not("sent_at", "is", null)
    .is("signed_on_paper_on", null)
    .or("outcome.is.null,outcome.not.in.(gagne,perdu)");
  const signature = q.accepted_at === null ? ecriture.is("accepted_at", null) : q.accepted_version === null ? ecriture.is("accepted_version", null) : ecriture.eq("accepted_version", q.accepted_version);
  const { data, error } = await signature.select("id");
  if (error) return refusDuRappel(error);
  if (!data?.length) return { error: "Ce devis a changé depuis : rechargez la page.", relire: true };
  return { date: choisie.date, companyId: q.company_id };
}

/**
 * Pour la page du devis : le rappel est-il dû (la ligne rappel_devis de day_gestures, la règle de la base, jamais recalculée
 * ici), et depuis quand ; le devis est-il laissé (quotes.laisse_le). Une lecture manquée (ou une base pas encore à jour) :
 * rien n'est dit, la page reste comme avant.
 */
export async function lireLeRappel(
  supabase: Client,
  q: { id: string; company_id: string },
  aujourdhui: string,
): Promise<{ du: boolean; ecarteLe: string | null; laisse: boolean }> {
  const [gestes, laisse] = await Promise.all([
    supabase.rpc("day_gestures", { p_today: aujourdhui, p_company: q.company_id }),
    supabase.from("quotes").select("laisse_le").eq("id", q.id).maybeSingle(),
  ]);
  const ligne = gestes.error ? undefined : (gestes.data ?? []).find((g) => g.kind === "rappel_devis" && g.ref === "devis" && g.id === q.id);
  return {
    du: Boolean(ligne),
    ecarteLe: ligne?.event_at ?? null,
    laisse: !laisse.error && typeof (laisse.data as { laisse_le?: unknown } | null)?.laisse_le === "string",
  };
}
