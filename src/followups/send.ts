import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { shortDate, todayZurich } from "@/lib/format";
import { isEmail } from "@/lib/validation";
import { masquerAdresses, sendCompanyEmail } from "@/mail/send";
import { ecritsDeLaRelance, refusDesCrochets, refusEssaiDeLaLettre, type LettreDEssai } from "@/offers/crochets";
import { signatureBlock } from "@/offers/emails";
import { ACCEPT_LINK_MARKER, fillAcceptLink } from "@/quotes/email";
import { followUpAcceptUrl } from "@/quotes/signals";
import { ENVOI_EN_COURS, etatEnvoi } from "@/offers/texte-envoi";
import { COLONNES_D_ESSAI_DU_DEVIS, RELANCE_CADUQUE, refusEssaiDuDevis, signePourLaRelance, type ChampsDEssai } from "@/quotes/garde-envoi";
import { APRES_COUP } from "./apres-coup";
import { refusEnvoiNePlusContacter, refusNePlusContacter } from "@/architects/ne-plus-contacter";

/** Jours entre une relance envoyée et la prochaine action de son envoi ou de son devis. */
const AFTER_FOLLOWUP_DAYS = 7;

async function readFollowUp(supabase: SupabaseClient<Database>, followUpId: string) {
  const lu = await lireLaRelance(supabase, followUpId);
  // Le chantier écarté pour l'entreprise (la décision du Tri, tri_decision_de : la même règle que la base) : plus de relance.
  const d = lu?.offer_drafts;
  if (!lu || !d) return lu ? { ...lu, ecarte: false } : null;
  return { ...lu, ecarte: await chantierEcartePour(supabase, d.project_id, d.company_id) };
}

/**
 * Le chantier est-il écarté pour cette entreprise ? La décision du Tri lue par la base elle-même (tri_decision_de), la règle de
 * follow_ups_suivi_termine (20261117460000). Une lecture manquée : non (la base refusera ou jettera la relance de toute façon).
 */
export async function chantierEcartePour(supabase: SupabaseClient<Database>, projectId: string, companyId: string): Promise<boolean> {
  const { data: tri } = await supabase.rpc("tri_decision_de", { p_project_id: projectId, p_company_id: companyId });
  return Array.isArray(tri) && tri.some((t) => t.decision === "ecarter");
}

/**
 * Plus de relance à prévoir pour cet envoi (résultat gagné ou perdu, chantier écarté pour l'entreprise) : la phrase de la base,
 * sinon null. La seule règle, pour le blocage d'une relance (followUpBlocker) comme pour la tâche du matin (candidateIds).
 */
export async function suiviTermine(supabase: SupabaseClient<Database>, d: { outcome?: string | null; project_id: string; company_id: string }): Promise<string | null> {
  return relanceTerminee(d) ?? (await chantierEcartePour(supabase, d.project_id, d.company_id) ? RELANCE_ECARTEE : null);
}

/**
 * La date de relance ou de rappel à écrire avec une issue (relecture du lot 8) :
 * - l'issue écrite est gagnée ou perdue : il n'y a plus de relance, la date est effacée (jamais un refus : « Gagné » et
 *   « Perdu » passent, même quand l'écran renvoie la date déjà prévue) — sauf une date NOUVELLE posée sur une lettre déjà
 *   signée ou perdue sans changer son résultat : refusée ;
 * - l'issue reste ouverte sur un chantier écarté pour l'entreprise : une date nouvelle est refusée (la phrase de la base), la
 *   date déjà là (renvoyée telle quelle par l'écran) est effacée ;
 * - sinon, la date telle quelle.
 */
export async function dateDeRelanceAEcrire(
  supabase: SupabaseClient<Database>,
  d: { project_id: string; company_id: string; outcome?: string | null; next_action_on?: string | null },
  issue: string | null | undefined,
  date: string | null | undefined,
): Promise<{ date: string | null } | { error: string }> {
  if (!date) return { date: null };
  const nouvelle = date !== (d.next_action_on ?? null);
  const close = issue === "gagne" || issue === "perdu";
  if (close) {
    // Le même résultat déjà noté, et une date qu'il n'avait pas : le geste ne vise que la date, refusé.
    const terminee = issue === d.outcome && nouvelle ? relanceTerminee({ outcome: issue }) : null;
    return terminee ? { error: terminee } : { date: null };
  }
  if (await chantierEcartePour(supabase, d.project_id, d.company_id)) return nouvelle ? { error: RELANCE_ECARTEE } : { date: null };
  return { date };
}

async function lireLaRelance(supabase: SupabaseClient<Database>, followUpId: string) {
  const { data } = await supabase
    .from("follow_ups")
    .select(
      `status, sent_at, send_error, updated_at, subject, body, recipient_email, draft_id, quote_id, offer_drafts(kind, status, channel, sent_via, outcome, project_id, company_id, content, recipient_kind, recipient_name, recipient_address, companies(*)), quotes(sent_at, outcome, replied_at, version, sent_version, accepted_at, accepted_version, signed_on_paper_on, ${COLONNES_D_ESSAI_DU_DEVIS}, companies(*))`,
    )
    .eq("id", followUpId)
    .maybeSingle();
  return data;
}

/**
 * Plus de relance à prévoir : la lettre ou l'offre est gagnée (signée) ou perdue, ou le chantier est écarté pour l'entreprise.
 * Les phrases de la base (follow_ups_suivi_termine, 20261117460000), mot pour mot : une seule façon de le dire, que le code
 * arrête le geste avant la base ou que la base le refuse (55000). null : rien ne s'y oppose.
 */
export function relanceTerminee(d: { outcome?: string | null } | null | undefined, ecarte = false): string | null {
  if (d?.outcome === "gagne") return RELANCE_SIGNEE;
  if (d?.outcome === "perdu") return RELANCE_PERDUE;
  return ecarte ? RELANCE_ECARTEE : null;
}
export const RELANCE_SIGNEE = "Ce chantier est signé : il n'y a plus de relance à prévoir.";
export const RELANCE_PERDUE = "Ce chantier est perdu : il n'y a plus de relance à prévoir.";
export const RELANCE_ECARTEE = "Ce chantier est écarté : il n'y a plus de relance à prévoir.";

/**
 * Un refus de la base qui a sa phrase (55000 : suivi terminé, chantier écarté ; YZ020 : destinataire marqué « ne plus
 * contacter ») : la phrase, telle quelle ; sinon null.
 */
export function refusLisible(e: { code?: string | null; message?: string | null } | null | undefined): string | null {
  return refusNePlusContacter(e) ?? (e?.code === "55000" && e.message ? e.message : null);
}

/**
 * « Ne plus contacter » : une relance à une fiche d'architecte marquée ne part pas (adressée avant la marque, elle garde son
 * adresse ; la base ne refuse que de la poser). Une relance de devis va au client : seule son adresse compte.
 */
async function refusMarqueDeLaRelance(supabase: SupabaseClient<Database>, f: NonNullable<Awaited<ReturnType<typeof readFollowUp>>>) {
  const d = f.offer_drafts as { kind?: string; project_id?: string; recipient_kind?: string | null } | null;
  return refusEnvoiNePlusContacter(
    supabase,
    d ? { projectId: d.project_id, kind: d.kind, recipientKind: d.recipient_kind ?? null, email: f.recipient_email } : { kind: "offre", email: f.recipient_email },
  );
}

/** Refus de « Enregistrer » une relance qui n'est plus à valider : partie (ou en train de partir), son texte gardé est celui reçu. */
export const TEXTE_DEJA_PARTI = APRES_COUP.texteDejaParti;

/**
 * Pourquoi une écriture conditionnée (« à valider ») n'a rien écrit, relu après coup : la relance a disparu, elle est partie
 * (ou réservée pour partir : statut « envoyée »), écartée, ou elle a changé entre-temps. `partie` : la phrase du geste quand
 * elle est partie.
 */
export async function refusApresCoup(
  supabase: SupabaseClient<Database>,
  followUpId: string,
  partie: (typeof APRES_COUP)["texteDejaParti" | "ecarterDejaParti" | "dejaNoteePartie"],
): Promise<string> {
  const { data } = await supabase.from("follow_ups").select("status").eq("id", followUpId).maybeSingle();
  if (!data) return APRES_COUP.introuvable;
  if (data.status === "envoye") return partie;
  if (data.status === "ignore") return APRES_COUP.ecartee;
  return APRES_COUP.changee;
}

/**
 * « Enregistrer » la relance relue : l'objet, le texte et le destinataire, seulement si elle est encore à valider au moment
 * d'écrire (une réservation d'envoi la passe à « envoyée » avant l'e-mail) ; jamais sur une relance partie, dont le texte gardé
 * doit rester celui que le destinataire a reçu.
 */
export async function corrigerUneRelance(
  supabase: SupabaseClient<Database>,
  followUpId: string,
  r: { subject: string; body: string; recipient_email: string | null },
): Promise<{ error: string } | { ok: true }> {
  const { data, error } = await supabase
    .from("follow_ups")
    .update({ subject: r.subject, body: r.body, recipient_email: r.recipient_email })
    .eq("id", followUpId)
    .eq("status", "a_valider")
    .select("id");
  if (error) return { error: refusLisible(error) ?? "Enregistrement impossible." };
  if (!data?.length) return { error: await refusApresCoup(supabase, followUpId, TEXTE_DEJA_PARTI) };
  return { ok: true };
}

/** Refus d'une relance qui ne peut plus partir (déjà partie, écartée, caduque, sans destinataire) ; null sinon. */
function followUpBlocker(followUp: Awaited<ReturnType<typeof readFollowUp>>) {
  // Une relance porte soit sur un envoi d'offre, soit sur un devis sur plans : elle part de la boîte de son entreprise.
  const draft = followUp?.offer_drafts;
  const quote = followUp?.quotes;
  if (!followUp || !(draft?.companies ?? quote?.companies)) return APRES_COUP.introuvable;
  if (followUp.status === "envoye") return APRES_COUP.dejaEnvoyee;
  if (followUp.status !== "a_valider") return APRES_COUP.dejaEcartee;
  // Signé, gagnée ou perdue depuis la préparation : relance caduque, sur tous les chemins (envoi, renvoi, « Oui, il est parti »).
  const terminee = relanceTerminee(draft, followUp.ecarte);
  if (terminee) return terminee;
  if (draft && draft.status !== "envoye") return "La lettre d'origine a été refaite : cette relance n'a plus lieu d'être.";
  // Une lettre par la poste ou par téléphone, ou postée : aucun e-mail n'est parti, aucune relance par e-mail.
  if (draft && ((draft.channel && draft.channel !== "email") || draft.sent_via === "courrier")) {
    return "Cette lettre est partie par la poste : relancez par courrier ou par téléphone, pas par e-mail.";
  }
  // Signé depuis la préparation (en ligne ou sur papier) : la relance ne part plus.
  if (quote && signePourLaRelance(quote)) return RELANCE_CADUQUE;
  if (quote && (!quote.sent_at || quote.outcome !== "devis" || quote.replied_at)) {
    return "Le devis n'attend plus de réponse du client : relance caduque.";
  }
  // Corrigé depuis l'envoi : le lien du client ne vaut plus, il faut renvoyer le devis avant de le relancer.
  if (quote && quote.version !== undefined && quote.sent_version !== quote.version) {
    return "Le devis a été corrigé depuis l'envoi : renvoyez-le au client avant de le relancer.";
  }
  if (!isEmail(followUp.recipient_email)) return "Indiquez une adresse de destinataire valide.";
  return null;
}

/**
 * Écritures d'une relance partie : statut « envoyée », puis le suivi reprend une semaine plus tard (colonne de suivi
 * modifiable par l'équipe, devis compris). Sans reserveLe : seulement si elle est encore à valider (envoi noté depuis la
 * messagerie, qu'un second toucher ne note pas deux fois) ; reserveLe : seulement notre réservation (envoyée, sa date, sa
 * marque), dont la date reste celle de l'envoi. Renvoie la prochaine action, ou null si rien n'a changé.
 */
async function recordSent(
  supabase: SupabaseClient<Database>,
  followUpId: string,
  followUp: { draft_id: string | null; quote_id: string | null },
  reserveLe?: string,
) {
  const update = supabase
    .from("follow_ups")
    .update({ status: "envoye", sent_at: reserveLe ?? new Date().toISOString(), send_error: null })
    .eq("id", followUpId);
  // Toujours sur l'état attendu : notre réservation (envoyée, sa date, sa marque), sinon une relance encore à valider.
  const filtre = reserveLe ? update.eq("status", "envoye").eq("sent_at", reserveLe).eq("send_error", ENVOI_EN_COURS) : update.eq("status", "a_valider");
  const { data, error } = await filtre.select("id");
  // Refusé par la base (le suivi s'est terminé, le chantier a été écarté) : sa phrase remonte telle quelle.
  const refus = refusLisible(error);
  if (refus) return { refus };
  if (error || !data?.length) return null;
  const next_action_on = addDays(todayZurich(), AFTER_FOLLOWUP_DAYS);
  // Une lettre signée, gagnée ou perdue depuis (la relance confirmée après coup) : aucune nouvelle date de relance.
  if (followUp.draft_id) {
    const { data: posee } = await supabase.from("offer_drafts").update({ next_action_on }).eq("id", followUp.draft_id).or("outcome.is.null,outcome.not.in.(gagne,perdu)").select("id");
    return posee?.length ? next_action_on : RELANCE_NOTEE_SANS_SUITE;
  }
  if (followUp.quote_id) await supabase.from("quotes").update({ next_action_on }).eq("id", followUp.quote_id);
  return next_action_on;
}

/** recordSent : la relance est notée partie, mais le résultat est noté (signé, perdu) : aucune prochaine action. */
const RELANCE_NOTEE_SANS_SUITE = "sans_suite";

/** Erreur du serveur d'envoi après qu'il a peut-être reçu la relance : la marque reste, le patron vérifie avant de renvoyer. */
export const RELANCE_INCERTAINE =
  "Le serveur d'envoi a répondu une erreur après avoir peut-être reçu la relance : vérifiez la copie dans votre boîte, puis répondez « Oui, elle est partie » ou « Renvoyer » (dans À valider, quelques minutes après l'envoi). Rien n'est reparti.";

/** La relance est partie, mais son enregistrement a échoué : la marque reste, le patron confirme. */
export const PARTIE_NON_ENREGISTREE = "Partie, mais l'enregistrement a échoué : répondez « Oui, elle est partie ».";

/**
 * La garde d'essai d'une relance, au-delà de son propre texte : la marque [Essai] dans le devis relancé (client, titre, textes,
 * postes : refusEssaiDuDevis, la même recherche que l'envoi du devis) ou dans la lettre relancée (refusEssaiDeLaLettre). Rien ne
 * part, rien n'est noté parti. null : rien ne s'y oppose.
 */
export function refusEssaiDeLaRelance(f: { quotes?: ChampsDEssai | null; offer_drafts?: LettreDEssai | null } | null | undefined): string | null {
  if (!f) return null;
  return (f.quotes ? refusEssaiDuDevis(f.quotes) : null) ?? refusEssaiDeLaLettre(f.offer_drafts);
}

/** Le refus des crochets d'une relance, sur ce qu'elle enverrait : le repère du lien d'acceptation ne compte que pour un devis. */
export function refusCrochetsDeRelance(f: { subject: string; body: string; quote_id: string | null }, signature: string | null): string | null {
  return refusDesCrochets(ecritsDeLaRelance(f.subject, f.body, f.quote_id ? ACCEPT_LINK_MARKER : null), signature);
}

/**
 * Envoie une relance telle qu'elle est enregistrée, depuis l'adresse de l'entreprise, puis la marque comme envoyée. Elle est
 * réservée avant l'e-mail, comme une lettre (src/offers/send.ts) : « envoyée », datée, avec la marque « Envoi en cours »,
 * seulement si elle est encore à valider (deux appuis en même temps : un seul e-mail). Une erreur « avant » (rien n'a pu
 * partir) la remet à valider, avec l'erreur ; une erreur « incertaine » garde la marque (« Envoi non confirmé » : « Oui, elle
 * est partie » ou « Renvoyer »). renvoi : « Renvoyer » une relance dont l'envoi n'a jamais été confirmé (plus de cinq minutes).
 */
export async function sendFollowUp(
  supabase: SupabaseClient<Database>,
  followUpId: string,
  {
    renvoi = false,
    envoyer = sendCompanyEmail,
  }: { renvoi?: boolean; /** Le transport de l'e-mail ; les tests en passent un faux, jamais un envoi réel. */ envoyer?: typeof sendCompanyEmail } = {},
): Promise<{ error?: string; message?: string }> {
  const followUp = await readFollowUp(supabase, followUpId);
  const lu = followUp;
  const etat = lu ? etatEnvoi(lu) : null;
  if (renvoi && etat !== "non_confirme") return { error: etat === "en_cours" ? "Un envoi de cette relance est en cours : attendez quelques minutes. Rien n'est reparti." : APRES_COUP.plusEnDoute };
  if (!renvoi && etat) return { error: etat === "en_cours" ? "Un envoi de cette relance est déjà en cours : rien n'est reparti." : "Envoi non confirmé : vérifiez la copie dans votre boîte, puis répondez « Oui, elle est partie » ou « Renvoyer ». Rien n'est reparti." };
  const blocker = renvoi && followUp ? followUpBlocker({ ...followUp, status: "a_valider" }) : followUpBlocker(followUp);
  const company = followUp?.offer_drafts?.companies ?? followUp?.quotes?.companies;
  const to = followUp?.recipient_email;
  if (blocker || !followUp || !company || !to) return { error: blocker ?? APRES_COUP.introuvable };
  // Un devis ou une lettre d'essai : sa relance ne part pas, même sans la marque dans son propre texte.
  const essai = refusEssaiDeLaRelance(followUp);
  if (essai) return { error: essai };
  const marque = await refusMarqueDeLaRelance(supabase, followUp);
  if (marque) return { error: marque };
  // Aucun crochet dans ce qui partirait, sur le texte qui vient d'être lu (« [lien d'acceptation] » seulement pour un devis).
  const crochets = refusCrochetsDeRelance(followUp, signatureBlock(company));
  if (crochets) return { error: crochets };

  // La réservation, avant l'e-mail : seulement si la relance est encore telle qu'elle a été lue (à valider et pas modifiée
  // depuis la lecture : une correction arrivée entre-temps ne part pas sous l'ancien texte ; pour un renvoi, la même date et
  // la marque, et son texte ne se corrige plus).
  const reserveLe = new Date().toISOString();
  const reservation = supabase.from("follow_ups").update({ status: "envoye", sent_at: reserveLe, send_error: ENVOI_EN_COURS }).eq("id", followUpId);
  const { data: reserve, error: reserveError } = await (renvoi
    ? reservation.eq("status", "envoye").eq("send_error", ENVOI_EN_COURS).eq("sent_at", lu!.sent_at!)
    : reservation.eq("status", "a_valider").eq("updated_at", lu!.updated_at)
  ).select("id");
  // Refusée par la base (suivi terminé, chantier écarté entre la lecture et la réservation) : sa phrase, rien n'est parti.
  if (reserveError) return { error: refusLisible(reserveError) ?? "Enregistrement impossible : réessayez. Rien n'est parti." };
  if (!reserve?.length) return { error: APRES_COUP.reservationRefusee };

  // Relance d'un devis : le repère devient le lien de l'espace client, ou disparaît si ce lien ne permet plus d'accepter.
  const body = followUp.quote_id ? fillAcceptLink(followUp.body, await followUpAcceptUrl(followUp.quote_id)) : followUp.body;
  try {
    await envoyer(company.id, {
      to,
      subject: followUp.subject,
      text: `${body}\n\n${signatureBlock(company)}`,
    });
  } catch (e) {
    const message = (e as Error).message;
    // Peut-être reçue par le serveur : la marque reste, jamais un second envoi sans vérifier. Le texte de l'erreur est gardé
    // (adresses masquées) : dans le journal et dans la réponse.
    if ((e as { moment?: unknown }).moment === "incertain") {
      const texte = masquerAdresses(message);
      // Le journal ne garde que le code et la classe de l'erreur : son texte peut citer un nom ou un objet renvoyé par le serveur.
      console.error("Envoi d'une relance : erreur après l'envoi possible, marque gardée", {
        followUpId,
        code: typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : null,
        classe: (e as Error)?.name ?? null,
      });
      return { error: `${RELANCE_INCERTAINE} Réponse du serveur : ${texte}` };
    }
    // Rien n'est parti : la réservation est relâchée (seulement la nôtre), la relance redevient à valider avec l'erreur. Un
    // renvoi garde la marque de l'envoi d'avant, jamais confirmé.
    await supabase
      .from("follow_ups")
      .update(renvoi ? { sent_at: lu!.sent_at!, send_error: ENVOI_EN_COURS } : { status: "a_valider", sent_at: null, send_error: message })
      .eq("id", followUpId)
      .eq("sent_at", reserveLe)
      .eq("send_error", ENVOI_EN_COURS);
    if ((e as { adresseRefusee?: unknown }).adresseRefusee === true) return { error: `${message} Corrigez l'adresse du destinataire.` };
    return { error: `Envoi impossible : ${message}` };
  }
  // L'e-mail est parti : si l'enregistrement échoue, la marque reste et le patron confirme (« Oui, elle est partie »).
  const note = await recordSent(supabase, followUpId, followUp, reserveLe);
  if (!note || typeof note === "object") return { error: PARTIE_NON_ENREGISTREE };
  return { message: `Relance envoyée à ${to}.` };
}

/**
 * « Oui, elle est partie » pour une relance dont l'envoi n'a jamais été confirmé (la copie est dans la boîte) : notée envoyée
 * à la date de la réservation. Refusée pendant un envoi en cours (moins de cinq minutes) et pour une relance sans la marque.
 */
export async function confirmFollowUpSent(supabase: SupabaseClient<Database>, followUpId: string): Promise<{ error?: string; message?: string }> {
  const followUp = await readFollowUp(supabase, followUpId);
  const lu = followUp;
  const etat = lu ? etatEnvoi(lu) : null;
  if (etat === "en_cours") return { error: "L'envoi est encore en cours : attendez quelques minutes avant de confirmer." };
  if (etat !== "non_confirme" || !lu?.sent_at) return { error: APRES_COUP.plusEnDoute };
  const nextActionOn = await recordSent(supabase, followUpId, followUp!, lu.sent_at);
  if (nextActionOn && typeof nextActionOn === "object") return { error: nextActionOn.refus };
  if (!nextActionOn) return { error: APRES_COUP.plusEnDoute };
  return { message: "Envoi noté." };
}

/**
 * Relance envoyée depuis la messagerie du patron (« Oui, il est parti ») : mêmes refus que sendFollowUp, puis mêmes
 * écritures après l'e-mail (statut, prochaine action).
 */
export async function recordFollowUpSent(
  supabase: SupabaseClient<Database>,
  followUpId: string,
): Promise<{ error?: string; message?: string }> {
  const followUp = await readFollowUp(supabase, followUpId);
  const blocker = followUpBlocker(followUp);
  if (blocker || !followUp) return { error: blocker ?? APRES_COUP.introuvable };
  // Un devis ou une lettre d'essai : rien n'est noté parti.
  const essai = refusEssaiDeLaRelance(followUp);
  if (essai) return { error: essai };
  const marque = await refusMarqueDeLaRelance(supabase, followUp);
  if (marque) return { error: marque };
  const nextActionOn = await recordSent(supabase, followUpId, followUp);
  if (nextActionOn && typeof nextActionOn === "object") return { error: nextActionOn.refus };
  if (!nextActionOn) return { error: await refusApresCoup(supabase, followUpId, APRES_COUP.dejaNoteePartie) };
  if (nextActionOn === RELANCE_NOTEE_SANS_SUITE) return { message: "Envoi noté." };
  const day = shortDate(nextActionOn) ?? nextActionOn;
  return { message: `Envoi noté. Prochaine action le ${day}${day.endsWith(".") ? "" : "."}` };
}
