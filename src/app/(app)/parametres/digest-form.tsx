"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import { saveDigestSettings } from "./actions";

const inputClass =
  "mt-1 block w-full min-w-0 rounded-lg border border-line-strong bg-surface px-3 py-2 text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none";

export function DigestForm({
  enabled,
  recipients,
  senderId,
  senders,
  readOnly,
}: {
  enabled: boolean;
  recipients: string[];
  senderId: string | null;
  senders: { id: string; name: string }[];
  /** Membre non administrateur : réglages affichés sans modification possible. */
  readOnly: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveDigestSettings, null);

  return (
    <form
      action={formAction}
      // Soumission manuelle : évite que React vide le formulaire quand la validation échoue.
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      className="space-y-4"
    >
      <fieldset disabled={readOnly} className="min-w-0 space-y-4 disabled:opacity-80">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="digest_enabled" defaultChecked={enabled} className="size-4 accent-accent" />
          Envoyer le récapitulatif chaque matin
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block min-w-0">
            <span className="text-sm font-medium text-fg-2">Destinataires</span>
            <textarea
              name="digest_recipients"
              rows={4}
              defaultValue={recipients.join("\n")}
              placeholder={"prenom.nom@entreprise.ch\ndirection@entreprise.ch"}
              className={inputClass}
            />
            <span className="mt-1 block text-xs text-muted">
              Une adresse par ligne (ou séparées par des virgules), 20 au maximum. Uniquement des adresses de l&apos;équipe.
            </span>
          </label>
          <label className="block min-w-0">
            <span className="text-sm font-medium text-fg-2">Boîte d&apos;envoi</span>
            <select name="digest_sender_company_id" defaultValue={senderId ?? ""} className={inputClass}>
              <option value="">Choisir une entreprise…</option>
              {senders.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-muted">
              {senders.length === 0 ? (
                <>
                  Aucune entreprise n&apos;a encore l&apos;envoi d&apos;e-mails configuré :{" "}
                  <Link href="/entreprises" className="font-medium text-accent hover:underline">
                    configurez-le dans la fiche d&apos;une entreprise
                  </Link>
                  .
                </>
              ) : (
                "Seules les entreprises dont l'envoi d'e-mails est configuré apparaissent."
              )}
            </span>
          </label>
        </div>
      </fieldset>
      {readOnly ? (
        <p className="text-sm text-muted">Seuls les administrateurs modifient ces réglages.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-60"
          >
            {pending ? "Enregistrement…" : "Enregistrer"}
          </button>
          {state?.message && !pending && <span role="status" className="text-sm text-success">{state.message}</span>}
          {state?.error && !pending && <span role="alert" className="text-sm text-danger">{state.error}</span>}
        </div>
      )}
    </form>
  );
}
