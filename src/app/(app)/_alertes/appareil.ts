"use client";

import { useEffect, useState } from "react";
import { deletePushSubscription, savePushSubscription, sendTestAlert } from "@/app/(app)/(coque)/parametres/alert-actions";
import { estIOS, type MemoireAccueil, type Permission, type StatutAppareil } from "./etat";
import { activerAppareil, desactiverAppareil, lireAppareil, testerAppareil, type Abonnements, type Navigateur, type Resultat, type Retour } from "./gestes";

// Alertes de cet appareil, côté navigateur : l'état et les gestes (gestes.ts) branchés sur le vrai navigateur et sur les
// actions serveur. Une seule logique pour les Réglages (PushAlerts) et pour la carte de l'accueil.

export const CHEMIN_MEMOIRE = "/api/alertes-accueil";

function navigateurReel(): Navigateur {
  const pushPossible = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  return {
    pushPossible,
    permission: () => (pushPossible ? (Notification.permission as Permission) : null),
    demanderPermission: async () => (await Notification.requestPermission()) as Permission,
    inscrits: async () => ((await navigator.serviceWorker.getRegistration("/"))?.pushManager as Abonnements | undefined) ?? null,
    inscrire: async () => {
      await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      return (await navigator.serviceWorker.ready).pushManager as Abonnements;
    },
  };
}

/** Application ouverte depuis son icône (écran d'accueil), pas dans un onglet du navigateur. */
function installee() {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

/**
 * Mémoire de la carte de l'accueil : un cookie posé par le serveur (un cookie écrit par la page ne tient que 7 jours dans
 * Safari), sans lecture de la base ni relecture de la page. En cas d'échec, la carte se redécidera à la visite suivante.
 */
/** La dernière écriture en cours : la suivante attend sa fin, pour que deux appuis rapprochés arrivent dans l'ordre. */
let ecritureEnCours: Promise<unknown> = Promise.resolve();

export function ecrireMemoireAccueil(valeur: MemoireAccueil | null) {
  ecritureEnCours = ecritureEnCours.then(() => {
    try {
      return fetch(CHEMIN_MEMOIRE, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ valeur }),
        keepalive: true,
      }).catch(() => undefined);
    } catch {
      // Pas de réseau : rien de grave, voir plus haut.
      return undefined;
    }
  });
}

/**
 * L'état des alertes de cet appareil et ses gestes. connus : les abonnements du compte (Réglages) ; sans eux, l'état vient du
 * seul navigateur (accueil : aucune lecture de la base à l'ouverture).
 */
export function useAlertesAppareil({ publicKey, connus }: { publicKey: string; connus?: string[] }) {
  const [status, setStatus] = useState<StatutAppareil>("loading");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [appareil, setAppareil] = useState({ iOS: false, iPad: false, installee: false });
  const [pending, setPending] = useState<"on" | "off" | "test" | null>(null);
  const [feedback, setFeedback] = useState<Retour | null>(null);
  const known = connus?.join("\n");

  useEffect(() => {
    let cancelled = false;
    async function detect() {
      const lu = await lireAppareil(navigateurReel(), publicKey, known === undefined ? undefined : known.split("\n"));
      if (cancelled) return;
      const iOS = estIOS(navigator.userAgent, navigator.maxTouchPoints ?? 0);
      setAppareil({ iOS, iPad: iOS && !/iPhone|iPod/.test(navigator.userAgent), installee: installee() });
      setStatus(lu.statut);
      setEndpoint(lu.endpoint);
    }
    void detect();
    return () => {
      cancelled = true;
    };
  }, [known, publicKey]);

  function appliquer(r: Resultat) {
    setFeedback(r.retour);
    if (r.statut) setStatus(r.statut);
    if (r.endpoint !== undefined) setEndpoint(r.endpoint);
    if (r.memoire !== undefined) ecrireMemoireAccueil(r.memoire);
  }

  async function activer() {
    setPending("on");
    setFeedback(null);
    appliquer(await activerAppareil(navigateurReel(), publicKey, savePushSubscription));
    setPending(null);
  }

  async function desactiver() {
    setPending("off");
    setFeedback(null);
    appliquer(await desactiverAppareil(navigateurReel(), endpoint, deletePushSubscription));
    setPending(null);
  }

  async function tester() {
    if (!endpoint) return;
    setPending("test");
    setFeedback(null);
    appliquer(await testerAppareil(navigateurReel(), endpoint, sendTestAlert));
    setPending(null);
  }

  return { status, endpoint, appareil, pending, feedback, activer, desactiver, tester };
}
