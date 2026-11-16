import type { Role } from "@/team/rules";

// Ce que dit la confirmation d'un changement de rôle (lot 7b), module pur : jamais d'un seul appui, et plus nettement quand on
// change son propre rôle (on perd ses droits tout de suite).

const DROITS = "gérer l'équipe, la collecte du matin et le récapitulatif, ni supprimer une entreprise";

export function confirmationRole({ nom, vers, soiMeme }: { nom: string; vers: Role; soiMeme: boolean }): { titre: string; phrase: string; bouton: string } {
  if (vers === "membre") {
    return soiMeme
      ? {
          titre: "Repasser vous-même en membre ?",
          phrase: `Vous ne pourrez plus ${DROITS}, dès maintenant. Seul un autre administrateur pourra vous rendre ce rôle.`,
          bouton: "Oui, je repasse en membre",
        }
      : {
          titre: `Repasser ${nom} en membre ?`,
          phrase: `${nom} ne pourra plus ${DROITS}. Son travail de tous les jours ne change pas.`,
          bouton: `Repasser ${nom} en membre`,
        };
  }
  return {
    titre: `Faire de ${nom} un administrateur ?`,
    phrase: `${nom} pourra gérer l'équipe, la collecte du matin et le récapitulatif, et supprimer une entreprise.`,
    bouton: `Faire de ${nom} un administrateur`,
  };
}
