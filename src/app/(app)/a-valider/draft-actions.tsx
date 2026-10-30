"use client";

import { Send } from "lucide-react";
import { useId, useState, useTransition } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { ignoreDraft, sendDraftFromList } from "../projets/[id]/offre/actions";
import { ConfirmSendDialog, SendBlocked } from "./send-controls";

/** Actions d'un brouillon de la liste : relire, écarter, valider et envoyer (indisponible tant qu'il manque le destinataire ou la boîte e-mail). */
export function DraftActions({
  draftId,
  href,
  recipient,
  canSend,
  companyHref,
}: {
  draftId: string;
  href: string;
  recipient: string | null;
  /** L'envoi est configuré pour l'entreprise. */
  canSend: boolean;
  /** Fiche de l'entreprise, où se configure l'envoi. */
  companyHref?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [running, setRunning] = useState<"ignore" | "send" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const reasonId = useId();
  const sendable = Boolean(recipient) && canSend;

  function run(kind: "ignore" | "send", action: () => Promise<{ error?: string; message?: string } | null>) {
    setRunning(kind);
    startTransition(async () => {
      const result = await action();
      if (result?.error) setMessage({ text: result.error, error: true });
    });
  }

  return (
    <div className="flex min-w-0 shrink-0 flex-col gap-2 md:max-w-[22rem] md:items-end">
      <div className="flex flex-wrap items-center gap-2">
        <ButtonLink href={href} size="sm">
          Relire
        </ButtonLink>
        <Button variant="ghost" size="sm" disabled={pending} loading={pending && running === "ignore"} onClick={() => run("ignore", () => ignoreDraft(draftId))}>
          Écarter
        </Button>
        <Button
          variant="success"
          size="sm"
          icon={<Send aria-hidden />}
          disabled={!sendable || pending}
          loading={pending && running === "send"}
          aria-describedby={sendable ? undefined : reasonId}
          onClick={() => setConfirming(true)}
        >
          {pending && running === "send" ? "Envoi…" : "Valider et envoyer"}
        </Button>
      </div>
      <SendBlocked
        id={reasonId}
        missingRecipient={!recipient}
        missingMailbox={!canSend}
        recipientHint="Destinataire manquant : ajoutez-le en relisant le brouillon."
        companyHref={companyHref ?? null}
      />
      {message && (
        <p role={message.error ? "alert" : "status"} className={`text-small ${message.error ? "text-danger" : "text-success"}`}>
          {message.text}
        </p>
      )}
      {recipient && (
        <ConfirmSendDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          onConfirm={() => run("send", () => sendDraftFromList(draftId))}
          title="Envoyer ce brouillon ?"
          recipient={recipient}
        />
      )}
    </div>
  );
}
