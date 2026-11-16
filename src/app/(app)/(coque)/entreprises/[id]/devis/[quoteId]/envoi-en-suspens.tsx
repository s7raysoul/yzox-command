"use client";

import { MailQuestion } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { abandonnerLEnvoi, confirmerLEnvoi, renvoyerLeDevis } from "@/app/(app)/_devis/actions";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { texteRenvoi } from "@/offers/texte-envoi";

/**
 * Envoi par e-mail en suspens (ancien écran du devis, sans refonte) : « Envoi en cours… » les cinq premières minutes, puis
 * « Envoi non confirmé » avec les trois réponses. Le devis ne peut ni changer ni repartir tant qu'elles n'ont pas été données.
 */
export function EnvoiEnSuspens({ quoteId, etat, recipient }: { quoteId: string; etat: "en_cours" | "non_confirme"; recipient: string }) {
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

  if (etat === "en_cours") {
    return <Notice icon={<MailQuestion aria-hidden />}>Envoi en cours à {recipient}… Rechargez la page dans quelques minutes.</Notice>;
  }
  // Le contenu d'un avis est une ligne (<span>) : boutons et messages restent en éléments de ligne ou hors de l'avis.
  return (
    <div className="space-y-2">
      <Notice tone="warning" icon={<MailQuestion aria-hidden />}>
        <span className="block">
          Envoi non confirmé à <span className="break-all">{recipient}</span> : vérifiez la copie dans votre boîte d&apos;envoi.
        </span>
        <span className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button size="sm" variant="primary" loading={pending} onClick={() => run(confirmerLEnvoi)}>
            Oui, il est parti
          </Button>
          <Button size="sm" disabled={pending} onClick={() => run(renvoyerLeDevis, `Renvoyer le devis ? ${texteRenvoi(recipient)}`)}>
            Renvoyer
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(abandonnerLEnvoi)}>
            Non, il n&apos;est pas parti
          </Button>
        </span>
      </Notice>
      {result?.error && <FormMessage>{result.error}</FormMessage>}
      {result?.message && <FormMessage tone="success">{result.message}</FormMessage>}
    </div>
  );
}
