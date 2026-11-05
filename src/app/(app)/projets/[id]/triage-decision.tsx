"use client";

import { Check, Clock, MessagesSquare, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, useContext, useState, useTransition } from "react";
import { BarrePouce, BarrePouceMessage, barrePouceClass } from "@/components/ui/barre-pouce";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { decisionPastille } from "@/triage/liasses";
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
import { ReasonSheet, SANS_ICONE_ETROIT, reasonLabel } from "../../tri/reason-sheet";
import { SnoozeSheet, type SnoozeChoice } from "../../tri/snooze-sheet";

// Décision du tri sur la fiche d'un projet : les mêmes actions et les mêmes feuilles que l'écran /tri. Le fournisseur enveloppe
// la colonne principale de la fiche : la ligne « Décision » du panneau dit l'état, la barre du pouce (dernier enfant de la
// colonne) porte les trois boutons tant que le chantier n'est pas décidé.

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

/** « Pas encore trié », sinon la pastille du registre (decisionPastille) : « Gardé le 2 nov. », « Écarté : trop petit »,
 *  « Plus tard : au permis, au plus tard le 1er janv. ». */
function decisionLabel(d: ProjectDecision | null, today: string) {
  if (!d) return "Pas encore trié";
  return decisionPastille(d, today, reasonLabel(d.reason as TriageReason));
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

type TriageDecisionContextValue = {
  decision: ProjectDecision | null;
  today: string;
  /** Entreprises gardées avec le projet (vide : pas de bouton « Garder »). */
  companyIds: string[];
  tender: boolean;
  pending: boolean;
  feedback: FeedbackState;
  keep: () => void;
  openSheet: (kind: "reason" | "snooze") => void;
  cancel: () => void;
};

const TriageDecisionContext = createContext<TriageDecisionContextValue | null>(null);

function useTriageDecision() {
  const value = useContext(TriageDecisionContext);
  if (!value) throw new Error("TriageDecisionRow et BarreDecision vont dans un TriageDecisionProvider.");
  return value;
}

/**
 * État de la décision du tri pour la fiche : l'action en cours, son retour, l'annulation en mémoire et les feuilles de motif
 * et de report. permit : report au permis délivré possible (Vaud). tender : appel d'offres (sans report).
 */
export function TriageDecisionProvider({
  projectId,
  decision,
  companyIds,
  tender,
  permit,
  inquiryEnd,
  today,
  children,
}: {
  projectId: string;
  decision: ProjectDecision | null;
  companyIds: string[];
  tender: boolean;
  permit: boolean;
  inquiryEnd: string | null;
  today: string;
  children: React.ReactNode;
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

  const value: TriageDecisionContextValue = {
    decision,
    today,
    companyIds,
    tender,
    pending,
    feedback,
    keep: () => run(() => keepProject(projectId, companyIds), remember),
    openSheet: setSheet,
    cancel,
  };

  return (
    <TriageDecisionContext.Provider value={value}>
      {/* Feuilles d'abord : la barre du pouce reste le dernier enfant de la colonne (space-y n'y pose aucune marge). */}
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
      {children}
    </TriageDecisionContext.Provider>
  );
}

/**
 * Ligne « Décision » du panneau « Pour vos entreprises » : l'état du tri, la note d'un écartement et, une fois décidé,
 * « Annuler la décision ». Les boutons d'une décision à prendre sont dans la barre du pouce (BarreDecision).
 */
export function TriageDecisionRow() {
  const { decision, today, pending, feedback, cancel } = useTriageDecision();
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 lg:px-6">
      <div className="min-w-0">
        <p className="font-medium text-fg">Décision</p>
        <p className="mt-1 text-small text-fg-2">{decisionLabel(decision, today)}</p>
        {decision?.decision === "ecarter" && decision.note && <p className="mt-0.5 line-clamp-2 text-small text-muted">« {decision.note} »</p>}
        {/* Sans décision, le retour passe dans le message de la barre du pouce, sauf le retour discret d'une annulation
            (« Décision annulée. »), que la barre n'affiche pas : il reste lu ici. */}
        {(decision || feedback?.quiet) && <Feedback feedback={feedback} />}
      </div>
      {decision && (
        <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
          <Button size="sm" icon={<Undo2 aria-hidden />} loading={pending} onClick={cancel}>
            Annuler la décision
          </Button>
        </div>
      )}
    </li>
  );
}

/**
 * Barre du pouce de la fiche, tant que le chantier n'est pas décidé : « Écarter », « Plus tard » (pas pour un appel d'offres)
 * et « Garder » (principal, absent sans entreprise à garder). Au téléphone, fixe au-dessus des onglets ; à l'ordinateur,
 * collée au bas de l'écran. Le retour d'une action et les erreurs passent dans son message.
 */
export function BarreDecision() {
  const { decision, companyIds, tender, pending, feedback, keep, openSheet } = useTriageDecision();
  if (decision) return null;
  const message = feedback && !feedback.quiet ? <BarrePouceMessage tone={feedback.error ? "erreur" : "info"}>{feedback.text}</BarrePouceMessage> : undefined;
  return (
    <BarrePouce place="page" message={message}>
      <Button className={cn(barrePouceClass("secondaire"), SANS_ICONE_ETROIT)} icon={<X aria-hidden />} disabled={pending} onClick={() => openSheet("reason")}>
        <span className="truncate">Écarter</span>
      </Button>
      {!tender && (
        <Button className={cn(barrePouceClass("secondaire"), SANS_ICONE_ETROIT)} icon={<Clock aria-hidden />} disabled={pending} onClick={() => openSheet("snooze")}>
          <span className="truncate">Plus tard</span>
        </Button>
      )}
      {companyIds.length > 0 && (
        <Button variant="primary" className={barrePouceClass("principal")} icon={<Check aria-hidden />} loading={pending} onClick={keep}>
          <span className="truncate">Garder</span>
        </Button>
      )}
    </BarrePouce>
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
  // Tant que la barre du pouce porte « Garder », le message commun n'est pas un second principal pour la même décision
  // (hors fournisseur, il reste le principal du panneau).
  const triage = useContext(TriageDecisionContext);
  const garderEnBarre = triage !== null && triage.decision === null && triage.companyIds.length > 0;
  return (
    // Bouton d'en-tête de panneau, dont le conteneur ne passe pas à la ligne : le retour se replie dans la place du panneau au
    // téléphone (la page et le panneau ôtent 2 × 41 px), 18rem au plus ailleurs.
    <div className="flex max-w-[min(18rem,calc(100vw-5.5rem))] min-w-0 flex-col items-start gap-1.5 sm:shrink-0 sm:items-end sm:text-right">
      <Button
        variant={garderEnBarre ? "secondary" : "primary"}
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
