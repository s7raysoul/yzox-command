"use client";

import { Bell, BellOff, Send } from "lucide-react";
import { Avis } from "@/app/(app)/_outils/avis";
import { useAlertesAppareil } from "@/app/(app)/_alertes/appareil";
import { Bouton } from "@/kit/bouton";

/**
 * Alertes de cet appareil : l'état vient du navigateur (abonnement, autorisation), croisé avec les abonnements
 * enregistrés pour votre compte (`knownEndpoints`) : un abonnement que le serveur ne connaît plus compte comme désactivé.
 * La logique (lire l'état, activer, désactiver, tester) est commune avec le bloc de l'accueil (`_alertes/appareil.ts`).
 */
export function PushAlerts({ publicKey, knownEndpoints }: { publicKey: string; knownEndpoints: string[] }) {
  const { status, pending, feedback, activer: activate, desactiver: deactivate, tester: test } = useAlertesAppareil({ publicKey, connus: knownEndpoints });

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
        <Avis ton="attention">
          Les alertes sont bloquées pour ce site : autorisez les notifications dans les réglages du navigateur, puis rechargez la page.
        </Avis>
      )}
      {status === "unsupported" && (
        <Avis>
          Ce navigateur ne gère pas les alertes. Sur iPhone (iOS 16.4 ou plus récent), ajoutez d&apos;abord l&apos;application à
          l&apos;écran d&apos;accueil : Partager, puis « Sur l&apos;écran d&apos;accueil ». Ouvrez-la ensuite depuis son icône.
        </Avis>
      )}

      {status === "off" && (
        <Bouton icone={Bell} large enCours={pending === "on"} onClick={activate} className="sm:w-auto">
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

      {feedback?.error && <Avis ton="erreur">{feedback.error}</Avis>}
      {feedback?.message && <Avis ton="fait">{feedback.message}</Avis>}
    </div>
  );
}
