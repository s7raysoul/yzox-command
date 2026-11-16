"use client";

import { MailCheck, Printer, Undo2 } from "lucide-react";
import { useState, useTransition } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { FormMessage } from "@/components/ui/field";
import { markLettersPosted, removeFromMail } from "../projets/[id]/contact/actions";
import { retirerLettreDuCourrier } from "./courrier-lettres";

/**
 * Actions du courrier à poster : imprimer toutes les lettres (PDF dans un nouvel onglet), puis les marquer comme postées
 * après confirmation. Le message de résultat reste affiché quand la liste se vide. ids : les messages communs ; lettres : les
 * lettres par entreprise par la poste (même PDF, même suivi).
 */
export function CourrierActions({ ids, lettres = [] }: { ids: string[]; lettres?: string[] }) {
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ text: string; error: boolean }[]>([]);
  const [pending, startTransition] = useTransition();
  const n = ids.length + lettres.length;
  const pdf = `/api/courrier?ids=${ids.join(",")}${lettres.length > 0 ? `&lettres=${lettres.join(",")}` : ""}`;
  const letters = n > 1 ? `les ${n} lettres` : "la lettre";

  function post() {
    setConfirming(false);
    startTransition(async () => {
      try {
        const response = await markLettersPosted(ids, lettres);
        setResult([
          ...(response?.message ? [{ text: response.message, error: false }] : []),
          ...(response?.error ? [{ text: response.error, error: true }] : []),
        ]);
      } catch {
        setResult([{ text: "Pas de réseau : les lettres n'ont pas été marquées. Réessayez.", error: true }]);
      }
    });
  }

  return (
    <>
      {n > 0 && (
        <>
          <a href={pdf} target="_blank" rel="noreferrer" className={buttonClass({ variant: "primary" })}>
            <Printer aria-hidden />
            {n > 1 ? "Imprimer les lettres (PDF)" : "Imprimer la lettre (PDF)"}
          </a>
          <Button icon={<MailCheck aria-hidden />} loading={pending} onClick={() => setConfirming(true)}>
            Marquer {letters} comme {n > 1 ? "postées" : "postée"}
          </Button>
          <Dialog
            open={confirming}
            onClose={() => setConfirming(false)}
            title={n > 1 ? `Les ${n} lettres sont-elles postées ?` : "La lettre est-elle postée ?"}
            description="Le suivi démarre aujourd'hui."
          >
            <div className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end">
              <Button onClick={() => setConfirming(false)}>Annuler</Button>
              <Button variant="primary" onClick={post}>
                {n > 1 ? "Oui, postées" : "Oui, postée"}
              </Button>
            </div>
          </Dialog>
        </>
      )}
      {result.map((line) => (
        <FormMessage key={line.text} tone={line.error ? "danger" : "success"}>
          {line.text}
        </FormMessage>
      ))}
    </>
  );
}

/**
 * « Retirer du courrier » : la lettre redevient un message prêt (message commun), ou un brouillon (lettre par entreprise :
 * draftId).
 */
export function RemoveFromMailButton({ contactId, draftId }: { contactId?: string; draftId?: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex shrink-0 flex-col gap-1.5 sm:items-end">
      <Button
        size="sm"
        icon={<Undo2 aria-hidden />}
        loading={pending}
        onClick={() =>
          startTransition(async () => {
            try {
              const response = draftId ? await retirerLettreDuCourrier(draftId) : await removeFromMail(contactId ?? "");
              setError(response?.error ?? null);
            } catch {
              setError("Pas de réseau : réessayez.");
            }
          })
        }
      >
        Retirer du courrier
      </Button>
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
