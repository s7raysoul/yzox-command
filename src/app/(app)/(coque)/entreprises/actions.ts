"use server";

import { revalidatePath } from "next/cache";
import { supprimerDuStockage } from "@/lib/stockage";
import { redirect } from "next/navigation";
import { isAdmin, requireUser } from "@/lib/auth";
import { geocodeLocality } from "@/lib/geocode";
import { LOGO_BUCKET } from "@/quotes/limits";
import { UUID_RE } from "@/lib/validation";
import { reporterCarteDansLettres } from "@/offers/carte-lettres";
import { adresseApresEnregistrement, ficheAEcrire, parseCompany } from "./fiche-formulaire";
import { phraseDuRefus } from "@/quotes/refus-de-la-base";
import { refusDeLEcriture } from "@/companies/refus-ecriture";
import { ENTREPRISE_A_DEVIS_SIGNE_OU_ENVOYE, supprimerEntreprise } from "./suppression";

export type CompanyFormState = { error?: string };

/** Position de la localité de base (geo.admin.ch) : null si vide, introuvable ou service indisponible. */
async function basePosition(locality: string | null) {
  const found = locality ? await geocodeLocality(locality).catch(() => null) : null;
  return { base_east: found?.east ?? null, base_north: found?.north ?? null, base_label: found?.label ?? null };
}

export async function createCompany(_prev: CompanyFormState, formData: FormData): Promise<CompanyFormState> {
  const { supabase } = await requireUser();
  const company = parseCompany(formData);
  if (typeof company === "string") return { error: company };

  const position = await basePosition(company.base_locality ?? null);
  const { error } = await supabase.from("companies").insert({ ...company, ...position });
  if (error) return { error: refusDeLEcriture(error, "L'enregistrement a échoué. Réessayez.") };

  revalidatePath("/", "layout");
  redirect("/entreprises");
}

export async function updateCompany(
  id: string,
  _prev: CompanyFormState,
  formData: FormData,
): Promise<CompanyFormState> {
  const { supabase } = await requireUser();
  // Codes déjà dans la fiche : un code absent de la liste de l'écran reste s'il est toujours coché (jamais effacé en silence).
  const { data: stored } = await supabase.from("companies").select("base_locality, base_east, cfc_codes").eq("id", id).maybeSingle();
  const company = parseCompany(formData, stored?.cfc_codes ?? []);
  if (typeof company === "string") return { error: company };

  // Les champs de la carte (coordonnées, raison sociale, qui signe) ne sont jamais écrits ici : seule la carte les change. La
  // localité de base n'est écrite que si ce formulaire l'a changée (ficheAEcrire).
  const { colonnes, localiteChangee } = ficheAEcrire(company, formData);
  // Localité changée : sa position est cherchée de nouveau. Inchangée mais pas encore située : on cherche celle enregistrée
  // (sans réécrire la localité elle-même). Sinon, on garde la position.
  const position = localiteChangee
    ? await basePosition(company.base_locality ?? null)
    : stored?.base_locality?.trim() && stored.base_east == null
      ? await basePosition(stored.base_locality.trim())
      : {};
  // Métiers, cantons, rayon, base, tailles, appels d'offres, réactivation : la base recalcule les notes de l'entreprise dans
  // cette écriture (environ 1,2 s). Attente dépassée ou interblocage : rien n'est écrit, la phrase le dit (refusDeLEcriture).
  const { error } = await supabase.from("companies").update({ ...colonnes, ...position }).eq("id", id);
  if (error) return { error: refusDeLEcriture(error, "L'enregistrement a échoué. Réessayez.") };
  // La carte se reporte dans les lettres en préparation de l'entreprise (accord du patron du 16.11.2026). Retour sur la page de
  // l'entreprise, qui dit « Fiche enregistrée » et combien de lettres ont été complétées, ou que le report a échoué.
  const report = UUID_RE.test(id) ? await reporterCarteDansLettres(supabase, { companyId: id }) : null;

  revalidatePath("/", "layout");
  redirect(adresseApresEnregistrement(id, report));
}

/**
 * Supprime une entreprise : réservé aux administrateurs (supprimerEntreprise refuse un membre avant toute écriture). Rend
 * { error } en mots si c'est refusé ou si la base refuse ; supprimée, retour à la liste.
 */
export async function deleteCompany(id: string): Promise<{ error?: string }> {
  const { supabase, user } = await requireUser();
  const rendu = await supprimerEntreprise(id, {
    estAdministrateur: () => isAdmin(supabase, user.id),
    cheminsDocuments: async (companyId) => {
      const { data } = await supabase.from("company_documents").select("storage_path").eq("company_id", companyId).limit(1000);
      return (data ?? []).map((d) => d.storage_path);
    },
    retirerDocuments: (chemins) => supprimerDuStockage(supabase.storage.from("documents"), chemins, "supprimer une entreprise : documents"),
    cheminLogo: async (companyId) => {
      const { data } = await supabase.from("companies").select("logo_path").eq("id", companyId).maybeSingle();
      return data?.logo_path ?? null;
    },
    retirerLogo: (chemin) => supprimerDuStockage(supabase.storage.from(LOGO_BUCKET), [chemin], "supprimer une entreprise : logo"),
    aUnDevisSigne: async (companyId) => {
      // Signé en ligne, sur papier, ou noté gagné.
      const { data, error } = await supabase
        .from("quotes")
        .select("id")
        .eq("company_id", companyId)
        .or("accepted_at.not.is.null,signed_on_paper_on.not.is.null,outcome.eq.gagne")
        .limit(1);
      // Lecture manquée : on ne supprime pas à l'aveugle (la base refuserait de toute façon, YZ016).
      return Boolean(error) || (data?.length ?? 0) > 0;
    },
    aUnDevisEnvoye: async (companyId) => {
      const [{ data: envoyes, error: e1 }, { data: journal, error: e2 }] = await Promise.all([
        supabase.from("quotes").select("id").eq("company_id", companyId).not("sent_at", "is", null).limit(1),
        supabase.from("quote_envois").select("id, quotes!inner(company_id)").eq("quotes.company_id", companyId).limit(1),
      ]);
      return Boolean(e1 || e2) || (envoyes?.length ?? 0) > 0 || (journal?.length ?? 0) > 0;
    },
    supprimerFiche: async (companyId) => {
      const { data, error } = await supabase.from("companies").delete().eq("id", companyId).select("id");
      if (error) return { error: phraseDuRefus(error, { YZ016: ENTREPRISE_A_DEVIS_SIGNE_OU_ENVOYE }) ?? "La suppression a échoué. Réessayez." };
      return { supprimees: data?.length ?? 0 };
    },
  });
  if ("error" in rendu) return { error: rendu.error };
  revalidatePath("/", "layout");
  // La liste des entreprises dit ce qui s'est passé : « Entreprise supprimée. », ou les fichiers qui partiront plus tard.
  redirect(`/entreprises?supprimee=${rendu.restes}`);
}
