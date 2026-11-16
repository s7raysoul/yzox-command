"use client";

import { useSearchParams } from "next/navigation";

/**
 * ?entreprise= de l'adresse affichée (lien d'un récapitulatif : un identifiant, ou « toutes »), tel quel ; null sans lien. Les
 * lignes d'une liste ainsi montrée le font suivre vers la page d'un chantier (avecEntreprise) ; la page le vérifie.
 */
export function useEntrepriseDuLien(): string | null {
  const valeur = useSearchParams().get("entreprise");
  return valeur && /^([0-9a-f-]{36}|toutes)$/i.test(valeur) ? valeur : null;
}
