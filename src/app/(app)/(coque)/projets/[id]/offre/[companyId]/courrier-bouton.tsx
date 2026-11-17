"use client";

import { Mailbox } from "lucide-react";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { mettreLettreAuCourrier } from "@/app/(app)/_lettres/courrier-actions";
import { LETTRE_AU_COURRIER } from "./draft-editor";

/**
 * « Mettre au courrier à poster » sur la page d'une lettre par la poste : le serveur refuse ce qui n'est pas complet
 * (refusCourrier, enquête close, message commun) et dit pourquoi ; rien ne part.
 */
export function MettreAuCourrierBouton({ draftId }: { draftId: string }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  return (
    <span className="flex flex-col gap-1.5">
      <Button
        variant="primary"
        icon={<Mailbox aria-hidden />}
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            try {
              const r = await mettreLettreAuCourrier(draftId);
              setResult(r.error ? { text: r.error, error: true } : { text: r.message ?? "Ajoutée au courrier à poster.", error: false });
              // L'éditeur de la page suit : la lettre est « prête » (au courrier).
              if (!r.error) window.dispatchEvent(new CustomEvent(LETTRE_AU_COURRIER, { detail: { draftId } }));
            } catch {
              setResult({ text: "Pas de réseau : réessayez.", error: true });
            }
          })
        }
      >
        Mettre au courrier à poster
      </Button>
      {result && (
        <span role={result.error ? "alert" : "status"} className={result.error ? "text-small text-danger" : "text-small text-success"}>
          {result.text}
        </span>
      )}
    </span>
  );
}
