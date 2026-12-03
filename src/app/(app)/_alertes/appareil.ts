"use client";

import { useEffect, useState } from "react";
import { deletePushSubscription, savePushSubscription, sendTestAlert } from "@/app/(app)/(coque)/parametres/alert-actions";
import { COOKIE_ALERTES_ACCUEIL, estIOS, statutAppareil, type MemoireAccueil, type Permission, type StatutAppareil } from "./etat";

// Alertes de cet appareil, côté navigateur : lire l'état, activer, désactiver, envoyer une alerte de test. Une seule logique
// pour les Réglages (PushAlerts) et pour le bloc de l'accueil.

export type Retour = { error?: string; message?: string } | null;

/** Clé publique VAPID (base64 URL) en octets, la forme qu'attend le navigateur. */
function keyBytes(base64Url: string) {
  const base64 = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(current: ArrayBuffer | null, expected: Uint8Array) {
  if (!current || current.byteLength !== expected.length) return false;
  const bytes = new Uint8Array(current);
  return bytes.every((b, i) => b === expected[i]);
}

function supportsPush() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Application ouverte depuis son icône (écran d'accueil), pas dans un onglet du navigateur. */
function installee() {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

/** Mémoire du bloc de l'accueil (cookie de cet appareil) ; sans cookie possible, la page s'affiche juste quand même. */
export function ecrireMemoireAccueil(valeur: MemoireAccueil | null) {
  try {
    document.cookie =
      valeur === null
        ? `${COOKIE_ALERTES_ACCUEIL}=; Path=/; Max-Age=0; SameSite=Lax`
        : `${COOKIE_ALERTES_ACCUEIL}=${valeur}; Path=/; Max-Age=34560000; SameSite=Lax`;
  } catch {
    // Cookies refusés : le bloc se redécidera à chaque visite.
  }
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
  const [feedback, setFeedback] = useState<Retour>(null);
  const known = connus?.join("\n");

  useEffect(() => {
    let cancelled = false;
    async function detect() {
      const pushPossible = supportsPush();
      const permission = pushPossible ? (Notification.permission as Permission) : null;
      const found = pushPossible && permission !== "denied" ? ((await currentSubscription().catch(() => null))?.endpoint ?? null) : null;
      const next = statutAppareil({ pushPossible, permission, abonnement: found, connus: known === undefined ? undefined : known.split("\n") });
      if (cancelled) return;
      const iOS = estIOS(navigator.userAgent, navigator.maxTouchPoints ?? 0);
      setAppareil({ iOS, iPad: iOS && !/iPhone|iPod/.test(navigator.userAgent), installee: installee() });
      setStatus(next);
      setEndpoint(next === "denied" || next === "unsupported" ? null : found);
    }
    void detect();
    return () => {
      cancelled = true;
    };
  }, [known]);

  async function activer() {
    setPending("on");
    setFeedback(null);
    try {
      // En premier, pendant le geste de l'utilisateur : Safari refuse la demande d'autorisation autrement.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "denied" : "off");
        if (permission !== "denied") setFeedback({ error: "Les alertes n'ont pas été autorisées." });
        return;
      }
      await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const registration = await navigator.serviceWorker.ready;
      const key = keyBytes(publicKey);
      let subscription = await registration.pushManager.getSubscription();
      // Abonnement créé avec d'anciennes clés : le navigateur refuse d'en créer un autre tant qu'il existe.
      if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const result = await savePushSubscription(subscription.toJSON());
      setFeedback(result);
      if (!result.error) {
        setStatus("on");
        setEndpoint(subscription.endpoint);
        ecrireMemoireAccueil("actives");
      }
    } catch {
      setFeedback({ error: "Activation impossible sur ce navigateur. Réessayez." });
    } finally {
      setPending(null);
    }
  }

  async function desactiver() {
    setPending("off");
    setFeedback(null);
    try {
      const subscription = await currentSubscription();
      const target = subscription?.endpoint ?? endpoint;
      await subscription?.unsubscribe();
      const result = target ? await deletePushSubscription(target) : { message: "Alertes désactivées sur cet appareil." };
      setFeedback(result);
      setStatus("off");
      setEndpoint(null);
      // Désactivées exprès dans les Réglages : l'accueil ne les repropose pas sur cet appareil.
      ecrireMemoireAccueil("range");
    } catch {
      setFeedback({ error: "Désactivation impossible. Réessayez." });
    } finally {
      setPending(null);
    }
  }

  async function tester() {
    if (!endpoint) return;
    setPending("test");
    setFeedback(null);
    try {
      const result = await sendTestAlert(endpoint);
      setFeedback(result);
      if (result.error && /expiré|plus abonné/.test(result.error)) {
        setStatus("off");
        ecrireMemoireAccueil(null);
      }
    } catch {
      setFeedback({ error: "Envoi impossible. Réessayez." });
    } finally {
      setPending(null);
    }
  }

  return { status, endpoint, appareil, pending, feedback, activer, desactiver, tester };
}
