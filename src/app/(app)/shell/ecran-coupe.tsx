"use client";

import { useEffect, useRef } from "react";
import { useMessage } from "@/kit/message";

// L'écran ouvert en entier (ouverture de l'application, rechargement) arrive en un seul flux : la coque d'abord, puis chaque
// bloc à son tour. Si ce flux est coupé en route (la fonction du serveur arrêtée, le réseau perdu), les blocs pas encore
// arrivés gardent leur place grise sans fin : le navigateur ne dit rien. Ici, s'il reste une place grise que le serveur
// devait encore remplir et que plus rien n'arrive, l'écran le dit, avec « Réessayer » (qui recharge la page).
//
// Deux signes que plus rien n'arrivera : le document a fini de charger (une coupure propre) ; ou aucun bloc n'est arrivé
// depuis un long moment (une coupure nette : le navigateur ne déclare alors jamais le document fini, essai du 19.11.2026).
//
// Jamais pour une navigation au toucher (un onglet, un lien) : là, les morceaux arrivent après le chargement du document,
// par un autre chemin, et un morceau perdu se dit déjà de lui-même (SansErreur, error.tsx). Le signe regardé n'existe que dans
// le document reçu du serveur : la marque qu'il pose à la place de chaque bloc qu'il doit encore envoyer.

/** Après la fin du chargement du document : le temps de laisser les derniers morceaux reçus se poser à l'écran. */
export const APRES_LE_CHARGEMENT_MS = 2_500;

/**
 * Aucun bloc arrivé depuis ce temps alors qu'il en reste : le flux est tenu pour coupé. Plus long que l'écart entre deux blocs
 * d'un écran qui arrive normalement, même lentement (la base coupe une lecture à 8 secondes).
 */
export const SANS_NOUVELLES_MS = 15_000;

/** L'écran est regardé à ce rythme, et au plus pendant ce temps après l'ouverture (ensuite, plus rien n'est en route). */
const RYTHME_MS = 1_000;
const SUIVI_MAX_MS = 3 * 60_000;

/** Le message reste jusqu'au « Réessayer » ou au changement de page (dix minutes au plus). */
const DUREE_DU_MESSAGE_MS = 10 * 60_000;

/**
 * L'écran est-il resté incomplet ? Oui s'il reste une place grise visible ET une marque de bloc que le serveur devait encore
 * envoyer, sur l'adresse où le document a été ouvert, et que plus rien n'arrivera : le document a fini de charger depuis un
 * instant (chargeDepuisMs), ou aucun bloc n'est arrivé depuis longtemps (sansNouvellesDepuisMs). Pas d'alerte si l'on a
 * changé d'adresse depuis (la page est une autre), ni tant que des blocs arrivent encore.
 */
export function ecranReste(etat: {
  placesGrises: boolean;
  blocsAttendusDuServeur: boolean;
  adresseAuDepart: string;
  adresse: string;
  /** Depuis combien de temps le document a fini de charger ; null : il charge encore. */
  chargeDepuisMs: number | null;
  /** Depuis combien de temps le nombre de blocs attendus n'a pas bougé. */
  sansNouvellesDepuisMs: number;
}): boolean {
  if (!etat.placesGrises || !etat.blocsAttendusDuServeur || etat.adresse !== etat.adresseAuDepart) return false;
  return (etat.chargeDepuisMs !== null && etat.chargeDepuisMs >= APRES_LE_CHARGEMENT_MS) || etat.sansNouvellesDepuisMs >= SANS_NOUVELLES_MS;
}

/** Ce que le document montre : une place grise visible ; les marques de blocs encore attendus du serveur (posées dans le document reçu). */
function etatDuDocument() {
  return {
    placesGrises: [...document.querySelectorAll('[aria-busy="true"]')].some((e) => e.getClientRects().length > 0),
    blocsAttendus: document.querySelectorAll('template[id^="B:"]').length,
  };
}

/** Posé une fois dans la mise en page de l'outil, sous les messages. Ne rend rien. */
export function EcranCoupe() {
  const montrer = useMessage();
  const dire = useRef(montrer);
  useEffect(() => {
    dire.current = montrer;
  }, [montrer]);
  useEffect(() => {
    const adresseAuDepart = window.location.href;
    const debut = Date.now();
    let attendus = -1;
    let dernierBloc = debut;
    let charge: number | null = null;
    const suivi = setInterval(() => {
      const maintenant = Date.now();
      const { placesGrises, blocsAttendus } = etatDuDocument();
      // Un bloc de plus est arrivé (ou de nouveaux sont annoncés) : le flux vit.
      if (blocsAttendus !== attendus) {
        attendus = blocsAttendus;
        dernierBloc = maintenant;
      }
      if (document.readyState === "complete") charge ??= maintenant;
      const adresse = window.location.href;
      const reste = ecranReste({
        placesGrises,
        blocsAttendusDuServeur: blocsAttendus > 0,
        adresseAuDepart,
        adresse,
        chargeDepuisMs: charge === null ? null : maintenant - charge,
        sansNouvellesDepuisMs: maintenant - dernierBloc,
      });
      if (reste) dire.current("L'écran n'est pas arrivé en entier.", { reessayer: () => window.location.reload(), duree: DUREE_DU_MESSAGE_MS, partAuToucher: false });
      // Fini : l'écran l'a dit ; ou l'on a changé de page ; ou tout est arrivé (document chargé, plus rien d'attendu) ; ou le suivi a assez duré.
      const toutEstLa = charge !== null && maintenant - charge >= APRES_LE_CHARGEMENT_MS && (blocsAttendus === 0 || !placesGrises);
      if (reste || adresse !== adresseAuDepart || toutEstLa || maintenant - debut >= SUIVI_MAX_MS) clearInterval(suivi);
    }, RYTHME_MS);
    return () => clearInterval(suivi);
  }, []);
  return null;
}
