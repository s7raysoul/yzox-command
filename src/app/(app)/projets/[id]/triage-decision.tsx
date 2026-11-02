"use client";

import { Check, Clock, MessagesSquare, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { shortDate } from "@/lib/format";
import {
  discardProject,
  keepProject,
  snoozeProject,
  undoDecision,
  undoSavedDecision,
  type TriageReason,
  type TriageResult,
  type TriageUndo,
} from "../../tri/actions";
import { lowerFirst } from "../../tri/labels";
import { REASON_OPTIONS, ReasonSheet } from "../../tri/reason-sheet";
import { SnoozeSheet, type SnoozeChoice } from "../../tri/snooze-sheet";

// Décision du tri sur la fiche d'un projet : les mêmes actions et les mêmes feuilles que l'écran /tri.

const NETWORK_ERROR = "Pas de réseau : la décision n'a pas été enregistrée.";

export type ProjectDecision = {
  decision: string;
  reason: string | null;
  note: string | null;
  snoozeUntil: string | null;
  snoozePermit: boolean;
  decidedAt: string;
};

type Result = Pick<TriageResult, "error" | "message" | "undo" | "contact">;

/** « Pas encore trié », « Gardé le 2 nov. », « Écarté : trop petit », « Plus tard : au permis délivré ». */
function decisionLabel(d: ProjectDecision | null, today: string) {
  if (!d) return "Pas encore trié";
  if (d.decision === "garder") return `Gardé le ${shortDate(d.decidedAt, today)}`;
  if (d.decision === "ecarter") {
    const label = REASON_OPTIONS.find((option) => option.value === d.reason)?.label;
    return `Écarté : ${label ? lowerFirst(label) : "autre motif"}`;
  }
  if (d.snoozePermit) return "Plus tard : au permis délivré";
  return d.snoozeUntil ? `Plus tard : le ${shortDate(d.snoozeUntil, today)}` : "Plus tard";
}

type FeedbackState = { text: string; error: boolean; quiet?: boolean } | null;

/**
 * Envoie une action du tri et rend sa réponse ; une coupure réseau devient un message d'erreur. quiet : la ligne d'état
 * dit déjà le résultat (« Écarté : trop petit »), le message n'est que lu par le lecteur d'écran, sauf s'il signale
 * qu'un autre membre vient de trier ce projet.
 */
function useTriageAction() {
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<FeedbackState>(null);

  function run(action: () => Promise<Result>, onDone?: (result: Result) => void, quiet = false) {
    setFeedback(null);
    startTransition(async () => {
      let result: Result;
      try {
        result = await action();
      } catch {
        result = { error: NETWORK_ERROR };
      }
      if (result.error) {
        setFeedback({ text: result.error, error: true });
        return;
      }
      onDone?.(result);
      if (result.message) setFeedback({ text: result.message, error: false, quiet: quiet && !result.message.startsWith("Déjà trié") });
    });
  }
  return { pending, feedback, run };
}

function Feedback({ feedback }: { feedback: FeedbackState }) {
  if (!feedback) return null;
  return (
    <p
      role={feedback.error ? "alert" : "status"}
      className={cn(feedback.quiet ? "sr-only" : "mt-1.5 text-small", feedback.error ? "text-danger" : "text-success")}
    >
      {feedback.text}
    </p>
  );
}

/**
 * Ligne « Décision » du panneau « Pour vos entreprises » : l'état du tri et ses boutons, ou
 * « Annuler la décision ». companyIds : entreprises gardées avec le projet (vide : pas de bouton « Garder »).
 * permit : report au permis délivré possible (Vaud). tender : appel d'offres (« On répond », sans report).
 */
export function TriageDecisionRow({
  projectId,
  decision,
  companyIds,
  tender,
  permit,
  inquiryEnd,
  today,
}: {
  projectId: string;
  decision: ProjectDecision | null;
  companyIds: string[];
  tender: boolean;
  permit: boolean;
  inquiryEnd: string | null;
  today: string;
}) {
  const { pending, feedback, run } = useTriageAction();
  const [sheet, setSheet] = useState<"reason" | "snooze" | null>(null);
  // Annulation de la décision prise sur cette page ; sinon le serveur rejoue celle enregistrée avec la décision.
  const [undo, setUndo] = useState<TriageUndo | null>(null);
  const remember = (result: Result) => setUndo(result.undo ?? null);

  function cancel() {
    // L'annulation en mémoire ne vaut que pour la décision affichée : après un nouveau tri par un autre membre, le serveur
    // rejoue celle enregistrée avec la décision en cours.
    const local = undo?.projectId === projectId && decision && Date.parse(undo.writtenAt) === Date.parse(decision.decidedAt) ? undo : null;
    run(() => (local ? undoDecision(local) : undoSavedDecision(projectId)), () => setUndo(null), true);
  }

  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:px-6">
      <div className="min-w-0">
        <p className="font-medium text-fg">Décision</p>
        <p className="mt-1 text-small text-fg-2">{decisionLabel(decision, today)}</p>
        {decision?.decision === "ecarter" && decision.note && <p className="mt-0.5 line-clamp-2 text-small text-muted">« {decision.note} »</p>}
        <Feedback feedback={feedback} />
      </div>
      <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
        {decision ? (
          <Button size="sm" icon={<Undo2 aria-hidden />} loading={pending} onClick={cancel}>
            Annuler la décision
          </Button>
        ) : (
          <>
            {companyIds.length > 0 && (
              <Button size="sm" icon={<Check aria-hidden />} loading={pending} onClick={() => run(() => keepProject(projectId, companyIds), remember)}>
                {tender ? "On répond" : "Garder"}
              </Button>
            )}
            <Button size="sm" icon={<X aria-hidden />} disabled={pending} onClick={() => setSheet("reason")}>
              Écarter
            </Button>
            {!tender && (
              <Button size="sm" icon={<Clock aria-hidden />} disabled={pending} onClick={() => setSheet("snooze")}>
                Plus tard
              </Button>
            )}
          </>
        )}
      </div>

      <ReasonSheet
        open={sheet === "reason"}
        tender={tender}
        onClose={() => setSheet(null)}
        onChoose={(reason: TriageReason, note: string | null) => {
          setSheet(null);
          run(() => discardProject(projectId, reason, note), remember, true);
        }}
      />
      <SnoozeSheet
        open={sheet === "snooze"}
        today={today}
        inquiryEnd={inquiryEnd}
        permit={permit}
        onClose={() => setSheet(null)}
        onChoose={(choice: SnoozeChoice) => {
          setSheet(null);
          run(() => snoozeProject(projectId, choice), remember, true);
        }}
      />
    </li>
  );
}

/**
 * « Préparer un message commun » : garde le projet pour ces entreprises (rédaction en arrière-plan), puis ouvre le message
 * (href : sa page, avec l'origine de la fiche). Sans message créé (entreprises qui ont toutes déjà écrit pour ce chantier),
 * la réponse reste affichée.
 */
export function CommonMessageButton({ projectId, companyIds, href }: { projectId: string; companyIds: string[]; href: string }) {
  const router = useRouter();
  const { pending, feedback, run } = useTriageAction();
  const [opened, setOpened] = useState(false);
  return (
    // Bouton d'en-tête de panneau, dont le conteneur ne passe pas à la ligne : le retour se replie dans la place du panneau au
    // téléphone (la page et le panneau ôtent 2 × 41 px), 18rem au plus ailleurs.
    <div className="flex max-w-[min(18rem,calc(100vw-5.5rem))] min-w-0 flex-col items-start gap-1.5 sm:shrink-0 sm:items-end sm:text-right">
      <Button
        variant="primary"
        size="sm"
        icon={<MessagesSquare aria-hidden />}
        loading={pending}
        onClick={() =>
          run(
            () => keepProject(projectId, companyIds),
            (result) => {
              setOpened(Boolean(result.contact));
              if (result.contact) router.push(href);
            },
          )
        }
      >
        Préparer un message commun
      </Button>
      <Feedback feedback={feedback?.error || !opened ? feedback : null} />
    </div>
  );
}
