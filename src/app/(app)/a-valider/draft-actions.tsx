"use client";

import Link from "next/link";
import { useTransition, useState } from "react";
import { ignoreDraft, sendDraftFromList } from "../projets/[id]/offre/actions";

export function DraftActions({
  draftId,
  href,
  recipient,
  canSend,
}: {
  draftId: string;
  href: string;
  recipient: string | null;
  /** L'envoi est configuré pour l'entreprise. */
  canSend: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  function run(action: () => Promise<{ error?: string; message?: string } | null>) {
    startTransition(async () => {
      const result = await action();
      if (result?.error) setMessage({ text: result.error, error: true });
    });
  }

  return (
    <div className="flex shrink-0 flex-col items-end gap-1.5">
      <div className="flex items-center gap-2">
        <Link href={href} className="rounded-lg border border-line-strong px-3 py-1.5 text-sm font-medium hover:bg-surface-2">
          Relire
        </Link>
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => ignoreDraft(draftId))}
          className="rounded-lg px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-60"
        >
          Écarter
        </button>
        {recipient && canSend && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (confirm(`Envoyer maintenant à ${recipient} ?`)) run(() => sendDraftFromList(draftId));
            }}
            className="rounded-lg bg-success px-3 py-1.5 text-sm font-medium text-on-solid hover:bg-success/90 disabled:opacity-60"
          >
            {pending ? "Envoi…" : "Valider et envoyer"}
          </button>
        )}
      </div>
      {message && <p className={`text-xs ${message.error ? "text-danger" : "text-success"}`}>{message.text}</p>}
    </div>
  );
}
