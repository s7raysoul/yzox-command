"use client";

import { MailQuestion } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { abandonnerLEnvoi, confirmerLEnvoi, renvoyerLeDevis } from "@/app/(app)/_devis/actions";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { texteRenvoi } from "@/offers/texte-envoi";
import type { GesteEnSuspens } from "@/quotes/envoi-reserve";

/**
 * Envoi en suspens (ancien écran du devis, sans refonte) : la phrase et les réponses viennent de quoteSendPending, selon la
 * voie (e-mail, lien à partager, « Remis en main propre ») ; aucune adresse vide n'est montrée. Le devis ne peut ni changer
 * ni repartir tant que la réponse n'a pas été donnée.
 */
export function EnvoiEnSuspens({
  quoteId,
  etat,
  recipient,
  phrase,
  gestes,
}: {
  quoteId: string;
  etat: "en_cours" | "non_confirme";
  recipient: string | null;
  phrase: string;
  gestes: GesteEnSuspens[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ error?: string; message?: string } | null>(null);

  function run(action: (id: string) => Promise<{ error?: string; message?: string }>, question?: string) {
    if (question && !confirm(question)) return;
    setResult(null);
    startTransition(async () => {
      const r = await action(quoteId);
      setResult(r);
      if (!r.error) router.refresh();
    });
  }

  if (etat === "en_cours" || gestes.length === 0) {
    return <Notice icon={<MailQuestion aria-hidden />}>{phrase}</Notice>;
  }
  // Le contenu d'un avis est une ligne (<span>) : boutons et messages restent en éléments de ligne ou hors de l'avis.
  return (
    <div className="space-y-2">
      <Notice tone="warning" icon={<MailQuestion aria-hidden />}>
        <span className="block break-words">{phrase}</span>
        <span className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {gestes.includes("confirmer") && (
            <Button size="sm" variant="primary" loading={pending} onClick={() => run(confirmerLEnvoi)}>
              Oui, il est parti
            </Button>
          )}
          {gestes.includes("renvoyer") && recipient && (
            <Button size="sm" disabled={pending} onClick={() => run(renvoyerLeDevis, `Renvoyer le devis ? ${texteRenvoi(recipient)}`)}>
              Renvoyer
            </Button>
          )}
          {gestes.includes("abandonner") && (
            <Button size="sm" variant={gestes.length === 1 ? "primary" : "ghost"} disabled={pending} onClick={() => run(abandonnerLEnvoi)}>
              Non, il n&apos;est pas parti
            </Button>
          )}
        </span>
      </Notice>
      {result?.error && <FormMessage>{result.error}</FormMessage>}
      {result?.message && <FormMessage tone="success">{result.message}</FormMessage>}
    </div>
  );
}
