// Motifs d'écartement de l'ancien Tri (liste de Projets) et classe d'option de ses feuilles (retour de la messagerie). La feuille
// « Pourquoi écarter ce chantier ? » est partie avec la page du Tri (lot 8, ménage).
import type { TriageReason } from "@/app/(app)/_decisions/gestes-actions";

export const REASON_OPTIONS: { value: Exclude<TriageReason, "autre">; label: string; tenderOnly?: boolean }[] = [
  { value: "trop_petit", label: "Trop petit" },
  { value: "trop_loin", label: "Trop loin" },
  { value: "pas_notre_metier", label: "Pas notre métier" },
  { value: "deja_attribue", label: "Entreprise ou installateur déjà choisi" },
  { value: "carnet_plein", label: "Carnet de commandes plein" },
  { value: "delai_trop_court", label: "Délai trop court", tenderOnly: true },
];

/** Bouton d'option pleine largeur de 48 px (feuilles du tri : retour de la messagerie). */
export const sheetOptionClass =
  "flex min-h-12 w-full items-center justify-between gap-3 rounded-control border border-line-strong bg-surface px-4 py-2.5 text-left text-[15px] font-medium text-fg transition-colors hover:border-faint hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-50";
