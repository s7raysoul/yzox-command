"use client";

import { Send } from "lucide-react";
import { startTransition, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FormMessage, inputClass, labelClass, selectClass, textareaClass } from "@/components/ui/field";
import type { OfferContent, OfferKind } from "@/offers/draft";
import type { DraftActionState } from "../actions";

const STATUS_OPTIONS = [
  { value: "brouillon", label: "Brouillon" },
  { value: "pret", label: "Prêt à envoyer" },
  { value: "envoye", label: "Envoyé" },
];

export function DraftEditor({
  kind,
  content,
  status,
  recipient,
  sendFrom,
  sentAt,
  action,
}: {
  kind: OfferKind;
  content: OfferContent;
  status: string;
  recipient: string | null;
  /** Adresse d'envoi configurée pour l'entreprise, ou null si l'envoi n'est pas configuré. */
  sendFrom: string | null;
  sentAt: string | null;
  action: (state: DraftActionState, formData: FormData) => Promise<DraftActionState>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  // Bouton cliqué, pour afficher la roue sur le bon bouton pendant l'action.
  const [intent, setIntent] = useState<"save" | "send">("save");
  const isOffer = kind === "offre";
  const sendLabel = isOffer ? "Valider et envoyer les questions" : "Valider et envoyer l'e-mail";
  const canSend = Boolean(sendFrom) && (isOffer ? content.questions.length > 0 : true);

  return (
    <form
      action={formAction}
      // Soumission manuelle : React ne vide pas le formulaire après l'enregistrement.
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const formData = new FormData(form, submitter);
        if (formData.get("intent") === "send") {
          const to = String(formData.get("recipient_email") ?? "").trim();
          if (!to) {
            alert("Indiquez d'abord l'adresse du destinataire.");
            return;
          }
          if (!confirm(`Envoyer maintenant à ${to}, depuis ${sendFrom} ?`)) return;
        }
        setIntent(formData.get("intent") === "send" ? "send" : "save");
        startTransition(() => formAction(formData));
      }}
      className="space-y-5"
    >
      <Field
        label={isOffer ? "Destinataire des questions (adjudicateur)" : "Destinataire (architecte ou maître d'ouvrage)"}
        hint={sendFrom ? `Envoi depuis ${sendFrom}.` : undefined}
      >
        <input name="recipient_email" type="email" defaultValue={recipient ?? ""} placeholder="adresse@exemple.ch" className={inputClass} />
      </Field>

      <Field label="Objet">
        <input name="email_subject" defaultValue={content.email_subject} className={inputClass} />
      </Field>

      {!isOffer && (
        <Field label="E-mail à l'architecte ou au maître d'ouvrage">
          <textarea name="email_body" rows={9} defaultValue={content.email_body} className={textareaClass} />
        </Field>
      )}

      <Field label={isOffer ? "Lettre d'accompagnement de l'offre" : "Courrier postal"}>
        <textarea name="cover_letter" rows={16} defaultValue={content.cover_letter} className={textareaClass} />
      </Field>

      {isOffer && (
        <>
          <Field label="Organisation et méthodologie">
            <textarea name="approach" rows={8} defaultValue={content.approach} className={textareaClass} />
          </Field>
          <Field label="Présentation des références">
            <textarea name="references_intro" rows={5} defaultValue={content.references_intro} className={textareaClass} />
          </Field>
          <Field label="Questions à poser à l'adjudicateur" hint="Une question par ligne.">
            <textarea name="questions" rows={5} defaultValue={content.questions.join("\n")} className={textareaClass} />
          </Field>
        </>
      )}

      {!isOffer && (
        <Field label="Relance prévue">
          <textarea name="follow_up" rows={2} defaultValue={content.follow_up} className={textareaClass} />
        </Field>
      )}

      <div className="flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:flex-wrap sm:items-center">
        <label className="flex items-center gap-2.5">
          <span className={labelClass}>Statut</span>
          <span className="block min-w-0 flex-1 sm:w-44 sm:flex-none">
            <select name="status" defaultValue={status} className={selectClass}>
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </span>
        </label>
        <Button type="submit" name="intent" value="save" variant={canSend ? "secondary" : "primary"} loading={pending && intent === "save"} disabled={pending}>
          {pending && intent === "save" ? "Enregistrement…" : "Enregistrer"}
        </Button>
        {canSend && (
          <Button
            type="submit"
            name="intent"
            value="send"
            variant="success"
            icon={<Send aria-hidden />}
            loading={pending && intent === "send"}
            disabled={pending}
          >
            {pending && intent === "send" ? "Envoi…" : sentAt ? "Renvoyer" : sendLabel}
          </Button>
        )}
        {state?.message && !pending && (
          <span role="status" className="text-small text-success">
            {state.message}
          </span>
        )}
      </div>
      {state?.error && <FormMessage>{state.error}</FormMessage>}
      {!sendFrom && (
        <p className="text-small text-muted">
          Pour envoyer directement depuis l&apos;application, configurez l&apos;envoi des e-mails dans la fiche de l&apos;entreprise.
        </p>
      )}
    </form>
  );
}
