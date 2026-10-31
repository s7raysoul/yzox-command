"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseSwissNumber } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE, isEmail } from "@/lib/validation";
import { MAX_QUOTE_POSITIONS, quoteLineTotal, quoteTotals, type QuotePosition } from "@/quotes/positions";
import { markQuoteSent, sendQuote } from "@/quotes/send";
import { isPlanFolder, removePlanFolder } from "@/quotes/storage";

type ActionResult = { error?: string; message?: string } | null;

const MAX_AMOUNT = 1_000_000_000;
const CONFLICT =
  "Le devis a été modifié entre-temps par un autre membre de l'équipe : vos modifications n'ont pas été enregistrées. Rechargez la page.";
const UNREADABLE = "Postes illisibles : rechargez la page.";

/** Désignation raccourcie pour un message d'erreur. */
function short(text: string) {
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

/**
 * Enregistre le devis corrigé dans l'éditeur. Les lignes lues par l'IA gardent ce que le navigateur ne peut pas changer
 * (CFC, unité, article de la bibliothèque, source, note) ; les totaux sont recalculés ici.
 */
export async function saveQuote(quoteId: string, _prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };

  const { data: quote } = await supabase.from("quotes").select("company_id, status, version, positions").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  if (quote.status !== "done") return { error: "Le devis n'est pas prêt." };
  // Les lignes renvoient aux postes de la version ouverte dans le navigateur : une autre version les aurait décalés.
  const version = Number(formData.get("version"));
  if (!Number.isInteger(version) || version !== quote.version) return { error: CONFLICT };

  const title = String(formData.get("title") ?? "").trim();
  const clientName = String(formData.get("client_name") ?? "").trim();
  const clientAddress = String(formData.get("client_address") ?? "").trim();
  const clientEmail = String(formData.get("client_email") ?? "").trim();
  if (!title) return { error: "Indiquez le chantier." };
  if (title.length > 200) return { error: "Le nom du chantier est trop long (200 caractères au maximum)." };
  if (clientName.length > 200) return { error: "Le nom du client est trop long (200 caractères au maximum)." };
  if (clientAddress.length > 500) return { error: "L'adresse du client est trop longue (500 caractères au maximum)." };
  if (clientEmail.length > 320) return { error: "L'e-mail du client est trop long (320 caractères au maximum)." };
  if (clientEmail && !isEmail(clientEmail)) return { error: "L'e-mail du client n'est pas valide." };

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

    if (line.origin === null || line.origin === undefined) {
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
    positions.push({
      cfc: nextCfc,
      designation,
      quantity,
      unit: nextUnit,
      matched_item_id: before.matched_item_id,
      item_label: before.item_label,
      unit_price: price,
      total: quoteLineTotal(quantity, price),
      confidence: before.confidence,
      source: before.source,
      note: before.note,
      edited: Boolean(before.edited) || changed,
    });
  }

  // Mise à jour conditionnelle : rien n'est écrit si quelqu'un a enregistré une autre version entre-temps.
  const { data: saved, error } = await supabase
    .from("quotes")
    .update({
      title,
      client_name: clientName || null,
      client_address: clientAddress || null,
      client_email: clientEmail || null,
      positions: positions as unknown as NonNullable<Json>,
      total: quoteTotals(positions).net,
      version: version + 1,
    })
    .eq("id", quoteId)
    .eq("status", "done")
    .eq("version", version)
    .select("id");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  if (!saved?.length) return { error: CONFLICT };

  revalidatePath(`/entreprises/${quote.company_id}/devis/${quoteId}`);
  revalidatePath(`/entreprises/${quote.company_id}/devis`);
  return { message: "Devis enregistré." };
}

/** Pages où un envoi apparaît : le devis, la liste des devis, le suivi commercial et l'accueil. */
function revalidateSent(companyId: string, quoteId: string) {
  revalidatePath(`/entreprises/${companyId}/devis/${quoteId}`);
  revalidatePath(`/entreprises/${companyId}/devis`);
  revalidatePath("/suivi");
  revalidatePath("/");
}

/** Envoie le devis au client par e-mail, avec le PDF ; le clic sur « Envoyer le devis » de la fenêtre vaut confirmation. */
export async function sendQuoteAction(
  quoteId: string,
  input: { to: string; subject: string; body: string; version: number },
): Promise<{ error?: string; message?: string }> {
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
  });
  // Envoi réussi, ou échec enregistré (affiché sur la page du devis). Rien n'est écrit pour un conflit ou une saisie refusée :
  // la page n'est pas rafraîchie, et la fenêtre reste ouverte avec son message.
  if (!result.error || written) revalidateSent(quote.company_id, quoteId);
  return result;
}

/** Entreprise sans réglages d'envoi : le devis envoyé par un autre moyen entre dans le suivi. */
export async function markQuoteSentAction(quoteId: string, version: number): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  if (!Number.isInteger(version)) return { error: "Devis illisible : rechargez la page." };
  const { data: quote } = await supabase.from("quotes").select("company_id").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable." };

  const result = await markQuoteSent(supabase, quoteId, version);
  if (!result.error) revalidateSent(quote.company_id, quoteId);
  return result;
}

/** Supprime le devis, puis les plans encore dans le stockage (lecture en cours ou interrompue). */
export async function deleteQuote(quoteId: string): Promise<{ error?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(quoteId)) return { error: "Devis introuvable." };
  const { data: quote } = await supabase.from("quotes").select("company_id, plans_folder").eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable." };

  const { error } = await supabase.from("quotes").delete().eq("id", quoteId);
  if (error) return { error: "Suppression impossible. Réessayez." };
  // Clé de service : l'équipe ne peut pas supprimer dans ce dépôt. Le chemin est revérifié avant (la colonne est modifiable).
  if (quote.plans_folder && isPlanFolder(quote.company_id, quote.plans_folder)) {
    await removePlanFolder(createAdminClient(), quote.plans_folder);
  }

  revalidatePath(`/entreprises/${quote.company_id}/devis`);
  // Un devis envoyé disparaît aussi du suivi et de l'accueil.
  revalidatePath("/suivi");
  revalidatePath("/");
  redirect(`/entreprises/${quote.company_id}/devis`);
}
