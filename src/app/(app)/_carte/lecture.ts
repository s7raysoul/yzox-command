"use server";

import { CHAMPS_CARTE, valeurCarte, type ChampCarte, type FicheCarte } from "@/companies/carte";
import { etatCarte } from "@/companies/carte-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";

// Lecture seule de la carte d'une entreprise pour le panneau « La carte de … » (lot 4) : ce qu'elle porte déjà (pour préremplir
// les champs et l'en-tête de lettre) et si elle est complète (etatCarte, la règle du développeur). L'écriture passe par
// enregistrerCarteEntreprise (src/app/(app)/_lettres/actions.ts).

export type CarteLue = {
  companyId: string;
  nom: string;
  court: string;
  complete: boolean;
  manques: ChampCarte[];
  valeurs: Record<ChampCarte, string>;
  /** La signature écrite à la main de l'entreprise (elle remplace le bloc construit), ou null. */
  signature: string | null;
};

const COLONNES = "id, name, short_name, legal_name, address, base_locality, phone, email, signatory_name, signatory_role, signature, website";

export async function lireCarte(companyId: string): Promise<CarteLue | { error: string }> {
  if (typeof companyId !== "string" || !UUID_RE.test(companyId)) return { error: "Entreprise introuvable." };
  const { supabase } = await requireUser();
  const [{ data, error }, etat] = await Promise.all([supabase.from("companies").select(COLONNES).eq("id", companyId).maybeSingle(), etatCarte(supabase, companyId)]);
  if (error || !data || !etat) return { error: "Lecture de la carte impossible : réessayez." };
  const fiche = data as unknown as FicheCarte;
  const valeurs = Object.fromEntries(CHAMPS_CARTE.map((c) => [c, valeurCarte(fiche, c) ?? ""])) as Record<ChampCarte, string>;
  return { companyId, nom: data.legal_name?.trim() || data.name, court: nomCourt({ name: data.name, short_name: data.short_name }), complete: etat.complete, manques: etat.manques, valeurs, signature: (data as { signature?: string | null }).signature?.trim() || null };
}
