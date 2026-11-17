"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { checkPriceItem } from "@/estimates/library";
import { formatAmount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { formatDate } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE } from "@/lib/validation";
import type { QuotePosition } from "@/quotes/positions";
import { estSigne, refusDeLaBase, refusSuppression, SIGNE_OU_GAGNE_SUPPRESSION, type PosteSansPrix } from "@/quotes/garde-envoi";
import { markQuoteSent, sendQuote, shareQuote } from "@/quotes/send";
import { followUpAcceptUrl } from "@/quotes/signals";
import { copierDevis } from "@/quotes/copie";
import { enregistrerDevis, messageEnregistre, unitKey, type ResultatEnregistrement } from "@/quotes/enregistrer";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { versionApresEcriturePostes } from "@/quotes/postes";
import { empreinteDesPostes } from "@/quotes/empreinte";
import { retourApresSuppression } from "@/quotes/retour";
import { resolveQuoteSite } from "@/quotes/site";
import { isPlanFolder, removePlanFolder } from "@/quotes/storage";

/** `version` : celle que l'enregistrement a écrite ; `conflit` : la version envoyée n'était plus la bonne ; `aConfirmer` : devis chez le client. */
type ActionResult = { error?: string; message?: string; version?: number; conflit?: boolean; aConfirmer?: boolean } | null;

const UNREADABLE = "Postes illisibles : rechargez la page.";
const SANS_CONFIRMATION_BIBLIOTHEQUE = "Confirmez d'abord : ce prix n'a pas été repris dans la bibliothèque.";

/** Désignation raccourcie pour un message d'erreur. */
function short(text: string) {
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}


/**
 * Enregistre le devis corrigé (ancien écran et enregistrement tout seul de la page v4) : le cœur est enregistrerDevis
 * (src/quotes/enregistrer.ts : contrôles, version, article de la bibliothèque d'un poste, unité, totaux) ; ici, la session,
 * la localisation d'une nouvelle adresse du client (5 s au plus, sans faire échouer l'enregistrement) et les pages à
 * rafraîchir. Rend la version écrite (`version`), ou `conflit` quand la version envoyée n'est plus la bonne.
 */
export async function saveQuote(quoteId: string, _prev: ActionResult, formData: FormData): Promise<ResultatEnregistrement> {
  const { supabase } = await requireUser();
  const r = await enregistrerDevis(supabase, quoteId, formData);
  if ("error" in r) return r;
  // Clé de service : seule elle écrit la position. Une adresse vidée efface l'ancienne position.
  if (r.adresseChangee) await resolveQuoteSite(createAdminClient(), quoteId, { force: true, timeoutMs: 5000 });
  revalidatePath(`/entreprises/${r.companyId}/devis/${quoteId}`);
  revalidatePath(`/entreprises/${r.companyId}/devis`);
  revalidatePath(lienDuDevis(quoteId));
  return r.champs
    ? { message: messageEnregistre(r.champs), version: r.version, empreinte: r.empreinte, champs: r.champs }
    : { message: messageEnregistre(), version: r.version, empreinte: r.empreinte };
}

/** Localise à nouveau l'adresse enregistrée du client (bouton de la ligne « Lieu des travaux »). */
export async function locateQuoteSite(quoteId: string): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: quote } = await supabase.from("quotes").select("company_id, client_address").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  if (!quote.client_address?.trim()) return { error: "Indiquez l'adresse du client, puis enregistrez le devis." };

  const site = await resolveQuoteSite(createAdminClient(), quoteId, { force: true });
  revalidatePath(`/entreprises/${quote.company_id}/devis/${quoteId}`);
  return site ? { message: "Lieu des travaux localisé." } : { error: "Adresse introuvable : vérifiez le NPA et la localité." };
}

/** Montre ou retire la vue aérienne de l'adresse du client sur sa page (la position du projet lié, elle, est toujours montrée). */
export async function setShowSite(quoteId: string, show: boolean): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId) || typeof show !== "boolean") return { error: "Devis introuvable." };
  const { data: saved, error } = await supabase.from("quotes").update({ show_site: show }).eq("id", quoteId).select("company_id");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  if (!saved?.length) return { error: "Devis introuvable." };

  revalidatePath(`/entreprises/${saved[0].company_id}/devis/${quoteId}`);
  return { message: show ? "Votre client verra la vue aérienne." : "Votre client ne verra plus la vue aérienne." };
}

/** Notes d'un article : la trace de la dernière mise à jour depuis un devis remplace la précédente, dans la limite de 1000 caractères. */
function priceNotes(notes: string | null, line: string) {
  const kept = (notes ?? "")
    .split("\n")
    .filter((l) => !l.startsWith("Prix mis à jour depuis le devis n° "))
    .join("\n")
    .trim();
  if (!kept) return line;
  return `${kept.slice(0, 1000 - line.length - 1).trimEnd()}\n${line}`;
}

/**
 * Reprend dans la bibliothèque de l'entreprise le prix d'un poste enregistré : nouvel article rattaché au poste, ou nouveau
 * prix de l'article déjà rattaché. Le poste est relu ici (jamais les valeurs du navigateur) ; `libraryPrice` est le prix de la
 * bibliothèque montré dans la confirmation, pour refuser si l'article a changé entre-temps.
 */
export async function savePriceToLibrary(
  quoteId: string,
  input: { index: number; version: number; libraryPrice: number | null; confirme: true },
): Promise<{ error?: string; message?: string; version?: number; empreinte?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  // Le geste du patron, prix par prix : jamais sans la confirmation explicite de l'écran (décision du 17.11.2026).
  if (input?.confirme !== true) return { error: SANS_CONFIRMATION_BIBLIOTHEQUE };
  const index = Number(input?.index);
  const version = Number(input?.version);
  const shown = input?.libraryPrice === null ? null : Number(input?.libraryPrice);
  if (!Number.isInteger(index) || index < 0 || !Number.isInteger(version) || (shown !== null && !Number.isFinite(shown))) {
    return { error: UNREADABLE };
  }

  const { data: quote } = await supabase
    .from("quotes")
    .select("company_id, number, status, version, positions, accepted_at, signed_on_paper_on, sent_at, sent_version")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  if (quote.status !== "done") return { error: "Le devis n'est pas prêt." };
  // Le rang du poste renvoie à la version ouverte dans le navigateur.
  if (quote.version !== version) return { error: "Le devis a été modifié entre-temps par un autre membre de l'équipe : rechargez la page." };
  const stored = (Array.isArray(quote.positions) ? quote.positions : []) as unknown as QuotePosition[];
  const position = stored[index];
  if (!position) return { error: UNREADABLE };
  if (position.unit_price === null) return { error: "Ce poste n'a pas de prix : indiquez-le, puis enregistrez le devis." };
  // Seul un prix saisi ou corrigé dans le devis enrichit la bibliothèque : un poste intact y remettrait un prix dépassé.
  if (!position.edited) return { error: "Ce poste n'a pas été corrigé : son prix n'est pas repris dans la bibliothèque." };
  const checked = checkPriceItem({ cfc: position.cfc, designation: position.designation, unit: position.unit, unit_price: position.unit_price });
  if ("error" in checked) return { error: checked.error };
  const price = checked.value.unit_price;

  // Article rattaché, s'il existe encore dans la bibliothèque de l'entreprise du devis (sinon : nouvel article).
  const linkedId = position.matched_item_id && UUID_RE.test(position.matched_item_id) ? position.matched_item_id : null;
  const { data: item } = linkedId
    ? await supabase
        .from("price_items")
        .select("id, designation, unit, unit_price, notes")
        .eq("id", linkedId)
        .eq("company_id", quote.company_id)
        .maybeSingle()
    : { data: null };
  // Le prix d'une autre unité fausserait l'article (repris ensuite par l'IA dans les prochains devis). Un poste lu par l'IA a
  // été rapproché de l'article à la lecture, unité comprise, et son unité est figée : seul un poste ajouté à la main est revérifié.
  if (item && position.confidence === null && unitKey(position.unit) !== unitKey(item.unit)) {
    return {
      error: `L'unité du poste (${position.unit ?? "aucune"}) n'est pas celle de l'article « ${short(item.designation)} » de la bibliothèque (${item.unit ?? "aucune"}) : son prix n'a pas été modifié.`,
    };
  }
  const current = item ? Number(item.unit_price) : null;
  if (current === price) return { message: "La bibliothèque a déjà ce prix." };
  if (current !== shown) return { error: "La bibliothèque de prix a été modifiée entre-temps : rechargez la page." };

  const paths = [`/entreprises/${quote.company_id}/devis/${quoteId}`, `/entreprises/${quote.company_id}/prix`, `/entreprises/${quote.company_id}`];

  if (item) {
    const notes = priceNotes(item.notes, `Prix mis à jour depuis le devis n° ${quote.number} le ${formatDate(new Date().toISOString())}.`);
    // Mise à jour conditionnelle : rien n'est écrit si quelqu'un a changé ce prix depuis la lecture ci-dessus.
    const { data: updated, error } = await supabase
      .from("price_items")
      .update({ unit_price: price, notes })
      .eq("id", item.id)
      .eq("unit_price", item.unit_price)
      .select("id");
    if (error) return { error: "Enregistrement impossible. Réessayez." };
    if (!updated?.length) return { error: "La bibliothèque de prix a été modifiée entre-temps : rechargez la page." };
    for (const path of paths) revalidatePath(path);
    return { message: `Prix de la bibliothèque mis à jour : CHF ${formatAmount(price)}.` };
  }

  // Devis signé : son poste ne peut plus être rattaché à un nouvel article (devis verrouillé) ; rien n'est ajouté.
  if (estSigne(quote)) return { error: "Ce devis est signé : ajoutez ce prix depuis la page des prix de l'entreprise, ou depuis une copie du devis." };

  const { data: added, error: addError } = await supabase
    .from("price_items")
    .insert({ ...checked.value, notes: `Ajouté depuis le devis n° ${quote.number}.`, company_id: quote.company_id })
    .select("id, designation")
    .single();
  if (addError || !added) return { error: "Enregistrement impossible. Réessayez." };

  // Le poste est rattaché au nouvel article, si le devis n'a pas changé depuis la lecture. La version change (un
  // enregistrement automatique lu juste avant est refusé au lieu d'effacer le rattachement), sauf pour la version qui est
  // chez le client : son lien ne cesse pas de valoir pour un changement qu'il ne voit pas (versionApresEcriturePostes).
  const positions = stored.map((p, i) => (i === index ? { ...p, matched_item_id: added.id, item_label: added.designation.slice(0, 200) } : p));
  const { data: saved, error } = await supabase
    .from("quotes")
    .update({ positions: positions as unknown as NonNullable<Json>, version: versionApresEcriturePostes(quote) })
    .eq("id", quoteId)
    .eq("status", "done")
    .eq("version", version)
    .select("id, version, positions");
  if (error || !saved?.length) {
    // Poste non rattaché : l'article est retiré, pour ne pas le créer en double au prochain essai.
    await supabase.from("price_items").delete().eq("id", added.id);
    return { error: error ? "Enregistrement impossible. Réessayez." : "Le devis a été modifié entre-temps par un autre membre de l'équipe : rechargez la page." };
  }
  for (const path of paths) revalidatePath(path);
  // La version et l'empreinte des postes après le rattachement : l'écran les garde pour son prochain enregistrement.
  return { message: "Prix ajouté à la bibliothèque.", version: saved[0].version, empreinte: empreinteDesPostes(saved[0].positions) };
}

/** Pages où un envoi apparaît : le devis, la liste des devis, le suivi commercial et l'accueil. */
function revalidateSent(companyId: string, quoteId: string) {
  revalidatePath(`/entreprises/${companyId}/devis/${quoteId}`);
  revalidatePath(`/entreprises/${companyId}/devis`);
  revalidatePath("/suivi");
  revalidatePath("/");
}

/**
 * Envoie le devis au client par e-mail, avec le PDF ; le clic sur « Envoyer le devis » de la fenêtre vaut confirmation.
 * `presign` : case « Signer d'avance ce devis » cochée.
 */
export async function sendQuoteAction(
  quoteId: string,
  input: { to: string; subject: string; body: string; version: number; presign: boolean },
): Promise<{ error?: string; message?: string; postesSansPrix?: PosteSansPrix[] }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const version = Number(input?.version);
  if (!Number.isInteger(version)) return { error: "Devis illisible : rechargez la page." };
  const { data: quote } = await supabase.from("quotes").select("company_id").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable." };

  const { written, ...result } = await sendQuote(supabase, quoteId, {
    to: String(input.to ?? ""),
    subject: String(input.subject ?? ""),
    body: String(input.body ?? ""),
    version,
    presign: input.presign === true,
  });
  // Envoi réussi, ou échec enregistré (affiché sur la page du devis). Rien n'est écrit pour un conflit ou une saisie refusée :
  // la page n'est pas rafraîchie, et la fenêtre reste ouverte avec son message.
  if (!result.error || written) revalidateSent(quote.company_id, quoteId);
  return result;
}

/**
 * Envoi par un lien : le patron partage lui-même le lien de signature (WhatsApp, SMS) ; renvoie le lien. Un nouveau jeton
 * remplace celui d'un envoi précédent : refusé avec `linkExists` quand un lien est encore valable, sauf après la
 * confirmation de la fenêtre (`replace`). `presign` : case « Signer d'avance ce devis » cochée.
 */
export async function shareQuoteAction(
  quoteId: string,
  input: { version: number; presign: boolean; replace?: boolean },
): Promise<{ error?: string; message?: string; url?: string; linkExists?: boolean; postesSansPrix?: PosteSansPrix[] }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const version = Number(input?.version);
  if (!Number.isInteger(version)) return { error: "Devis illisible : rechargez la page." };
  const { data: quote } = await supabase.from("quotes").select("company_id").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable." };

  const result = await shareQuote(supabase, quoteId, { version, presign: input.presign === true, replace: input.replace === true });
  if (!result.error) revalidateSent(quote.company_id, quoteId);
  return { error: result.error, message: result.message, url: result.url, linkExists: result.linkExists, postesSansPrix: result.postesSansPrix };
}

/**
 * Lien de signature encore valable pour la version actuelle (celui de l'e-mail ou du partage précédent, relu sans rien
 * écrire) ; null s'il n'y en a pas. Le devis est d'abord lu par la session : seule l'équipe obtient le lien.
 * `accepted` : le client a signé la version envoyée ; son lien montre son acceptation (followUpAcceptUrl ne le rend pas).
 */
export async function quoteShareLink(quoteId: string): Promise<{ url: string | null; accepted?: boolean }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { url: null };
  const { data: quote } = await supabase
    .from("quotes")
    .select("id, accepted_at, accepted_version, sent_version")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { url: null };
  if (quote.accepted_at && quote.accepted_version !== null && quote.accepted_version === quote.sent_version) return { url: null, accepted: true };
  return { url: await followUpAcceptUrl(quote.id) };
}

/** Entreprise sans réglages d'envoi : le devis remis en main propre (papier ou PDF) entre dans le suivi, sans lien. */
export async function markQuoteSentAction(quoteId: string, version: number): Promise<{ error?: string; message?: string; postesSansPrix?: PosteSansPrix[] }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  if (!Number.isInteger(version)) return { error: "Devis illisible : rechargez la page." };
  const { data: quote } = await supabase.from("quotes").select("company_id").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable." };

  const result = await markQuoteSent(supabase, quoteId, version);
  if (!result.error) revalidateSent(quote.company_id, quoteId);
  return result;
}

/**
 * « Dupliquer » (ancien écran) : copie d'un devis prêt (variante), titre suivi de « (copie) », nouveau numéro, sans envoi ni
 * signature, lien avec l'original gardé (copierDevis), puis on ouvre la copie. Les écrans v4 appellent copierLeDevis.
 */
export async function duplicateQuote(quoteId: string): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const admin = createAdminClient();
  const copie = await copierDevis(supabase, admin, user.id, quoteId, { suffixe: " (copie)" });
  if ("error" in copie) return { error: copie.error };
  if (copie.aLocaliser) after(() => resolveQuoteSite(admin, copie.quoteId));

  revalidatePath(`/entreprises/${copie.companyId}/devis`);
  if (copie.projectId) revalidatePath(`/projets/${copie.projectId}`);
  redirect(lienDuDevis(copie.quoteId));
}

/**
 * Supprime le devis, puis les plans encore dans le stockage (lecture en cours ou interrompue). `retour` : absent, l'ancien
 * écran (redirection vers la liste des devis de l'entreprise) ; null, aucune redirection (l'écran v4 mène lui-même où il
 * veut, la réponse dit « Devis supprimé. ») ; une adresse de l'application, la redirection vers elle.
 */
export async function deleteQuote(quoteId: string, retour?: string | null): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: quote } = await supabase
    .from("quotes")
    .select("company_id, plans_folder, project_id, accepted_at, outcome, sent_at")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  // Déjà parti un jour (journal des envois) : il s'abandonne. Lecture manquée : on ne supprime pas à l'aveugle.
  const { count: envois, error: journal } = await supabase.from("quote_envois").select("id", { count: "exact", head: true }).eq("quote_id", quoteId);
  if (journal) return { error: "Suppression impossible pour le moment. Réessayez." };
  // Devis signé (en ligne, sur papier), noté gagné ou déjà envoyé : il ne disparaît pas (la base refuse aussi, YZ010).
  const refus = refusSuppression(quote, (envois ?? 0) > 0);
  if (refus) return { error: refus };

  const { error } = await supabase.from("quotes").delete().eq("id", quoteId);
  // Refusé par la base : signé ou noté gagné entre la lecture et la suppression.
  if (error) return { error: refusDeLaBase(error, SIGNE_OU_GAGNE_SUPPRESSION) ?? "Suppression impossible. Réessayez." };
  // Clé de service : l'équipe ne peut pas supprimer dans ce dépôt. Le chemin est revérifié avant (la colonne est modifiable).
  if (quote.plans_folder && isPlanFolder(quote.company_id, quote.plans_folder)) {
    await removePlanFolder(createAdminClient(), quote.plans_folder);
  }

  revalidatePath(`/entreprises/${quote.company_id}/devis`);
  // Un devis envoyé disparaît aussi du suivi et de l'accueil, et de la fiche de son projet.
  revalidatePath("/suivi");
  revalidatePath("/");
  if (quote.project_id) revalidatePath(`/projets/${quote.project_id}`);
  if (quote.project_id) revalidatePath(`/chantiers/${quote.project_id}`);
  revalidatePath("/chantiers");
  if (retour === null) return { message: "Devis supprimé." };
  redirect(retourApresSuppression(retour) ?? `/entreprises/${quote.company_id}/devis`);
}
