"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { cibleDuLien, toucherIgnore } from "./une-seule-navigation-regle";

/**
 * La page affichée arrive encore : le squelette d'une page (loading.tsx, role="status") ou la place d'un bloc qui attend sa
 * lecture (Attente, aria-hidden ; ou la marque d'un bloc sans place grise, data-bloc-en-route). Les boutons d'un geste en cours
 * (aria-busy, sans aria-hidden) ne comptent pas.
 */
function pageEnRoute() {
  return document.querySelector('[aria-busy="true"][role="status"], [aria-busy="true"][aria-hidden="true"], [data-bloc-en-route]') !== null;
}

/**
 * Posé une fois dans la mise en page de l'outil. Un toucher sur un lien qui redemanderait une page déjà en route est ignoré
 * (une-seule-navigation-regle.ts) : la page continue d'arriver, sans une deuxième requête au serveur. Ne rend rien.
 */
export function UneSeuleNavigation() {
  const pathname = usePathname();
  const recherche = useSearchParams().toString();
  const depuis = useRef(0);
  const enRoute = useRef<{ cible: string; t: number } | null>(null);

  useEffect(() => {
    // L'adresse vient de changer (ou la page vient de s'ouvrir) : le compte repart, et le lien attendu est arrivé.
    depuis.current = Date.now();
    enRoute.current = null;
  }, [pathname, recherche]);

  useEffect(() => {
    function auToucher(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const lien = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(lien instanceof HTMLAnchorElement)) return;
      const ici = window.location;
      const cible = cibleDuLien(lien.getAttribute("href") ?? "", ici, { target: lien.getAttribute("target"), download: lien.hasAttribute("download") });
      if (!cible) return;
      const maintenant = Date.now();
      const attendu = enRoute.current;
      const ignore = toucherIgnore({
        cible,
        adresse: `${ici.pathname}${ici.search}`,
        depuisMs: maintenant - depuis.current,
        pageEnRoute: pageEnRoute(),
        enRoute: attendu ? { cible: attendu.cible, depuisMs: maintenant - attendu.t } : null,
      });
      if (ignore) {
        // Ni le routeur (le lien de Next ne navigue pas après preventDefault) ni le navigateur ne repartent.
        event.preventDefault();
        return;
      }
      enRoute.current = { cible, t: maintenant };
      // Même adresse (page déjà arrivée, relue au toucher) : l'adresse ne changera pas ; la page relue est là quand le contenu
      // change à l'écran.
      if (cible === `${ici.pathname}${ici.search}`) attendreLeContenu();
    }
    let observateur: MutationObserver | null = null;
    function attendreLeContenu() {
      observateur?.disconnect();
      const contenu = document.getElementById("contenu") ?? document.body;
      observateur = new MutationObserver(() => {
        observateur?.disconnect();
        observateur = null;
        enRoute.current = null;
      });
      observateur.observe(contenu, { childList: true, subtree: true, characterData: true });
    }
    // En capture : avant le lien de Next, qui lit defaultPrevented.
    document.addEventListener("click", auToucher, true);
    return () => {
      document.removeEventListener("click", auToucher, true);
      observateur?.disconnect();
    };
  }, []);

  return null;
}
