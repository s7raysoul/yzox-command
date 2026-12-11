"use client";

import { useCallback, useRef, useState } from "react";

// Un seul appui à la fois sur un bouton qui écrit (relecture du 11.12.2026 : deux appuis rapides créaient deux prix posés).
// L'état React ne suffit pas : il ne change qu'au rendu suivant, et un second appui le lit encore à faux. Le verrou est une
// référence, prise et rendue sur-le-champ ; l'état ne sert qu'à l'affichage (« Enregistrement… », boutons grisés).

export function useVerrou() {
  const pris = useRef(false);
  const [enCours, setEnCours] = useState(false);
  /** Prend le verrou ; faux s'il est déjà pris (l'appui est ignoré). */
  const prendre = useCallback(() => {
    if (pris.current) return false;
    pris.current = true;
    setEnCours(true);
    return true;
  }, []);
  const rendre = useCallback(() => {
    pris.current = false;
    setEnCours(false);
  }, []);
  return { enCours, prendre, rendre };
}
