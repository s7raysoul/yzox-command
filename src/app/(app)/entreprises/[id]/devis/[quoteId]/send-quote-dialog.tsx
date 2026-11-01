"use client";

import { Send } from "lucide-react";
import { useState, type TransitionStartFunction } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, checkClass, inputClass, textareaClass } from "@/components/ui/field";
import { isEmail } from "@/lib/validation";
import { ACCEPT_LINK_MARKER } from "@/quotes/email";
import { sendQuoteAction } from "../actions";

/** E-mail proposé à l'ouverture de la fenêtre : destinataire, objet et message, tous modifiables. */
export type QuoteEmailDraft = { to: string; subject: string; body: string };

/**
 * Envoi du devis au client : l'utilisateur relit l'e-mail, et le clic sur « Envoyer le devis » vaut confirmation.
 * Rendue hors du formulaire de l'éditeur (pas de formulaire imbriqué). L'envoi en cours (`pending`) est suivi par l'éditeur :
 * la fenêtre ne peut pas être fermée et le bouton d'envoi de l'éditeur reste désactivé, pour éviter un second envoi.
 * `presignName` : signataire dont la signature peut partir d'avance sur ce devis (case cochée), sinon null.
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
  presignName,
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
  presignName: string | null;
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
          presignName={presignName}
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
  presignName,
}: Omit<Parameters<typeof SendQuoteDialog>[0], "open">) {
  const [to, setTo] = useState(draft.to);
  const [presign, setPresign] = useState(true);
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
      const result = await sendQuoteAction(quoteId, { to, subject, body, version, presign: presignName !== null && presign });
      if (result.error) setError(result.error);
      else onSent(result.message ?? "Devis envoyé.");
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex min-h-0 flex-col">
      {/* Le défilement est sur une div : un fieldset ne défile pas dans Chromium, le message passerait sous les boutons. */}
      <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-1">
        <fieldset disabled={pending} className="min-w-0 space-y-5">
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
          {presignName && (
            <label className="flex min-h-10 cursor-pointer items-start gap-3">
              <input type="checkbox" checked={presign} onChange={(e) => setPresign(e.target.checked)} className={cn(checkClass, "mt-1")} />
              <span>
                <span className="block font-medium text-fg">Signer d&apos;avance ce devis (signature de {presignName})</span>
                <span className="block text-small text-muted">Le client verra votre signature à côté du cadre où il signe.</span>
              </span>
            </label>
          )}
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
      </div>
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
