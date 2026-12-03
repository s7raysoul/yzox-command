"use server";

import { revalidatePath } from "next/cache";
import { lireFormulaireAjout, lireReponseAjout, validerAjout, type ErreursAjout } from "@/architects/ajout";
import { estUnCanton, nomDuCanton } from "@/architects/cantons";
import { argumentsDeRecherche, lireFiltres, lireReponseChercher, type Bureau, type Filtres } from "@/architects/carnet";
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
  // L'adresse n'est écrite que si le formulaire l'envoie (le canton déduit la suit, sauf un canton choisi à la main).
  const avecAdresse = formData.has("address");
  const address = String(formData.get("address") ?? "").replace(/\s+/g, " ").trim();
  if (address.length > 300) return { error: "L'adresse est trop longue (300 caractères au maximum)." };

  const { data: current } = await supabase.from("architects").select("email").eq("id", architectId).maybeSingle();
  if (!current) return { error: "Architecte introuvable." };

  const { error } = await supabase
    .from("architects")
    .update({
      email: email || null,
      website: website || null,
      phone: phone || null,
      ...(avecAdresse ? { address: address || null } : {}),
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

/**
 * « Voir la suite » du carnet : la page suivante des bureaux, pour les mêmes filtres (une lecture, architectes_chercher). Les
 * filtres reçus du navigateur sont relus comme ceux de l'adresse : une valeur inconnue est ignorée.
 */
export async function bureauxSuivants(filtres: Filtres, apres: number): Promise<{ bureaux: Bureau[]; total: number } | { error: string }> {
  const { supabase } = await requireUser();
  const f = lireFiltres({ canton: filtres?.canton ?? "", q: String(filtres?.q ?? ""), origine: filtres?.aLaMain ? "main" : "", tri: filtres?.tri ?? "" });
  const { data, error } = await supabase.rpc("architectes_chercher", argumentsDeRecherche(f, Number(apres) || 0));
  if (error) return { error: "La suite n'a pas pu se charger. Réessayez." };
  const r = lireReponseChercher(data);
  return { bureaux: r.bureaux, total: r.total };
}

export type EtatAjout = {
  /** Ce qui ne va pas, champ par champ (près de chaque champ). */
  erreurs?: ErreursAjout;
  /** Une erreur qui ne vise aucun champ. */
  error?: string;
  /** Le bureau existe déjà : rien n'est écrit, l'écran mène à sa fiche. */
  existe?: { id: string; message: string };
  /** Le bureau est ajouté : l'écran ouvre sa fiche. */
  cree?: { id: string; message: string };
} | null;

/** « Ajouter un architecte » : vérifie le formulaire, puis architecte_ajouter (un bureau ajouté, ou celui qui existe déjà). */
export async function ajouterArchitecte(_prev: EtatAjout, formData: FormData): Promise<EtatAjout> {
  const { supabase } = await requireUser();
  const verifie = validerAjout(lireFormulaireAjout(formData));
  if (!verifie.ok) return { erreurs: verifie.erreurs };
  const { data, error } = await supabase.rpc("architecte_ajouter", verifie.args);
  const r = lireReponseAjout(data, error);
  if (r.etat === "refus") return r.champ ? { erreurs: { [r.champ]: r.message } } : { error: r.message };
  if (r.etat === "echec") return { error: r.message };
  if (r.etat === "existe") return { existe: { id: r.id, message: r.message } };
  revalidatePath("/architectes");
  return { cree: { id: r.id, message: r.message } };
}

/**
 * Le canton d'un bureau, choisi à la main (il ne bouge plus quand l'adresse change), ou effacé (« vide ») : l'adresse reprend
 * la main (déclencheur architects_canton).
 */
export async function changerCanton(architectId: string, canton: string): Promise<FormState> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(architectId)) return { error: "Architecte introuvable." };
  const sigle = canton.trim().toUpperCase();
  if (sigle && !estUnCanton(sigle)) return { error: "Choisissez un canton dans la liste." };
  const { data, error } = await supabase.from("architects").update({ canton: sigle || null }).eq("id", architectId).select("canton").maybeSingle();
  if (error || !data) return { error: "Enregistrement impossible. Réessayez." };
  revalidatePath(`/architectes/${architectId}`);
  revalidatePath("/architectes");
  if (sigle) return { message: `Canton enregistré : ${nomDuCanton(sigle)}.` };
  return { message: data.canton ? `Le canton suit l'adresse : ${nomDuCanton(data.canton)}.` : "Canton retiré." };
}
