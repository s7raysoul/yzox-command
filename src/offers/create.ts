import { AU_COURRIER, refusDeRefaire } from "./refaire";
import { refusNePlusContacter } from "@/architects/ne-plus-contacter";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { validDocuments } from "@/documents/expiring";
import type { Database, Json } from "@/lib/database.types";
import { resolveRecipient } from "@/contacts/resolve";
import { decisionPour, type LigneTri } from "@/triage/decisions-lues";
import { colonnesDestinataire } from "./canal";
import { draftOffer, type OfferKind } from "./draft";
import { memeTexte } from "./empreinte";
import { jamaisTouchee } from "./reecriture";
import { ENVOI_EN_COURS, etatEnvoi } from "./texte-envoi";

/** Destinataire proposé : l'adjudicateur pour une offre, l'e-mail connu de l'architecte pour une prise de contact. */
export function recipientFor(
  kind: OfferKind,
  project: { contact_email: string | null; architects: { email: string | null; ne_plus_contacter?: boolean | null } | null },
) {
  if (kind === "offre") return project.contact_email;
  // « Ne plus contacter » : jamais l'e-mail d'un architecte marqué (la base refuserait la lettre : YZ020).
  return project.architects?.ne_plus_contacter === true ? null : (project.architects?.email ?? null);
}

type DraftOptions = {
  /** Préparation automatique : un brouillon existant (envoyé ou non) n'est jamais remplacé. */
  onlyNew?: boolean;
  /** Régénération confirmée par l'utilisateur : remplace aussi un message déjà envoyé, suivi compris. */
  replaceSent?: boolean;
  /** La rédaction par l'IA (les tests en passent une fausse : aucun appel réel). */
  rediger?: typeof draftOffer;
  /**
   * « Refaire avec l'IA » (lot 8, point 4) : seulement une lettre ou une offre encore ouverte (refusDeRefaire), vérifié avant la
   * rédaction ET dans l'écriture (ni déposée, ni partie, ni mise de côté, ni au courrier à poster entre-temps : rien n'est
   * remplacé). Le suivi d'avant l'envoi (« Personne n'a répondu » et sa date de rappel) est gardé.
   */
  refaire?: boolean;
  /**
   * Lettre lancée par « Garder » : enregistrée seulement si le chantier est encore gardé pour cette entreprise, vérifié avant la
   * rédaction, avant l'écriture et juste après (un « Annuler » pendant la rédaction l'arrête : aucune lettre ne reste après coup).
   */
  siGarde?: boolean;
  /**
   * Réécriture au « Garder » d'une lettre jamais modifiée de l'ancienne version (décision du patron du 16.11.2026) : seulement si
   * elle existe, n'a jamais été touchée (jamaisTouchee) et porte encore la date d'enregistrement lue au geste (updatedAt) ;
   * l'écriture elle-même ne passe que si cette date n'a pas bougé pendant la rédaction. Sinon rien (skipped).
   */
  reecrire?: { updatedAt: string };
};

/** Le chantier est-il gardé pour cette entreprise (sa décision, sinon celle de tout le chantier) ? Une lecture manquée : non. */
export async function gardePourEntreprise(supabase: SupabaseClient<Database>, projectId: string, companyId: string): Promise<boolean> {
  const { data, error } = await supabase.from("project_company_triage").select("project_id, company_id, decision, cochees").eq("project_id", projectId);
  if (error) return false;
  return decisionPour((data ?? []) as LigneTri[], companyId)?.decision === "garder";
}

/**
 * Refus de régénérer une offre qui porte la marque d'envoi (le texte doit rester celui qui part, ou est peut-être parti) :
 * pendant les cinq premières minutes, attendre la fin de l'envoi ; ensuite, trancher d'abord par les gestes du bandeau.
 */
/** « Régénérer » : le patron a retouché le texte pendant la rédaction : il n'est jamais remplacé en silence. */
export const TEXTE_RETOUCHE = "Le texte de cette lettre a été modifié pendant la rédaction : rien n'est remplacé. Relancez « Régénérer » si vous voulez un nouveau texte.";

export const REFUS_EN_COURS = "Un envoi de cette offre est en cours : attendez qu'il se termine avant de la régénérer.";
export const REFUS_NON_CONFIRME =
  "L'envoi de cette offre n'est pas confirmé : elle ne se régénère pas. Répondez d'abord « Oui, il est parti » ou « Renvoyer » sur sa page.";

/** Rédige (ou remplace) le brouillon d'un projet pour une entreprise et l'enregistre. */
export async function createDraft(
  supabase: SupabaseClient<Database>,
  projectId: string,
  companyId: string,
  userId: string | null,
  { onlyNew = false, replaceSent = false, rediger = draftOffer, siGarde = false, reecrire, refaire = false }: DraftOptions = {},
): Promise<{ error?: string; skipped?: boolean; id?: string; reecrite?: boolean }> {
  const { data: existing, error: existingError } = await supabase
    .from("offer_drafts")
    .select("*")
    .eq("project_id", projectId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (existingError) return { error: "Lecture de la lettre existante impossible : réessayez." };
  // Réécriture : seulement la lettre lue au geste, jamais touchée depuis ; dans le doute, rien.
  if (reecrire && (!existing || existing.updated_at !== reecrire.updatedAt || !jamaisTouchee(existing))) return { skipped: true };
  if (existing && onlyNew && !reecrire) return { skipped: true };
  if (refaire) {
    const non = refusDeRefaire(existing ?? null, false);
    if (non) return { error: non };
  }
  if (siGarde && !(await gardePourEntreprise(supabase, projectId, companyId))) return { skipped: true };
  if (existing?.send_error === ENVOI_EN_COURS) {
    return { error: etatEnvoi({ ...existing, status: "envoye" }) === "en_cours" ? REFUS_EN_COURS : REFUS_NON_CONFIRME };
  }
  if (existing?.status === "envoye" && !replaceSent) return { error: "Ce message a déjà été envoyé : il n'est pas remplacé." };
  // Une lettre par la poste déjà postée ne se régénère pas (son texte est celui qui est parti).
  if (existing?.channel === "courrier" && existing.sent_at) return { error: "Cette lettre est postée : elle ne se régénère pas." };
  // Au courrier à poster (prête, peut-être imprimée) : « Régénérer » de l'ancien éditeur suit la règle de « Refaire avec l'IA ».
  if (existing?.kind === "prise_de_contact" && existing.channel === "courrier" && existing.status === "pret" && !existing.sent_at) return { error: AU_COURRIER };

  const [{ data: project }, { data: company }, { data: analysis }, { data: match }, { data: dossier }, documents] = await Promise.all([
    supabase.from("projects").select("*, architects(email, phone, address, ne_plus_contacter)").eq("id", projectId).maybeSingle(),
    supabase.from("companies").select("*").eq("id", companyId).maybeSingle(),
    supabase.from("project_analyses").select("summary").eq("project_id", projectId).maybeSingle(),
    supabase.from("project_matches").select("reason").eq("project_id", projectId).eq("company_id", companyId).maybeSingle(),
    supabase.from("tender_dossiers").select("status, extraction").eq("project_id", projectId).maybeSingle(),
    validDocuments(supabase, companyId),
  ]);
  if (!project || !company) return { error: "Projet ou entreprise introuvable." };

  const kind = project.kind === "appel_offres" ? "offre" : "prise_de_contact";
  try {
    const result = await rediger({
      kind,
      project,
      company,
      analysisSummary: analysis?.summary ?? null,
      matchReason: match?.reason ?? null,
      dossierFiche: dossier?.status === "done" ? dossier.extraction : null,
      // Attestations valables du dossier administratif : l'IA les coche dans la liste des pièces de l'offre.
      documents: kind === "offre" ? documents : undefined,
    });
    const ligne = {
      project_id: projectId,
      company_id: companyId,
      kind,
      status: "brouillon",
      content: result.content as unknown as NonNullable<Json>,
      model: result.model,
      input_tokens: result.usage.input,
      output_tokens: result.usage.output,
      created_by: userId,
      recipient_email: recipientFor(kind, project),
      sent_at: null,
      send_error: null,
      // Un brouillon régénéré repart de zéro, suivi commercial compris.
      outcome: null,
      outcome_amount: null,
      outcome_note: null,
      next_action_on: null,
      outcome_updated_at: null,
      replied_at: null,
      quoted_at: null,
      // Un brouillon régénéré redevient un envoi individuel, détaché d'un message commun.
      contact_id: null,
      group_member: false,
      // Un brouillon régénéré n'est parti par aucun canal.
      sent_via: null,
      // Un nouveau texte : ni ouvert dans la messagerie (sinon une lettre passée par la poste n'arriverait jamais aux
      // « Lettres à imprimer »), ni rien de repris de la carte (la trace suit le texte).
      ouverte_messagerie_le: null,
      repris_de_la_carte: [] as unknown as NonNullable<Json>,
    };
    // Une lettre (prise de contact) porte son destinataire, trouvé comme le faisait le message commun : e-mail de l'architecte,
    // sinon son téléphone, sinon courrier à l'architecte, sinon au requérant ou au propriétaire. Une lettre régénérée le
    // recalcule, tant qu'elle n'est ni au courrier à poster ni partie (celle-là garde le sien).
    const destinataire =
      kind === "prise_de_contact"
        ? colonnesDestinataire(
            resolveRecipient({
              source: project.source,
              architect: project.architect,
              architectContact: project.architect_contact,
              applicant: project.applicant,
              owner: project.owner,
              architectRecord: project.architects ?? null,
            }),
          )
        : {};
    if (refaire) {
      // Le suivi d'avant l'envoi (« Personne n'a répondu », sa note et sa date de rappel) reste vrai : il n'est pas effacé.
      for (const k of ["outcome", "outcome_amount", "outcome_note", "next_action_on", "outcome_updated_at", "replied_at", "quoted_at"] as const) delete (ligne as Partial<typeof ligne>)[k];
    }
    if (existing) {
      // L'écriture pour la lettre telle qu'elle est lue (au départ, puis relue si elle a changé pendant la rédaction).
      const ecritePour = (lue: typeof existing) => {
        const garde = lue.sent_at !== null || lue.status === "envoye" || (lue.status === "pret" && lue.channel === "courrier");
        // Gardée (au courrier, partie) : elle garde son destinataire ; une lettre par la poste ou par téléphone ne reçoit jamais
        // l'e-mail brut de l'architecte (recipientFor), qui la ferait partir par e-mail ou relancer par e-mail.
        const horsEmail = Boolean(lue.channel) && lue.channel !== "email";
        // M2 : un destinataire corrigé à la main (destinataire_corrige_le) ne bouge plus : la régénération garde ses colonnes
        // (nom, civilité, adresse, e-mail, téléphone, canal) telles quelles et ne recalcule que le texte.
        if (lue.destinataire_corrige_le) {
          const texteSeul: Partial<typeof ligne> = { ...ligne };
          delete texteSeul.recipient_email;
          return texteSeul;
        }
        // Un destinataire recalculé perd la civilité saisie pour l'ancien (elle ne vaut que pour le nom corrigé à la main).
        return garde
          ? horsEmail
            ? { ...ligne, recipient_email: lue.recipient_email }
            : ligne
          : { ...ligne, ...destinataire, ...(kind === "prise_de_contact" ? { recipient_civilite: null } : {}) };
      };
      // Réécriture de « Garder » : plus gardé pour l'entreprise (geste annulé pendant la rédaction) : rien n'est réécrit.
      if (reecrire && siGarde && !(await gardePourEntreprise(supabase, projectId, companyId))) return { skipped: true };
      // Remplacement : seulement si la lettre est encore celle lue (même statut, même date d'envoi, même erreur, même date
      // d'enregistrement : rien n'y a été écrit pendant la rédaction, ni texte retouché ni destinataire corrigé), et jamais
      // par-dessus une marque du destinataire corrigé posée entre-temps.
      const ecrireSur = async (lue: typeof existing) => {
        let remplace = supabase.from("offer_drafts").update(ecritePour(lue)).eq("id", lue.id).eq("status", lue.status).eq("updated_at", lue.updated_at);
        // « Refaire » : jamais par-dessus une offre déposée (le Word remis), une lettre mise de côté ou partie, à chaque tentative.
        if (refaire) remplace = remplace.is("depose_le", null).in("status", ["brouillon", "pret"]);
        // Ni exportée en Word pendant la rédaction (la note d'export peut ne pas changer cette date) : le Word parti reste celui du texte.
        if (reecrire) remplace = remplace.is("exportee_le", null);
        if (!lue.destinataire_corrige_le) remplace = remplace.is("destinataire_corrige_le", null);
        remplace = lue.sent_at === null ? remplace.is("sent_at", null) : remplace.eq("sent_at", lue.sent_at);
        remplace = lue.send_error === null ? remplace.is("send_error", null) : remplace.eq("send_error", lue.send_error);
        return remplace.select("id");
      };
      let { data: remplacee, error } = await ecrireSur(existing);
      if (error) return { error: refusNePlusContacter(error) ?? "Enregistrement de la lettre impossible : réessayez." };
      if (!remplacee?.length && reecrire) return { skipped: true };
      if (!remplacee?.length) {
        // Elle a changé pendant la rédaction : relue. Son texte retouché par le patron n'est jamais remplacé en silence ; son
        // destinataire corrigé (ou rempli d'ailleurs), seul, ne retient que le texte nouveau, écrit sur la lettre relue.
        const { data: relue } = await supabase.from("offer_drafts").select("*").eq("id", existing.id).maybeSingle();
        const CHANGEE = "Cette offre a changé pendant la rédaction (un envoi est peut-être parti) : rien n'est remplacé. Rechargez la page.";
        if (!relue) return { error: "Cette offre a disparu pendant la rédaction : rien n'est écrit. Rechargez la page." };
        // Un envoi, un statut ou une erreur d'envoi changés entre-temps : jamais écrasés (comme avant).
        if (relue.status !== existing.status || relue.sent_at !== existing.sent_at || relue.send_error !== existing.send_error) return { error: CHANGEE };
        // « Refaire » : déposée (ou au courrier) pendant la rédaction : rien n'est remplacé, et c'est dit.
        if (refaire) {
          const non = refusDeRefaire(relue, false);
          if (non) return { error: non };
        }
        if (!memeTexte(relue.content, existing.content)) return { error: TEXTE_RETOUCHE };
        ({ data: remplacee, error } = await ecrireSur(relue));
        if (error) return { error: refusNePlusContacter(error) ?? "Enregistrement de la lettre impossible : réessayez." };
        if (!remplacee?.length) return { error: CHANGEE };
      }
      // Un brouillon régénéré n'a plus été envoyé : ses relances sont caduques.
      await supabase.from("follow_ups").delete().eq("draft_id", existing.id);
      return reecrire ? { id: existing.id, reecrite: true } : {};
    }
    // Lettre de « Garder » : plus gardé pour l'entreprise (geste annulé pendant la rédaction) : rien n'est enregistré.
    if (siGarde && !(await gardePourEntreprise(supabase, projectId, companyId))) return { skipped: true };
    // Aucune offre au départ : on crée, sans jamais écraser un brouillon apparu entre-temps (une autre rédaction, un autre
    // écran, voire un envoi déjà parti de ce brouillon).
    const { data: cree, error } = await supabase
      .from("offer_drafts")
      .upsert({ ...ligne, ...destinataire }, { onConflict: "project_id,company_id", ignoreDuplicates: true })
      .select("id");
    if (error) return { error: refusNePlusContacter(error) ?? "Enregistrement de la lettre impossible : réessayez." };
    if (!cree?.length) return onlyNew ? { skipped: true } : { error: "Une lettre a été créée entre-temps pour cette entreprise : rien n'est remplacé. Rechargez la page." };
    // Lettre de « Garder » : un « Annuler » a pu passer entre la vérification et l'écriture. Plus gardé pour l'entreprise :
    // la lettre qu'on vient d'écrire (elle seule, jamais retouchée ni partie) est retirée.
    if (siGarde && !(await gardePourEntreprise(supabase, projectId, companyId))) {
      await supabase.from("offer_drafts").delete().eq("id", cree[0].id).eq("status", "brouillon").is("sent_at", null);
      return { skipped: true };
    }
    // L'identifiant de la lettre créée : la tâche le garde, pour que seul « Annuler » de son « Garder » puisse la retirer.
    return { id: cree[0].id };
  } catch (e) {
    return {
      error: e instanceof Anthropic.APIError ? `Erreur du service d'IA (${e.status ?? "réseau"}) : réessayez.` : (e as Error).message,
    };
  }
}
