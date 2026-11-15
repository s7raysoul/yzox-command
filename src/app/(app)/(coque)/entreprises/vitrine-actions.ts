"use server";

import { revalidatePath } from "next/cache";
import { brandColorError, cleanMarkLetters, normalizeHex } from "@/brand/mark";
import { ADMIN_ONLY, isAdmin, requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { signerMatches } from "@/quotes/presign";
import { parseSignature } from "@/quotes/signature";

// Vitrine client d'une entreprise : sceau, couleur des boutons de ses devis et signature manuscrite du signataire.
// La signature est réservée aux administrateurs (contrôle ici, et RLS de company_signatures).

type ActionResult = { error?: string; message?: string };
export type MarkFormState = ActionResult | null;

/** Pages où la vitrine se voit : la fiche et la liste des entreprises (pastille « Vitrine 3 sur 7 »). */
function revalidateVitrine(companyId: string) {
  revalidatePath(`/entreprises/${companyId}`);
  revalidatePath("/entreprises");
}

/** Lettres du sceau et couleur des boutons : vides, elles reviennent aux lettres calculées et à l'encre noire. */
export async function saveCompanyMark(companyId: string, _prev: MarkFormState, formData: FormData): Promise<MarkFormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(companyId)) return { error: "Entreprise introuvable." };

  const lettersInput = String(formData.get("mark_letters") ?? "").trim();
  const letters = lettersInput ? cleanMarkLetters(lettersInput) : null;
  if (lettersInput && !letters) return { error: "Lettres non valables : 1 à 4 lettres ou chiffres." };
  const colorInput = String(formData.get("brand_color") ?? "").trim();
  const color = colorInput ? normalizeHex(colorInput) : null;
  if (colorInput) {
    const colorError = brandColorError(colorInput);
    if (colorError) return { error: colorError };
  }

  const { data: saved, error } = await supabase
    .from("companies")
    .update({ mark_letters: letters, brand_color: color })
    .eq("id", companyId)
    .select("id");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  if (!saved?.length) return { error: "Entreprise introuvable." };

  revalidateVitrine(companyId);
  return { message: "Sceau et couleur enregistrés." };
}

/**
 * Signature tracée par le signataire de la fiche, enregistrée pour l'entreprise et pour celles cochées dans « Utiliser
 * aussi pour » (seulement si leur signataire est le même). Un nouveau tracé remplace l'ancien ; le choix de signer
 * d'avance est gardé.
 */
export async function saveCompanySignature(companyId: string, input: { signature: string; alsoFor: string[] }): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  const others = Array.isArray(input?.alsoFor) ? input.alsoFor.map(String).filter((id) => UUID_RE.test(id) && id !== companyId) : [];
  if (!UUID_RE.test(companyId) || others.length > 50) return { error: "Entreprise introuvable." };
  const parsed = parseSignature(String(input?.signature ?? ""));
  // Le message d'erreur du client parle d'accepter le devis : ici, on enregistre.
  if ("error" in parsed) return { error: parsed.error.replace("avant d'accepter", "avant d'enregistrer") };

  const { data: companies } = await supabase
    .from("companies")
    .select("id, signatory_name")
    .in("id", [companyId, ...others]);
  const signatory = companies?.find((c) => c.id === companyId)?.signatory_name?.replace(/\s+/g, " ").trim();
  if (!companies || signatory === undefined) return { error: "Entreprise introuvable." };
  if (!signatory || signatory.length < 2) return { error: "Indiquez d'abord la personne habilitée à signer (Renseignements administratifs)." };
  const targets = companies.filter((c) => c.id === companyId || signerMatches(signatory, c.signatory_name)).map((c) => c.id);

  const png = `\\x${parsed.png.toString("hex")}`;
  const { error } = await supabase.from("company_signatures").upsert(
    targets.map((id) => ({ company_id: id, png, signer_name: signatory.slice(0, 120), updated_at: new Date().toISOString(), updated_by: user.id })),
  );
  if (error) return { error: "Enregistrement de la signature impossible. Réessayez." };

  for (const id of targets) revalidateVitrine(id);
  return { message: targets.length > 1 ? `Signature enregistrée pour ${targets.length} entreprises.` : "Signature enregistrée." };
}

/** Retire la signature de l'entreprise ; les devis déjà envoyés gardent leur copie figée. */
export async function removeCompanySignature(companyId: string): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  if (!UUID_RE.test(companyId)) return { error: "Entreprise introuvable." };

  const { error } = await supabase.from("company_signatures").delete().eq("company_id", companyId);
  if (error) return { error: "Suppression impossible. Réessayez." };

  revalidateVitrine(companyId);
  return { message: "Signature supprimée." };
}

/** Signer d'avance les devis envoyés (case cochée dans la fenêtre d'envoi) ou non. */
export async function setPresignQuotes(companyId: string, presign: boolean): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  if (!(await isAdmin(supabase, user.id))) return { error: ADMIN_ONLY };
  if (!UUID_RE.test(companyId) || typeof presign !== "boolean") return { error: "Entreprise introuvable." };

  const { data: saved, error } = await supabase
    .from("company_signatures")
    .update({ presign_quotes: presign, updated_at: new Date().toISOString(), updated_by: user.id })
    .eq("company_id", companyId)
    .select("company_id");
  if (error) return { error: "Enregistrement impossible. Réessayez." };
  if (!saved?.length) return { error: "Aucune signature enregistrée pour cette entreprise." };

  revalidateVitrine(companyId);
  return { message: presign ? "Vos devis partiront signés d'avance." : "Vos devis partiront sans signature d'avance." };
}
