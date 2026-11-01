"use client";

import { Send } from "lucide-react";
import { useState, type TransitionStartFunction } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FormMessage, inputClass, textareaClass } from "@/components/ui/field";
import { isEmail } from "@/lib/validation";
import { ACCEPT_LINK_MARKER } from "@/quotes/email";
import { sendQuoteAction } from "../actions";

/** E-mail proposé à l'ouverture de la fenêtre : destinataire, objet et message, tous modifiables. */
export type QuoteEmailDraft = { to: string; subject: string; body: string };

/**
 * Envoi du devis au client : l'utilisateur relit l'e-mail, et le clic sur « Envoyer le devis » vaut confirmation.
 * Rendue hors du formulaire de l'éditeur (pas de formulaire imbriqué). L'envoi en cours (`pending`) est suivi par l'éditeur :
 * la fenêtre ne peut pas être fermée et le bouton d'envoi de l'éditeur reste désactivé, pour éviter un second envoi.
 */
export function SendQuoteDialog({
  open,
  onClose,
  onSent,
  pending,
  startTransition,
  quoteId,
  version,
  from,
  draft,
  missingWarning,
}: {
  open: boolean;
  onClose: () => void;
  onSent: (message: string) => void;
  pending: boolean;
  startTransition: TransitionStartFunction;
  quoteId: string;
  version: number;
  from: string;
  draft: QuoteEmailDraft;
  missingWarning: string | null;
}) {
  return (
    <Dialog open={open} onClose={onClose} locked={pending} title="Envoyer le devis">
      {/* Contenu remonté à chaque ouverture : l'e-mail repart de la proposition, sans l'erreur précédente. */}
      {open && (
        <SendForm
          onClose={onClose}
          onSent={onSent}
          pending={pending}
          startTransition={startTransition}
          quoteId={quoteId}
          version={version}
          from={from}
          draft={draft}
          missingWarning={missingWarning}
        />
      )}
    </Dialog>
  );
}

function SendForm({
  onClose,
  onSent,
  pending,
  startTransition,
  quoteId,
  version,
  from,
  draft,
  missingWarning,
}: Omit<Parameters<typeof SendQuoteDialog>[0], "open">) {
  const [to, setTo] = useState(draft.to);
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [error, setError] = useState<string | null>(null);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    if (!isEmail(to.trim())) return setError("Indiquez une adresse de destinataire valide.");
    if (!subject.trim()) return setError("Indiquez l'objet de l'e-mail.");
    if (!body.trim()) return setError("Écrivez le message.");
    startTransition(async () => {
      const result = await sendQuoteAction(quoteId, { to, subject, body, version });
      if (result.error) setError(result.error);
      else onSent(result.message ?? "Devis envoyé.");
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      <fieldset disabled={pending} className="min-h-0 space-y-5 overflow-y-auto px-5 pt-4 pb-1">
        <Field label="Destinataire">
          <input
            type="email"
            required
            maxLength={320}
            autoComplete="off"
            data-autofocus={draft.to ? undefined : true}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Objet">
          <input required maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Message">
          <textarea required rows={10} maxLength={10_000} value={body} onChange={(e) => setBody(e.target.value)} className={textareaClass} />
        </Field>
        <p className="text-small text-muted">
          Le devis PDF est joint. Une copie part dans votre boîte <span className="break-all">{from}</span>.
          {body.includes(ACCEPT_LINK_MARKER) && (
            <>
              {" "}
              « {ACCEPT_LINK_MARKER} » est remplacé par le lien personnel qui permet au client de consulter et d&apos;accepter le devis en ligne : un
              bouton avec le montant et la validité dans l&apos;e-mail mis en forme.
            </>
          )}
        </p>
        {missingWarning && <p className="text-small text-warning">{missingWarning}</p>}
      </fieldset>
      <div className="space-y-3 p-5">
        {error && !pending && <FormMessage>{error}</FormMessage>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button onClick={onClose} disabled={pending}>
            Annuler
          </Button>
          <Button type="submit" variant="success" icon={<Send aria-hidden />} loading={pending}>
            {pending ? "Envoi…" : "Envoyer le devis"}
          </Button>
        </div>
      </div>
    </form>
  );
}
