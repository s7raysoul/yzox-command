import { refusEnvoiNePlusContacter } from "@/architects/ne-plus-contacter";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { shortDate, todayZurich } from "@/lib/format";
import { sendCompanyEmail } from "@/mail/send";
import type { OfferContent, OfferKind } from "./draft";
import { emailSelonLaCivilite } from "./civilite";
import { departAEcrire } from "./depart";
import { outgoingEmail, signatureBlock } from "./emails";
import { draftBlockers, phraseCarte, trousQuiRetiennent, type DraftBlocker, type ReadinessRow } from "./readiness";
import { ENVOI_EN_COURS, envoiEnSuspens, etatEnvoi } from "./texte-envoi";
import { PAS_PAR_EMAIL } from "./canal";
import { refusDesCrochets, textesQuiPartent } from "./crochets";
import { refusCarteAuDepart } from "@/companies/carte-depart";
import type { FicheCarte } from "@/companies/carte";
import { dateEncorePrevue, relanceChoisie, relanceProposee } from "./relance";

export { ENVOI_EN_COURS, envoiNonConfirme, etatEnvoi, TEXTE_NON_CONFIRME } from "./texte-envoi";

/**
 * Refus d'un envoi individuel quand un message commun encore à envoyer (en préparation, prêt, au courrier ou en échec)
 * couvre déjà cette entreprise sur ce chantier : l'architecte ne reçoit qu'un seul message. null : rien ne s'y oppose.
 */
export async function commonMessageBlocker(supabase: SupabaseClient<Database>, projectId: string, companyId: string) {
  const { data, error } = await supabase
    .from("project_contacts")
    .select("id")
    .eq("project_id", projectId)
    .in("status", ["preparation", "pret", "a_imprimer", "erreur"])
    .contains("company_ids", [companyId])
    .limit(1);
  if (error) return "Vérification du message commun impossible : réessayez.";
  return data.length > 0 ? "Un message commun est prévu pour ce chantier : il part depuis la page du chantier." : null;
}

/** « il reste 2 passages à compléter dans la lettre. » */
function holesText(holes: number) {
  return `il reste ${holes} passage${holes > 1 ? "s" : ""} à compléter dans la lettre.`;
}

/** « Cette lettre », « Cette offre » : le mot des écrans pour un brouillon (kind de offer_drafts). */
function cetteLettre(kind: string | null | undefined) {
  return kind === "offre" ? "Cette offre" : "Cette lettre";
}

/** Fin de phrase de « Cette lettre ne peut plus partir : … » pour la première cause de draft_readiness. */
function blockerText(blocker: DraftBlocker, row: ReadinessRow) {
  const kind = row.kind;
  switch (blocker.cause) {
    case "fenetre": {
      // Lexique de l'échelle du temps ; « 30 oct. » finit déjà par un point.
      const day = shortDate(blocker.closedOn) ?? blocker.closedOn;
      return `${kind === "offre" ? "délai d'offre passé" : "enquête close"} le ${day}${day.endsWith(".") ? "" : "."}`;
    }
    case "message_commun":
      return "un message commun part déjà pour ce chantier.";
    case "destinataire":
      return "il manque le destinataire.";
    case "texte":
      // Prise de contact : sa lettre (e-mail et courrier) ne part qu'à zéro trou ; une offre n'envoie que ses questions.
      if (kind === "prise_de_contact" && trousQuiRetiennent(row) > 0) return holesText(trousQuiRetiennent(row));
      if (blocker.placeholders > 0) {
        return `il reste ${blocker.placeholders} passage${blocker.placeholders > 1 ? "s" : ""} à compléter dans le texte.`;
      }
      return kind === "offre" ? "il manque les questions à l'adjudicateur." : "il manque le texte de l'e-mail.";
    case "carte":
      return phraseCarte(blocker.manques);
  }
}

/**
 * Cause qui empêche un brouillon de partir, lue dans draft_readiness(today, draftId) (la seule définition de « peut partir ») ;
 * null s'il peut partir. Appelée par sendSavedDraft (avant l'e-mail) et markDraftSent : une action rejouée ou un ancien
 * onglet ne fait jamais partir un brouillon bloqué. Un brouillon qui n'est plus ouvert (déjà parti, écarté) est refusé aussi.
 */
export async function draftSendBlocker(supabase: SupabaseClient<Database>, draftId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc("draft_readiness", { p_today: todayZurich(), p_draft: draftId });
  if (error) return "Vérification impossible : réessayez.";
  const row = data?.[0] as ReadinessRow | undefined;
  if (row) {
    const first = draftBlockers(row)[0];
    if (first) return `${cetteLettre(row.kind)} ne peut plus partir : ${blockerText(first, row)}`;
    // Prise de contact à l'e-mail complet dont le courrier garde un trou : sendable est faux sans cause d'envoi.
    if (!row.sendable) return `${cetteLettre(row.kind)} ne peut plus partir : ${trousQuiRetiennent(row) > 0 ? holesText(trousQuiRetiennent(row)) : "elle n'est pas prête."}`;
    // « Ne plus contacter » : une lettre adressée avant la marque garde son adresse ; elle ne part pas (ni e-mail, ni messagerie).
    return refusNePlusContacterDuBrouillon(supabase, draftId);
  }
  // Aucune ligne : le brouillon n'est plus ouvert (draft_readiness ne lit que « brouillon » et « prêt »).
  // Une offre déposée (offre_deposer) n'y est plus non plus : elle n'est pas écartée.
  const { data: draft } = await supabase.from("offer_drafts").select("kind, status, depose_le").eq("id", draftId).maybeSingle();
  if (!draft) return "Lettre ou offre introuvable : rechargez la page.";
  if (draft.depose_le) return "Cette offre est déposée.";
  return `${cetteLettre(draft.kind)} ${draft.status === "envoye" ? "est déjà partie." : "a été mise de côté."}`;
}

/** Le refus d'envoi d'une lettre ou d'une offre qui viserait une fiche d'architecte marquée « ne plus contacter » ; null sinon. */
export async function refusNePlusContacterDuBrouillon(supabase: SupabaseClient<Database>, draftId: string): Promise<string | null> {
  const { data: d, error } = await supabase.from("offer_drafts").select("kind, project_id, recipient_kind, recipient_email").eq("id", draftId).maybeSingle();
  if (error) return "Vérification impossible : réessayez.";
  if (!d) return null;
  return refusEnvoiNePlusContacter(supabase, { projectId: d.project_id, kind: d.kind, recipientKind: d.recipient_kind, email: d.recipient_email });
}

/**
 * Écritures d'un envoi : statut « envoyé », suivi « en attente » (sans écraser un suivi déjà saisi) et prochaine action le
 * jour où une relance devient utile (sauf date déjà prévue). Renvoie la prochaine action, ou null si rien n'a changé.
 *   { apresEnvoi } : juste après l'e-mail (sendSavedDraft) ; seulement sur notre réservation (sa date, sa marque) : un texte
 *   régénéré ou remplacé entre-temps, qui n'est pas celui qui est parti, n'est jamais noté « envoyé » ; la date d'envoi est
 *   maintenant ;
 *   "ouvert" : envoi noté depuis la messagerie, seulement pour un brouillon encore ouvert (un second toucher ne note rien) ;
 *   { reserveLe } : « Oui, il est parti » pour une offre réservée jamais confirmée ; seulement si elle porte encore la marque
 *   et cette date de réservation, qui reste la date d'envoi (« contacté le » et la relance se comptent depuis elle).
 */
async function recordSent(
  supabase: SupabaseClient<Database>,
  draftId: string,
  draft: { outcome: string | null; next_action_on: string | null },
  mode: { apresEnvoi: string } | "ouvert" | { reserveLe: string },
  relance: { proposee: string; choisie?: string | null },
  /** « Oui, il est parti » (mode ouvert) : les formules du départ, gardées dans la même écriture (depart.ts). */
  depart: { depart_appel?: string; depart_politesse?: string } = {},
) {
  const now = new Date().toISOString();
  const envoyeLe = typeof mode === "object" && "reserveLe" in mode ? mode.reserveLe : now;
  // La date choisie par le patron au moment de l'envoi, sinon celle déjà posée, sinon la date proposée (src/offers/relance.ts).
  // Une date déjà prévue mais passée ne compte plus (dateEncorePrevue).
  const prevue = dateEncorePrevue(draft.next_action_on);
  const nextActionOn = relance.choisie ?? prevue ?? relance.proposee;
  const ecrire = (plus: { depart_appel?: string; depart_politesse?: string }) => {
    const update = supabase
      .from("offer_drafts")
      .update({
        status: "envoye",
        sent_at: envoyeLe,
        send_error: null,
        ...(draft.outcome ? {} : { outcome: "en_attente", outcome_updated_at: now }),
        ...(prevue && !relance.choisie ? {} : { next_action_on: nextActionOn }),
        ...plus,
      })
      .eq("id", draftId);
    const filtre =
      mode === "ouvert"
        ? update.in("status", ["brouillon", "pret"])
        : "reserveLe" in mode
          ? update.eq("status", "envoye").eq("send_error", ENVOI_EN_COURS).eq("sent_at", mode.reserveLe)
          : update.eq("sent_at", mode.apresEnvoi).eq("send_error", ENVOI_EN_COURS);
    return filtre.select("id");
  };
  // Seulement au passage à « envoyé » (mode ouvert) : une lettre déjà réservée a gardé ses formules à la réservation.
  const { data, error } = await ecrire(mode === "ouvert" ? depart : {});
  return error || !data?.length ? null : nextActionOn;
}

/** Erreur d'envoi après que le serveur a peut-être reçu l'e-mail : la marque reste, le patron vérifie avant de renvoyer. */
export const ENVOI_INCERTAIN =
  "Le serveur d'envoi a répondu une erreur après avoir peut-être reçu l'e-mail : vérifiez la copie dans votre boîte, puis répondez « Oui, il est parti » ou « Renvoyer ». Rien n'est reparti.";

/** La lettre a changé entre la lecture et la réservation de l'envoi (complétée, corrigée, retouchée ailleurs) : rien n'est parti. */
export const LETTRE_CHANGEE = "La lettre a changé : relisez-la avant de l'envoyer. Rien n'est parti.";

/** Le transport de l'e-mail (l'adresse de l'entreprise) ; les tests en passent un faux, jamais un envoi réel. */
export type Transport = (companyId: string, email: { to: string; subject: string; text: string }) => Promise<unknown>;

/**
 * Envoie un brouillon tel qu'il est enregistré, depuis l'adresse de l'entreprise, puis le marque comme envoyé. Refuse
 * d'abord, avant l'e-mail, un brouillon que draft_readiness déclare bloqué. resend : « Renvoyer » un brouillon déjà parti
 * (éditeur du brouillon) ; la définition ne couvrant que les brouillons ouverts, seul le message commun est alors vérifié.
 *
 * Le brouillon est réservé avant l'e-mail, comme un message commun (src/contacts/send.ts) : il passe « envoyé », daté, tant
 * qu'il est encore ouvert. Tous les lecteurs le comprennent (il ne s'envoie pas une seconde fois, « Remettre à trier » ne le
 * supprime plus : elle refuse ce qui porte une date d'envoi). L'e-mail ne part que si la réservation a pris ; s'il échoue, le
 * brouillon revient à son état d'avant, avec l'erreur. Si, malgré tout, l'envoi ne peut pas être noté ensuite, l'écran le dit.
 */
export async function sendSavedDraft(
  supabase: SupabaseClient<Database>,
  draftId: string,
  {
    resend = false,
    envoyer = sendCompanyEmail as Transport,
    relance,
  }: { resend?: boolean; envoyer?: Transport; /** Date de relance choisie à l'envoi (relanceChoisie) ; absente : proposée. */ relance?: string | null } = {},
): Promise<{ error?: string; message?: string }> {
  const choisie = relanceChoisie(relance);
  if ("error" in choisie) return { error: choisie.error };
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("kind, status, channel, sent_at, send_error, content, recipient_email, recipient_name, recipient_civilite, project_id, company_id, outcome, next_action_on, updated_at, projects(*), companies(*)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft?.projects || !draft.companies) return { error: "Lettre ou offre introuvable : rechargez la page." };
  // Une lettre par la poste ou par téléphone ne part jamais par e-mail (accord du patron du 16.11.2026).
  if (draft.channel && draft.channel !== "email") return { error: PAS_PAR_EMAIL };
  const renvoi = resend && draft.status === "envoye";
  // Un premier envoi ne part jamais d'une offre qui porte la marque, quel que soit son statut (remise en « Prêt » par
  // l'éditeur, par exemple) : un envoi est peut-être en route ; seuls les gestes du bandeau la tranchent.
  if (!renvoi && draft.send_error === ENVOI_EN_COURS) {
    return { error: etatEnvoi({ ...draft, status: "envoye" }) === "en_cours" ? "Un envoi de cette offre est déjà en cours : rien n'est reparti." : "Envoi non confirmé : vérifiez la copie dans votre boîte, puis répondez « Oui, il est parti » ou « Renvoyer ». Rien n'est reparti." };
  }
  // Un envoi encore en cours (réservé il y a moins de cinq minutes) ne se renvoie pas : ce serait un second e-mail.
  if (renvoi && etatEnvoi(draft) === "en_cours") return { error: "Un envoi de cette offre est en cours : attendez quelques minutes avant de renvoyer. Rien n'est reparti." };
  const blocker = renvoi
    ? ((await commonMessageBlocker(supabase, draft.project_id, draft.company_id)) ?? (await refusNePlusContacterDuBrouillon(supabase, draftId)))
    : await draftSendBlocker(supabase, draftId);
  if (blocker) return { error: blocker };
  if (!draft.recipient_email) return { error: "Indiquez l'adresse du destinataire." };

  // La formule d'appel et la politesse suivent la civilité choisie du destinataire (à la mise en page : le texte gardé ne change pas).
  const email = outgoingEmail(draft.kind as OfferKind, emailSelonLaCivilite(draft), draft.projects, draft.companies);
  if (!email) return { error: "Aucune question à envoyer." };
  // Refus de dernier recours : un crochet resté dans ce qui part (ce que l'application ou le patron a écrit, et la signature de
  // la fiche), quoi qu'en dise la base ; jamais sur le titre officiel repris dans l'objet des questions.
  // Une lettre : le bloc de signature vient de la carte de l'entreprise ; une carte sans signataire, fonction, téléphone ou
  // e-mail donnerait une signature vide (S3).
  const carte = draft.kind === "prise_de_contact" ? refusCarteAuDepart(draft.companies as unknown as FicheCarte, "email") : null;
  if (carte) return { error: carte };
  const crochets = refusDesCrochets(textesQuiPartent(draft.kind, "email", draft.content as unknown as OfferContent), signatureBlock(draft.companies));
  if (crochets) return { error: crochets };

  const reserveLe = new Date().toISOString();
  // L'état lu au départ, gardé à part : la réservation ne prend que si l'offre l'a encore (statut ET date d'envoi, nulle ou
  // non : une offre déjà partie puis remise en « Prêt » à la main garde sa date et peut repartir), et c'est lui que l'échec
  // remet.
  const avant = { status: draft.status, sent_at: draft.sent_at, send_error: draft.send_error };
  const memeDate = <T extends { is: (c: "sent_at", v: null) => T; eq: (c: "sent_at", v: string) => T }>(q: T) =>
    avant.sent_at === null ? q.is("sent_at", null) : q.eq("sent_at", avant.sent_at);
  const memeErreur = <T extends { is: (c: "send_error", v: null) => T; eq: (c: "send_error", v: string) => T }>(q: T) =>
    avant.send_error === null ? q.is("send_error", null) : q.eq("send_error", avant.send_error);
  {
    // Le renvoi a son verrou : une nouvelle date de réservation, posée seulement si l'offre a encore la date et la marque
    // (ou l'erreur) lues au départ. Deux renvois lancés ensemble : le second ne trouve plus l'ancienne date, rien ne part.
    // Un premier envoi garde aussi l'erreur lue (jamais la marque, refusée plus haut) : une marque posée entre-temps fait
    // refuser la réservation.
    // Et toujours la même date de modification que celle lue ici, au début de CET envoi (pas celle d'un onglet) : ce qui part
    // est le texte et le destinataire lus et vérifiés plus haut, jamais une lettre complétée ou corrigée entre-temps.
    const reservation = renvoi
      ? memeErreur(
          memeDate(supabase.from("offer_drafts").update({ sent_at: reserveLe, send_error: ENVOI_EN_COURS }).eq("id", draftId).eq("status", "envoye").eq("updated_at", draft.updated_at)),
        )
      : null;
    // Un premier envoi : la formule d'appel et la politesse de l'e-mail qui part, gardées dans l'écriture qui le dit parti
    // (depart.ts ; une base sans les colonnes : la même écriture sans elles).
    const premier = (plus: { depart_appel?: string; depart_politesse?: string }) =>
      memeErreur(
        memeDate(
          supabase
            .from("offer_drafts")
            .update({ status: "envoye", sent_at: reserveLe, send_error: ENVOI_EN_COURS, ...plus })
            .eq("id", draftId)
            .in("status", ["brouillon", "pret"])
            .eq("updated_at", draft.updated_at),
        ),
      ).select("id");
    const { data: reserve, error: reserveError } = reservation ? await reservation.select("id") : await premier(departAEcrire(draft, "email"));
    if (reserveError) return { error: "Enregistrement impossible : réessayez. Rien n'est parti." };
    if (!reserve?.length) {
      const { data: actuel } = await supabase.from("offer_drafts").select("status, send_error, sent_at").eq("id", draftId).maybeSingle();
      if (!actuel) return { error: `${cetteLettre(draft.kind)} a été retirée entre-temps : rien n'est parti.` };
      if (etatEnvoi(actuel) === "en_cours") return { error: "Un envoi de cette offre est déjà en cours : rien n'est reparti." };
      if (actuel.status === "envoye" && !renvoi) return { error: envoiEnSuspens(actuel) ? "Un envoi de cette offre est déjà en cours : rien n'est reparti." : `${cetteLettre(draft.kind)} est déjà partie.` };
      return { error: LETTRE_CHANGEE };
    }
  }
  try {
    await envoyer(draft.company_id, { to: draft.recipient_email, ...email });
  } catch (e) {
    const message = (e as Error).message;
    // Erreur survenue après que le serveur d'envoi a peut-être reçu l'e-mail (src/mail/send.ts, momentDeLErreur) : la marque
    // reste (« Envoi non confirmé », avec « Oui, il est parti » ou « Renvoyer ») ; jamais un second envoi sans vérifier.
    if ((e as { moment?: unknown }).moment === "incertain") {
      console.error("Envoi d'une offre : erreur après l'envoi possible, marque gardée", { draftId });
      // La date de relance choisie à l'envoi est gardée sur la réservation : « Oui, il est parti » la retrouve (une date déjà
      // posée reste, recordSent). Seulement notre réservation (sa date, sa marque).
      if (choisie.date) {
        await supabase.from("offer_drafts").update({ next_action_on: choisie.date }).eq("id", draftId).eq("sent_at", reserveLe).eq("send_error", ENVOI_EN_COURS);
      }
      return { error: ENVOI_INCERTAIN };
    }
    // Rien n'est parti : la réservation est relâchée (seulement la nôtre, reconnue à sa marque et à sa date). Un renvoi d'une
    // offre dont le premier envoi n'est pas confirmé garde la marque : aucun des deux envois n'est confirmé.
    const gardeMarque = renvoi && avant.send_error === ENVOI_EN_COURS;
    const relache = renvoi
      ? supabase
          .from("offer_drafts")
          .update({ sent_at: avant.sent_at, send_error: gardeMarque ? ENVOI_EN_COURS : message })
          .eq("id", draftId)
          .eq("sent_at", reserveLe)
          .eq("send_error", ENVOI_EN_COURS)
      : supabase.from("offer_drafts").update({ status: avant.status, sent_at: avant.sent_at, send_error: message }).eq("id", draftId).eq("sent_at", reserveLe);
    const { data: relachee, error: relacheError } = await relache.select("id");
    if (relacheError || !relachee?.length) {
      console.error("Envoi d'une offre : échec, réservation non relâchée", { draftId, code: relacheError?.code ?? null });
      return {
        error: `Envoi impossible : ${message}. L'offre n'a pas pu être remise en l'état : elle peut s'afficher « Envoi non confirmé ». Vérifiez-la avant de renvoyer.`,
      };
    }
    if (gardeMarque) {
      console.error("Envoi d'une offre : renvoi impossible, le premier envoi reste non confirmé", { draftId });
      return { error: `Envoi impossible : ${message}. L'offre reste « Envoi non confirmé » : vérifiez la copie dans votre boîte avant de réessayer.` };
    }
    // L'adresse refusée par le serveur (src/mail/send.ts) : la lettre n'est pas partie, et la suite pour une lettre.
    if ((e as { adresseRefusee?: unknown }).adresseRefusee === true) return { error: `${message} Corrigez l'adresse ou passez par la poste.` };
    return { error: `Envoi impossible : ${message}` };
  }
  const noteLe = await recordSent(supabase, draftId, draft, { apresEnvoi: reserveLe }, { proposee: relanceProposee("app", draft.projects), choisie: choisie.date });
  if (!noteLe) {
    console.error("Envoi d'une offre : e-mail parti, enregistrement impossible", { draftId });
    return { error: `L'e-mail est parti à ${draft.recipient_email}, mais l'envoi n'a pas pu être noté : l'offre a peut-être été retirée entre-temps. Vérifiez ce chantier.` };
  }
  return { message: `Envoyé à ${draft.recipient_email}.` };
}

/**
 * « Oui, il est parti » pour une offre dont l'envoi n'a jamais été confirmé (la copie est dans la boîte de l'entreprise) :
 * l'envoi est noté à la date de la réservation (la marque s'efface, le suivi démarre). Refusé pendant un envoi en cours
 * (moins de cinq minutes) et pour une offre qui ne porte plus la marque.
 */
export async function confirmerEnvoi(supabase: SupabaseClient<Database>, draftId: string): Promise<{ error?: string; message?: string }> {
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("status, sent_at, send_error, outcome, next_action_on, projects(kind, offer_deadline, inquiry_end)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Offre introuvable." };
  const etat = etatEnvoi(draft);
  if (etat === "en_cours") return { error: "L'envoi est encore en cours : attendez quelques minutes avant de confirmer." };
  if (etat !== "non_confirme" || !draft.sent_at) return { error: "Cette offre n'attend plus de confirmation : rechargez la page." };
  // La relance se compte depuis la réservation, qui reste la date d'envoi.
  const proposee = relanceProposee("app", draft.projects, todayZurich(), todayZurich(new Date(draft.sent_at)));
  const noteLe = await recordSent(supabase, draftId, draft, { reserveLe: draft.sent_at }, { proposee });
  if (!noteLe) return { error: "Cette offre n'attend plus de confirmation : rechargez la page." };
  return { message: "Envoi noté." };
}

/**
 * Envoi noté sans passer par l'application (messagerie du patron, « Oui, il est parti ») : mêmes écritures que
 * sendSavedDraft après l'e-mail. L'appelant vérifie d'abord draftSendBlocker.
 */
export async function recordDraftSent(
  supabase: SupabaseClient<Database>,
  draftId: string,
  relance?: string | null,
): Promise<{ error?: string; message?: string }> {
  const choisie = relanceChoisie(relance);
  if ("error" in choisie) return { error: choisie.error };
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("kind, channel, content, recipient_name, recipient_civilite, outcome, next_action_on, projects(kind, offer_deadline, inquiry_end, commune)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { error: "Lettre ou offre introuvable : rechargez la page." };
  // Partie depuis la messagerie du patron (l'e-mail), ou par la poste : les formules de ce qui est parti.
  const depart = departAEcrire(draft, draft.channel === "courrier" ? "lettre" : "email");
  const nextActionOn = await recordSent(supabase, draftId, draft, "ouvert", { proposee: relanceProposee("messagerie", draft.projects), choisie: choisie.date }, depart);
  if (!nextActionOn) return { error: `Enregistrement impossible : ${cetteLettre(draft.kind).toLowerCase()} est peut-être déjà notée comme partie.` };
  const day = shortDate(nextActionOn) ?? nextActionOn;
  return { message: `Envoi noté. Prochaine action le ${day}${day.endsWith(".") ? "" : "."}` };
}
