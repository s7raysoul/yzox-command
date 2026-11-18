import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import { FOLLOWUP_VIEWED_DAYS } from "@/followups/config";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { auJourOuvrable } from "@/offers/relance";
import { signePourLaRelance } from "./garde-envoi";
import { quoteNextAction } from "./prochaine-relance";

// Un devis consulté en ligne par le client avance sa date de relance (décision du 18.11.2026 : une seule date commande la
// relance, et la consultation garde ses quatre jours). Seulement la date que l'application a posée à l'envoi : une date
// changée par le patron n'est jamais touchée. Écrit à la consultation (recordQuoteSignal), avec la clé de service ; un échec
// est seulement journalisé, le client ne remarque rien.

type Lu = {
  sent_at: string | null;
  accept_until: string | null;
  next_action_on: string | null;
  outcome: string | null;
  accepted_at: string | null;
  accepted_version: number | null;
  sent_version: number | null;
  signed_on_paper_on: string | null;
};

const jourDe = (instant: string | null) => {
  const t = instant ? Date.parse(instant) : Number.NaN;
  return Number.isFinite(t) ? todayZurich(new Date(t)) : null;
};

/**
 * La date de relance avancée par une consultation, ou null s'il n'y a rien à avancer : FOLLOWUP_VIEWED_DAYS jours après l'envoi,
 * jamais un week-end (avancée au lundi), jamais dans le passé (au plus tôt le prochain jour ouvrable), seulement si c'est plus tôt
 * que la date en place, et seulement si celle-ci est encore celle que l'application a posée à l'envoi (quoteNextAction du jour
 * de l'envoi). Rien sans date (« Ne pas relancer » l'a effacée), pour un devis signé (en ligne ou sur papier), gagné ou perdu.
 */
export function dateAvanceeParLaConsultation(q: Lu, aujourdhui: string): string | null {
  if (!q.next_action_on) return null;
  if (q.outcome === "gagne" || q.outcome === "perdu" || signePourLaRelance(q)) return null;
  const envoyeLe = jourDe(q.sent_at);
  if (!envoyeLe) return null;
  // Changée par le patron (une autre date que celle de l'envoi) : jamais touchée.
  if (q.next_action_on !== quoteNextAction(envoyeLe, q.accept_until, envoyeLe)) return null;
  const quatre = addDays(envoyeLe, FOLLOWUP_VIEWED_DAYS);
  const demain = addDays(aujourdhui, 1);
  const avancee = auJourOuvrable(quatre > demain ? quatre : demain);
  return avancee < q.next_action_on ? avancee : null;
}

/**
 * La date en place a-t-elle été avancée par une consultation ? (La page du devis le dit à côté de « Relance prévue le … ».)
 * Oui quand elle est plus tôt que celle de l'envoi et qu'elle est exactement celle qu'une consultation pose : quatre jours après
 * l'envoi, ou le lendemain de la dernière consultation (jamais un week-end). Une date posée plus tôt par le patron n'est pas
 * dite avancée ; dans le doute, rien n'est dit.
 */
export function relanceAvanceeParLaConsultation(q: { sent_at: string | null; accept_until: string | null; next_action_on: string | null; last_viewed_at: string | null }): boolean {
  const envoyeLe = jourDe(q.sent_at);
  const vuLe = jourDe(q.last_viewed_at);
  if (!envoyeLe || !vuLe || !q.next_action_on) return false;
  if (q.next_action_on >= quoteNextAction(envoyeLe, q.accept_until, envoyeLe)) return false;
  const quatre = addDays(envoyeLe, FOLLOWUP_VIEWED_DAYS);
  const lendemain = addDays(vuLe, 1);
  return [auJourOuvrable(quatre > lendemain ? quatre : lendemain), auJourOuvrable(quatre)].includes(q.next_action_on);
}

/**
 * À la consultation du devis par le client : la date de relance avancée (dateAvanceeParLaConsultation), écrite seulement si
 * la date lue est encore là (le patron, une relance partie ou un écart entre-temps : rien), et jamais pour un devis dont une
 * relance est déjà partie. Rend la date écrite, ou null.
 */
export async function avancerLaRelanceConsultee(admin: SupabaseClient<Database>, quoteId: string, maintenant = Date.now()): Promise<string | null> {
  const [{ data: q, error }, { count: parties, error: e2 }] = await Promise.all([
    admin.from("quotes").select("sent_at, accept_until, next_action_on, outcome, accepted_at, accepted_version, sent_version, signed_on_paper_on").eq("id", quoteId).maybeSingle(),
    admin.from("follow_ups").select("id", { count: "exact", head: true }).eq("quote_id", quoteId).eq("status", "envoye"),
  ]);
  if (error || e2 || !q || (parties ?? 0) > 0) return null;
  const avancee = dateAvanceeParLaConsultation(q, todayZurich(new Date(maintenant)));
  if (!avancee) return null;
  const ecriture = admin
    .from("quotes")
    .update({ next_action_on: avancee })
    .eq("id", quoteId)
    .eq("next_action_on", q.next_action_on!)
    .eq("outcome", "devis")
    .is("signed_on_paper_on", null);
  // Signé en ligne entre-temps (dans la version envoyée) : la signature lue doit être celle qui est encore là.
  const signature = q.accepted_at === null ? ecriture.is("accepted_at", null) : q.accepted_version === null ? ecriture.is("accepted_version", null) : ecriture.eq("accepted_version", q.accepted_version);
  const { data, error: e3 } = await signature.select("id");
  if (e3) throw new Error(e3.message);
  return data?.length ? avancee : null;
}
