"use client";

import { ChevronUp, Copy, Mail, Send } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, FormMessage, inputClass, labelClass, textareaClass } from "@/components/ui/field";
import { ACCEPT_LINK_MARKER } from "@/quotes/email";
import { rememberDraftOutbound } from "./draft-return-check";
import { ignoreFollowUp, saveFollowUp, sendFollowUpAction, type FollowUpState } from "@/app/(app)/_lettres/relance-actions";
import { ConfirmSendDialog } from "./send-controls";

/** Copie dans le presse-papiers ; false si le navigateur le refuse (permission, contexte non sécurisé). */
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Une relance de la liste « À valider » : relecture sur place, écarter, et un seul geste fort, jamais désactivé : « Valider
 * et envoyer » (envoi réglé), « Ouvrir dans ma messagerie » (envoi non réglé ; la question « L'e-mail est parti ? » est
 * posée au retour) ou « Saisir le destinataire » (l'éditeur s'ouvre sur ce champ).
 */
export function FollowUpItem({
  followUpId,
  recipient,
  subject,
  body,
  signature,
  canSend,
  mailto,
  project,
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
  /** Envoi non réglé : lien mailto: prérempli (objet, texte avec le lien de signature encore valable, signature) ; copyText
   *  quand le lien ne garde que l'objet. */
  mailto: { href: string; copyText: string | null } | null;
  /** Titre du chantier ou du devis, repris dans la question du retour. */
  project: string;
  /** Fiche de l'entreprise, où se règle l'envoi. */
  companyHref?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Éditeur ouvert par « Saisir le destinataire » : le focus va au champ du destinataire.
  const [focusRecipient, setFocusRecipient] = useState(false);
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
  const recipientInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !focusRecipient) return;
    recipientInput.current?.focus();
    recipientInput.current?.scrollIntoView({ block: "center" });
  }, [open, focusRecipient]);

  function askToSend(to: string, formData?: FormData) {
    setConfirmTarget({ to, formData });
    setConfirmOpen(true);
  }

  function run(kind: "ignore" | "send", action: () => Promise<FollowUpState>) {
    if (pending) return;
    setRunning(kind);
    startAction(async () => {
      try {
        setResult(await action());
      } catch {
        setResult({ error: "Pas de réseau : réessayez." });
      }
    });
  }

  function toggle(onRecipient = false) {
    setFocusRecipient(onRecipient);
    setOpen(!open);
  }

  let strong: React.ReactNode = null;
  if (!recipient) {
    strong = (
      <Button variant="primary" size="sm" onClick={() => toggle(true)}>
        Saisir le destinataire
      </Button>
    );
  } else if (canSend) {
    strong = (
      <Button variant="primary" size="sm" icon={<Send aria-hidden />} loading={pending && running === "send"} onClick={() => askToSend(recipient)}>
        {pending && running === "send" ? "Envoi…" : "Valider et envoyer"}
      </Button>
    );
  } else if (mailto) {
    const copyText = mailto.copyText;
    strong = (
      <>
        <a
          href={mailto.href}
          onClick={() => rememberDraftOutbound({ kind: "relance", id: followUpId, recipient, project })}
          className={buttonClass({ variant: "primary", size: "sm" })}
        >
          <Mail aria-hidden />
          Ouvrir dans ma messagerie
        </a>
        {copyText && (
          <Button
            size="sm"
            icon={<Copy aria-hidden />}
            onClick={async () =>
              setResult(
                (await copy(copyText))
                  ? { message: "Texte copié : collez-le dans le message." }
                  : { error: "Copie impossible : relisez la relance pour copier le texte." },
              )
            }
          >
            Copier le texte
          </Button>
        )}
      </>
    );
  }

  return (
    <li className="px-5 py-4 lg:px-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-6">
        <div className="min-w-0 flex-1 space-y-1.5">{children}</div>
        <div className="flex min-w-0 shrink-0 flex-col gap-2 md:max-w-[22rem] md:items-end">
          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            {/* Éditeur ouvert : l'envoi passe par le formulaire, pour envoyer la version relue. */}
            {!open && strong}
            {(recipient || open) && (
              <Button size="sm" onClick={() => toggle()} aria-expanded={open} icon={open ? <ChevronUp aria-hidden /> : undefined}>
                {open ? "Fermer" : "Relire"}
              </Button>
            )}
            <Button variant="ghost" size="sm" loading={pending && running === "ignore"} onClick={() => run("ignore", () => ignoreFollowUp(followUpId))}>
              Écarter
            </Button>
          </div>
          {result && !pending && (
            <p role={result.error ? "alert" : "status"} className={cn("text-small md:text-right", result.error ? "text-danger" : "text-success")}>
              {result.error ?? result.message}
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
              className={cn(inputClass, "scroll-mt-24")}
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
            <Button type="submit" name="intent" value="save" variant={canSend ? "secondary" : "primary"} loading={saving && intent === "save"}>
              {saving && intent === "save" ? "Enregistrement…" : "Enregistrer"}
            </Button>
            {canSend && (
              <Button type="submit" name="intent" value="send" variant="primary" icon={<Send aria-hidden />} loading={saving && intent === "send"}>
                {saving && intent === "send" ? "Envoi…" : "Valider et envoyer"}
              </Button>
            )}
          </div>
          {!canSend && (
            <p className="text-small text-muted sm:text-right">
              Sans envoi réglé, la relance part depuis votre messagerie : enregistrez, puis « Ouvrir dans ma messagerie ».
              {companyHref && (
                <>
                  {" "}
                  <Link href={companyHref} className="font-medium text-accent hover:underline">
                    Régler l&apos;envoi
                  </Link>
                </>
              )}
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
