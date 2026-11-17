"use client";

import { Send } from "lucide-react";
import { startTransition, useActionState, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, inputClass, labelClass, selectClass, textareaClass } from "@/components/ui/field";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { LETTRE_CHANGEE_EDITEUR, suivreEtatLu, type EtatLu } from "@/offers/etat-lu";
import type { DraftActionState } from "@/app/(app)/_lettres/lettre-actions";

/** Événement de la page quand la lettre entre dans « Courrier à poster » (courrier-bouton.tsx). */
export const LETTRE_AU_COURRIER = "lettre-au-courrier";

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
  marquee = false,
  parCourrier = false,
  draftId,
  empreinte,
  action,
}: {
  kind: OfferKind;
  content: OfferContent;
  status: string;
  recipient: string | null;
  /** Adresse d'envoi configurée pour l'entreprise, ou null si l'envoi n'est pas configuré. */
  sendFrom: string | null;
  sentAt: string | null;
  /** L'offre porte la marque d'envoi (en cours ou non confirmé) : le texte reste lisible, sans statut ni bouton. */
  marquee?: boolean;
  /**
   * Lettre par entreprise qui part par la poste (accord du 16.11.2026) : seulement le bloc « Courrier postal », sans destinataire
   * e-mail, sans texte d'e-mail, sans statut (elle entre dans « Courrier à poster » par son bouton, et le serveur l'enregistre
   * toujours en brouillon : retouchée alors qu'elle y était, elle en sort), sans envoi.
   */
  parCourrier?: boolean;
  /** La lettre de cet éditeur : « Mettre au courrier à poster » sur la même page fait suivre son état figé (événement). */
  draftId?: string;
  /** L'empreinte du texte, du destinataire et de la façon de partir lus (src/offers/empreinte.ts), figée avec l'état lu. */
  empreinte: string;
  action: (state: DraftActionState, formData: FormData) => Promise<DraftActionState>;
}) {
  // L'état lu à l'ouverture (statut, date d'envoi), figé : un rafraîchissement de la page (une autre action, « Responsable »,
  // un refus) ne le remplace jamais, sinon un ancien onglet passerait la garde et remettrait « Prêt » une offre partie. Seule
  // une écriture de cet onglet le renouvelle, avec l'état que renvoie le serveur (suivreEtatLu).
  const [lu, setLu] = useState<EtatLu>(() => ({ statut: status, envoyeLe: sentAt, empreinte }));
  // Le texte tapé quand la lettre a changé ailleurs : gardé tel qu'il a été envoyé, pour « Copier mon texte » (même si la page
  // se met à jour entre-temps).
  const [texteTape, setTexteTape] = useState("");
  const [state, formAction, pending] = useActionState(async (precedent: DraftActionState, formData: FormData) => {
    const resultat = await action(precedent, formData);
    setLu((courant) => suivreEtatLu(courant, resultat));
    if (resultat?.error === LETTRE_CHANGEE_EDITEUR) setTexteTape(texteDuFormulaire(formData));
    return resultat;
  }, null);
  // Bouton cliqué, pour afficher la roue sur le bon bouton pendant l'action.
  const [intent, setIntent] = useState<"save" | "send">("save");
  const isOffer = kind === "offre";
  const sendLabel = isOffer ? "Valider et envoyer les questions" : "Valider et envoyer l'e-mail";
  const canSend = !parCourrier && Boolean(sendFrom) && (isOffer ? content.questions.length > 0 : true);

  // « Mettre au courrier à poster » sur cette page (MettreAuCourrierBouton) : la lettre est maintenant « prête » ; l'état figé
  // suit ce geste de la page (sinon la retouche suivante serait refusée : « a changé depuis l'ouverture »).
  useEffect(() => {
    if (!parCourrier || !draftId) return;
    const suivre = (e: Event) => {
      if ((e as CustomEvent<{ draftId?: string }>).detail?.draftId !== draftId) return;
      setLu((courant) => (courant.statut === "brouillon" && courant.envoyeLe === null ? { ...courant, statut: "pret" } : courant));
    };
    window.addEventListener(LETTRE_AU_COURRIER, suivre);
    return () => window.removeEventListener(LETTRE_AU_COURRIER, suivre);
  }, [parCourrier, draftId]);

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
      <input type="hidden" name="envoye_le" value={lu.envoyeLe ?? ""} />
      {/* Le texte et le destinataire lus : une lettre complétée ou corrigée ailleurs depuis n'est pas écrasée. */}
      <input type="hidden" name="contenu_lu" value={lu.empreinte ?? ""} />
      {!parCourrier && (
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
      )}

      {/* Texte qui partirait (prise de contact : objet et e-mail ; offre : les questions, plus bas). */}
      {!parCourrier && (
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
      )}

      <Field label={isOffer ? "Lettre d'accompagnement de l'offre" : "Courrier postal"}>
        <textarea
          readOnly={marquee}
          id={parCourrier ? "texte" : undefined}
          name="cover_letter"
          rows={16}
          defaultValue={content.cover_letter}
          className={cn(textareaClass, parCourrier && "scroll-mt-24")}
        />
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

      {!isOffer && !parCourrier && (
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
        {parCourrier ? (
          // Jamais « Prêt à envoyer » ni « Envoyé » : la mise au courrier et « Oui, postée » ont leurs boutons.
          <input type="hidden" name="status" value="brouillon" />
        ) : (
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
        )}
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
      {state?.error === LETTRE_CHANGEE_EDITEUR ? (
        <LettreChangee texte={texteTape} />
      ) : (
        state?.error && <FormMessage>{state.error}</FormMessage>
      )}
      {!sendFrom && !parCourrier && (
        <p className="text-small text-muted">
          Pour envoyer directement depuis l&apos;application, configurez l&apos;envoi des e-mails dans la fiche de l&apos;entreprise.
        </p>
      )}
    </form>
  );
}

/** Les textes de la lettre tels que le formulaire les a envoyés (objet, e-mail, lettre, démarche, questions…), dans l'ordre. */
export function texteDuFormulaire(formData: FormData): string {
  return ["email_subject", "email_body", "cover_letter", "approach", "references_intro", "questions", "follow_up"]
    .map((champ) => formData.get(champ))
    .filter((v): v is string => typeof v === "string" && v.trim() !== "")
    .map((v) => v.trim())
    .join("\n\n");
}

/**
 * La lettre a changé ailleurs : rien n'est enregistré. Le texte tapé (gardé au refus) se copie avec « Copier mon texte », et
 * « Recharger la page » n'apparaît qu'ensuite (un rechargement perdrait ce texte).
 */
function LettreChangee({ texte }: { texte: string }) {
  const [copie, setCopie] = useState<"non" | "oui" | "rate">("non");
  return (
    <div className="space-y-2">
      <FormMessage>{LETTRE_CHANGEE_EDITEUR}</FormMessage>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(texte);
              setCopie("oui");
            } catch {
              setCopie("rate");
            }
          }}
        >
          Copier mon texte
        </Button>
        {copie !== "non" && (
          <Button type="button" size="sm" variant="secondary" onClick={() => window.location.reload()}>
            Recharger la page
          </Button>
        )}
        {copie === "oui" && <span className="text-small text-success">Texte copié : collez-le après le rechargement.</span>}
        {copie === "rate" && <span className="text-small text-danger">Copie impossible : sélectionnez votre texte et copiez-le à la main avant de recharger.</span>}
      </div>
    </div>
  );
}
