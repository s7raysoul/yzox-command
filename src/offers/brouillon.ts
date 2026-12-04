import { refusNePlusContacter } from "@/architects/ne-plus-contacter";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { UUID_RE, isEmail } from "@/lib/validation";
import { PAS_PAR_EMAIL } from "./canal";
import type { OfferContent } from "./draft";
import { commonMessageBlocker, confirmerEnvoi, sendSavedDraft, type Transport } from "./send";
import { ENVOI_EN_COURS, envoiNonConfirme, etatEnvoi } from "./texte-envoi";
import { LETTRE_CHANGEE_EDITEUR, memeInstant, type EtatLu } from "./etat-lu";
import { dateEncorePrevue, relanceProposee } from "./relance";
import { empreinteLettre } from "./empreinte";
import { lirePieces } from "./pieces";
import { decisionPour, type LigneTri } from "@/triage/decisions-lues";

// Le cœur des actions de l'éditeur d'une offre (enregistrer, envoyer, écarter) et des deux gestes du bandeau (« Renvoyer »,
// « Oui, il est parti »), sans Next : les actions serveur (projets/[id]/offre/actions.ts) les appellent puis revalident les
// pages ; les tests les appellent avec un faux client et un faux transport. Aucune écriture, ni aucun envoi, sur une offre qui
// porte la marque d'envoi : seuls les deux gestes du bandeau la tranchent.

type Client = SupabaseClient<Database>;
type Etat = { error?: string; message?: string; lu?: EtatLu } | null;

const EDITABLE_TEXT = ["email_subject", "email_body", "cover_letter", "approach", "references_intro", "follow_up"] as const;
const STATUSES = ["brouillon", "pret", "envoye"];

/**
 * Refus d'écrire sur une offre marquée (envoi en cours ou non confirmé), quel que soit son statut ; null : rien ne s'y
 * oppose. Le message renvoie aux deux gestes du bandeau.
 */
export function refusMarquee(d: { status: string; send_error: string | null; sent_at: string | null }): string | null {
  if (d.send_error !== ENVOI_EN_COURS) return null;
  return etatEnvoi({ ...d, status: "envoye" }) === "en_cours"
    ? "Un envoi de cette offre est en cours : attendez qu'il se termine, rien n'est modifié."
    : "Envoi non confirmé : vérifiez la copie dans votre boîte, puis répondez « Oui, il est parti » ou « Renvoyer » plus haut. Rien n'est modifié.";
}

export const POSTEE = "Cette lettre est postée : elle ne se modifie plus.";
/** Une lettre par la poste au courrier à poster : l'ancien éditeur ne la corrige plus (comme « Corriger le texte »). */
export const AU_COURRIER_CORRIGER = "Cette lettre est au courrier à poster : retirez-la du courrier pour la corriger.";
const CHANGEE = "Cette offre a changé depuis l'ouverture de cette page : rechargez.";
export { LETTRE_CHANGEE_EDITEUR };
const PARTIE = "Cette offre vient de partir : rechargez la page.";
const DISPARUE = "Cette offre n'existe plus (le chantier a été remis à trier entre-temps) : rien n'est enregistré.";

/** Pourquoi une écriture conditionnelle n'a touché aucune ligne : l'offre a disparu, ou elle a changé (un envoi, une retouche). */
async function pourquoiRien(supabase: Client, draftId: string, siChangee: string) {
  const { data } = await supabase.from("offer_drafts").select("id").eq("id", draftId).maybeSingle();
  return data ? siChangee : DISPARUE;
}

/** L'offre est-elle partie (ou en train de partir) depuis l'état lu par l'éditeur ? Une date d'envoi neuve ou un statut « envoyé ». */
function partieDepuis(lu: EtatLu, d: { status: string; sent_at: string | null }) {
  return (d.status === "envoye" && lu.statut !== "envoye") || (d.sent_at !== null && !memeInstant(lu.envoyeLe, d.sent_at));
}

/** La date d'envoi lue au départ, gardée par l'écriture. */
function memeDate<T extends { is: (c: "sent_at", v: null) => T; eq: (c: "sent_at", v: string) => T }>(q: T, sentAt: string | null) {
  return sentAt === null ? q.is("sent_at", null) : q.eq("sent_at", sentAt);
}

/** La marque lue au départ, gardée par l'écriture : une marque posée entre-temps (un envoi parti d'ailleurs) fait refuser. */
function memeErreur<T extends { is: (c: "send_error", v: null) => T; eq: (c: "send_error", v: string) => T }>(q: T, sendError: string | null) {
  return sendError === null ? q.is("send_error", null) : q.eq("send_error", sendError);
}

/** Enregistre le brouillon ; avec intent=send (ou resend), l'envoie ensuite depuis l'adresse de l'entreprise. */
export async function enregistrerBrouillon(
  supabase: Client,
  draftId: string,
  formData: FormData,
  { envoyer }: { envoyer?: Transport } = {},
): Promise<{ resultat: Etat; projectId: string | null }> {
  if (!UUID_RE.test(draftId)) return { resultat: { error: "Lettre ou offre introuvable : rechargez la page." }, projectId: null };
  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("project_id, company_id, kind, channel, content, status, sent_at, send_error, outcome, next_action_on, recipient_email, updated_at, projects(kind, offer_deadline, inquiry_end)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft) return { resultat: { error: DISPARUE }, projectId: null };
  const marquee = refusMarquee(draft);
  if (marquee) return { resultat: { error: marquee }, projectId: null };
  // L'état lu à l'ouverture de l'éditeur (statut, date d'envoi ; src/offers/etat-lu.ts) : un ancien onglet ne remet jamais
  // « Prêt » une offre partie depuis, ni ne la refait partir. Champs absents ou faux : refusé de même.
  const statutLu = formData.get("statut_lu");
  const envoyeLu = formData.get("envoye_le");
  if (typeof statutLu !== "string" || typeof envoyeLu !== "string") return { resultat: { error: CHANGEE }, projectId: null };
  if (statutLu !== draft.status || !memeInstant(envoyeLu || null, draft.sent_at)) {
    return { resultat: { error: partieDepuis({ statut: statutLu, envoyeLe: envoyeLu || null }, draft) ? PARTIE : CHANGEE }, projectId: null };
  }
  // Le texte, le destinataire et la façon de partir lus par l'onglet (empreinte) : une lettre complétée par la carte ou corrigée
  // ailleurs depuis l'ouverture n'est jamais remise à l'ancien texte. Champ absent : refusé de même.
  const empreinteLue = formData.get("contenu_lu");
  if (typeof empreinteLue !== "string" || empreinteLue !== empreinteLettre(draft)) {
    return { resultat: { error: LETTRE_CHANGEE_EDITEUR }, projectId: draft.project_id };
  }
  const intent = formData.get("intent");
  const sending = intent === "send" || intent === "resend";
  // « Renvoyer » n'est demandé que par un éditeur ouvert sur un brouillon déjà parti. Un ancien onglet ouvert avant l'envoi
  // demande « send » : rien n'est écrit (son statut rouvrirait le brouillon) et rien ne repart.
  const resend = intent === "resend" && Boolean(draft.sent_at);
  if (intent === "send" && draft.sent_at) return { resultat: { error: `${draft.kind === "offre" ? "Cette offre" : "Cette lettre"} est déjà partie : rechargez la page pour la voir.` }, projectId: null };
  // Lettre par la poste ou par téléphone (accord du 16.11.2026) : jamais d'e-mail, rien n'est écrit avant de le dire.
  const horsEmail = Boolean(draft.channel) && draft.channel !== "email";
  if (sending && horsEmail) return { resultat: { error: PAS_PAR_EMAIL }, projectId: null };
  const courrier = draft.kind === "prise_de_contact" && draft.channel === "courrier";
  // Une lettre par la poste déjà postée ne se modifie plus : ni son statut ni son texte (elle resterait datée, mais sortirait
  // du suivi et reviendrait à poster une seconde fois).
  if (courrier && draft.sent_at) return { resultat: { error: POSTEE }, projectId: null };
  // Au courrier à poster (prête, peut-être déjà imprimée) : elle ne se corrige pas (la même règle que « Corriger le texte » et
  // « Refaire avec l'IA ») ; on la retire d'abord du courrier. Sinon le papier imprimé et la lettre gardée ne diraient plus pareil.
  if (courrier && draft.status === "pret") return { resultat: { error: AU_COURRIER_CORRIGER }, projectId: null };
  const recipient = String(formData.get("recipient_email") ?? "").trim() || null;
  if (recipient && !isEmail(recipient)) return { resultat: { error: "L'adresse du destinataire n'est pas valide." }, projectId: null };

  const content = { ...(draft.content as unknown as OfferContent) };
  for (const field of EDITABLE_TEXT) {
    const value = formData.get(field);
    if (typeof value === "string") content[field] = value.trim();
  }
  // Lot 8 : les pièces à joindre, quand le formulaire les envoie (« Corriger le texte » de la page de l'offre) ; absentes, elles
  // ne changent pas. Seulement pour une offre.
  const pieces = draft.kind === "offre" ? lirePieces(formData.get("documents_checklist"), Array.isArray(content.documents_checklist) ? content.documents_checklist : []) : undefined;
  if (pieces && "error" in pieces) return { resultat: { error: pieces.error }, projectId: null };
  if (pieces) content.documents_checklist = pieces.pieces;
  const questions = formData.get("questions");
  if (typeof questions === "string") {
    content.questions = questions
      .split("\n")
      .map((q) => q.trim())
      .filter(Boolean);
  }
  // Statut absent (« Corriger le texte » d'un autre écran) : celui de la lettre reste.
  const formStatus = formData.has("status") ? String(formData.get("status")) : draft.status;
  // Un brouillon jamais parti qu'on envoie reste ouvert jusqu'à l'e-mail : draft_readiness le juge avant l'envoi.
  const statusDemande = STATUSES.includes(formStatus) ? (sending && !draft.sent_at && formStatus === "envoye" ? "pret" : formStatus) : "brouillon";
  // Une lettre par la poste n'est « prête » que par « Mettre au courrier à poster » (refusCourrier), et ne se note partie que
  // par « Oui, postée » : l'éditeur l'enregistre toujours en brouillon. Retouchée alors qu'elle était au courrier, elle en sort.
  const status = courrier && !draft.sent_at ? "brouillon" : statusDemande;
  const sortieDuCourrier = courrier && draft.status === "pret" && status === "brouillon";
  // Marqué « Envoyé » à la main (messagerie personnelle, dépôt sur simap) : le suivi commercial démarre aussi, avec sa
  // prochaine action comme pour un envoi depuis l'application.
  const now = new Date().toISOString();
  const markedSent = !sending && status === "envoye" && !draft.sent_at;
  if (markedSent) {
    const blocker = await commonMessageBlocker(supabase, draft.project_id, draft.company_id);
    if (blocker) return { resultat: { error: blocker }, projectId: null };
  }
  // La même règle de relance que tous les envois (src/offers/relance.ts) : dix jours, la veille de la fin de l'enquête ou du
  // délai d'offre quand elle tombe avant, jamais avant demain ; une date déjà prévue reste.
  const via = draft.channel === "telephone" ? "telephone" : "messagerie";
  const nextAction = dateEncorePrevue(draft.next_action_on) ? {} : { next_action_on: relanceProposee(via, draft.projects) };
  // Destinataire absent du formulaire (une lettre par la poste, ou « Corriger le texte » d'un autre écran) : il ne change pas.
  const garderEmail = !formData.has("recipient_email");
  // G1 : l'e-mail changé à la main ici (effacé compris) est un destinataire corrigé à la main (destinataire_corrige_le,
  // 20261116250000), pour une prise de contact comme pour une offre (même règle que « Modifier ») : le report du matin ne le
  // remet jamais, « Régénérer » le garde.
  const corrigeALaMain = !garderEmail && (recipient ?? null) !== ((draft.recipient_email as string | null) ?? null);

  const { data: ecrit, error } = await memeDate(
    supabase
      .from("offer_drafts")
      .update({
        content: content as unknown as NonNullable<Json>,
        status,
        ...(garderEmail ? {} : { recipient_email: recipient }),
        ...(corrigeALaMain ? { destinataire_corrige_le: now } : {}),
        ...(markedSent ? { sent_at: now, ...(draft.outcome ? {} : { outcome: "en_attente", outcome_updated_at: now }), ...nextAction } : {}),
      })
      .eq("id", draftId)
      .eq("status", draft.status)
      // Et toujours la lettre lue ici : une écriture d'ailleurs entre la lecture et l'écriture (le report de la carte, une
      // correction du destinataire) n'est pas écrasée.
      .eq("updated_at", draft.updated_at),
    draft.sent_at,
  )
    // Jamais sur une offre marquée entre la lecture et l'écriture (un envoi parti d'ailleurs).
    .or(`send_error.is.null,send_error.neq."${ENVOI_EN_COURS}"`)
    .select("id, status, sent_at");
  // Un destinataire marqué « ne plus contacter » : le message de la base, tel quel (YZ020).
  if (error) return { resultat: { error: refusNePlusContacter(error) ?? "Enregistrement impossible." }, projectId: null };
  if (!ecrit?.length) return { resultat: { error: await pourquoiRien(supabase, draftId, CHANGEE) }, projectId: draft.project_id };
  // Le nouvel état écrit par cet onglet (son statut a pu changer : Brouillon ↔ Prêt ; son texte, son destinataire) : l'éditeur
  // le renverra ensuite.
  const luEcrit: EtatLu = {
    statut: String(ecrit[0].status),
    envoyeLe: (ecrit[0].sent_at as string | null) ?? null,
    empreinte: empreinteLettre({ content, recipient_email: garderEmail ? draft.recipient_email : recipient, channel: draft.channel }),
  };
  if (!sending) {
    const message = sortieDuCourrier ? "Enregistré. La lettre a quitté le courrier à poster : remettez-la au courrier une fois relue." : "Enregistré.";
    return { resultat: { message, lu: luEcrit }, projectId: draft.project_id };
  }

  // Envoi, uniquement sur action explicite de l'utilisateur (bouton « Valider et envoyer », ou « Renvoyer » s'il est déjà parti).
  const resultat = await sendSavedDraft(supabase, draftId, { resend, ...(envoyer ? { envoyer } : {}) });
  if (!resultat.error) return { resultat, projectId: draft.project_id };
  // Envoi refusé ou raté : si l'offre est restée telle que cet onglet l'a écrite (rien n'est parti, réservation relâchée),
  // l'éditeur garde cet état et le prochain essai passe ; sinon (parti, ou en suspens) il est refusé.
  const { data: apres } = await supabase.from("offer_drafts").select("status, sent_at, send_error").eq("id", draftId).maybeSingle();
  const intacte = apres && apres.send_error !== ENVOI_EN_COURS && apres.status === luEcrit.statut && memeInstant(apres.sent_at, luEcrit.envoyeLe);
  return { resultat: intacte ? { ...resultat, lu: luEcrit } : resultat, projectId: draft.project_id };
}

/**
 * Pourquoi une offre ne s'écarte pas, en disant vrai : disparue, envoi en cours ou non confirmé, déjà partie, déjà écartée ;
 * null : elle est encore ouverte.
 */
/** Refus d'écarter une offre déposée (offre_deposer) : le dépôt se retire d'abord (offre_retirer_depot). */
export const OFFRE_DEPOSEE_ECARTER = "L'offre de cette entreprise est déposée : retirez d'abord le dépôt.";

function refusEcarter(d: { status: string; sent_at: string | null; send_error: string | null; depose_le?: string | null } | null): string | null {
  if (!d) return DISPARUE;
  if (d.depose_le) return OFFRE_DEPOSEE_ECARTER;
  const marquee = refusMarquee(d);
  if (marquee) return marquee;
  if (d.status === "ignore") return "Déjà écartée.";
  if (d.status === "envoye") return "Cette offre est déjà partie : elle ne s'écarte pas.";
  return null;
}

/** Écarte un brouillon (il quitte « À valider » sans être envoyé) ; jamais une offre marquée. */
export async function ecarterBrouillon(supabase: Client, draftId: string): Promise<Etat> {
  if (!UUID_RE.test(draftId)) return { error: "Lettre ou offre introuvable : rechargez la page." };
  const { data: draft } = await supabase.from("offer_drafts").select("status, sent_at, send_error, depose_le").eq("id", draftId).maybeSingle();
  const avant = refusEcarter(draft);
  if (avant || !draft) return { error: avant ?? DISPARUE };
  // Seulement un brouillon encore ouvert : jamais une offre partie, déjà écartée ou déposée entre-temps.
  const { data, error } = await memeErreur(
    supabase.from("offer_drafts").update({ status: "ignore" }).eq("id", draftId).in("status", ["brouillon", "pret"]).is("depose_le", null),
    draft.send_error,
  ).select("id");
  if (error) return { error: "Impossible de la mettre de côté : réessayez." };
  if (data?.length) return { message: "Écarté." };
  // Rien d'écrit : on relit l'offre pour dire ce qui s'est vraiment passé entre-temps.
  const { data: apres } = await supabase.from("offer_drafts").select("status, sent_at, send_error, depose_le").eq("id", draftId).maybeSingle();
  return { error: refusEcarter(apres) ?? CHANGEE };
}

export const CHANTIER_ECARTE = "Ce chantier est écarté pour cette entreprise : gardez-le d'abord.";

/**
 * Reprendre une lettre mise de côté (lot 8, point 6 : « Annuler » après « Ne pas l'envoyer ») : elle retrouve le statut qu'elle
 * avait (brouillon ou prête), seulement si elle est toujours mise de côté et n'est jamais partie. Rien ne part.
 */
export async function reprendreBrouillon(supabase: Client, draftId: string, statutAvant: string): Promise<Etat> {
  if (!UUID_RE.test(draftId)) return { error: "Lettre ou offre introuvable : rechargez la page." };
  const statut = statutAvant === "pret" ? "pret" : "brouillon";
  // Le Tri a écarté ce chantier pour cette entreprise (ou ne l'a gardé que pour d'autres) : la lettre ne revient pas, sinon le
  // rail la dirait « Gardé » contre la décision. Une lecture manquée : rien n'est repris.
  const { data: lettre } = await supabase.from("offer_drafts").select("project_id, company_id").eq("id", draftId).maybeSingle();
  if (!lettre) return { error: "Lettre ou offre introuvable : rechargez la page." };
  const { data: tri, error: erreurTri } = await supabase.from("project_company_triage").select("project_id, company_id, decision, cochees").eq("project_id", lettre.project_id);
  if (erreurTri) return { error: "Lecture de la décision impossible. Réessayez." };
  const decision = decisionPour((tri ?? []) as LigneTri[], lettre.company_id)?.decision;
  if (decision === "ecarter" || decision === "non_retenue") return { error: CHANTIER_ECARTE };
  const { data, error } = await supabase.from("offer_drafts").update({ status: statut }).eq("id", draftId).eq("status", "ignore").is("sent_at", null).select("id");
  if (error) return { error: "Impossible de reprendre cette lettre. Réessayez." };
  if (!data?.length) return { error: "Cette lettre n'est plus mise de côté : rechargez la page." };
  return { message: "Lettre reprise." };
}

/** Une offre dont l'envoi n'a jamais été confirmé (marque restée plus de cinq minutes) : son chantier, ou null sinon. */
async function nonConfirmee(supabase: Client, draftId: string) {
  if (!UUID_RE.test(draftId)) return null;
  const { data } = await supabase.from("offer_drafts").select("project_id, status, send_error, sent_at").eq("id", draftId).maybeSingle();
  return data && envoiNonConfirme(data) ? data.project_id : null;
}

const PLUS_EN_ATTENTE = "Cette offre n'attend plus de confirmation : rechargez la page.";
const ENCORE_EN_COURS = "L'envoi est encore en cours : attendez quelques minutes, rien n'est reparti.";

/** Pourquoi le geste du bandeau est refusé : pendant l'envoi (moins de cinq minutes), ou plus rien à confirmer. */
async function refusBandeau(supabase: Client, draftId: string) {
  if (!UUID_RE.test(draftId)) return PLUS_EN_ATTENTE;
  const { data } = await supabase.from("offer_drafts").select("status, send_error, sent_at").eq("id", draftId).maybeSingle();
  return data && etatEnvoi(data) === "en_cours" ? ENCORE_EN_COURS : PLUS_EN_ATTENTE;
}

/** « Renvoyer » une offre dont l'envoi n'a pas été confirmé : l'e-mail repart tel qu'il est enregistré. */
export async function renvoyerNonConfirmee(supabase: Client, draftId: string, { envoyer }: { envoyer?: Transport } = {}): Promise<{ resultat: Etat; projectId: string | null }> {
  const projectId = await nonConfirmee(supabase, draftId);
  if (!projectId) return { resultat: { error: await refusBandeau(supabase, draftId) }, projectId: null };
  return { resultat: await sendSavedDraft(supabase, draftId, { resend: true, ...(envoyer ? { envoyer } : {}) }), projectId };
}

/** « Oui, il est parti » (la copie est dans la boîte) : l'envoi est noté à la date de la réservation, la marque s'efface. */
export async function confirmerNonConfirmee(supabase: Client, draftId: string): Promise<{ resultat: Etat; projectId: string | null }> {
  const projectId = await nonConfirmee(supabase, draftId);
  if (!projectId) return { resultat: { error: await refusBandeau(supabase, draftId) }, projectId: null };
  return { resultat: await confirmerEnvoi(supabase, draftId), projectId };
}
