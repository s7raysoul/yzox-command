"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { lireNoteChantier, lireTypeChantier, type FiltresChantiers } from "@/chantiers/type-chantier";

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

/** Choix à retrouver au retour d'une fiche, y compris si on ouvre le lien dans un nouvel onglet. */
export function useFiltresDuLien(): FiltresChantiers {
  const params = useSearchParams();
  const surListe = usePathname() === "/chantiers";
  const type = surListe && params.getAll("type").length === 1 ? lireTypeChantier(params.get("type")) : null;
  const note = surListe ? lireNoteChantier(params.get("note")) : null;
  return useMemo(() => ({ type, note }), [type, note]);
}
