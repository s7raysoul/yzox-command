import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeUnit, parseSwissNumber, PRIX_UNITAIRE_MAX, PRIX_UNITAIRE_MAX_TEXTE } from "@/estimates/numbers";
import type { Database, Json } from "@/lib/database.types";
import { isEmail, UUID_RE } from "@/lib/validation";
import { empreinteDesPostes } from "./empreinte";
import { avertissementCorrection } from "./corriger-envoye";
import { DEVIS_SIGNE, estSigne, refusDeLaBase } from "./garde-envoi";
import { MAX_QUOTE_OPTIONS, MAX_QUOTE_POSITIONS, quoteLineTotal, quoteTotals, remiseDuDevis, type QuotePosition } from "./positions";
import { ENVOI_A_CONFIRMER } from "./postes";

// Enregistrement d'un devis corrigé (saveQuote : ancien écran, et enregistrement tout seul de la page v4). Lu avec la session
// de l'équipe. Troisième vague : un poste garde l'article de la bibliothèque choisi à l'écran (vérifié : il existe et il est
// à l'entreprise du devis), l'unité d'un poste lu par l'IA se change, la version écrite est rendue. La bibliothèque de prix
// est seulement lue ici, jamais écrite.

const MAX_AMOUNT = 1_000_000_000;
export const CONFLIT_DE_VERSION =
  "Le devis a été modifié entre-temps (par un autre membre de l'équipe, ou par un enregistrement plus récent) : vos dernières modifications n'ont pas été enregistrées. Rechargez la page.";
const UNREADABLE = "Postes illisibles : rechargez la page.";
export const LECTURE_EN_COURS = "Les plans de ce devis sont en cours de lecture : rien n'a été enregistré. Rechargez la page quand la lecture est finie.";

function short(text: string) {
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

/** Adresse comparable : le navigateur envoie les retours à la ligne en CRLF, une adresse copiée peut les avoir en LF. */
function sameAddress(a: string | null, b: string | null) {
  const flat = (value: string | null) => (value ?? "").replace(/\r\n?/g, "\n").trim();
  return flat(a) === flat(b);
}

/** Unité comparable : forme commune si elle est connue (m² = m2), sinon le texte en minuscules ; vide sans unité. */
export function unitKey(unit: string | null | undefined) {
  return normalizeUnit(unit) ?? (unit ?? "").toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Les lignes envoyées par l'écran → les postes du devis (module pur). `origin` : rang du poste enregistré (null : ligne
 * neuve) ; `item_id` : article de la bibliothèque choisi à l'écran (à vérifier par l'appelant : `articles`). Le CFC d'un poste
 * lu par l'IA reste celui de la lecture ; son unité se change (l'article ne vaut plus alors pour lui, sauf s'il est
 * choisi à nouveau). `content` : ce que voit le client a changé.
 */
export function lirePostesSaisis(
  lines: unknown,
  stored: QuotePosition[],
): { error: string } | { positions: QuotePosition[]; content: boolean; articles: Map<number, string> } {
  if (!Array.isArray(lines)) return { error: UNREADABLE };
  if (lines.length > MAX_QUOTE_POSITIONS) return { error: `${MAX_QUOTE_POSITIONS} postes au maximum.` };
  const used = new Set<number>();
  const positions: QuotePosition[] = [];
  const articles = new Map<number, string>();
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
    const price = parseSwissNumber(String(line.unit_price ?? ""));
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      return { error: `Prix invalide pour « ${short(designation)} » : indiquez un montant en CHF, par exemple 45.50.` };
    }
    // La même limite que la bibliothèque de prix et l'offre (PRIX_UNITAIRE_MAX, lot 4) : jamais un prix accepté dans le
    // devis puis refusé en l'ajoutant à la bibliothèque.
    if (price !== null && price > PRIX_UNITAIRE_MAX) {
      return { error: `Prix trop élevé pour « ${short(designation)} » : ${PRIX_UNITAIRE_MAX_TEXTE} au plus par unité. Vérifiez le montant.` };
    }
    const option = line.option === true;
    if (option && price === null) {
      return { error: `L'option « ${short(designation)} » n'a pas de prix : une option proposée au client est toujours chiffrée.` };
    }
    const itemId = typeof line.item_id === "string" && line.item_id ? line.item_id : null;
    if (itemId !== null && !UUID_RE.test(itemId)) return { error: UNREADABLE };

    if (line.origin === null || line.origin === undefined) {
      content = true;
      if (itemId) articles.set(positions.length, itemId);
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
    // CFC : celui de la lecture pour un poste lu par l'IA ; modifiable pour un poste ajouté à la main. Unité : modifiable.
    const manual = before.confidence === null;
    const nextCfc = manual ? cfc || null : before.cfc;
    const nextUnit = unit || null;
    const changed =
      designation !== before.designation || quantity !== before.quantity || price !== before.unit_price || nextCfc !== before.cfc || nextUnit !== before.unit;
    if (changed || origin !== index || option !== Boolean(before.option)) content = true;
    // Autre unité : l'article rattaché ne correspond plus au poste (son prix ne doit pas être remplacé par celui-ci).
    const unlinked = unitKey(nextUnit) !== unitKey(before.unit);
    if (itemId && itemId !== before.matched_item_id) articles.set(positions.length, itemId);
    const { question } = before;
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
      // La question de l'IA sur ce poste reste tant que le patron n'y a pas répondu (ni changé la quantité lui-même).
      ...(question && quantity === before.quantity ? { question } : {}),
    });
  }
  if (positions.filter((p) => p.option).length > MAX_QUOTE_OPTIONS) return { error: `${MAX_QUOTE_OPTIONS} options au maximum par devis.` };
  return { positions, content, articles };
}

/**
 * Ce que rend saveQuote (l'enregistrement, ancien écran et enregistrement tout seul de la page v4), à transmettre tel quel à
 * l'écran : réussi, `{ message: "Devis enregistré.", version }` (la version que l'écriture a posée : la garder pour le
 * prochain enregistrement) ; refusé, `{ error }`, avec `conflit: true` quand la version envoyée n'est plus celle de la base
 * (autre onglet, autre appareil, lecture des plans finie ou en cours : recharger le devis, ne pas réessayer tel quel) et
 * `aConfirmer: true` quand le devis est chez le client (renvoyer avec confirme_correction=1 après l'avertissement).
 */
export type ResultatEnregistrement =
  | { message: string; version: number; empreinte: string; champs?: ChampsRefuses; error?: undefined; conflit?: undefined; aConfirmer?: undefined }
  | { error: string; conflit?: boolean; aConfirmer?: boolean; message?: undefined; version?: undefined };

/**
 * Un e-mail ou un téléphone du client mal écrit ne refuse plus tout l'enregistrement : le reste est enregistré, l'ancienne
 * valeur du champ est gardée, et la phrase à montrer sous le champ revient ici (nom du champ du formulaire → phrase).
 */
export type ChampsRefuses = { client_email?: string; client_phone?: string };

export const PAS_ENREGISTRE = "Enregistrement impossible pour le moment : rien n'est perdu à l'écran, réessayez.";
export const EMAIL_NON_VALABLE = "L'e-mail du client n'est pas valide : l'ancien est gardé, corrigez-le.";
export const TELEPHONE_NON_VALABLE = "Numéro de téléphone non valable : l'ancien est gardé, corrigez-le.";

/** Le message d'un enregistrement réussi : « Devis enregistré. », ou ce qui n'a pas été pris. */
export function messageEnregistre(champs?: ChampsRefuses) {
  const refuses = [champs?.client_email && "l'e-mail du client", champs?.client_phone && "le téléphone du client"].filter(Boolean);
  return refuses.length ? `Devis enregistré, sauf ${refuses.join(" et ")} : corrigez le champ en rouge.` : "Devis enregistré.";
}

type Saisie = { get(name: string): FormDataEntryValue | null };

/**
 * Enregistre ce que l'écran envoie (champs d'un formulaire : version, title, client_*, positions en JSON,
 * confirme_correction). Rend la version écrite, ou le refus : `conflit` quand la version envoyée n'est plus celle de la
 * base (deux enregistrements qui se croisent : le second est refusé, rien n'est écrasé), `aConfirmer` pour un devis chez
 * le client. Le téléphone seul (interne) garde la version.
 */
export async function enregistrerDevis(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  formData: Saisie,
): Promise<
  | { error: string; conflit?: boolean; aConfirmer?: boolean }
  | { version: number; empreinte: string; companyId: string; adresseChangee: boolean; champs?: ChampsRefuses }
> {
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: quote, error: lecture } = await supabase
    .from("quotes")
    .select(
      "company_id, status, version, positions, title, client_name, client_email, client_phone, client_address, accepted_at, signed_on_paper_on, sent_at, sent_version, sent_channel, discount_kind, discount_value, cash_discount_percent, cash_discount_days",
    )
    .eq("id", quoteId)
    .maybeSingle();
  // Base injoignable (connexion coupée) : rien n'est écrit, l'écran garde ce qui est tapé et réessaie.
  if (lecture) return { error: PAS_ENREGISTRE };
  if (!quote) return { error: "Devis introuvable." };
  // Lecture des plans en cours : la liste de postes de l'écran ne vaut pas celle que la lecture va écrire. Refusé comme un
  // conflit (l'écran repart des données lues à la fin de la lecture, qui change la version).
  if (quote.status === "processing") return { error: LECTURE_EN_COURS, conflit: true };
  if (quote.status !== "done") return { error: "Le devis n'est pas prêt." };
  if (estSigne(quote)) return { error: DEVIS_SIGNE };
  const { data: reservation } = await supabase.from("quote_send_reservations").select("quote_id").eq("quote_id", quoteId).maybeSingle();
  if (reservation) return { error: ENVOI_A_CONFIRMER };
  // Les lignes renvoient aux postes de la version ouverte à l'écran : une autre version les aurait décalés.
  const version = Number(formData.get("version"));
  if (!Number.isInteger(version) || version !== quote.version) return { error: CONFLIT_DE_VERSION, conflit: true };
  // Même version, mais postes écrits depuis la lecture de l'écran (article rattaché, question écartée sur la version qui est
  // chez le client) : refusé en conflit. Sans empreinte (ancien écran), seule la version est comparée.
  const empreinteLue = formData.get("empreinte");
  if (typeof empreinteLue === "string" && empreinteLue !== "" && empreinteLue !== empreinteDesPostes(quote.positions)) {
    return { error: CONFLIT_DE_VERSION, conflit: true };
  }

  const champ = (nom: string) => String(formData.get(nom) ?? "").trim();
  const title = champ("title");
  const clientName = champ("client_name");
  const clientAddress = champ("client_address");
  const emailSaisi = champ("client_email");
  const telephoneSaisi = champ("client_phone").replace(/\s+/g, " ");
  if (!title) return { error: "Indiquez le chantier." };
  if (title.length > 200) return { error: "Le nom du chantier est trop long (200 caractères au maximum)." };
  if (clientName.length > 200) return { error: "Le nom du client est trop long (200 caractères au maximum)." };
  if (clientAddress.length > 500) return { error: "L'adresse du client est trop longue (500 caractères au maximum)." };
  // E-mail ou téléphone mal écrit (en cours de frappe, enregistrement tout seul) : l'ancien est gardé, le reste enregistré.
  const champs: ChampsRefuses = {};
  if (emailSaisi && (emailSaisi.length > 320 || !isEmail(emailSaisi))) champs.client_email = EMAIL_NON_VALABLE;
  if (telephoneSaisi && (telephoneSaisi.length < 3 || telephoneSaisi.length > 40 || !/\d/.test(telephoneSaisi))) champs.client_phone = TELEPHONE_NON_VALABLE;
  const clientEmail = champs.client_email ? (quote.client_email ?? "") : emailSaisi;
  const clientPhone = champs.client_phone ? (quote.client_phone ?? "") : telephoneSaisi;

  let lines: unknown;
  try {
    lines = JSON.parse(String(formData.get("positions") ?? ""));
  } catch {
    return { error: UNREADABLE };
  }
  const stored = (Array.isArray(quote.positions) ? quote.positions : []) as unknown as QuotePosition[];
  const lu = lirePostesSaisis(lines, stored);
  if ("error" in lu) return lu;
  const { positions } = lu;

  // Articles choisis à l'écran : seulement ceux de la bibliothèque de l'entreprise du devis (lecture seule).
  if (lu.articles.size > 0) {
    const ids = [...new Set(lu.articles.values())];
    const { data: items } = await supabase.from("price_items").select("id, designation").eq("company_id", quote.company_id).in("id", ids);
    const trouves = new Map((items ?? []).map((i) => [i.id, i.designation]));
    for (const [rang, id] of lu.articles) {
      const designation = trouves.get(id);
      if (designation === undefined) return { error: `L'article choisi pour « ${short(positions[rang].designation)} » n'est pas dans la bibliothèque de cette entreprise : rechargez la page.` };
      positions[rang] = { ...positions[rang], matched_item_id: id, item_label: designation.slice(0, 200) };
    }
  }
  const content =
    lu.content ||
    title !== quote.title ||
    (clientName || null) !== quote.client_name ||
    (clientEmail || null) !== quote.client_email ||
    !sameAddress(clientAddress, quote.client_address);

  const avertissement = content ? avertissementCorrection(quote) : null;
  if (avertissement && formData.get("confirme_correction") !== "1") return { error: avertissement, aConfirmer: true };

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
    .select("id, version, positions");
  if (error) return { error: refusDeLaBase(error) ?? "Enregistrement impossible. Réessayez." };
  // Rien d'écrit : un autre enregistrement a pris la version entre la lecture et l'écriture.
  if (!saved?.length) return { error: CONFLIT_DE_VERSION, conflit: true };
  return {
    version: saved[0].version,
    empreinte: empreinteDesPostes(saved[0].positions),
    companyId: quote.company_id,
    adresseChangee: !sameAddress(clientAddress, quote.client_address),
    ...(Object.keys(champs).length ? { champs } : {}),
  };
}
