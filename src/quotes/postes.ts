import type { SupabaseClient } from "@supabase/supabase-js";
import { parseSwissNumber, PRIX_UNITAIRE_MAX, PRIX_UNITAIRE_MAX_TEXTE } from "@/estimates/numbers";
import type { Database, Json } from "@/lib/database.types";
import { avertissementCorrection } from "./corriger-envoye";
import { empreinteDesPostes } from "./empreinte";
import { DEVIS_SIGNE, estSigne, refusDeLaBase } from "./garde-envoi";
import { quoteLineTotal, quoteTotals, readPositions, remiseDuDevis, type QuotePosition } from "./positions";
import { lirePourCeDevis, type ColonnesPropres, type PourCeDevis } from "./pour-ce-devis";

// Les trois issues d'un poste sans prix (décision du patron du 17.11.2026), et l'écriture commune d'une correction des
// postes : version relue, devis signé refusé, envoi en suspens refusé, totaux recalculés ici (jamais ceux du navigateur).

export const DEVIS_CHANGE = "Le devis a été modifié entre-temps : rechargez la page. Rien n'a été enregistré.";
export const ENVOI_A_CONFIRMER = "Un envoi de ce devis est en cours ou attend votre confirmation : répondez-y d'abord. Rien n'a été enregistré.";

type Issue = { positions: QuotePosition[]; message: string } | { error: string };

/**
 * Version après une écriture des postes que le client ne voit pas (article rattaché, question ignorée) : elle change, pour
 * qu'un enregistrement automatique lu juste avant soit refusé (conflit) au lieu d'écraser l'écriture ; sauf quand la version
 * est celle qui est chez le client (son lien ne vaut que pour elle : il ne doit pas cesser de valoir pour un changement
 * invisible ; l'enregistrement d'un devis chez le client passe de toute façon par l'avertissement « Corriger »).
 */
export function versionApresEcriturePostes(quote: { version: number; sent_version: number | null; sent_at: string | null }): number {
  return quote.sent_at && quote.sent_version === quote.version ? quote.version : quote.version + 1;
}

/** Prix saisi (« 45.50 », « 45,50 », « CHF 45.- ») : un montant de 0 à un milliard ; sinon le refus. */
export function lirePrix(prix: unknown): { prix: number } | { error: string } {
  const valeur = parseSwissNumber(typeof prix === "number" ? prix : String(prix ?? ""));
  if (valeur === null) return { error: "Indiquez le prix en CHF, par exemple 45.50." };
  if (!Number.isFinite(valeur) || valeur < 0) return { error: "Prix invalide : indiquez un montant en CHF, par exemple 45.50." };
  // La même limite que la bibliothèque de prix et l'offre (PRIX_UNITAIRE_MAX, lot 4).
  if (valeur > PRIX_UNITAIRE_MAX) return { error: `Prix trop élevé : ${PRIX_UNITAIRE_MAX_TEXTE} au plus par unité. Vérifiez le montant.` };
  return { prix: valeur };
}

function lePoste(positions: QuotePosition[], poste: unknown): number | null {
  return typeof poste === "number" && Number.isInteger(poste) && poste >= 0 && poste < positions.length ? poste : null;
}

/** Donner le prix d'un poste : prix unitaire et total de la ligne, poste marqué « corrigé ». */
export function avecPrix(positions: QuotePosition[], poste: unknown, prix: unknown): Issue {
  const i = lePoste(positions, poste);
  if (i === null) return { error: "Poste introuvable : rechargez la page." };
  const lu = lirePrix(prix);
  if ("error" in lu) return lu;
  return {
    positions: positions.map((p, j) => (j === i ? { ...p, unit_price: lu.prix, total: quoteLineTotal(p.quantity, lu.prix), edited: true } : p)),
    message: "Prix enregistré.",
  };
}

/** Retirer un poste du devis. */
export function sansLePoste(positions: QuotePosition[], poste: unknown): Issue {
  const i = lePoste(positions, poste);
  if (i === null) return { error: "Poste introuvable : rechargez la page." };
  return { positions: positions.filter((_, j) => j !== i), message: "Poste retiré du devis." };
}

/**
 * En faire une option : hors du total du devis, au choix du client. Une option proposée est toujours chiffrée (le client
 * doit savoir ce qu'elle coûte) : sans prix sur le poste, `prix` est demandé.
 */
export function enOption(positions: QuotePosition[], poste: unknown, prix?: unknown): Issue {
  const i = lePoste(positions, poste);
  if (i === null) return { error: "Poste introuvable : rechargez la page." };
  let unitPrice = positions[i].unit_price;
  if (prix !== undefined && prix !== null && String(prix).trim() !== "") {
    const lu = lirePrix(prix);
    if ("error" in lu) return lu;
    unitPrice = lu.prix;
  }
  if (unitPrice === null) return { error: "Une option proposée au client est toujours chiffrée : indiquez son prix." };
  if (positions.filter((p, j) => p.option && j !== i).length >= 30) return { error: "30 options au maximum par devis." };
  return {
    positions: positions.map((p, j) => (j === i ? { ...p, unit_price: unitPrice, total: quoteLineTotal(p.quantity, unitPrice), option: true, edited: true } : p)),
    message: "Le poste est proposé en option au client.",
  };
}

/**
 * Répondre à la question de l'IA sur un poste : le choix donne la quantité, ou l'article de la bibliothèque (son prix et sa
 * désignation d'article), ou les deux ; la question disparaît, le poste est marqué corrigé.
 */
/** L'article d'une réponse tel qu'il est aujourd'hui dans la bibliothèque ; null : il n'y est plus. */
export type ArticleActuel = { id: string; designation: string; unit_price: number } | null;

/**
 * La réponse à une question de l'IA : la quantité du choix, et l'article du choix au prix qu'il a **aujourd'hui** dans la
 * bibliothèque (`actuel`, relu au moment d'appliquer), jamais à celui de la lecture des plans. L'article n'existe plus : la
 * quantité est gardée, le prix reste à donner (rien n'est rattaché). `actuel` absent (undefined) : le prix de la lecture.
 */
export function avecReponse(positions: QuotePosition[], poste: unknown, choix: unknown, actuel?: ArticleActuel): Issue {
  const i = lePoste(positions, poste);
  if (i === null) return { error: "Poste introuvable : rechargez la page." };
  const p = positions[i];
  const c = typeof choix === "number" && Number.isInteger(choix) ? p.question?.choix[choix] : undefined;
  if (!p.question || !c) return { error: "Cette question n'existe plus : rechargez la page." };
  const quantite = c.quantite ?? p.quantity;
  const article = c.article ? (actuel === undefined ? c.article : actuel && actuel.id === c.article.id ? actuel : null) : undefined;
  const prix = c.article ? (article ? article.unit_price : null) : p.unit_price;
  // L'explication de la quantité suit la réponse : une autre quantité est expliquée par le choix du patron (l'ancienne
  // explication, « ouvertures non déduites », ne vaut plus) ; la même quantité garde la sienne.
  const autreQuantite = c.quantite !== undefined && c.quantite !== p.quantity;
  const suivant: QuotePosition = {
    ...p,
    quantity: quantite,
    ...(autreQuantite ? { source: `Réponse choisie : ${c.libelle}`.slice(0, 300) } : {}),
    ...(c.article
      ? article
        ? { matched_item_id: article.id, item_label: article.designation.slice(0, 200), unit_price: prix }
        : { matched_item_id: null, item_label: null, unit_price: null }
      : {}),
    total: quoteLineTotal(quantite, prix),
    edited: true,
  };
  delete suivant.question;
  const message = c.article && !article ? "Réponse enregistrée. L'article n'est plus dans la bibliothèque : donnez le prix de ce poste." : "Réponse enregistrée.";
  return { positions: positions.map((x, j) => (j === i ? suivant : x)), message };
}

/**
 * L'article du choix d'une question, relu dans la bibliothèque de l'entreprise du devis (lecture seule) : undefined quand le
 * choix n'a pas d'article (ou que la question n'existe plus : avecReponse le dira), null quand l'article n'y est plus.
 */
export async function articleDeLaReponse(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  poste: unknown,
  choix: unknown,
): Promise<ArticleActuel | undefined | "illisible"> {
  const { data: quote } = await supabase.from("quotes").select("company_id, positions").eq("id", quoteId).maybeSingle();
  if (!quote) return undefined;
  const positions = readPositions(quote.positions);
  const i = lePoste(positions, poste);
  const c = i !== null && typeof choix === "number" && Number.isInteger(choix) ? positions[i].question?.choix[choix] : undefined;
  if (!c?.article) return undefined;
  const { data: item, error } = await supabase
    .from("price_items")
    .select("id, designation, unit_price")
    .eq("id", c.article.id)
    .eq("company_id", quote.company_id)
    .maybeSingle();
  // Lecture manquée (base injoignable) : on ne devine pas de prix, la réponse n'est pas appliquée.
  if (error) return "illisible";
  return item && item.unit_price !== null ? { id: item.id, designation: item.designation, unit_price: Number(item.unit_price) } : null;
}

type Ecriture = { positions?: QuotePosition[]; colonnes?: ColonnesPropres; message: string } | { error: string };

const valeur = (v: unknown) => (v === undefined || v === null || v === "" ? null : typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : v);

/** La correction ne change rien : mêmes postes (au contenu près), mêmes réglages (montants comparés en nombres). */
export function sansChangement(quote: { positions: unknown } & Record<string, unknown>, issue: { positions?: QuotePosition[]; colonnes?: Record<string, unknown> }) {
  if (issue.positions && JSON.stringify(issue.positions) !== JSON.stringify(readPositions(quote.positions))) return false;
  return Object.entries(issue.colonnes ?? {}).every(([k, v]) => valeur(quote[k]) === valeur(v));
}

/**
 * Écrit une correction de ce que voit le client (postes, ou rabais, escompte, introduction, conditions, validité), lue avec
 * la session de l'équipe : seulement la version que l'écran a lue, jamais un devis signé, ni pendant un envoi en suspens.
 * Nouvelle version (le lien déjà envoyé ne vaut plus pour elle, comme après « Enregistrer »), total HT recalculé ici avec le
 * rabais en vigueur après la correction.
 */
async function ecrireLeDevis(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  version: unknown,
  corriger: (quote: { positions: QuotePosition[] }) => Ecriture,
  confirme: boolean,
  avantEcriture?: () => Promise<{ error: string } | null>,
): Promise<{ error?: string; message?: string; companyId?: string; aConfirmer?: boolean; inchange?: boolean; version?: number }> {
  if (!Number.isInteger(version)) return { error: "Devis illisible : rechargez la page." };
  const { data: quote } = await supabase
    .from("quotes")
    .select(
      "company_id, status, version, positions, accepted_at, signed_on_paper_on, sent_at, sent_version, sent_channel, discount_kind, discount_value, cash_discount_percent, cash_discount_days, intro_text, terms_text, validity_days",
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  if (quote.status !== "done") return { error: "Le devis n'est pas prêt." };
  if (estSigne(quote)) return { error: DEVIS_SIGNE };
  if (quote.version !== version) return { error: DEVIS_CHANGE };
  const { data: reservation } = await supabase.from("quote_send_reservations").select("quote_id").eq("quote_id", quoteId).maybeSingle();
  if (reservation) return { error: ENVOI_A_CONFIRMER };
  const issue = corriger({ positions: readPositions(quote.positions) });
  if ("error" in issue) return issue;
  // Rien ne change (« Pour ce devis » réenregistré tel quel, un prix redonné identique) : rien n'est écrit, la version reste
  // (un devis chez le client garde son lien), et jamais l'avertissement « Ce devis est chez le client ».
  if (sansChangement(quote, issue)) return { message: issue.message, companyId: quote.company_id, inchange: true, version: quote.version };
  // Devis chez le client (pas signé) : corrigé seulement après l'avertissement (« Corriger, puis le renvoyer »), dit par
  // l'écran et confirmé ici ; le lien reçu ne vaudra plus, le devis repartira avec le même numéro.
  const avertissement = avertissementCorrection(quote);
  if (avertissement && !confirme) return { error: avertissement, aConfirmer: true };
  // Tout est contrôlé, rien n'est encore écrit : le dernier mot de l'appelant (« Appliquer » d'une consigne y pose sa marque).
  if (avantEcriture) {
    const refus = await avantEcriture();
    if (refus) return refus;
  }
  const positions = issue.positions ?? readPositions(quote.positions);
  const apres = { ...quote, ...(issue.colonnes ?? {}) } as Parameters<typeof remiseDuDevis>[0];
  const { data: saved, error } = await supabase
    .from("quotes")
    .update({
      ...(issue.colonnes ?? {}),
      ...(issue.positions ? { positions: issue.positions as unknown as NonNullable<Json> } : {}),
      total: quoteTotals(positions, new Set(), remiseDuDevis(apres)).net,
      version: quote.version + 1,
    })
    .eq("id", quoteId)
    .eq("status", "done")
    .eq("version", quote.version)
    .select("id");
  if (error) return { error: refusDeLaBase(error) ?? "Enregistrement impossible. Réessayez." };
  if (!saved?.length) return { error: DEVIS_CHANGE };
  // La version écrite : « Annuler » (poste-retire.ts) ne vaut que pour elle.
  return { message: issue.message, companyId: quote.company_id, version: quote.version + 1 };
}

/** Applique une correction des postes (donner un prix, retirer un poste, en faire une option) : voir ecrireLeDevis. */
export function corrigerLesPostes(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  version: unknown,
  corriger: (positions: QuotePosition[]) => Issue,
  { confirme = false, avantEcriture }: { confirme?: boolean; avantEcriture?: () => Promise<{ error: string } | null> } = {},
) {
  return ecrireLeDevis(supabase, quoteId, version, ({ positions }) => corriger(positions), confirme, avantEcriture);
}

/** « Pour ce devis » : rabais, escompte, introduction, conditions propres, validité (lirePourCeDevis) ; voir ecrireLeDevis. */
export function reglerLeDevis(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  version: unknown,
  input: PourCeDevis,
  { confirme = false }: { confirme?: boolean } = {},
) {
  return ecrireLeDevis(
    supabase,
    quoteId,
    version,
    () => {
      const lu = lirePourCeDevis(input ?? {});
      return "error" in lu ? lu : { colonnes: lu.colonnes, message: "Devis mis à jour." };
    },
    confirme,
  );
}

/**
 * « Ignorer la question » (« Je ne sais pas ») : elle disparaît, rien d'autre ne change ; jamais l'avertissement « Ce devis
 * est chez le client » (le client ne voit jamais les questions), et la version reste celle qui est chez le client. Seulement
 * la version que l'écran a lue, jamais un devis signé. Rend la version, l'empreinte des postes et le rang du poste, pour que
 * l'écran retire la question sans attendre ; un second appui sur une question déjà écartée rend la même réponse.
 */
export async function ecarterQuestion(supabase: SupabaseClient<Database>, quoteId: string, version: unknown, poste: unknown) {
  if (!Number.isInteger(version)) return { error: "Devis illisible : rechargez la page." };
  const { data: quote } = await supabase.from("quotes").select("company_id, status, version, positions, accepted_at, signed_on_paper_on, sent_at, sent_version").eq("id", quoteId).maybeSingle();
  if (!quote || quote.status !== "done") return { error: "Devis introuvable." };
  if (estSigne(quote)) return { error: DEVIS_SIGNE };
  if (quote.version !== version) return { error: DEVIS_CHANGE };
  const positions = readPositions(quote.positions);
  const i = lePoste(positions, poste);
  if (i === null) return { error: "Cette question n'existe plus : rechargez la page." };
  // Déjà écartée (second appui, écran pas encore relu) : rien à écrire, la même réponse, de quoi mettre l'écran à jour.
  if (!positions[i].question) {
    return { message: "Question ignorée.", companyId: quote.company_id, version: quote.version, empreinte: empreinteDesPostes(quote.positions), poste: i };
  }
  const sans = positions.map((p, j) => {
    if (j !== i) return p;
    const { question: _question, ...reste } = p;
    void _question;
    return reste;
  });
  const { data: saved, error } = await supabase
    .from("quotes")
    .update({ positions: sans as unknown as NonNullable<Json>, version: versionApresEcriturePostes(quote) })
    .eq("id", quoteId)
    .eq("status", "done")
    .eq("version", quote.version)
    .select("id, version, positions");
  if (error) return { error: refusDeLaBase(error) ?? "Enregistrement impossible. Réessayez." };
  if (!saved?.length) return { error: DEVIS_CHANGE };
  // La version et l'empreinte des postes après l'écriture : l'écran les garde pour son prochain enregistrement.
  return { message: "Question ignorée.", companyId: quote.company_id, version: saved[0].version, empreinte: empreinteDesPostes(saved[0].positions), poste: i };
}
