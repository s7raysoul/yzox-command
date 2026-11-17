"use client";

import { Copy, FileDown, FileText, Mail, Mailbox, PenLine, Phone, Send } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import type { Material } from "@/brand/material";
import { Badge } from "@/components/ui/badge";
import { Bande, bandeDe } from "@/components/ui/bande";
import { Button, ButtonLink, buttonClass, type ButtonVariant } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Cote } from "@/components/ui/cote";
import { Deadline } from "@/components/ui/deadline";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Notice } from "@/components/ui/notice";
import { Sceau } from "@/components/ui/sceau";
import { Tag } from "@/components/ui/tag";
import { echeance } from "@/lib/temps";
import { trousLabel } from "@/offers/readiness";
import { AssignSelect, type Member } from "../assign-select";
import { ignoreDraft, sendDraftFromList } from "@/app/(app)/_lettres/lettre-actions";
import { mettreLettreAuCourrier } from "@/app/(app)/_lettres/courrier-actions";
import { rememberDraftOutbound } from "./draft-return-check";
import { ConfirmSendDialog } from "./send-controls";

/**
 * Geste d'une lettre : envoi depuis l'application (envoi réglé, avec confirmation), ouverture dans la messagerie (lien
 * mailto: prérempli ; copyText quand le lien ne garde que l'objet), ou un lien (« Remplir les trous », « Compléter la fiche »,
 * « Ouvrir le brouillon », « Voir le message »). courrier : « Mettre au courrier à poster » d'une lettre par la poste ; tel :
 * « Appeler le … » d'une lettre par téléphone. none : rien.
 */
export type LetterGesture =
  | { type: "send"; label: string }
  | { type: "courrier"; label: string }
  | { type: "tel"; label: string; href: string }
  | { type: "mailto"; label: string; href: string; copyText: string | null }
  | { type: "link"; label: string; href: string; icon?: "trous" | "fiche"; download?: boolean }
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
  /** Fin de la fenêtre (jour ou instant), même close : la bande de l'échelle du temps. */
  windowEnd: string | null;
  /** Destinataire tel qu'il partira : adjudicateur ou architecte (s'il est connu), puis l'adresse e-mail. */
  recipient: { name: string | null; email: string | null; lignes?: string[] | null };
  /** « Par e-mail à … », « Par courrier à … », « Par téléphone : … » (src/offers/canal.ts) ; null si l'on ne sait pas. */
  depart?: string | null;
  /** Trous des textes qui sortent (draft_readiness.holes) ; 0 pour une lettre qui ne peut plus partir. */
  holes: number;
  /** Questions à l'adjudicateur prêtes à partir : leur nombre ; null sinon. */
  questions: number | null;
  /** « Lettre prête » : zéro trou, Word compris. */
  ready: boolean;
  /** « À vérifier : lot CFC 283.4, hors de vos codes (273, 258). » */
  verifier: string | null;
  /** « Il manque : le destinataire », « Délai d'offre passé le 30 oct. » (pastille) ou le message commun qui couvre le brouillon. */
  missing: { text: string; href: string | null; kind: "lien" | "fenetre" | "message_commun" } | null;
  /** Prise de contact sans e-mail dont l'architecte n'est joignable que par la poste : le message commun sait partir au courrier. */
  byPost: string | null;
  /** Le seul geste principal de la lettre ; « recipient » : « Saisir le destinataire », dans l'enveloppe. */
  principal: LetterGesture | { type: "recipient" };
  /** « Envoyer les questions » d'une offre dont la lettre a encore des trous. */
  secondary: LetterGesture | null;
  /** Peut encore partir : ni fenêtre fermée, ni message commun. Sinon ni enveloppe ni trous : rien à compléter. */
  vivante: boolean;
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

const missingLinkClass =
  "min-h-11 min-w-0 items-center gap-2 py-3 text-small font-medium text-accent hover:underline pointer-fine:min-h-0 pointer-fine:py-1";

const ICONS = { trous: PenLine, fiche: FileText };

/**
 * Une lettre de la pile d'À valider : bande de l'échéance, en-tête (sceau, sorte, état), titre du chantier, Cote de la
 * fenêtre, fenêtre d'enveloppe avec le destinataire tel qu'il partira, ce qui reste à faire (« À vérifier », « Il manque »),
 * puis les gestes, jamais désactivés, un seul principal. Le Word de l'offre est dit une fois, dans l'en-tête de l'entreprise.
 */
export function LetterCard({ letter, members, today }: { letter: Letter; members: Member[]; today: string }) {
  const [pending, startTransition] = useTransition();
  const [running, setRunning] = useState<"ignore" | "send" | "courrier" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null);
  const { recipient } = letter;
  const draftHref = letter.href;

  function run(kind: "ignore" | "send" | "courrier", action: () => Promise<{ error?: string; message?: string } | null>) {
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
      else if (kind === "courrier" && response?.message) setResult({ text: response.message, error: false });
    });
  }

  function gestureNode(gesture: LetterGesture, variant: ButtonVariant) {
    if (gesture.type === "send") {
      if (!recipient.email) return null;
      return (
        <Button variant={variant} size="sm" icon={<Send aria-hidden />} loading={pending && running === "send"} onClick={() => setConfirming(true)}>
          {pending && running === "send" ? "Envoi…" : gesture.label}
        </Button>
      );
    }
    if (gesture.type === "courrier") {
      return (
        <Button
          variant={variant}
          size="sm"
          icon={<Mailbox aria-hidden />}
          loading={pending && running === "courrier"}
          onClick={() => run("courrier", () => mettreLettreAuCourrier(letter.id))}
        >
          {gesture.label}
        </Button>
      );
    }
    if (gesture.type === "tel") {
      return (
        <a href={gesture.href} className={buttonClass({ variant, size: "sm" })}>
          <Phone aria-hidden />
          {gesture.label}
        </a>
      );
    }
    if (gesture.type === "mailto") {
      const copyText = gesture.copyText;
      return (
        <>
          <a
            href={gesture.href}
            onClick={() =>
              rememberDraftOutbound({ kind: "brouillon", id: letter.id, recipient: recipient.name ?? recipient.email ?? "", project: letter.title })
            }
            className={buttonClass({ variant, size: "sm" })}
          >
            <Mail aria-hidden />
            {gesture.label}
          </a>
          {copyText && (
            <Button
              variant="ghost"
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
    }
    if (gesture.type === "link") {
      const Icon = gesture.icon ? ICONS[gesture.icon] : null;
      // Le Word est une route d'API : un vrai lien, pas une navigation de l'application.
      if (gesture.download) {
        return (
          <a href={gesture.href} className={buttonClass({ variant, size: "sm" })}>
            <FileDown aria-hidden />
            {gesture.label}
          </a>
        );
      }
      return (
        <ButtonLink href={gesture.href} variant={variant} size="sm" icon={Icon ? <Icon aria-hidden /> : undefined}>
          {gesture.label}
        </ButtonLink>
      );
    }
    return null;
  }

  const principal = letter.principal.type === "recipient" ? null : gestureNode(letter.principal, "primary");
  const secondary = letter.secondary ? gestureNode(letter.secondary, "secondary") : null;
  const sends = letter.principal.type === "send" || letter.secondary?.type === "send";
  const sendLabel = letter.kind === "offre" ? "Envoyer les questions ?" : "Envoyer ce brouillon ?";

  return (
    // Grille : « Attribué à » n'est rendu qu'une fois (son état ne se resynchronise pas), à droite de l'en-tête dès 768 px et
    // sous les gestes au téléphone (order) ; le reste occupe toute la largeur. La bande dit l'échéance : rouge le jour même,
    // trait d'encre jusqu'à J-7, jaune biffé une fois passée.
    <li
      id={`brouillon-${letter.id}`}
      className="relative grid scroll-mt-24 grid-cols-1 overflow-hidden rounded-panel border border-line-strong bg-surface p-4 pl-5 md:grid-cols-[minmax(0,1fr)_auto] md:gap-x-4 lg:p-5 lg:pl-6"
    >
      <Bande ton={bandeDe(echeance(letter.windowEnd, today))} />
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 md:self-center">
        <Sceau letters={letter.company.letters} material={letter.company.material} size={24} label={letter.company.name} />
        <Tag>{letter.kind === "offre" ? "Offre" : "Prise de contact"}</Tag>
        {letter.holes > 0 && <Badge tone="signal">{trousLabel(letter.holes)}</Badge>}
        {/* Fenêtre passée : jaune biffé (sorti), jamais le rouge du jour. */}
        {letter.missing?.kind === "fenetre" && <Badge tone="sorti">{letter.missing.text}</Badge>}
        {/* Prête n'est pas encore partie : à l'encre, le vert reste au passé (parti, signé, gagné). */}
        {letter.ready && <Badge tone="neutral">Lettre prête</Badge>}
        {letter.questions !== null && <span className="text-small text-fg-2">Questions prêtes&nbsp;: {letter.questions}</span>}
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
          {/* Au téléphone, la bande dit déjà l'échéance : la Cote reste aux écrans larges. */}
          {letter.window && (
            <div className="max-sm:hidden">
              <Cote
                size="sm"
                start={letter.window.start}
                end={letter.window.end}
                endTime={letter.window.endTime}
                endLabel={letter.window.label}
                today={today}
              />
            </div>
          )}
          <Meta>
            <MetaItem kind="place">{letter.place}</MetaItem>
            {/* passe : la fenêtre est ouverte ici, mais une échéance passée ne doit jamais retomber sur « Fermé » sans dire quoi. */}
            {letter.deadline && (
              <Deadline
                date={letter.deadline.date}
                label={letter.deadline.label}
                passe={letter.deadline.label === "Délai d'offre" ? "Délai d'offre passé" : "Enquête close"}
                today={today}
                showDate
              />
            )}
          </Meta>
          {letter.depart && <p className="text-small text-fg-2">{letter.depart}</p>}
        </div>

        {/* Fenêtre d'enveloppe : aux proportions C5/6 dès 768 px ; au téléphone, deux lignes n'ont pas à occuper 131 px. Une
            lettre qui ne peut plus partir n'en a pas. */}
        {letter.vivante && (
          <div
            className={cn(
              "flex min-h-16 min-w-0 flex-col justify-center gap-0.5 rounded-[4px] border border-line-strong p-3 md:aspect-[85/35] md:w-[17rem] md:shrink-0",
              !recipient.email && !recipient.lignes && "items-start gap-2 border-dashed",
            )}
          >
            {!recipient.email && recipient.lignes ? (
              // Lettre par la poste ou par téléphone : le nom et l'adresse (ou le numéro) tels qu'ils partiront.
              recipient.lignes.map((l, i) => (
                <span key={i} className={cn("line-clamp-2", i === 0 ? "font-medium text-fg" : "text-small text-fg-2")}>
                  {l}
                </span>
              ))
            ) : recipient.email ? (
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
                <ButtonLink href={`${draftHref}#destinataire`} variant={letter.principal.type === "recipient" ? "primary" : "secondary"} size="sm">
                  Saisir le destinataire
                </ButtonLink>
              </>
            )}
          </div>
        )}
      </div>

      {(letter.verifier || (letter.missing && letter.missing.kind !== "fenetre") || letter.byPost) && (
        <div className="mt-3 space-y-2 md:col-span-2">
          {letter.verifier && <Notice tone="warning">{letter.verifier}</Notice>}
          {letter.missing &&
            letter.missing.kind !== "fenetre" &&
            (letter.missing.kind === "message_commun" ? (
              <p className="py-1 text-small text-fg-2">{letter.missing.text}</p>
            ) : (
              letter.missing.href && (
                <Link href={letter.missing.href} title={letter.missing.text} className={cn(missingLinkClass, "flex")}>
                  <span className="truncate">{letter.missing.text}</span>
                </Link>
              )
            ))}
          {letter.byPost && (
            // Sur deux lignes plutôt que coupé à 375 px : « commun » est le mot qui dit l'autre voie.
            <Link href={letter.byPost} className={cn(missingLinkClass, "flex")}>
              <span>Ou par courrier : préparer un message commun</span>
            </Link>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2 md:col-span-2">
        {principal}
        {secondary}
        <Button variant="ghost" size="sm" loading={pending && running === "ignore"} onClick={() => run("ignore", () => ignoreDraft(letter.id))}>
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

      {sends && recipient.email && (
        <ConfirmSendDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          onConfirm={() => run("send", () => sendDraftFromList(letter.id))}
          title={sendLabel}
          recipient={recipient.email}
        />
      )}
    </li>
  );
}
