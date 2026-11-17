"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { addDays } from "@/documents/status";
import { requireUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { ABANDONNE, PLUS_TARD, refusDevisAEnvoyer } from "./devis-a-envoyer";
import { DATE_PLUS_REMISE, ecrireDebut, jetonDuDebutEfface, lireJetonDuDebutEfface, lireLeDebut } from "./debut-travaux";
import { refusDAnnulation } from "@/quotes/refus-annulation";

type ActionResult = { error?: string; message?: string };

// Après une réponse au client, le suivi du devis reprend une semaine plus tard, comme après une relance envoyée.
const AFTER_REPLY_DAYS = 7;

/** Tous les messages encore ouverts du devis passent à « traités » : la question quitte le plan du jour. */
async function handleMessages(supabase: SupabaseClient<Database>, userId: string, quoteId: string) {
  const { error } = await supabase
    .from("quote_messages")
    .update({ handled_at: new Date().toISOString(), handled_by: userId })
    .eq("quote_id", quoteId)
    .is("handled_at", null);
  return !error;
}

/** « Marquer comme répondu » : le patron a répondu au client par téléphone ou par e-mail, hors de l'application. */
export async function markClientMessagesHandled(quoteId: string): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  if (!(await handleMessages(supabase, user.id, quoteId))) return { error: "Enregistrement impossible." };
  // Le message du client avait ramené la prochaine action à aujourd'hui : sans ce report, « Relancez » prendrait la place
  // de la question. Une date déjà plus lointaine et un devis gagné ou perdu ne bougent pas.
  const today = todayZurich();
  const { error } = await supabase
    .from("quotes")
    .update({ next_action_on: addDays(today, AFTER_REPLY_DAYS) })
    .eq("id", quoteId)
    .lte("next_action_on", today)
    .or("outcome.is.null,outcome.not.in.(gagne,perdu)");
  if (error) console.error(`Devis ${quoteId} : prochaine action non reportée après la réponse au client`, error.message);
  revalidatePath("/", "layout");
  return { message: "Noté." };
}

/**
 * Date de début des travaux d'un devis ou d'un envoi gagné : elle entre dans l'agenda (et le flux .ics) ; le client n'est
 * pas prévenu. handleMessages : la question ouverte du client est réglée en même temps.
 */
export async function setWorksStart(
  kind: "devis" | "envoi",
  id: string,
  day: string,
  { handleMessages: handle = false }: { handleMessages?: boolean } = {},
): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  // Une date vide reste refusée ici (l'ancienne feuille « Chantier signé » s'en sert) : effacer, c'est effacerWorksStart.
  const ecrit = await ecrireDebut(supabase, kind, id, String(day ?? ""), todayZurich());
  if ("error" in ecrit) return { error: ecrit.error };

  const handled = handle && kind === "devis" ? await handleMessages(supabase, user.id, id) : true;
  revalidatePath("/", "layout");
  revalidatePath("/agenda");
  revalidatePath(`/gagne/${kind}/${id}`);
  if (!handled) return { error: "Date enregistrée, mais la question du client n'a pas pu être marquée comme réglée." };
  return { message: "Date enregistrée." };
}

/**
 * Efface le début des travaux d'une affaire gagnée : il sort des Délais et du calendrier abonné (les deux ne lisent que les
 * dates posées). Le client n'est pas prévenu. `annulation` : le jeton à rendre à remettreWorksStart pour « Annuler ».
 */
export async function effacerWorksStart(kind: "devis" | "envoi", id: string): Promise<ActionResult & { annulation?: string }> {
  const { supabase } = await requireUser();
  const avant = await lireLeDebut(supabase, kind, id);
  const ecrit = await ecrireDebut(supabase, kind, id, null, todayZurich());
  if ("error" in ecrit) return { error: ecrit.error };
  revalider(kind, id);
  return { message: "Date du début des travaux effacée.", ...(avant && ecrit.marque ? { annulation: jetonDuDebutEfface({ kind, id, day: avant, marque: ecrit.marque }) } : {}) };
}

/**
 * « Annuler » après « Effacer » : la date effacée revient telle qu'elle était, même plus ancienne que ce que la saisie
 * accepte (un mois en arrière), seulement par le jeton rendu par effacerWorksStart, et si aucune date n'a été posée depuis.
 * La saisie ordinaire (setWorksStart) garde ses bornes.
 */
export async function remettreWorksStart(kind: "devis" | "envoi", id: string, annulation: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const lu = lireJetonDuDebutEfface(annulation, kind, id);
  if (!lu) return { error: DATE_PLUS_REMISE };
  const ecrit = await ecrireDebut(supabase, kind, id, lu.day, todayZurich(), { remise: true, marque: lu.marque });
  // Refus lus derrière « Annulation impossible : » (le message de retour du kit).
  if ("error" in ecrit) return { error: refusDAnnulation(ecrit.error) };
  revalider(kind, id);
  return { message: "Date du début des travaux remise." };
}

function revalider(kind: "devis" | "envoi", id: string) {
  revalidatePath("/", "layout");
  revalidatePath("/agenda");
  revalidatePath(`/gagne/${kind}/${id}`);
}

/**
 * « Ne pas l'envoyer » (devis prêt jamais envoyé) : le devis est classé perdu et ne revient plus parmi les choses à faire. Il
 * n'entre ni dans le Suivi ni dans les statistiques (envoyés seulement) ; envoyé plus tard, il rouvre son suivi. avant : son
 * résultat et sa date d'avant, à rendre à undoDismissReadyQuote pour « Annuler ».
 */
export async function dismissReadyQuote(quoteId: string): Promise<ActionResult & { avant?: { outcome: string | null; date: string | null } }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: lu } = await supabase.from("quotes").select("outcome, outcome_updated_at").eq("id", quoteId).maybeSingle();
  if (!lu) return { error: "Devis introuvable." };
  const { data, error } = await supabase
    .from("quotes")
    .update({ outcome: "perdu", outcome_updated_at: new Date().toISOString() })
    .eq("id", quoteId)
    .eq("status", "done")
    .is("sent_at", null)
    .or("outcome.is.null,outcome.not.in.(gagne,perdu)")
    .select("id");
  if (error) return { error: "Enregistrement impossible." };
  if (!data?.length) return { error: "Ce devis a déjà été envoyé ou classé." };
  // La mise en page compte aussi les choses à faire (pastille de l'icône de l'application).
  revalidatePath("/", "layout");
  return { message: "Noté : ce devis ne sera pas proposé à l'envoi.", avant: { outcome: lu.outcome, date: lu.outcome_updated_at } };
}

/**
 * « Annuler » de « Ne pas l'envoyer » : le devis reprend son résultat et sa date d'avant (pas l'heure de l'annulation), s'il est
 * toujours classé perdu et jamais envoyé.
 */
export async function undoDismissReadyQuote(quoteId: string, avant: string | null, date: string | null): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const resultats = ["en_attente", "reponse", "visite", "devis"];
  if (avant !== null && !resultats.includes(avant)) return { error: "Annulation impossible." };
  if (date !== null && Number.isNaN(Date.parse(date))) return { error: "Annulation impossible." };
  const { data, error } = await supabase
    .from("quotes")
    .update({ outcome: avant, outcome_updated_at: date })
    .eq("id", quoteId)
    .eq("outcome", "perdu")
    .is("sent_at", null)
    .select("id");
  if (error) return { error: "Annulation impossible : réessayez." };
  if (!data?.length) return { error: "Ce devis a changé entre-temps : rien n'a été annulé." };
  revalidatePath("/", "layout");
  return { message: "Le devis revient parmi les choses à faire." };
}

/**
 * « Plus tard » pour un devis prêt jamais envoyé (écrans v4) : rien ne change, le devis reste parmi les choses à faire ;
 * seulement vérifié (lisible par l'équipe, prêt, pas encore parti ni classé). L'écran le range de lui-même.
 */
export async function garderPourPlusTard(quoteId: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data } = await supabase.from("quotes").select("status, sent_at, outcome").eq("id", quoteId).maybeSingle();
  const refus = refusDevisAEnvoyer(data);
  return refus ? { error: refus } : { message: PLUS_TARD };
}

/**
 * « Abandonner ce devis » (écrans v4) : le devis prêt jamais envoyé est classé perdu et ne revient plus parmi les choses à
 * faire ; même écriture et même « Annuler » (undoDismissReadyQuote, avec `avant`) que « Ne pas l'envoyer ». Envoyé plus tard,
 * il rouvre son suivi.
 */
export async function abandonnerCeDevis(quoteId: string): Promise<ActionResult & { avant?: { outcome: string | null; date: string | null } }> {
  const r = await dismissReadyQuote(quoteId);
  return r.error ? r : { ...r, message: ABANDONNE };
}
