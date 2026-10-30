"use client";

import { Lock } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, checkClass, selectClass, textareaClass } from "@/components/ui/field";
import { saveDigestSettings } from "./actions";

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
      className="space-y-5"
    >
      <fieldset disabled={readOnly} className="min-w-0 space-y-5">
        <legend className="sr-only">Réglages du récapitulatif</legend>
        <label className={cn("flex min-h-10 items-start gap-3", !readOnly && "cursor-pointer")}>
          <input type="checkbox" name="digest_enabled" defaultChecked={enabled} className={cn(checkClass, "mt-1")} />
          <span className="min-w-0">
            <span className="block font-medium text-fg">Envoyer le récapitulatif chaque matin</span>
            <span className="block text-small text-muted">
              Décochez pour suspendre l&apos;envoi : les destinataires et la boîte d&apos;envoi restent enregistrés.
            </span>
          </span>
        </label>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field
            label="Destinataires"
            hint="Une adresse par ligne (ou séparées par des virgules), 20 au maximum. Uniquement des adresses de l'équipe : chacun voit les adresses des autres."
          >
            <textarea
              name="digest_recipients"
              rows={4}
              defaultValue={recipients.join("\n")}
              placeholder={"prenom.nom@entreprise.ch\ndirection@entreprise.ch"}
              className={textareaClass}
            />
          </Field>
          <Field
            label="Boîte d'envoi"
            hint={
              <>
                L&apos;e-mail part de cette boîte, qui en garde une copie cachée.{" "}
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
              </>
            }
          >
            <select name="digest_sender_company_id" defaultValue={senderId ?? ""} className={selectClass}>
              <option value="">Choisir une entreprise…</option>
              {senders.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </fieldset>

      {readOnly ? (
        <p className="flex gap-1.5 border-t border-line pt-5 text-small text-muted">
          <Lock className="mt-px size-[15px] shrink-0 text-faint" aria-hidden />
          <span className="min-w-0">Seuls les administrateurs modifient ces réglages.</span>
        </p>
      ) : (
        <div className="space-y-4 border-t border-line pt-5">
          {state?.message && !pending && <FormMessage tone="success">{state.message}</FormMessage>}
          {state?.error && !pending && <FormMessage>{state.error}</FormMessage>}
          <Button type="submit" variant="primary" loading={pending} className="max-sm:w-full">
            {pending ? "Enregistrement…" : "Enregistrer les réglages"}
          </Button>
        </div>
      )}
    </form>
  );
}
