"use client";

import { ChevronUp, Send } from "lucide-react";
import { startTransition, useActionState, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { ACCEPT_LINK_MARKER } from "@/quotes/email";
import { ignoreFollowUp, saveFollowUp, sendFollowUpAction, type FollowUpState } from "./followup-actions";
import { ConfirmSendDialog, SendBlocked } from "./send-controls";

/** Une relance de la liste « À valider » : relecture sur place, écarter, ou valider et envoyer. */
export function FollowUpItem({
  followUpId,
  recipient,
  subject,
  body,
  signature,
  canSend,
  companyHref,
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
  /** Fiche de l'entreprise, où se configure l'envoi. */
  companyHref?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startAction] = useTransition();
  const [running, setRunning] = useState<"ignore" | "send" | null>(null);
  const [result, setResult] = useState<FollowUpState>(null);
  const [state, formAction, saving] = useActionState(saveFollowUp.bind(null, followUpId), null);
  // Bouton du formulaire qui a lancé l'enregistrement (roue sur le bon bouton).
  const [intent, setIntent] = useState<"save" | "send">("save");
  const [recipientError, setRecipientError] = useState<string | null>(null);
  // Envoi à confirmer : depuis la liste (sans formulaire) ou depuis l'éditeur (version relue).
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<{ to: string; formData?: FormData }>({ to: "" });
  const reasonId = useId();
  const recipientInput = useRef<HTMLInputElement>(null);
  const sendable = Boolean(recipient) && canSend;

  function askToSend(to: string, formData?: FormData) {
    setConfirmTarget({ to, formData });
    setConfirmOpen(true);
  }

  function run(kind: "ignore" | "send", action: () => Promise<FollowUpState>) {
    setRunning(kind);
    startAction(async () => setResult(await action()));
  }

  return (
    <li className="px-5 py-4 lg:px-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-6">
        <div className="min-w-0 flex-1 space-y-1.5">{children}</div>
        <div className="flex min-w-0 shrink-0 flex-col gap-2 md:max-w-[22rem] md:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setOpen(!open)} aria-expanded={open} icon={open ? <ChevronUp aria-hidden /> : undefined}>
              {open ? "Fermer" : "Relire"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={pending || saving}
              loading={pending && running === "ignore"}
              onClick={() => run("ignore", () => ignoreFollowUp(followUpId))}
            >
              Écarter
            </Button>
            {/* Éditeur ouvert : l'envoi passe par le formulaire, pour envoyer la version relue. */}
            {!open && (
              <Button
                variant="success"
                size="sm"
                icon={<Send aria-hidden />}
                disabled={!sendable || pending}
                loading={pending && running === "send"}
                aria-describedby={sendable ? undefined : reasonId}
                onClick={() => recipient && askToSend(recipient)}
              >
                {pending && running === "send" ? "Envoi…" : "Valider et envoyer"}
              </Button>
            )}
          </div>
          {!open && (
            <SendBlocked
              id={reasonId}
              missingRecipient={!recipient}
              missingMailbox={!canSend}
              recipientHint="Destinataire manquant : ajoutez-le avec « Relire »."
              companyHref={companyHref ?? null}
            />
          )}
          {result?.error && !pending && (
            <p role="alert" className="text-small text-danger">
              {result.error}
            </p>
          )}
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
                setRecipientError("Indiquez d'abord l'adresse du destinataire.");
                recipientInput.current?.focus();
                return;
              }
              setRecipientError(null);
              askToSend(to, formData);
              return;
            }
            setIntent("save");
            startTransition(() => formAction(formData));
          }}
          className="mt-4 space-y-5 rounded-row border border-line bg-surface-2 p-4 sm:p-5"
        >
          <Field label="Destinataire" error={recipientError}>
            <input
              ref={recipientInput}
              name="recipient_email"
              type="email"
              defaultValue={recipient ?? ""}
              placeholder="adresse@exemple.ch"
              aria-invalid={recipientError ? true : undefined}
              onChange={() => recipientError && setRecipientError(null)}
              className={inputClass}
            />
          </Field>
          <Field label="Objet">
            <input name="subject" maxLength={300} defaultValue={subject} className={inputClass} />
          </Field>
          <Field
            label="Texte de la relance"
            hint={
              body.includes(ACCEPT_LINK_MARKER)
                ? `« ${ACCEPT_LINK_MARKER} » est remplacé à l'envoi par le lien du devis en ligne, s'il permet encore de l'accepter ; sinon la ligne est retirée.`
                : undefined
            }
          >
            <textarea name="body" rows={8} maxLength={10000} defaultValue={body} className={textareaClass} />
          </Field>
          <div>
            <p className={labelClass}>Signature ajoutée à l&apos;envoi</p>
            <p className="mt-1.5 rounded-control border border-line bg-surface px-3 py-2.5 text-small whitespace-pre-line break-words text-muted">
              {signature || "Aucune signature : complétez la fiche de l'entreprise."}
            </p>
          </div>
          {state?.message && !saving && <FormMessage tone="success">{state.message}</FormMessage>}
          {state?.error && !saving && <FormMessage>{state.error}</FormMessage>}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            <Button type="submit" name="intent" value="save" disabled={saving} loading={saving && intent === "save"}>
              {saving && intent === "save" ? "Enregistrement…" : "Enregistrer"}
            </Button>
            {canSend && (
              <Button type="submit" name="intent" value="send" variant="success" icon={<Send aria-hidden />} disabled={saving} loading={saving && intent === "send"}>
                {saving && intent === "send" ? "Envoi…" : "Valider et envoyer"}
              </Button>
            )}
          </div>
          {!canSend && (
            <p className="text-small text-muted sm:text-right">
              Pour envoyer directement depuis l&apos;application, configurez l&apos;envoi des e-mails dans la fiche de l&apos;entreprise.
            </p>
          )}
        </form>
      )}

      <ConfirmSendDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          const { formData } = confirmTarget;
          if (formData) {
            setIntent("send");
            startTransition(() => formAction(formData));
          } else run("send", () => sendFollowUpAction(followUpId));
        }}
        title="Envoyer cette relance ?"
        recipient={confirmTarget.to}
      />
    </li>
  );
}
