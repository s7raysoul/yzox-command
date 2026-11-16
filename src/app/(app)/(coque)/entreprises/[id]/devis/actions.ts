"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { checkPriceItem } from "@/estimates/library";
import { formatAmount, normalizeUnit, parseSwissNumber } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { formatDate } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE, isEmail } from "@/lib/validation";
import { MAX_QUOTE_OPTIONS, MAX_QUOTE_POSITIONS, quoteLineTotal, quoteTotals, remiseDuDevis, type QuotePosition } from "@/quotes/positions";
import { DEVIS_SIGNE, DEVIS_SIGNE_SUPPRESSION, estSigne, refusDeLaBase, type PosteSansPrix } from "@/quotes/garde-envoi";
import { ENVOI_A_CONFIRMER } from "@/quotes/postes";
import { markQuoteSent, sendQuote, shareQuote } from "@/quotes/send";
import { followUpAcceptUrl } from "@/quotes/signals";
import { copierDevis } from "@/quotes/copie";
import { avertissementCorrection } from "@/quotes/corriger-envoye";
import { resolveQuoteSite } from "@/quotes/site";
import { isPlanFolder, removePlanFolder } from "@/quotes/storage";

type ActionResult = { error?: string; message?: string } | null;

const MAX_AMOUNT = 1_000_000_000;
const CONFLICT =
  "Le devis a été modifié entre-temps par un autre membre de l'équipe : vos modifications n'ont pas été enregistrées. Rechargez la page.";
const UNREADABLE = "Postes illisibles : rechargez la page.";
const SANS_CONFIRMATION_BIBLIOTHEQUE = "Confirmez d'abord : ce prix n'a pas été repris dans la bibliothèque.";

/** Désignation raccourcie pour un message d'erreur. */
function short(text: string) {
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

/** Adresse comparable : le navigateur envoie les retours à la ligne en CRLF, une adresse copiée peut les avoir en LF. */
function sameAddress(a: string | null, b: string | null) {
  const flat = (value: string | null) => (value ?? "").replace(/\r\n?/g, "\n").trim();
  return flat(a) === flat(b);
}

/** Unité comparable : forme commune si elle est connue (m² = m2), sinon le texte en minuscules ; vide sans unité. */
function unitKey(unit: string | null | undefined) {
  return normalizeUnit(unit) ?? (unit ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Enregistre le devis corrigé dans l'éditeur. Les lignes lues par l'IA gardent ce que le navigateur ne peut pas changer
 * (CFC, unité, article de la bibliothèque, source, note) ; les totaux sont recalculés ici. Une nouvelle adresse du client
 * est localisée tout de suite pour la vue aérienne (5 s au plus, sans faire échouer l'enregistrement). Le téléphone du
 * client, interne à l'équipe, s'enregistre seul sans nouvelle version quand rien d'autre ne change.
 */
export async function saveQuote(quoteId: string, _prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };

  const { data: quote } = await supabase
    .from("quotes")
    .select("company_id, status, version, positions, title, client_name, client_email, client_address, accepted_at, sent_at, sent_version, sent_channel, discount_kind, discount_value, cash_discount_percent, cash_discount_days")
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  if (quote.status !== "done") return { error: "Le devis n'est pas prêt." };
  // Devis signé : verrouillé (décision du patron du 17.11.2026) ; la base refuse aussi (YZ010).
  if (estSigne(quote)) return { error: DEVIS_SIGNE };
  const { data: reservation } = await supabase.from("quote_send_reservations").select("quote_id").eq("quote_id", quoteId).maybeSingle();
  if (reservation) return { error: ENVOI_A_CONFIRMER };
  // Les lignes renvoient aux postes de la version ouverte dans le navigateur : une autre version les aurait décalés.
  const version = Number(formData.get("version"));
  if (!Number.isInteger(version) || version !== quote.version) return { error: CONFLICT };

  const title = String(formData.get("title") ?? "").trim();
  const clientName = String(formData.get("client_name") ?? "").trim();
  const clientAddress = String(formData.get("client_address") ?? "").trim();
  const clientEmail = String(formData.get("client_email") ?? "").trim();
  const clientPhone = String(formData.get("client_phone") ?? "").replace(/\s+/g, " ").trim();
  if (!title) return { error: "Indiquez le chantier." };
  if (title.length > 200) return { error: "Le nom du chantier est trop long (200 caractères au maximum)." };
  if (clientName.length > 200) return { error: "Le nom du client est trop long (200 caractères au maximum)." };
  if (clientAddress.length > 500) return { error: "L'adresse du client est trop longue (500 caractères au maximum)." };
  if (clientEmail.length > 320) return { error: "L'e-mail du client est trop long (320 caractères au maximum)." };
  if (clientEmail && !isEmail(clientEmail)) return { error: "L'e-mail du client n'est pas valide." };
  // Même bornes que la contrainte SQL, avec au moins un chiffre : le numéro sert au bouton « Appeler » de l'accueil.
  if (clientPhone && (clientPhone.length < 3 || clientPhone.length > 40 || !/\d/.test(clientPhone))) return { error: "Numéro de téléphone non valable." };

  let lines: unknown;
  try {
    lines = JSON.parse(String(formData.get("positions") ?? ""));
  } catch {
    return { error: UNREADABLE };
  }
  if (!Array.isArray(lines)) return { error: UNREADABLE };
  if (lines.length > MAX_QUOTE_POSITIONS) return { error: `${MAX_QUOTE_POSITIONS} postes au maximum.` };

  const stored = (Array.isArray(quote.positions) ? quote.positions : []) as unknown as QuotePosition[];
  const used = new Set<number>();
  const positions: QuotePosition[] = [];
  // Contenu vu par le client (PDF, page du lien) : ligne ajoutée, retirée, déplacée ou modifiée, ou en-tête changé.
  let content = lines.length !== stored.length;
  for (const [index, raw] of lines.entries()) {
    if (!raw || typeof raw !== "object") return { error: UNREADABLE };
    const line = raw as Record<string, unknown>;
    const designation = String(line.designation ?? "").trim();
    const cfc = String(line.cfc ?? "").trim();
    const unit = String(line.unit ?? "").trim();
    if (!designation) return { error: `La ligne ${index + 1} n'a pas de désignation : complétez le champ en rouge.` };
    if (designation.length > 500) return { error: `La désignation de la ligne ${index + 1} est trop longue (500 caractères au maximum).` };
    if (cfc.length > 30) return { error: `Le code CFC de la ligne ${index + 1} est trop long (30 caractères au maximum).` };
    if (unit.length > 20) return { error: `L'unité de la ligne ${index + 1} est trop longue (20 caractères au maximum).` };

    const quantity = parseSwissNumber(String(line.quantity ?? ""));
    if (quantity === null || !Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_AMOUNT) {
      return { error: `Quantité invalide pour « ${short(designation)} » : indiquez un nombre, par exemple 12.5.` };
    }
    // Prix vide : prix manquant.
    const price = parseSwissNumber(String(line.unit_price ?? ""));
    if (price !== null && (!Number.isFinite(price) || price < 0 || price > MAX_AMOUNT)) {
      return { error: `Prix invalide pour « ${short(designation)} » : indiquez un montant en CHF, par exemple 45.50.` };
    }
    // Option : proposée au choix du client sur la page du lien, hors du total ; il doit savoir ce qu'elle coûte.
    const option = line.option === true;
    if (option && price === null) {
      return { error: `L'option « ${short(designation)} » n'a pas de prix : une option proposée au client est toujours chiffrée.` };
    }

    if (line.origin === null || line.origin === undefined) {
      content = true;
      positions.push({
        cfc: cfc || null,
        designation,
        quantity,
        unit: unit || null,
        matched_item_id: null,
        item_label: null,
        unit_price: price,
        total: quoteLineTotal(quantity, price),
        confidence: null,
        source: null,
        note: null,
        edited: true,
        ...(option ? { option: true } : {}),
      });
      continue;
    }
    const origin = line.origin;
    if (typeof origin !== "number" || !Number.isInteger(origin) || origin < 0 || origin >= stored.length || used.has(origin)) {
      return { error: UNREADABLE };
    }
    used.add(origin);
    const before = stored[origin];
    // Poste lu sur les plans : CFC et unité restent ceux de la lecture. Poste ajouté à la main (sans confiance) : modifiables.
    const manual = before.confidence === null;
    const nextCfc = manual ? cfc || null : before.cfc;
    const nextUnit = manual ? unit || null : before.unit;
    const changed =
      designation !== before.designation || quantity !== before.quantity || price !== before.unit_price || nextCfc !== before.cfc || nextUnit !== before.unit;
    if (changed || origin !== index || option !== Boolean(before.option)) content = true;
    // Autre unité : l'article de la bibliothèque ne correspond plus au poste, son prix ne doit pas être remplacé par celui-ci.
    const unlinked = unitKey(nextUnit) !== unitKey(before.unit);
    positions.push({
      cfc: nextCfc,
      designation,
      quantity,
      unit: nextUnit,
      matched_item_id: unlinked ? null : before.matched_item_id,
      item_label: unlinked ? null : before.item_label,
      unit_price: price,
      total: quoteLineTotal(quantity, price),
      confidence: before.confidence,
      source: before.source,
      note: before.note,
      edited: Boolean(before.edited) || changed,
      ...(option ? { option: true } : {}),
    });
  }
  if (positions.filter((p) => p.option).length > MAX_QUOTE_OPTIONS) return { error: `${MAX_QUOTE_OPTIONS} options au maximum par devis.` };
  content ||=
    title !== quote.title ||
    (clientName || null) !== quote.client_name ||
    (clientEmail || null) !== quote.client_email ||
    !sameAddress(clientAddress, quote.client_address);

  // Devis chez le client, pas signé : une correction de ce qu'il voit seulement après l'avertissement, confirmé par l'écran
  // (champ confirme_correction) ; le lien reçu ne vaudra plus, le devis repartira avec le même numéro (« corriger puis renvoyer »).
  const avertissement = content ? avertissementCorrection(quote) : null;
  if (avertissement && formData.get("confirme_correction") !== "1") return { error: avertissement };

  // Mise à jour conditionnelle : rien n'est écrit si quelqu'un a enregistré une autre version entre-temps. Le téléphone seul
  // (ni sur le PDF ni sur la page du client) garde la version : le lien envoyé et l'acceptation restent valables.
  const { data: saved, error } = await supabase
    .from("quotes")
    .update(
      content
        ? {
            title,
            client_name: clientName || null,
            client_address: clientAddress || null,
            client_email: clientEmail || null,
            client_phone: clientPhone || null,
            positions: positions as unknown as NonNullable<Json>,
            total: quoteTotals(positions, new Set(), remiseDuDevis(quote)).net,
            version: version + 1,
          }
        : { client_phone: clientPhone || null },
    )
    .eq("id", quoteId)
    .eq("status", "done")
    .eq("version", version)
    .select("id");
  if (error) return { error: refusDeLaBase(error) ?? "Enregistrement impossible. Réessayez." };
  if (!saved?.length) return { error: CONFLICT };
  // Clé de service : seule elle écrit la position. Une adresse vidée efface l'ancienne position.
  if (!sameAddress(clientAddress, quote.client_address)) await resolveQuoteSite(createAdminClient(), quoteId, { force: true, timeoutMs: 5000 });

  revalidatePath(`/entreprises/${quote.company_id}/devis/${quoteId}`);
  revalidatePath(`/entreprises/${quote.company_id}/devis`);
  return { message: "Devis enregistré." };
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
): Promise<{ error?: string; message?: string }> {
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
    .select("company_id, number, status, version, positions, accepted_at")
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

  // Le poste est rattaché au nouvel article, si le devis n'a pas changé depuis la lecture. La version reste la même : rien de
  // ce que voit le client ne change (un devis envoyé ne passe pas « modifié depuis l'envoi », ses fichiers gardent leur date).
  const positions = stored.map((p, i) => (i === index ? { ...p, matched_item_id: added.id, item_label: added.designation.slice(0, 200) } : p));
  const { data: saved, error } = await supabase
    .from("quotes")
    .update({ positions: positions as unknown as NonNullable<Json> })
    .eq("id", quoteId)
    .eq("status", "done")
    .eq("version", version)
    .select("id");
  if (error || !saved?.length) {
    // Poste non rattaché : l'article est retiré, pour ne pas le créer en double au prochain essai.
    await supabase.from("price_items").delete().eq("id", added.id);
    return { error: error ? "Enregistrement impossible. Réessayez." : "Le devis a été modifié entre-temps par un autre membre de l'équipe : rechargez la page." };
  }
  for (const path of paths) revalidatePath(path);
  return { message: "Prix ajouté à la bibliothèque." };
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
  redirect(`/entreprises/${copie.companyId}/devis/${copie.quoteId}`);
}

/** Supprime le devis, puis les plans encore dans le stockage (lecture en cours ou interrompue). */
export async function deleteQuote(quoteId: string): Promise<{ error?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: quote } = await supabase.from("quotes").select("company_id, plans_folder, project_id, accepted_at").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  // Devis signé : la preuve de la signature ne disparaît jamais (la base refuse aussi, YZ010).
  if (estSigne(quote)) return { error: DEVIS_SIGNE_SUPPRESSION };

  const { error } = await supabase.from("quotes").delete().eq("id", quoteId);
  if (error) return { error: refusDeLaBase(error, DEVIS_SIGNE_SUPPRESSION) ?? "Suppression impossible. Réessayez." };
  // Clé de service : l'équipe ne peut pas supprimer dans ce dépôt. Le chemin est revérifié avant (la colonne est modifiable).
  if (quote.plans_folder && isPlanFolder(quote.company_id, quote.plans_folder)) {
    await removePlanFolder(createAdminClient(), quote.plans_folder);
  }

  revalidatePath(`/entreprises/${quote.company_id}/devis`);
  // Un devis envoyé disparaît aussi du suivi et de l'accueil, et de la fiche de son projet.
  revalidatePath("/suivi");
  revalidatePath("/");
  if (quote.project_id) revalidatePath(`/projets/${quote.project_id}`);
  redirect(`/entreprises/${quote.company_id}/devis`);
}
