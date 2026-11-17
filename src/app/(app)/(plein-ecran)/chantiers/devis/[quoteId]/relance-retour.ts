// La relance d'un devis ouverte dans la messagerie (module pur, testé) : l'appareil garde, dans le stockage de l'onglet, que la
// messagerie a été ouverte pour cette relance, pour reposer la question au retour (« est-elle partie ? »), même après un
// rechargement. Sans cela, la relance restait « à valider » et « Envoyer la relance » rouvrait la messagerie : elle pouvait
// partir deux fois sans qu'on le sache. Le stockage peut être bloqué : chaque lecture et écriture est protégée, et sans
// stockage la question est seulement posée dans le panneau, comme avant.

const CLE = "devis:relance-messagerie";
/** La question n'est posée qu'après ce délai (le temps d'ouvrir la messagerie) … */
export const DELAI_RETOUR_MS = 4000;
/** … et plus après celui-ci (une ouverture ancienne ne se repose plus). */
export const EXPIRATION_RETOUR_MS = 6 * 3600_000;

type Stockage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Acces = () => Stockage;

const parDefaut: Acces = () => sessionStorage;

/** Au toucher de « Envoyer la relance » (la messagerie) : la relance et l'instant. */
export function noterOuverture(relanceId: string, maintenant = Date.now(), acces: Acces = parDefaut) {
  try {
    acces().setItem(CLE, JSON.stringify({ id: relanceId, at: maintenant }));
  } catch {
    // Stockage bloqué : la question reste posée dans le panneau seulement.
  }
}

/** Après « Oui, elle est partie », « Ne pas relancer » ou un envoi d'ici : plus de question à reposer. */
export function oublierOuverture(acces: Acces = parDefaut) {
  try {
    acces().removeItem(CLE);
  } catch {}
}

/**
 * Faut-il reposer la question pour cette relance ? Oui si la messagerie a été ouverte pour elle, il y a plus que le délai et
 * moins que l'expiration ; une ouverture expirée est oubliée. Toute lecture impossible : non.
 */
export function questionAuRetour(relanceId: string, maintenant = Date.now(), acces: Acces = parDefaut): boolean {
  try {
    const lu = JSON.parse(acces().getItem(CLE) ?? "null") as { id?: unknown; at?: unknown } | null;
    if (!lu || typeof lu.id !== "string" || typeof lu.at !== "number") return false;
    const ecoule = maintenant - lu.at;
    if (ecoule > EXPIRATION_RETOUR_MS || ecoule < 0) {
      oublierOuverture(acces);
      return false;
    }
    return lu.id === relanceId && ecoule > DELAI_RETOUR_MS;
  } catch {
    return false;
  }
}

/** La question reposée au retour. */
export const QUESTION_AU_RETOUR = "Vous aviez ouvert votre messagerie pour cette relance : est-elle partie ?";
