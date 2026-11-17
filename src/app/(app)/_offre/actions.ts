"use server";

import { revalidatePath } from "next/cache";
import { sansRelanceApresDepot } from "@/followups/ecarter";
import { requireUser } from "@/lib/auth";
import { UUID_RE, isIsoDay } from "@/lib/validation";

// Les gestes de l'écran « L'offre » (lot 4) : « Offre déposée » et « Retirer le dépôt » (fonctions de la base offre_deposer et
// offre_retirer_depot, migration 20261116100000), et la date de validité d'une attestation déjà déposée. Actions minces : la
// base vérifie et refuse ; ici, ses codes deviennent les phrases des formes du lot 4.

export type FaconDepot = "simap" | "poste" | "email" | "en_main";
const FACONS: readonly FaconDepot[] = ["simap", "poste", "email", "en_main"];

type Resultat = { error?: string; message?: string };

/** Les phrases des formes du lot 4 pour un code de la base. */
function phrase(code: string | undefined, message: string | undefined, quoi: "depot" | "retrait"): string {
  switch (code) {
    case "42501":
      return "Ce geste est réservé à l'équipe : reconnectez-vous, puis réessayez.";
    case "22023":
      if (message?.includes("simap")) return "Choisissez comment l'offre a été remise.";
      if (message?.includes("à venir")) return "La date de remise ne peut pas être à venir.";
      if (message?.includes("seule une offre")) return "Seule une offre se dépose.";
      return "Enregistrement impossible : réessayez.";
    case "55000":
      return message || "Cette offre a été écartée : reprenez-la avant de la dire déposée.";
    case "P0002":
      return quoi === "retrait" && message?.includes("rien à retirer") ? "Cette offre n'est pas déposée : rechargez la page." : "Cette lettre ou cette offre n'existe plus : rechargez la page.";
    default:
      return "Enregistrement impossible : réessayez.";
  }
}

function revaliderOffre(projectId?: string | null) {
  for (const path of ["/", "/chantiers"]) revalidatePath(path);
  if (projectId) revalidatePath(`/chantiers/${projectId}`);
}

/**
 * « Oui, elle est déposée » : la façon (simap, poste, e-mail, en main propre) et ce qui manquait encore dans l'application
 * (ne bloque rien). Le chantier passe en « Devis » pour l'entreprise (le rail le range).
 */
export async function deposerOffre(draftId: string, par: string, manques: { prix: number; pieces: string[] } | null): Promise<Resultat> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Cette lettre ou cette offre n'existe plus : rechargez la page." };
  if (!FACONS.includes(par as FaconDepot)) return { error: "Choisissez comment l'offre a été remise." };
  const propres =
    manques && Number.isInteger(manques.prix) && manques.prix >= 0 && Array.isArray(manques.pieces) && manques.pieces.every((p) => typeof p === "string" && p.length <= 60)
      ? { prix: manques.prix, pieces: manques.pieces.slice(0, 20) }
      : null;
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("offre_deposer", { p_draft: draftId, p_par: par, ...(propres && (propres.prix > 0 || propres.pieces.length > 0) ? { p_manques: propres } : {}) });
  if (error) return { error: phrase(error.code, error.message, "depot") };
  // Déposée : plus de date de relance (aucune relance ne se propose pour une offre ; elle resterait « à relancer » pour rien).
  await sansRelanceApresDepot(supabase, draftId);
  const { data: d } = await supabase.from("offer_drafts").select("project_id").eq("id", draftId).maybeSingle();
  revaliderOffre(d?.project_id);
  const deja = (data as { deja?: boolean } | null)?.deja === true;
  return { message: deja ? "Dépôt corrigé." : "Offre déposée : le chantier passe en « Devis »." };
}

/** « Retirer le dépôt » : l'offre redevient à préparer, le chantier revient où il était. */
export async function retirerDepot(draftId: string): Promise<Resultat> {
  if (typeof draftId !== "string" || !UUID_RE.test(draftId)) return { error: "Cette lettre ou cette offre n'existe plus : rechargez la page." };
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("offre_retirer_depot", { p_draft: draftId });
  if (error) return { error: phrase(error.code, error.message, "retrait") };
  const { data: d } = await supabase.from("offer_drafts").select("project_id").eq("id", draftId).maybeSingle();
  revaliderOffre(d?.project_id);
  return { message: "Dépôt retiré : l'offre est de nouveau à préparer." };
}

/** Corrige la date de validité d'une attestation déposée (vide : sans fin). */
export async function corrigerValidite(documentId: string, date: string | null): Promise<Resultat> {
  if (typeof documentId !== "string" || !UUID_RE.test(documentId)) return { error: "Attestation introuvable : rechargez la page." };
  if (date !== null && (typeof date !== "string" || !isIsoDay(date))) return { error: "Date de validité invalide." };
  const { supabase } = await requireUser();
  // Jamais une validité qui finit avant la délivrance (même règle que le dépôt, saveCompanyDocument).
  if (date) {
    const { data: doc } = await supabase.from("company_documents").select("issued_on").eq("id", documentId).maybeSingle();
    if (doc?.issued_on && date < doc.issued_on) return { error: "La validité ne peut pas finir avant la date de délivrance du document." };
  }
  const { data, error } = await supabase.from("company_documents").update({ expires_on: date }).eq("id", documentId).select("company_id");
  if (error) return { error: "Enregistrement impossible : réessayez." };
  if (!data?.length) return { error: "Attestation introuvable : rechargez la page." };
  revalidatePath("/");
  revalidatePath(`/entreprises/${data[0].company_id}`);
  return { message: date ? "Date de validité corrigée." : "Date retirée : l'attestation est « Prête, date à vérifier »." };
}

export type SaisieReference = { objet: string; maitre_ouvrage?: string; lieu?: string; annee?: string; volume?: string };

/**
 * « Ajouter une référence » (étape 4, D9) : une référence rangée de l'entreprise (company_references), proposée dans ses offres.
 * L'objet est demandé ; le reste est facultatif. Les bornes sont celles de la table (la base refuse aussi au-delà).
 */
export async function ajouterReference(companyId: string, saisie: SaisieReference): Promise<Resultat> {
  if (typeof companyId !== "string" || !UUID_RE.test(companyId)) return { error: "Entreprise introuvable : rechargez la page." };
  const net = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const objet = net(saisie?.objet, 300);
  if (!objet) return { error: "Écrivez ce qui a été fait (par exemple « Rénovation de 24 salles de bains »)." };
  const anneeTexte = net(saisie?.annee, 4);
  const annee = anneeTexte ? Number(anneeTexte) : null;
  if (anneeTexte && (!Number.isInteger(annee) || annee! < 1950 || annee! > 2100)) return { error: "L'année s'écrit en quatre chiffres, par exemple 2024." };
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("company_references").insert({
    company_id: companyId,
    objet,
    maitre_ouvrage: net(saisie?.maitre_ouvrage, 200),
    lieu: net(saisie?.lieu, 120),
    annee,
    volume: net(saisie?.volume, 200),
    created_by: user.id,
  });
  if (error) return { error: error.code === "42501" ? "Ce geste est réservé à l'équipe : reconnectez-vous, puis réessayez." : "Enregistrement impossible : réessayez." };
  revalidatePath(`/carte-entreprise/${companyId}`);
  revalidatePath(`/entreprises/${companyId}`);
  return { message: "Référence ajoutée : elle sera proposée dans les offres." };
}
