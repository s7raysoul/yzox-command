"use client";

import { usePathname, useSearchParams } from "next/navigation";

/**
 * ?entreprise= de l'adresse affichée (lien d'un récapitulatif : un identifiant, ou « toutes »), tel quel ; null sans lien, et
 * null là où il n'est pas obéi (seules la liste des chantiers et la page d'un chantier le suivent) : il ne se propage jamais
 * vers une page qui ne l'appliquerait pas. Les lignes et les messages le font suivre vers la page d'un chantier
 * (avecEntreprise) ; la page le vérifie.
 */
export function useEntrepriseDuLien(): string | null {
  const valeur = useSearchParams().get("entreprise");
  const chemin = usePathname();
  if (chemin !== "/chantiers" && !chemin.startsWith("/chantiers/")) return null;
  return valeur && /^([0-9a-f-]{36}|toutes)$/i.test(valeur) ? valeur : null;
}
