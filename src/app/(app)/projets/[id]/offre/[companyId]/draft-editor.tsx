"use client";

import { startTransition, useActionState } from "react";
import type { OfferContent, OfferKind } from "@/offers/draft";
import type { DraftActionState } from "../actions";

const inputClass =
  "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/30 focus:outline-none";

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
  const isOffer = kind === "offre";
  const sendLabel = isOffer ? "Valider et envoyer les questions" : "Valider et envoyer l'e-mail";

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
        startTransition(() => formAction(formData));
      }}
      className="space-y-5"
    >
      <Field label={isOffer ? "Destinataire des questions (adjudicateur)" : "Destinataire (architecte ou maître d'ouvrage)"}>
        <input
          name="recipient_email"
          type="email"
          defaultValue={recipient ?? ""}
          placeholder="adresse@exemple.ch"
          className={inputClass}
        />
      </Field>

      <Field label="Objet">
        <input name="email_subject" defaultValue={content.email_subject} className={inputClass} />
      </Field>

      {!isOffer && (
        <Field label="E-mail à l'architecte ou au maître d'ouvrage">
          <textarea name="email_body" rows={9} defaultValue={content.email_body} className={inputClass} />
        </Field>
      )}

      <Field label={isOffer ? "Lettre d'accompagnement de l'offre" : "Courrier postal"}>
        <textarea name="cover_letter" rows={16} defaultValue={content.cover_letter} className={inputClass} />
      </Field>

      {isOffer && (
        <>
          <Field label="Organisation et méthodologie">
            <textarea name="approach" rows={8} defaultValue={content.approach} className={inputClass} />
          </Field>
          <Field label="Présentation des références">
            <textarea name="references_intro" rows={5} defaultValue={content.references_intro} className={inputClass} />
          </Field>
          <Field label="Questions à poser à l'adjudicateur (une par ligne)">
            <textarea name="questions" rows={5} defaultValue={content.questions.join("\n")} className={inputClass} />
          </Field>
        </>
      )}

      {!isOffer && (
        <Field label="Relance prévue">
          <textarea name="follow_up" rows={2} defaultValue={content.follow_up} className={inputClass} />
        </Field>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
        <label className="text-sm">
          <span className="sr-only">Statut</span>
          <select name="status" defaultValue={status} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          name="intent"
          value="save"
          disabled={pending}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-60"
        >
          {pending ? "En cours…" : "Enregistrer"}
        </button>
        {sendFrom && (isOffer ? content.questions.length > 0 : true) && (
          <button
            type="submit"
            name="intent"
            value="send"
            disabled={pending}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {sentAt ? "Renvoyer" : sendLabel}
          </button>
        )}
        {state?.message && !pending && (
          <span role="status" className="text-sm text-emerald-700">
            {state.message}
          </span>
        )}
        {state?.error && (
          <span role="alert" className="text-sm text-red-700">
            {state.error}
          </span>
        )}
      </div>
      {!sendFrom && (
        <p className="text-xs text-slate-500">
          Pour envoyer directement depuis l&apos;application, configurez l&apos;envoi des e-mails dans la fiche de l&apos;entreprise.
        </p>
      )}
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      {children}
    </label>
  );
}
