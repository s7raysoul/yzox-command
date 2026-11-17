"use server";

import { revalidatePath } from "next/cache";
import { REPORT_RATE, phraseCorriges, reporterLEmail } from "@/architects/recipients";
import { isSafePublicUrl } from "@/architects/safe-url";
import { requireUser } from "@/lib/auth";
import { UUID_RE, isEmail } from "@/lib/validation";

type FormState = { error?: string; message?: string } | null;

/** Corrige à la main l'e-mail, le site et le téléphone d'un architecte, puis complète ses brouillons sans destinataire. */
export async function updateArchitect(architectId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (email && !isEmail(email)) return { error: "L'adresse e-mail n'est pas valide." };
  const rawWebsite = String(formData.get("website") ?? "").trim();
  // « www.bureau.ch » est accepté : on ajoute https://.
  const website = rawWebsite && !/^https?:\/\//i.test(rawWebsite) ? `https://${rawWebsite}` : rawWebsite;
  if (website && !isSafePublicUrl(website)) return { error: "Le site web doit être une adresse internet valide (https://…)." };
  const phone = String(formData.get("phone") ?? "").trim();
  if (phone.length > 40) return { error: "Le numéro de téléphone est trop long (40 caractères au maximum)." };

  const { data: current } = await supabase.from("architects").select("email").eq("id", architectId).maybeSingle();
  if (!current) return { error: "Architecte introuvable." };

  const { error } = await supabase
    .from("architects")
    .update({
      email: email || null,
      website: website || null,
      phone: phone || null,
      // Un e-mail saisi à la main remplace la source trouvée par la recherche.
      ...(email !== (current.email ?? "") ? { email_source_url: null, email_confidence: email ? "manuel" : null } : {}),
    })
    .eq("id", architectId);
  if (error) return { error: "Enregistrement impossible." };

  // L'e-mail est enregistré : un report raté dans les lettres ne fait pas planter la page, il est dit (refait au matin).
  const { filled, corriges, rate } = email ? await reporterLEmail(supabase, architectId) : { filled: 0, corriges: 0, rate: false };
  revalidatePath(`/architectes/${architectId}`);
  revalidatePath("/architectes");
  // Les lettres complétées : « Vos lettres et offres » et le compte de l'accueil.
  if (filled > 0) for (const path of ["/lettres-et-offres", "/"]) revalidatePath(path);
  if (rate) return { message: REPORT_RATE };
  const completes = filled > 0 ? `${filled} lettre${filled > 1 ? "s" : ""} complétée${filled > 1 ? "s" : ""}.` : null;
  // Les lettres dont le patron avait corrigé le destinataire à la main : jamais changées, et c'est dit.
  const corrigees = phraseCorriges(corriges);
  if (corrigees) return { message: ["E-mail enregistré.", completes, corrigees].filter(Boolean).join(" ") };
  return { message: completes ? `Enregistré. ${completes}` : "Enregistré." };
}

/** Notes internes de l'équipe sur un bureau (contacts, habitudes, chantiers communs). */
export async function saveArchitectNotes(architectId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };
  const notes = String(formData.get("notes") ?? "").trim();
  if (notes.length > 5000) return { error: "Les notes sont trop longues (5000 caractères au maximum)." };

  const { data, error } = await supabase
    .from("architects")
    .update({ notes: notes || null })
    .eq("id", architectId)
    .select("id");
  if (error || !data?.length) return { error: "Enregistrement impossible." };
  revalidatePath(`/architectes/${architectId}`);
  return { message: "Notes enregistrées." };
}
