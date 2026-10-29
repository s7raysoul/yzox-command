"use client";

import { startTransition, useActionState, useState, useTransition } from "react";
import { ignoreFollowUp, saveFollowUp, sendFollowUpAction, type FollowUpState } from "./followup-actions";

const inputClass =
  "mt-1 block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm leading-relaxed text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

/** Une relance de la liste « À valider » : relecture sur place, écarter, ou valider et envoyer. */
export function FollowUpItem({
  followUpId,
  recipient,
  subject,
  body,
  signature,
  canSend,
  children,
}: {
  followUpId: string;
  recipient: string | null;
  subject: string;
  body: string;
  /** Signature de l'entreprise, ajoutée à l'envoi. */
  signature: string;
  /** L'envoi est configuré pour l'entreprise. */
  canSend: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startAction] = useTransition();
  const [result, setResult] = useState<FollowUpState>(null);
  const [state, formAction, saving] = useActionState(saveFollowUp.bind(null, followUpId), null);

  function run(action: () => Promise<FollowUpState>) {
    startAction(async () => setResult(await action()));
  }

  return (
    <li className="space-y-3 p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">{children}</div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              className="rounded-lg border border-line-strong px-3 py-1.5 text-sm font-medium hover:bg-surface-2"
            >
              {open ? "Fermer" : "Relire"}
            </button>
            <button
              type="button"
              disabled={pending || saving}
              onClick={() => run(() => ignoreFollowUp(followUpId))}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-60"
            >
              Écarter
            </button>
            {/* Éditeur ouvert : l'envoi passe par le formulaire, pour envoyer la version relue. */}
            {!open && recipient && canSend && (
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (confirm(`Envoyer maintenant la relance à ${recipient} ?`)) run(() => sendFollowUpAction(followUpId));
                }}
                className="rounded-lg bg-success px-3 py-1.5 text-sm font-medium text-on-solid hover:bg-success/90 disabled:opacity-60"
              >
                {pending ? "Envoi…" : "Valider et envoyer"}
              </button>
            )}
          </div>
          {result?.error && !pending && <p role="alert" className="text-xs text-danger">{result.error}</p>}
        </div>
      </div>

      {open && (
        <form
          action={formAction}
          // Soumission manuelle : React ne vide pas le formulaire après l'enregistrement.
          onSubmit={(e) => {
            e.preventDefault();
            const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
            const formData = new FormData(e.currentTarget, submitter);
            if (formData.get("intent") === "send") {
              const to = String(formData.get("recipient_email") ?? "").trim();
              if (!to) {
                alert("Indiquez d'abord l'adresse du destinataire.");
                return;
              }
              if (!confirm(`Envoyer maintenant la relance à ${to} ?`)) return;
            }
            startTransition(() => formAction(formData));
          }}
          className="space-y-3 border-t border-line pt-3"
        >
          <label className="block">
            <span className="text-sm font-medium text-fg-2">Destinataire</span>
            <input name="recipient_email" type="email" defaultValue={recipient ?? ""} placeholder="adresse@exemple.ch" className={inputClass} />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-fg-2">Objet</span>
            <input name="subject" maxLength={300} defaultValue={subject} className={inputClass} />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-fg-2">Relance</span>
            <textarea name="body" rows={8} maxLength={10000} defaultValue={body} className={inputClass} />
          </label>
          <div>
            <p className="text-sm font-medium text-fg-2">Signature ajoutée à l&apos;envoi</p>
            <p className="mt-1 rounded-lg bg-surface-2 px-3 py-2 text-sm whitespace-pre-line break-words text-muted">
              {signature || "Aucune signature : complétez la fiche de l'entreprise."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              name="intent"
              value="save"
              disabled={saving}
              className="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-60"
            >
              {saving ? "En cours…" : "Enregistrer"}
            </button>
            {canSend && (
              <button
                type="submit"
                name="intent"
                value="send"
                disabled={saving}
                className="rounded-lg bg-success px-4 py-2 text-sm font-medium text-on-solid hover:bg-success/90 disabled:opacity-60"
              >
                Valider et envoyer
              </button>
            )}
            {state?.message && !saving && (
              <span role="status" className="text-sm text-success">
                {state.message}
              </span>
            )}
            {state?.error && !saving && (
              <span role="alert" className="text-sm text-danger">
                {state.error}
              </span>
            )}
          </div>
          {!canSend && (
            <p className="text-xs text-muted">
              Pour envoyer directement depuis l&apos;application, configurez l&apos;envoi des e-mails dans la fiche de l&apos;entreprise.
            </p>
          )}
        </form>
      )}
    </li>
  );
}
