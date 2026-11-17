// Un geste quand le réseau coupe : un message sur place, jamais la page d'erreur (devis, carnet). Module pur, testé.

/** Le geste n'a peut-être pas abouti : on ne le prétend ni fait ni défait. */
export const SANS_RESEAU = "Pas de réseau : le geste n'a peut-être pas abouti. Réessayez quand la connexion revient.";
/** Un envoi coupé en route : la page relue dira s'il est parti (il ne part jamais deux fois). */
export const SANS_RESEAU_ENVOI = "Pas de réseau : on ne sait pas encore si c'est parti. Rechargez la page quand la connexion revient : elle le dira (rien ne part deux fois).";

/**
 * Lance l'action du serveur ; une coupure (la promesse rejetée) devient { error } comme un refus du serveur. Chaque action
 * de ces écrans rend déjà son refus dans `error` : l'appelant le dit sur place, de la même façon.
 */
export async function auReseau<T extends { error?: string } | null>(action: () => Promise<T>, texte: string = SANS_RESEAU): Promise<T> {
  try {
    return await action();
  } catch {
    return { error: texte } as NonNullable<T>;
  }
}
