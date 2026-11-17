"use client";

import { ChevronDown, CircleAlert, Copy, ExternalLink, LoaderCircle, Mail, Mailbox, Phone, RefreshCw, Send, UserRoundSearch } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Matiere } from "@/components/ui/matiere";
import { Notice } from "@/components/ui/notice";
import { Panel, listClass } from "@/components/ui/panel";
import { displayHeading } from "@/lib/sentence-case";
import { ConfirmSendDialog } from "../a-valider/send-controls";
import { addToMail, regenerateContact, sendContactNow } from "@/app/(app)/_lettres/lettre-commune-actions";
import { count } from "@/lib/libelles";
import type { ReadyContact } from "./load";
import { ReturnCheck, rememberOutbound } from "./return-check";
import { useRefreshWhile } from "./use-refresh-while";

const CHANNEL_ICONS = { email: Mail, courrier: Mailbox, telephone: Phone } as const;

type Result = { error?: string; message?: string } | null;

/** Copie dans le presse-papiers ; false si le navigateur le refuse (permission, contexte non sécurisé). */
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Titre affiché d'un message commun : en casse de phrase s'il crie, comme la carte du tri (ReadyContact n'a pas la commune). */
function rowHeading(contact: ReadyContact) {
  return displayHeading({ title: contact.heading, description: null, nature: null, commune: null });
}

function Companies({ contact }: { contact: ReadyContact }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      {contact.companies.map((company) => (
        <span key={company.id} title={company.name} className="inline-flex min-w-0 items-center gap-1.5">
          <Matiere kind={company.material} />
          <span className="truncate">{company.shortName}</span>
        </span>
      ))}
    </span>
  );
}

/**
 * Une ligne du plateau : le chantier, les entreprises, le destinataire, et l'action qui convient à son état.
 * onSent reçoit la confirmation d'un e-mail parti, affichée par le plateau puisque la ligne disparaît avec l'envoi.
 */
function ContactRow({
  contact,
  mailCount,
  variant,
  onSent,
}: {
  contact: ReadyContact;
  mailCount: number;
  variant: "tri" | "panel";
  onSent: (text: string) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  const editHref = `/projets/${contact.projectId}/contact`;
  const ChannelIcon = contact.channel ? CHANNEL_ICONS[contact.channel] : UserRoundSearch;

  function run(action: () => Promise<Result>) {
    startTransition(async () => {
      let response: Result;
      try {
        response = await action();
      } catch {
        response = { error: "Pas de réseau : réessayez." };
      }
      if (response?.error) setResult({ text: response.error, error: true });
      else if (response?.message) setResult({ text: response.message, error: false });
    });
  }

  const outbound = (kind: "mail" | "call") =>
    rememberOutbound({ contactId: contact.id, kind, recipient: contact.recipientName ?? contact.recipientEmail ?? contact.recipientPhone ?? "", project: rowHeading(contact) });

  let state: React.ReactNode = null;
  let actions: React.ReactNode = null;
  const relire = (
    <ButtonLink href={editHref} size="sm">
      Relire
    </ButtonLink>
  );

  if (contact.status === "preparation") {
    state = (
      <p className="flex items-start gap-2 text-small">
        <LoaderCircle className="mt-px size-4 shrink-0 animate-spin text-muted motion-reduce:animate-none" aria-hidden />
        <span>
          <span className="font-medium text-fg-2">Rédaction du message…</span> <span className="text-muted">
            {variant === "tri" ? "Environ une minute. Continuez à trier." : "Environ une minute : la ligne se met à jour d'elle-même."}
          </span>
        </span>
      </p>
    );
  } else if (contact.status === "erreur") {
    state = (
      <p className="flex items-start gap-2 text-small text-danger">
        <CircleAlert className="mt-px size-4 shrink-0" aria-hidden />
        La rédaction a échoué.
      </p>
    );
    actions = (
      <>
        <Button size="sm" icon={<RefreshCw aria-hidden />} loading={pending} onClick={() => run(() => regenerateContact(contact.id))}>
          Réessayer
        </Button>
        {relire}
      </>
    );
  } else if (contact.status === "a_imprimer") {
    state = (
      <p className="flex items-center gap-2 text-small text-fg-2">
        <Mailbox className="size-4 shrink-0 text-muted" aria-hidden />
        Dans le courrier à poster
      </p>
    );
    actions = (
      <Link href="/tri/courrier" className="inline-flex min-h-(--control-h) items-center text-small font-medium text-accent hover:underline">
        Voir le courrier ({mailCount})
      </Link>
    );
  } else if (contact.placeholders > 0) {
    // « À vérifier » passe par la forme (cadre tireté et triangle de la Notice), jamais par la seule couleur.
    state = <Notice tone="warning">À vérifier : {count(contact.placeholders, "information", "informations")} à compléter avant l&apos;envoi.</Notice>;
    actions = (
      <ButtonLink href={editHref} size="sm">
        Compléter le message
      </ButtonLink>
    );
  } else if (contact.channel === "email" && !contact.recipientEmail) {
    actions = (
      <ButtonLink href={`${editHref}#destinataire`} size="sm">
        Saisir le destinataire
      </ButtonLink>
    );
  } else if (contact.channel === "email" && contact.canSend) {
    actions = (
      <>
        <Button variant="primary" size="sm" icon={<Send aria-hidden />} loading={pending} onClick={() => setConfirming(true)}>
          Envoyer l&apos;e-mail
        </Button>
        {relire}
        <ConfirmSendDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          onConfirm={() =>
            run(async () => {
              const response = await sendContactNow(contact.id);
              if (response?.error || !response?.message) return response;
              onSent(response.message);
              return null;
            })
          }
          title="Envoyer le message commun ?"
          recipient={contact.recipientEmail ?? ""}
        />
      </>
    );
  } else if (contact.channel === "email" && contact.mailto) {
    actions = (
      <>
        <a href={contact.mailto} onClick={() => outbound("mail")} className={buttonClass({ variant: "primary", size: "sm" })}>
          <Mail aria-hidden />
          Ouvrir dans ma messagerie
        </a>
        {contact.copyText && (
          <Button
            size="sm"
            icon={<Copy aria-hidden />}
            onClick={async () =>
              setResult((await copy(contact.copyText!)) ? { text: "Texte copié.", error: false } : { text: "Copie impossible : relisez le message pour le copier.", error: true })
            }
          >
            Copier le texte
          </Button>
        )}
        {relire}
      </>
    );
  } else if (contact.channel === "courrier") {
    actions = (
      <>
        <Button variant="primary" size="sm" icon={<Mailbox aria-hidden />} loading={pending} onClick={() => run(() => addToMail(contact.id))}>
          Ajouter au courrier
        </Button>
        {relire}
      </>
    );
  } else if (contact.channel === "telephone" && contact.recipientPhone) {
    actions = (
      <>
        <a href={`tel:${contact.recipientPhone.replace(/[^\d+]/g, "")}`} onClick={() => outbound("call")} className={buttonClass({ variant: "primary", size: "sm" })}>
          <Phone aria-hidden />
          Appeler
        </a>
        {relire}
      </>
    );
  } else {
    actions = relire;
  }

  return (
    <li className="space-y-2.5 px-5 py-4 lg:px-6">
      <div className="min-w-0 space-y-1">
        <Link href={editHref} className="line-clamp-2 font-medium text-fg hover:text-accent hover:underline">
          {rowHeading(contact)}
        </Link>
        <div className="flex min-w-0 flex-col gap-1 text-small text-muted">
          <Companies contact={contact} />
          <span className="flex min-w-0 items-start gap-1.5">
            <ChannelIcon className="mt-px size-[15px] shrink-0 text-faint" aria-hidden />
            <span className="min-w-0 break-words">{contact.recipient}</span>
          </span>
        </div>
      </div>
      {state}
      {contact.channel === "telephone" && contact.callScript && contact.status === "pret" && contact.placeholders === 0 && (
        <details className="group text-small">
          <summary className="inline-flex min-h-(--control-h) cursor-pointer list-none items-center gap-1 font-medium text-fg-2 hover:text-fg [&::-webkit-details-marker]:hidden">
            Script d&apos;appel
            <ChevronDown className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <p className="mt-1 whitespace-pre-line rounded-row bg-surface-2 px-3 py-2.5 text-fg-2">{contact.callScript}</p>
        </details>
      )}
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      {result && (
        <p role={result.error ? "alert" : "status"} className={cn("text-small", result.error ? "text-danger" : "text-success")}>
          {result.text}
        </p>
      )}
    </li>
  );
}

/** Ligne d'un chantier sans contact connu : de quoi retrouver l'avis et saisir le destinataire. */
function UnknownRow({ contact }: { contact: ReadyContact }) {
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  const reference = contact.reference;
  return (
    <li className="space-y-2.5 px-5 py-4 lg:px-6">
      <div className="min-w-0 space-y-1">
        <Link href={`/projets/${contact.projectId}/contact`} className="line-clamp-2 font-medium text-fg hover:text-accent hover:underline">
          {rowHeading(contact)}
        </Link>
        <div className="text-small text-muted">
          <Companies contact={contact} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {reference && (
          <Button
            size="sm"
            icon={<Copy aria-hidden />}
            className="max-w-full"
            onClick={async () =>
              setResult((await copy(reference.value)) ? { text: "Numéro copié.", error: false } : { text: `Copie impossible : notez le ${reference.label} ${reference.value}.`, error: true })
            }
          >
            <span className="truncate">
              Copier le {reference.label} {reference.value}
            </span>
          </Button>
        )}
        {contact.officialUrl && (
          <a href={contact.officialUrl} target="_blank" rel="noreferrer" className={buttonClass({ size: "sm" })}>
            <ExternalLink aria-hidden />
            Ouvrir l&apos;avis officiel
          </a>
        )}
        <ButtonLink href={`/projets/${contact.projectId}/contact#destinataire`} size="sm">
          Saisir le destinataire
        </ButtonLink>
      </div>
      {result && (
        <p role={result.error ? "alert" : "status"} className={cn("text-small", result.error ? "text-danger" : "text-success")}>
          {result.text}
        </p>
      )}
    </li>
  );
}

/** Lettres et questions qui peuvent partir (day_counts : drafts_letters_ready, drafts_questions_ready, comme « À valider »). */
export type ReadyDrafts = { lettres: number; questions: number };

/** Plateau vide du Tri : sa phrase, ou les lettres prêtes, sinon les questions prêtes, avec le lien vers leur vue d'« À valider ». */
function EmptyTray({ brouillons }: { brouillons: ReadyDrafts }) {
  const { lettres, questions } = brouillons;
  if (lettres <= 0 && questions <= 0) {
    return <p className="px-5 pt-1 pb-3 text-small text-muted lg:px-6">Rien à envoyer pour l&apos;instant : « Garder » prépare une lettre par entreprise.</p>;
  }
  const [text, vue] =
    lettres > 0
      ? [`${count(lettres, "lettre prête", "lettres prêtes")} à partir.`, "lettres"]
      : [`Les questions de ${count(questions, "offre", "offres")} peuvent partir.`, "questions"];
  return (
    <div className="px-5 pb-2 lg:px-6">
      <p className="text-small text-muted">{text}</p>
      <Link href={`/a-valider?vue=${vue}`} className="inline-flex min-h-11 items-center text-small font-medium text-accent hover:underline">
        Voir dans À valider
      </Link>
    </div>
  );
}

/**
 * Plateau « Prêts à partir » : un message commun par ligne, envoyé d'un geste (e-mail, courrier ou appel). Rafraîchi toutes
 * les 4 secondes tant qu'un message est en préparation. variant="panel" (À valider) : rien n'est affiché s'il est vide, sauf la
 * confirmation du dernier envoi. brouillons (Tri seulement) : lettres et questions qui peuvent partir, annoncées quand le
 * plateau est vide.
 */
export function ReadyTray({
  contacts,
  variant = "tri",
  title = "Prêts à partir",
  id = "prets",
  brouillons = { lettres: 0, questions: 0 },
}: {
  contacts: ReadyContact[];
  variant?: "tri" | "panel";
  title?: string;
  id?: string;
  brouillons?: ReadyDrafts;
}) {
  const [sent, setSent] = useState<string | null>(null);
  const preparing = contacts.filter((c) => c.status === "preparation").map((c) => c.id);
  useRefreshWhile(preparing.length > 0, { key: preparing.join() });
  // Après le dernier envoi, le panneau reste affiché le temps de confirmer que le message est parti.
  if (variant === "panel" && contacts.length === 0 && !sent) return null;

  // Messages prêts sans moyen d'envoi : regroupés, ils ne prennent qu'une ligne.
  const unknown = contacts.filter((c) => c.status === "pret" && c.channel === null);
  const rows = contacts.filter((c) => !unknown.includes(c));
  const mailCount = contacts.filter((c) => c.status === "a_imprimer").length;

  return (
    <Panel id={id} title={title} description="E-mail, courrier ou appel : un geste chacun." flush>
      <ReturnCheck onSent={setSent} />
      <div aria-live="polite" className="px-5 lg:px-6">
        {sent && <p className="pb-3 text-small text-success">{sent}</p>}
      </div>
      {contacts.length === 0 ? (
        variant === "tri" && <EmptyTray brouillons={brouillons} />
      ) : (
        <ul className={listClass}>
          {rows.map((contact) => (
            <ContactRow key={contact.id} contact={contact} mailCount={mailCount} variant={variant} onSent={setSent} />
          ))}
          {unknown.length > 0 && (
            <li>
              <details className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 font-medium text-fg hover:bg-surface-2 lg:px-6 [&::-webkit-details-marker]:hidden">
                  {count(unknown.length, "chantier sans contact connu", "chantiers sans contact connu")}
                  <ChevronDown className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                </summary>
                <ul className={cn(listClass, "border-t border-line")}>
                  {unknown.map((contact) => (
                    <UnknownRow key={contact.id} contact={contact} />
                  ))}
                </ul>
              </details>
            </li>
          )}
        </ul>
      )}
    </Panel>
  );
}
