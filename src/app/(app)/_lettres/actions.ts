"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { enregistrerCarte, etatCarte, manquesDesCartes, type CarteEnregistree, type EtatCarte, type ManquesEntreprise } from "@/companies/carte-serveur";
import type { SaisieCarte } from "@/companies/carte";
import { lireReprisDeLaCarte, reporterCarteDansLettres, texteRepris, type Repris, type TraceReprise } from "@/offers/carte-lettres";
import { lireAppelDeRelance, noterAppel, noterAppelDeRelance, type ResultatAppel } from "@/offers/appel";
import { noterPostee } from "@/offers/courrier";
import { lienDeMessagerie, noterOuverteMessagerie } from "@/offers/messagerie";
import { envoyerRelanceDeLaLettre, relanceDeLaLettre, type EtatRelance } from "@/offers/relancer";
import { companiesWithMail } from "@/mail/send";
import { empreinteLettre } from "@/offers/empreinte";
import { REECRITE, lireReecriture } from "@/offers/reecriture";
import type { EtatLu } from "@/offers/etat-lu";
import { corrigerDestinataire, type SaisieDestinataire } from "@/offers/destinataire";
import { bornesRelance, dateEncorePrevue, relanceDetaillee } from "@/offers/relance";
import {
  lireRelancePostale,
  modifierRelancePostale,
  preparerDeuxiemeLettre,
  relancePostee,
  retirerRelancePostale,
  RELANCE_INTROUVABLE,
  type ModifsRelance,
  type RelanceLue,
} from "@/offers/relance-postale-serveur";
import { APRES_COUP } from "@/followups/apres-coup";

// Les actions serveur du lot 4 (la lettre et l'offre), appelées par les écrans du designer. Chacune vérifie la session et ses
// paramètres, appelle un module sans Next (testé avec un faux client), puis revalide. Rien n'est envoyé à un tiers ici.

function revaliderLettres() {
  for (const path of ["/", "/lettres-et-offres", "/chantiers", "/entreprises", "/lettres-a-imprimer"]) revalidatePath(path);
}

/**
 * La carte de l'entreprise : enregistre les champs reçus (raison sociale, adresse, « NPA localité », téléphone, e-mail,
 * signataire et sa fonction ; absents : inchangés ; vides : effacés), pour cette entreprise seule (chaque entreprise a sa
 * propre carte), puis les reporte dans ses lettres en préparation. Rend ce qui manque encore par entreprise ;
 * avec lettreOuverte, aussi ce qui vient d'être repris dans cette lettre (reprisDansLaLettre) et toute sa trace.
 */
export async function enregistrerCarteEntreprise(
  companyId: string,
  saisie: SaisieCarte,
  options?: { /** La lettre ouverte à l'écran : rend aussi reprisDansLaLettre et traceDeLaLettre. */ lettreOuverte?: string },
): Promise<CarteEnregistree> {
  const { supabase } = await requireUser();
  const lettreOuverte = typeof options?.lettreOuverte === "string" && UUID_RE.test(options.lettreOuverte) ? options.lettreOuverte : undefined;
  const r = await enregistrerCarte(supabase, companyId, saisie, { lettreOuverte });
  if (!r.error) revaliderLettres();
  return r;
}

/**
 * La carte d'une entreprise est-elle complète (au premier « Garder », et dans la lettre) ? complete : téléphone, e-mail,
 * signataire, fonction et localité remplis (essentiels : ce qui en manque) ; pourLaPoste : ce qui ne manque que pour les lettres
 * par la poste (raison sociale, adresse) ; manquesFiche : la règle des compteurs, inchangée ; manques : tout.
 */
export async function lireEtatCarte(companyId: string): Promise<EtatCarte | { error: string }> {
  const { supabase } = await requireUser();
  return (await etatCarte(supabase, companyId)) ?? { error: "Entreprise introuvable." };
}

/** Ce qui manque encore à la carte de chaque entreprise active. */
export async function lireManquesDesCartes(): Promise<{ manques: ManquesEntreprise[] } | { error: string }> {
  const { supabase } = await requireUser();
  const manques = await manquesDesCartes(supabase);
  return manques ? { manques } : { error: "Lecture des cartes impossible : réessayez." };
}

/**
 * À l'ouverture d'une lettre : la carte de l'entreprise est reportée dans son texte enregistré (seuls les trous reliés à la
 * carte changent ; jamais une lettre partie, en cours d'envoi ou au courrier à poster). message : « 6 informations reprises de
 * la carte de l'entreprise », ou rien. repris : ce qui vient d'être repris ; trace : tout ce qui a été repris dans cette lettre
 * jusqu'ici (gardé avec elle ; vide si rien n'a changé à ce report : lireReprisDeLaLettre la rend toujours).
 */
export async function reporterCarteDansLaLettre(draftId: string): Promise<{ error?: string; message?: string; repris: Repris[]; trace?: TraceReprise[] }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable.", repris: [] };
  const { supabase } = await requireUser();
  const r = await reporterCarteDansLettres(supabase, { draftId });
  if (r.error) return { error: r.error, repris: [] };
  const repris = r.lettres[0]?.repris ?? [];
  if (repris.length > 0) revaliderLettres();
  return { message: texteRepris(repris.length) ?? undefined, repris, trace: r.lettres[0]?.trace ?? [] };
}

/** Ce qui a été repris de la carte de l'entreprise dans cette lettre (champ, libellé, valeur écrite, moment), pour l'écran. */
export async function lireReprisDeLaLettre(draftId: string): Promise<{ trace: TraceReprise[] } | { error: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  return lireReprisDeLaCarte(supabase, draftId);
}

/**
 * « J'ai appelé » (lettre par téléphone) : resultat « repondu », « messagerie », « pas_joint » (personne n'a répondu),
 * « rappeler » (avec date AAAA-MM-JJ, de demain à six mois) ou « pas_interesse ». La lettre sort de « à faire », le suivi et la
 * prochaine action suivent. « messagerie » et « pas_joint » ne la notent pas partie : elle reste à faire, le rappel sort dans
 * « À relancer » (migration 20261116140000 ; une base sans elle refuse la valeur, et l'ancienne règle vaut alors).
 */
/**
 * Tour 13, 6 : « L'appeler » pour relancer une lettre déjà partie (postée, envoyée, ou un premier appel) : l'aide-mémoire de la
 * lettre, le numéro (du destinataire, sinon de l'architecte) et le nom.
 */
export async function lireAppelDeRelanceLettre(draftId: string) {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  return lireAppelDeRelance(supabase, draftId);
}

/** Tour 13, 6 : noter l'appel de relance d'une lettre déjà partie (son résultat, le rappel) ; la lettre ne change pas. */
export async function noterAppelDeRelanceLettre(draftId: string, resultat: ResultatAppel, date?: string | null): Promise<{ error?: string; message?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await noterAppelDeRelance(supabase, draftId, { resultat, date });
  if (!r.error) revaliderLettres();
  return { ...(r.error ? { error: r.error } : {}), ...(r.message ? { message: r.message } : {}) };
}

export async function noterAppelLettre(draftId: string, resultat: ResultatAppel, date?: string | null): Promise<{ error?: string; message?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await noterAppel(supabase, draftId, { resultat, date });
  if (!r.error) revaliderLettres();
  return { error: r.error, message: r.message };
}

/**
 * La date de relance proposée avant l'envoi (src/offers/relance.ts), selon la façon de partir de la lettre (e-mail depuis
 * l'application ou la messagerie, poste, téléphone), et les bornes d'une date choisie (de demain à six mois). La date choisie
 * se passe ensuite à l'envoi (sendDraftFromList, markDraftSent, noterPosteeLettre).
 */
export async function relanceProposeePour(
  draftId: string,
): Promise<{ date: string; min: string; max: string; dejaPrevue?: boolean; /** « L'enquête se termine le … » : la fin qui décide la date. */ finLe?: string | null } | { error: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("offer_drafts").select("channel, next_action_on, projects(kind, offer_deadline, inquiry_end)").eq("id", draftId).maybeSingle();
  if (error || !data) return { error: "Lettre introuvable." };
  // Une date déjà prévue, à partir de demain, reste à l'envoi si aucune autre n'est choisie (recordSent, noterPostee) : c'est
  // elle qui est proposée. Passée, elle ne compte plus.
  const prevue = dateEncorePrevue(data.next_action_on);
  if (prevue) return { date: prevue, ...bornesRelance(), dejaPrevue: true };
  const via = data.channel === "courrier" ? "courrier" : data.channel === "telephone" ? "telephone" : "app";
  const { date, finLe } = relanceDetaillee(via, data.projects);
  return { date, ...bornesRelance(), finLe };
}

/** « Oui, postée » d'une lettre par la poste, avec la date de relance choisie (absente : la date proposée). */
export async function noterPosteeLettre(draftId: string, relance?: string | null): Promise<{ error?: string; message?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await noterPostee(supabase, draftId, relance);
  if (!r.error) revaliderLettres();
  return { error: r.error, message: r.message };
}

/**
 * Corrige le destinataire d'une lettre en préparation : nom, adresse (finissant par « NPA localité »), téléphone, e-mail
 * (absents : inchangés ; vides : effacés) et canal (« email », « courrier », « telephone ») quand les coordonnées le permettent.
 * Une lettre au courrier à poster en sort ; une lettre partie est refusée. Aucune valeur saisie dans un journal ni un message.
 * civilite : « monsieur », « madame », ou vide (un nom corrigé sans civilité l'efface). formule : la formule d'appel de la
 * lettre imprimée après correction (« Monsieur Dupont, » ou « Madame, Monsieur, »), à montrer avant l'impression.
 */
export async function corrigerDestinataireLettre(draftId: string, saisie: SaisieDestinataire): Promise<{ error?: string; message?: string; formule?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await corrigerDestinataire(supabase, draftId, saisie);
  if (!r.error) revaliderLettres();
  return r;
}

/**
 * « Ouvrir dans ma messagerie » d'une lettre ou d'une offre : la lettre passe dans « Est-elle partie ? » (la base garde la
 * première date) ; ouverte faux : la marque est retirée. À appeler au toucher du lien, sans attendre la réponse pour ouvrir.
 */
export async function noterOuverteDansLaMessagerie(draftId: string, ouverte = true): Promise<{ error?: string; ouverteLe?: string | null }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await noterOuverteMessagerie(supabase, draftId, ouverte !== false);
  if (!r.error) revaliderLettres();
  return { error: r.error, ouverteLe: r.ouverteLe };
}

/**
 * Le lien « Ouvrir dans ma messagerie » d'une lettre par e-mail (ou des questions d'une offre), fabriqué côté serveur : refusé
 * avec la raison quand la lettre ne peut pas partir, ou quand un crochet reste dans ce qui partirait (« Il reste un passage
 * entre crochets… »). copyText : le texte à coller quand le lien ne porte que l'objet. Appeler ensuite
 * noterOuverteDansLaMessagerie au toucher du lien.
 */
export async function lienDeMessagerieLettre(draftId: string): Promise<{ href: string; copyText: string | null } | { error: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  return lienDeMessagerie(supabase, draftId);
}

/**
 * La relance d'une lettre partie, pour l'écran de la lettre. Sans geste : la relance proposée (son objet, son texte, son
 * destinataire, la date de relance de la lettre), si elle peut partir par e-mail (jamais pour une lettre par la poste ou par
 * téléphone), et, quand l'envoi n'est pas réglé, le lien pour l'ouvrir dans la messagerie (puis markFollowUpSent). Avec le
 * geste confirmé { envoyer: followUpId } : elle part par le chemin existant des relances (src/followups/send.ts), réservée
 * avant l'e-mail. Un envoi non confirmé (envoiEnSuspens « non_confirme ») : { confirmer: id } (« Oui, elle est partie ») ou
 * { renvoyer: id } (« Renvoyer »).
 */
export async function relancerLettre(
  draftId: string,
  geste?: { envoyer: string } | { renvoyer: string } | { confirmer: string },
): Promise<EtatRelance | { error?: string; message?: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  if (geste) {
    const [nom, id] = (Object.entries(geste)[0] ?? []) as [string, unknown];
    if (!["envoyer", "renvoyer", "confirmer"].includes(nom) || typeof id !== "string" || !UUID_RE.test(id)) return { error: APRES_COUP.introuvable };
    const r = await envoyerRelanceDeLaLettre(supabase, draftId, id, nom as "envoyer" | "renvoyer" | "confirmer");
    if (!r.error) revaliderLettres();
    return r;
  }
  const regles = await companiesWithMail();
  return relanceDeLaLettre(supabase, draftId, (id) => regles.has(id));
}

/**
 * L'état lu d'une lettre, pour « Corriger le texte » : statut, date d'envoi et empreinte (texte, destinataire, façon de partir).
 * À renvoyer tel quel à saveDraft (projets/[id]/offre/actions.ts) dans les champs statut_lu, envoye_le et contenu_lu, avec
 * intent « save » et seulement les textes corrigés ; sans status ni recipient_email, ils ne changent pas. Une lettre complétée
 * ou corrigée ailleurs entre-temps est refusée (« La lettre a changé entre-temps… ») ; l'état rendu par saveDraft (lu) sert
 * au prochain enregistrement.
 */
export async function lireEtatDeLaLettre(draftId: string): Promise<EtatLu | { error: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const { data } = await supabase.from("offer_drafts").select("status, sent_at, content, recipient_email, channel").eq("id", draftId).maybeSingle();
  if (!data) return { error: "Lettre introuvable." };
  return { statut: data.status, envoyeLe: data.sent_at, empreinte: empreinteLettre(data) };
}

/**
 * La lettre a été réécrite au « Garder » avec la nouvelle mise en forme (décision du patron du 16.11.2026) : le texte à dire
 * (« Réécrite avec la nouvelle mise en forme ») et quand ; null si elle ne l'a jamais été.
 */
export async function lireReecritureDeLaLettre(draftId: string): Promise<{ texte: string; le: string } | null | { error: string }> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable." };
  const { supabase } = await requireUser();
  const r = await lireReecriture(supabase, draftId);
  return r ? { texte: REECRITE, le: r.le } : null;
}

// La deuxième lettre par la poste (décision du patron, 17.11.2026) : un modèle fixe, sans IA, relu avant d'imprimer. Rien n'est
// préparé tout seul : seulement « Lui écrire une deuxième lettre ». Elle s'imprime avec le courrier (lienDImpressionRelance),
// puis « Oui, postée ». Jamais d'envoi : la poste, c'est le patron.

/** « Lui écrire une deuxième lettre » pour une lettre partie par la poste : prépare la relance d'après le modèle ; rend son id. */
export async function preparerDeuxiemeLettreAction(draftId: string): Promise<{ id: string } | { error: string }> {
  const { supabase } = await requireUser();
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Lettre introuvable : rechargez la page." };
  const r = await preparerDeuxiemeLettre(supabase, draftId);
  if (!("error" in r)) revaliderLettres();
  return r;
}

/** La deuxième lettre à relire : la relance, son aperçu (civilité appliquée), ses passages, prête ou non, la relance proposée. */
export async function lireDeuxiemeLettre(relanceId: string): Promise<RelanceLue | { error: string }> {
  const { supabase } = await requireUser();
  if (typeof relanceId !== "string" || !UUID_RE.test(relanceId)) return { error: RELANCE_INTROUVABLE };
  return lireRelancePostale(supabase, relanceId);
}

/** Enregistrer le texte retouché (ou l'objet, ou le destinataire de la relance seule) ; elle repasse « à imprimer ». */
export async function enregistrerDeuxiemeLettre(relanceId: string, modifs: ModifsRelance): Promise<{ imprimeeLe: string | null } | { error: string }> {
  const { supabase } = await requireUser();
  if (typeof relanceId !== "string" || !UUID_RE.test(relanceId)) return { error: RELANCE_INTROUVABLE };
  const r = await modifierRelancePostale(supabase, relanceId, modifs);
  if (!("error" in r)) revaliderLettres();
  return r;
}

/** Le lien du PDF à imprimer (le même que le courrier à poster). */
export async function lienDImpressionRelance(relanceId: string): Promise<{ href: string } | { error: string }> {
  await requireUser();
  if (typeof relanceId !== "string" || !UUID_RE.test(relanceId)) return { error: RELANCE_INTROUVABLE };
  return { href: `/api/courrier?relances=${relanceId}` };
}

/** « Oui, postée » : la date de la prochaine relance choisie (« AAAA-MM-JJ »), ou null pour celle proposée (prochaineProposee). */
export async function deuxiemeLettrePostee(relanceId: string, prochaine: string | null = null): Promise<{ posteeLe: string; prochaineRelanceLe: string | null } | { error: string }> {
  const { supabase } = await requireUser();
  if (typeof relanceId !== "string" || !UUID_RE.test(relanceId)) return { error: RELANCE_INTROUVABLE };
  const r = await relancePostee(supabase, relanceId, prochaine);
  if (!("error" in r)) revaliderLettres();
  return r;
}

/** Annuler la deuxième lettre tant qu'elle n'est pas postée (elle est retirée). */
export async function annulerDeuxiemeLettre(relanceId: string): Promise<{ retiree: boolean } | { error: string }> {
  const { supabase } = await requireUser();
  if (typeof relanceId !== "string" || !UUID_RE.test(relanceId)) return { error: RELANCE_INTROUVABLE };
  const r = await retirerRelancePostale(supabase, relanceId);
  if (!("error" in r)) revaliderLettres();
  return r;
}
