"use client";

import { Send } from "lucide-react";
import { startTransition, useActionState, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, inputClass, labelClass, selectClass, textareaClass } from "@/components/ui/field";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { suivreEtatLu, type EtatLu } from "@/offers/etat-lu";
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
  modifieLe,
  marquee = false,
  action,
}: {
  kind: OfferKind;
  content: OfferContent;
  status: string;
  recipient: string | null;
  /** Adresse d'envoi configurée pour l'entreprise, ou null si l'envoi n'est pas configuré. */
  sendFrom: string | null;
  sentAt: string | null;
  /** Date de modification lue à l'ouverture : renvoyée avec le statut, l'écriture se refuse si l'offre a changé depuis. */
  modifieLe: string;
  /** L'offre porte la marque d'envoi (en cours ou non confirmé) : le texte reste lisible, sans statut ni bouton. */
  marquee?: boolean;
  action: (state: DraftActionState, formData: FormData) => Promise<DraftActionState>;
}) {
  // L'état lu à l'ouverture, figé : un rafraîchissement de la page (une autre action, « Attribué à », un refus) ne le remplace
  // jamais, sinon un ancien onglet passerait la garde et remettrait « Prêt » une offre partie. Seul un enregistrement réussi
  // de cet onglet le renouvelle (suivreEtatLu).
  const [lu, setLu] = useState<EtatLu>(() => ({ statut: status, modifieLe }));
  const [state, formAction, pending] = useActionState(async (precedent: DraftActionState, formData: FormData) => {
    const resultat = await action(precedent, formData);
    setLu((courant) => suivreEtatLu(courant, resultat));
    return resultat;
  }, null);
  // Bouton cliqué, pour afficher la roue sur le bon bouton pendant l'action.
  const [intent, setIntent] = useState<"save" | "send">("save");
  const isOffer = kind === "offre";
  const sendLabel = isOffer ? "Valider et envoyer les questions" : "Valider et envoyer l'e-mail";
  const canSend = Boolean(sendFrom) && (isOffer ? content.questions.length > 0 : true);

  // Arrivée par un lien « Il manque » d'À valider (#destinataire, #texte) : le focus va au champ à compléter.
  useEffect(() => {
    const hash = window.location.hash;
    if (hash !== "#destinataire" && hash !== "#texte") return;
    const target = document.getElementById(hash.slice(1));
    const field = target?.matches("input, textarea") ? target : target?.querySelector<HTMLElement>("input, textarea");
    field?.focus({ preventScroll: true });
  }, []);

  return (
    <form
      action={formAction}
      // Soumission manuelle : React ne vide pas le formulaire après l'enregistrement.
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const formData = new FormData(form, submitter);
        const sending = formData.get("intent") === "send" || formData.get("intent") === "resend";
        if (sending) {
          const to = String(formData.get("recipient_email") ?? "").trim();
          if (!to) {
            alert("Indiquez d'abord l'adresse du destinataire.");
            return;
          }
          if (!confirm(`Envoyer maintenant à ${to}, depuis ${sendFrom} ?`)) return;
        }
        setIntent(sending ? "send" : "save");
        startTransition(() => formAction(formData));
      }}
      className="space-y-5"
    >
      {/* L'état lu à l'ouverture : un ancien onglet ne remet jamais « Prêt » une offre partie depuis (src/offers/brouillon.ts). */}
      <input type="hidden" name="statut_lu" value={lu.statut} />
      <input type="hidden" name="modifie_le" value={lu.modifieLe} />
      <Field
        label={isOffer ? "Destinataire des questions (adjudicateur)" : "Destinataire (architecte ou maître d'ouvrage)"}
        hint={sendFrom ? `Envoi depuis ${sendFrom}.` : undefined}
      >
        <input readOnly={marquee}
          id="destinataire"
          name="recipient_email"
          type="email"
          defaultValue={recipient ?? ""}
          placeholder="adresse@exemple.ch"
          className={cn(inputClass, "scroll-mt-24")}
        />
      </Field>

      {/* Texte qui partirait (prise de contact : objet et e-mail ; offre : les questions, plus bas). */}
      <div id={isOffer ? undefined : "texte"} className="scroll-mt-24 space-y-5">
        <Field label="Objet">
          <input readOnly={marquee} name="email_subject" defaultValue={content.email_subject} className={inputClass} />
        </Field>

        {!isOffer && (
          <Field label="E-mail à l'architecte ou au maître d'ouvrage">
            <textarea readOnly={marquee} name="email_body" rows={9} defaultValue={content.email_body} className={textareaClass} />
          </Field>
        )}
      </div>

      <Field label={isOffer ? "Lettre d'accompagnement de l'offre" : "Courrier postal"}>
        <textarea readOnly={marquee} name="cover_letter" rows={16} defaultValue={content.cover_letter} className={textareaClass} />
      </Field>

      {isOffer && (
        <>
          <Field label="Organisation et méthodologie">
            <textarea readOnly={marquee} name="approach" rows={8} defaultValue={content.approach} className={textareaClass} />
          </Field>
          <Field label="Présentation des références">
            <textarea readOnly={marquee} name="references_intro" rows={5} defaultValue={content.references_intro} className={textareaClass} />
          </Field>
          <div id="texte" className="scroll-mt-24">
            <Field label="Questions à poser à l'adjudicateur" hint="Une question par ligne.">
              <textarea readOnly={marquee} name="questions" rows={5} defaultValue={content.questions.join("\n")} className={textareaClass} />
            </Field>
          </div>
        </>
      )}

      {!isOffer && (
        <Field label="Relance prévue">
          <textarea readOnly={marquee} name="follow_up" rows={2} defaultValue={content.follow_up} className={textareaClass} />
        </Field>
      )}

      {marquee ? (
        // Seuls les deux gestes du bandeau, plus haut, tranchent un envoi en suspens : ni statut, ni enregistrement, ni envoi ici
        // (le serveur refuse aussi toute écriture).
        <p className="border-t border-line pt-5 text-small text-muted">
          Tant que l&apos;envoi n&apos;est pas confirmé, cette offre ne se modifie pas : répondez d&apos;abord plus haut.
        </p>
      ) : (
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
            // « Renvoyer » seulement pour un brouillon déjà parti quand la page a été ouverte : un ancien onglet ne renvoie pas.
            value={sentAt ? "resend" : "send"}
            variant="primary"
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
      )}
      {state?.error && <FormMessage>{state.error}</FormMessage>}
      {!sendFrom && (
        <p className="text-small text-muted">
          Pour envoyer directement depuis l&apos;application, configurez l&apos;envoi des e-mails dans la fiche de l&apos;entreprise.
        </p>
      )}
    </form>
  );
}
