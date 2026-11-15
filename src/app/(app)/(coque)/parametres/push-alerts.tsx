"use client";

import { Bell, BellOff, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { FormMessage } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { Bouton } from "@/kit/bouton";
import { deletePushSubscription, savePushSubscription, sendTestAlert } from "./alert-actions";

type Status = "loading" | "unsupported" | "denied" | "off" | "on";
type Feedback = { error?: string; message?: string } | null;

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

/**
 * Alertes de cet appareil : l'état vient du navigateur (abonnement, autorisation), croisé avec les abonnements
 * enregistrés pour votre compte (`knownEndpoints`) : un abonnement que le serveur ne connaît plus compte comme désactivé.
 */
export function PushAlerts({ publicKey, knownEndpoints }: { publicKey: string; knownEndpoints: string[] }) {
  const [status, setStatus] = useState<Status>("loading");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [pending, setPending] = useState<"on" | "off" | "test" | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const known = knownEndpoints.join("\n");

  useEffect(() => {
    let cancelled = false;
    async function detect() {
      let next: Status = "off";
      let found: string | null = null;
      if (!supportsPush()) next = "unsupported";
      else if (Notification.permission === "denied") next = "denied";
      else {
        found = (await currentSubscription().catch(() => null))?.endpoint ?? null;
        next = found && known.split("\n").includes(found) ? "on" : "off";
      }
      if (cancelled) return;
      setStatus(next);
      setEndpoint(found);
    }
    void detect();
    return () => {
      cancelled = true;
    };
  }, [known]);

  async function activate() {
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
      }
    } catch {
      setFeedback({ error: "Activation impossible sur ce navigateur. Réessayez." });
    } finally {
      setPending(null);
    }
  }

  async function deactivate() {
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
    } catch {
      setFeedback({ error: "Désactivation impossible. Réessayez." });
    } finally {
      setPending(null);
    }
  }

  async function test() {
    if (!endpoint) return;
    setPending("test");
    setFeedback(null);
    try {
      const result = await sendTestAlert(endpoint);
      setFeedback(result);
      if (result.error && /expiré|plus abonné/.test(result.error)) setStatus("off");
    } catch {
      setFeedback({ error: "Envoi impossible. Réessayez." });
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-3">
      {/* L'état de cet appareil, en clair (lu par le lecteur d'écran quand il change). */}
      <p role="status" className="flex min-h-6 items-center gap-2 text-courant font-semibold text-encre">
        {status === "loading" && <span className="text-encre-2">Vérification de cet appareil…</span>}
        {status === "on" && (
          <>
            <Bell aria-hidden className="size-5 shrink-0 stroke-2 text-action-texte" />
            Alertes actives sur cet appareil
          </>
        )}
        {(status === "off" || status === "denied" || status === "unsupported") && (
          <>
            <BellOff aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
            Alertes pas activées sur cet appareil
          </>
        )}
      </p>
      {status === "denied" && (
        <Notice tone="warning">
          Les alertes sont bloquées pour ce site : autorisez les notifications dans les réglages du navigateur, puis rechargez la page.
        </Notice>
      )}
      {status === "unsupported" && (
        <Notice>
          Ce navigateur ne gère pas les alertes. Sur iPhone (iOS 16.4 ou plus récent), ajoutez d&apos;abord l&apos;application à
          l&apos;écran d&apos;accueil : Partager, puis « Sur l&apos;écran d&apos;accueil ». Ouvrez-la ensuite depuis son icône.
        </Notice>
      )}

      {status === "off" && (
        <Bouton icone={Bell} enCours={pending === "on"} onClick={activate}>
          {pending === "on" ? "Activation…" : "Activer les alertes"}
        </Bouton>
      )}
      {status === "on" && (
        <div className="flex flex-wrap gap-2">
          <Bouton variante="secondaire" taille="compacte" icone={Send} enCours={pending === "test"} disabled={pending !== null && pending !== "test"} onClick={test}>
            {pending === "test" ? "Envoi…" : "Envoyer une alerte de test"}
          </Bouton>
          <Bouton variante="discret" taille="compacte" icone={BellOff} enCours={pending === "off"} disabled={pending !== null && pending !== "off"} onClick={deactivate}>
            Désactiver
          </Bouton>
        </div>
      )}

      {feedback?.error && <FormMessage>{feedback.error}</FormMessage>}
      {feedback?.message && <FormMessage tone="success">{feedback.message}</FormMessage>}
    </div>
  );
}
