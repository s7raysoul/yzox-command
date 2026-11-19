"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { aNoter, cibleDuLien, toucherIgnore } from "./une-seule-navigation-regle";

/**
 * La page affichée arrive encore : le squelette d'une page (loading.tsx, role="status") ou la place d'un bloc qui attend sa
 * lecture (Attente, aria-hidden ; ou la marque d'un bloc sans place grise, data-bloc-en-route). Les boutons d'un geste en cours
 * (aria-busy, sans aria-hidden) ne comptent pas.
 */
function pageEnRoute() {
  return document.querySelector('[aria-busy="true"][role="status"], [aria-busy="true"][aria-hidden="true"], [data-bloc-en-route]') !== null;
}

/** Un clic qui peut suivre un lien dans la même fenêtre (bouton principal, sans touche de modification). */
function clicSimple(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** L'adresse de page visée par le lien cliqué, et l'adresse affichée ; null si ce n'est pas un lien de page de l'outil. */
function lienDePage(event: MouseEvent): { cible: string; adresse: string } | null {
  const lien = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(lien instanceof HTMLAnchorElement)) return null;
  const ici = window.location;
  const cible = cibleDuLien(lien.getAttribute("href") ?? "", ici, { target: lien.getAttribute("target"), download: lien.hasAttribute("download") });
  return cible ? { cible, adresse: `${ici.pathname}${ici.search}` } : null;
}

/**
 * Posé une fois dans la mise en page de l'outil. Un toucher sur un lien qui redemanderait une page déjà en route est ignoré
 * (une-seule-navigation-regle.ts) : la page continue d'arriver, sans une deuxième requête au serveur. Ne rend rien.
 *
 * Deux temps : la décision d'ignorer se prend en capture, avant le lien de Next (qui ne navigue pas après preventDefault) ; le
 * lien n'est noté « en route » qu'à la fin du chemin du clic (sur window, sans capture). Un clic arrêté en route par une
 * question « Quitter la page ? » refusée (stopPropagation : devis, prix à garder) n'y arrive pas : il n'est pas noté, et le même
 * lien répond de nouveau dès qu'on le retouche.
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
    const ignores = new WeakSet<Event>();
    function decider(event: MouseEvent) {
      if (event.defaultPrevented || !clicSimple(event)) return;
      const lien = lienDePage(event);
      if (!lien) return;
      const maintenant = Date.now();
      const attendu = enRoute.current;
      const ignore = toucherIgnore({
        ...lien,
        depuisMs: maintenant - depuis.current,
        pageEnRoute: pageEnRoute(),
        enRoute: attendu ? { cible: attendu.cible, depuisMs: maintenant - attendu.t } : null,
      });
      // Ni le routeur (le lien de Next ne navigue pas après preventDefault) ni le navigateur ne repartent.
      if (ignore) {
        event.preventDefault();
        ignores.add(event);
      }
    }
    function noter(event: MouseEvent) {
      // Le lien de Next a appelé preventDefault pour naviguer lui-même : ce n'est pas un arrêt. Seul un clic arrêté en route
      // (stopPropagation) n'arrive pas jusqu'ici. Un toucher ignoré par la garde ne repousse pas l'attente.
      if (ignores.has(event) || !clicSimple(event)) return;
      const lien = lienDePage(event);
      if (lien && aNoter(lien.cible, lien.adresse)) enRoute.current = { cible: lien.cible, t: Date.now() };
    }
    // Retour arrière du navigateur : ce qui était en route ne l'est plus.
    const oublier = () => {
      enRoute.current = null;
    };
    document.addEventListener("click", decider, true);
    window.addEventListener("click", noter);
    window.addEventListener("popstate", oublier);
    return () => {
      document.removeEventListener("click", decider, true);
      window.removeEventListener("click", noter);
      window.removeEventListener("popstate", oublier);
    };
  }, []);

  return null;
}
