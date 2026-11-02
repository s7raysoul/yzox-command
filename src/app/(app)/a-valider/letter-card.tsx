"use client";

import { CircleAlert, Copy, Mail, Send } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import type { Material } from "@/brand/material";
import { Button, ButtonLink, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Cote } from "@/components/ui/cote";
import { Deadline } from "@/components/ui/deadline";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Sceau } from "@/components/ui/sceau";
import { Tag } from "@/components/ui/tag";
import { AssignSelect, type Member } from "../assign-select";
import { ignoreDraft, sendDraftFromList } from "../projets/[id]/offre/actions";
import { rememberDraftOutbound } from "./draft-return-check";
import { ConfirmSendDialog } from "./send-controls";

/**
 * Geste fort d'une lettre, un seul : envoi depuis l'application (envoi réglé), ouverture dans la messagerie (lien mailto:
 * prérempli ; copyText quand le lien ne garde que l'objet), ou le premier geste qui débloque (« Compléter la fiche »,
 * « Compléter le texte »). none : rien dans la rangée (destinataire à saisir dans l'enveloppe, fenêtre fermée, message commun).
 */
export type LetterGesture =
  | { type: "send" }
  | { type: "mailto"; href: string; copyText: string | null }
  | { type: "complete"; label: string; href: string }
  | { type: "none" };

/** Une lettre d'À valider, préparée par la page (textes et liens calculés au serveur). */
export type Letter = {
  id: string;
  kind: "offre" | "prise_de_contact";
  company: { short: string; name: string; letters: string; material: Material };
  /** Titre du chantier (displayHeading) et lien vers le brouillon, seul chemin de relecture. */
  title: string;
  href: string;
  place: string | null;
  /** Fenêtre du chantier pour la Cote ; null sans fin connue ou fenêtre close (pas de Cote). */
  window: { start: string | null; end: string; endTime: string | null; label: string } | null;
  deadline: { date: string; label: string } | null;
  /** Destinataire tel qu'il partira : adjudicateur ou architecte (s'il est connu), puis l'adresse e-mail. */
  recipient: { name: string | null; email: string | null };
  /** « Il manque : … » (lien vers le champ exact), « La fenêtre a fermé le 30 oct. » ou le message commun qui couvre le brouillon. */
  missing: { text: string; href: string | null; kind: "lien" | "fenetre" | "message_commun" } | null;
  /** Prise de contact sans e-mail dont l'architecte n'est joignable que par la poste : le message commun sait partir au courrier. */
  byPost: string | null;
  gesture: LetterGesture;
  closed: boolean;
  assignedTo: string | null;
};

/** Copie dans le presse-papiers ; false si le navigateur le refuse (permission, contexte non sécurisé). */
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// Ligne « Il manque » : un lien bloc, vraie cible au doigt (44 px), une ligne de texte à la souris.
const missingLinkClass =
  "min-h-11 min-w-0 items-center gap-2 py-3 text-small font-medium text-accent hover:underline pointer-fine:min-h-0 pointer-fine:py-1";

/**
 * Une lettre de la pile d'À valider : en-tête d'entreprise (sceau), titre du chantier, Cote de la fenêtre, fenêtre
 * d'enveloppe avec le destinataire tel qu'il partira, ce qui manque, puis les gestes, jamais désactivés, un seul fort.
 */
export function LetterCard({ letter, members, today }: { letter: Letter; members: Member[]; today: string }) {
  const [pending, startTransition] = useTransition();
  const [running, setRunning] = useState<"ignore" | "send" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  const { gesture, recipient } = letter;
  const draftHref = letter.href;

  function run(kind: "ignore" | "send", action: () => Promise<{ error?: string; message?: string } | null>) {
    if (pending) return;
    setRunning(kind);
    setResult(null);
    startTransition(async () => {
      let response;
      try {
        response = await action();
      } catch {
        response = { error: "Pas de réseau : réessayez." };
      }
      if (response?.error) setResult({ text: response.error, error: true });
    });
  }

  let strong: React.ReactNode = null;
  if (gesture.type === "send" && recipient.email) {
    strong = (
      <Button
        variant="success"
        size="sm"
        icon={<Send aria-hidden />}
        loading={pending && running === "send"}
        onClick={() => setConfirming(true)}
      >
        {pending && running === "send" ? "Envoi…" : letter.kind === "offre" ? "Valider et envoyer les questions" : "Valider et envoyer"}
      </Button>
    );
  } else if (gesture.type === "mailto") {
    const copyText = gesture.copyText;
    strong = (
      <>
        <a
          href={gesture.href}
          onClick={() =>
            rememberDraftOutbound({ kind: "brouillon", id: letter.id, recipient: recipient.name ?? recipient.email ?? "", project: letter.title })
          }
          className={buttonClass({ variant: "success", size: "sm" })}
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
                  ? { text: "Texte copié : collez-le dans le message.", error: false }
                  : { text: "Copie impossible : ouvrez le brouillon pour copier le texte.", error: true },
              )
            }
          >
            Copier le texte
          </Button>
        )}
      </>
    );
  } else if (gesture.type === "complete") {
    strong = (
      <ButtonLink href={gesture.href} variant="primary" size="sm">
        {gesture.label}
      </ButtonLink>
    );
  }

  return (
    // Grille : « Attribué à » n'est rendu qu'une fois (son état ne se resynchronise pas), à droite de l'en-tête dès 768 px et
    // sous les gestes au téléphone (order) ; le reste occupe toute la largeur.
    <li
      id={`brouillon-${letter.id}`}
      className="grid scroll-mt-24 grid-cols-1 rounded-panel border border-line-strong bg-surface p-4 md:grid-cols-[minmax(0,1fr)_auto] md:gap-x-4 lg:p-5"
    >
      <div className="flex min-w-0 items-center gap-2 md:self-center">
        <Sceau letters={letter.company.letters} material={letter.company.material} size={24} />
        <span className="min-w-0 truncate font-medium text-fg" title={letter.company.name}>
          {letter.company.short}
        </span>
        <Tag>{letter.kind === "offre" ? "Offre" : "Prise de contact"}</Tag>
      </div>
      <div className="min-w-0 max-md:order-1 max-md:mt-2 md:self-center md:justify-self-end">
        <AssignSelect draftId={letter.id} assignedTo={letter.assignedTo} members={members} />
      </div>

      <div className="mt-3 flex flex-col gap-3 md:col-span-2 md:flex-row md:items-start md:gap-5">
        <div className="min-w-0 flex-1 space-y-2">
          <Link
            href={draftHref}
            data-letter-title
            className="line-clamp-2 font-medium text-fg hover:text-accent hover:underline focus-visible:text-accent"
          >
            {letter.title}
          </Link>
          {letter.window && (
            <Cote
              size="sm"
              start={letter.window.start}
              end={letter.window.end}
              endTime={letter.window.endTime}
              endLabel={letter.window.label}
              today={today}
            />
          )}
          <Meta>
            <MetaItem kind="place">{letter.place}</MetaItem>
            {letter.deadline && <Deadline date={letter.deadline.date} label={letter.deadline.label} today={today} showDate />}
          </Meta>
        </div>

        {/* Fenêtre d'enveloppe : aux proportions C5/6 dès 768 px ; au téléphone, deux lignes n'ont pas à occuper 131 px. */}
        <div
          className={cn(
            "flex min-h-16 min-w-0 flex-col justify-center gap-0.5 rounded-[4px] border border-line-strong p-3 md:aspect-[85/35] md:w-[17rem] md:shrink-0",
            !recipient.email && "items-start gap-2 border-dashed",
          )}
        >
          {recipient.email ? (
            <>
              {recipient.name && (
                <span className="line-clamp-2 font-medium text-fg" title={recipient.name}>
                  {recipient.name}
                </span>
              )}
              <span className="text-small break-all text-fg-2">{recipient.email}</span>
            </>
          ) : (
            <>
              <span className="text-small text-muted">Destinataire à trouver</span>
              <ButtonLink href={`${draftHref}#destinataire`} variant="primary" size="sm">
                Saisir le destinataire
              </ButtonLink>
            </>
          )}
        </div>
      </div>

      {letter.missing && (
        <div className="mt-2 md:col-span-2">
          {letter.missing.kind === "fenetre" ? (
            <p className="py-1 text-small text-danger">{letter.missing.text}</p>
          ) : letter.missing.kind === "message_commun" ? (
            <p className="flex flex-wrap items-center gap-x-2 text-small text-fg-2">
              {letter.missing.text}
              {letter.missing.href && (
                <Link href={letter.missing.href} className={cn(missingLinkClass, "inline-flex")}>
                  Voir le message
                </Link>
              )}
            </p>
          ) : (
            letter.missing.href && (
              <Link href={letter.missing.href} title={letter.missing.text} className={cn(missingLinkClass, "flex")}>
                <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden />
                <span className="truncate">{letter.missing.text}</span>
              </Link>
            )
          )}
          {letter.byPost && (
            <Link href={letter.byPost} className={cn(missingLinkClass, "flex")}>
              <span className="truncate">Ou par courrier : préparer un message commun</span>
            </Link>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2 md:col-span-2">
        {strong}
        <Button
          variant={letter.closed ? "secondary" : "ghost"}
          size="sm"
          loading={pending && running === "ignore"}
          onClick={() => run("ignore", () => ignoreDraft(letter.id))}
        >
          Écarter
        </Button>
      </div>

      {result && (
        <p
          role={result.error ? "alert" : "status"}
          className={cn("mt-2 text-small max-md:order-2 md:col-span-2", result.error ? "text-danger" : "text-success")}
        >
          {result.text}
        </p>
      )}

      {gesture.type === "send" && recipient.email && (
        <ConfirmSendDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          onConfirm={() => run("send", () => sendDraftFromList(letter.id))}
          title="Envoyer ce brouillon ?"
          recipient={recipient.email}
        />
      )}
    </li>
  );
}
