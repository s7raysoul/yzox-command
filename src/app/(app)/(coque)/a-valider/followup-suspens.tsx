"use client";

import { RotateCcw } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { texteEnvoi, texteRenvoi } from "@/offers/texte-envoi";
import { confirmFollowUpAction, resendFollowUpAction, type FollowUpState } from "@/app/(app)/_lettres/relance-actions";

/**
 * Une relance réservée pour l'envoi mais jamais confirmée (« envoyée » avec la marque « Envoi en cours ») : elle n'est pas
 * partie pour l'application. Les cinq premières minutes : « Envoi en cours… », aucun geste. Ensuite : « Envoi non confirmé »,
 * avec « Oui, elle est partie » (la copie est dans la boîte) et « Renvoyer » (après confirmation : elle peut arriver deux fois).
 */
export function RelanceEnSuspens({
  followUpId,
  etat,
  recipient,
  children,
}: {
  followUpId: string;
  etat: "en_cours" | "non_confirme";
  recipient: string | null;
  children: React.ReactNode;
}) {
  const [pending, start] = useTransition();
  const [running, setRunning] = useState<"confirmer" | "renvoyer" | null>(null);
  const [result, setResult] = useState<FollowUpState>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  function run(kind: "confirmer" | "renvoyer", action: () => Promise<FollowUpState>) {
    if (pending) return;
    setRunning(kind);
    start(async () => {
      try {
        setResult(await action());
      } catch {
        setResult({ error: "Pas de réseau : réessayez." });
      }
    });
  }

  return (
    <li className="px-5 py-4 lg:px-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-6">
        <div className="min-w-0 flex-1 space-y-1.5">
          {children}
          <p className="text-small font-medium text-fg-2">{texteEnvoi(etat)}</p>
        </div>
        {etat === "non_confirme" && (
          <div className="flex min-w-0 shrink-0 flex-col gap-2 md:max-w-[22rem] md:items-end">
            <div className="flex flex-wrap items-center gap-2 md:justify-end">
              <Button variant="primary" size="sm" loading={pending && running === "confirmer"} onClick={() => run("confirmer", () => confirmFollowUpAction(followUpId))}>
                Oui, elle est partie
              </Button>
              <Button size="sm" icon={<RotateCcw aria-hidden />} loading={pending && running === "renvoyer"} onClick={() => setConfirmOpen(true)}>
                Renvoyer
              </Button>
            </div>
            {result && !pending && (
              <p role={result.error ? "alert" : "status"} className={cn("text-small md:text-right", result.error ? "text-danger" : "text-success")}>
                {result.error ?? result.message}
              </p>
            )}
          </div>
        )}
      </div>
      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Renvoyer cette relance ?" description={texteRenvoi(recipient)}>
        <div className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end">
          <Button onClick={() => setConfirmOpen(false)}>Annuler</Button>
          <Button
            variant="primary"
            icon={<RotateCcw aria-hidden />}
            onClick={() => {
              setConfirmOpen(false);
              run("renvoyer", () => resendFollowUpAction(followUpId));
            }}
          >
            Renvoyer
          </Button>
        </div>
      </Dialog>
    </li>
  );
}
