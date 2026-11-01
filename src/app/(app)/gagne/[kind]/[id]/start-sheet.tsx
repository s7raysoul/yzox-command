"use client";

import { CalendarCheck, CalendarClock, CalendarPlus, Mail, MessageCircleQuestion } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/dialog";
import { Field, FormMessage, checkClass, inputClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { markClientMessagesHandled, setWorksStart } from "@/today/actions";

type Choice = { date: string; label: string };

const OTHER = "autre";

// Carte radio de 48 px : le bouton natif reste dans la page (clavier, lecteurs d'écran), la carte en porte l'état.
const optionClass = cn(
  "flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-control border border-line-strong bg-surface px-4 py-2.5 text-[15px] font-medium text-fg transition-colors",
  "hover:border-faint hover:bg-surface-2",
  "peer-checked:border-accent peer-checked:bg-accent-soft",
  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent",
);

/** « Semaine prochaine (lundi 9 novembre) » : le libellé à gauche, la date à droite. */
function splitLabel(label: string) {
  const match = /^(.*?) \((.*)\)$/.exec(label);
  return match ? { main: match[1], date: match[2] } : { main: label, date: null };
}

/**
 * Feuille « Début des travaux » : trois lundis proposés ou une autre date, et la question ouverte du client réglée du même
 * geste. N'envoie rien au client : la date entre seulement dans l'agenda.
 */
function StartForm({
  kind,
  id,
  choices,
  current,
  min,
  max,
  question,
  pending,
  onSubmit,
  onCancel,
}: {
  kind: "devis" | "envoi";
  id: string;
  choices: Choice[];
  current: string | null;
  min: string;
  max: string;
  question: boolean;
  pending: boolean;
  onSubmit: (day: string, handleMessages: boolean) => Promise<string | null>;
  onCancel: () => void;
}) {
  const known = choices.some((c) => c.date === current);
  const [choice, setChoice] = useState(current ? (known ? current : OTHER) : (choices[0]?.date ?? OTHER));
  const [other, setOther] = useState(current && !known ? current : "");
  const [handled, setHandled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const name = `debut-${kind}-${id}`;

  return (
    <form
      className="min-h-0 space-y-4 overflow-y-auto px-5 pt-4 pb-5"
      onSubmit={async (event) => {
        event.preventDefault();
        const day = choice === OTHER ? other : choice;
        if (!day) return setError("Choisissez une date.");
        setError(await onSubmit(day, question && handled));
      }}
    >
      <fieldset>
        <legend className="sr-only">Date de début des travaux</legend>
        <ul className="space-y-2">
          {[...choices, { date: OTHER, label: "Autre date" }].map((c) => {
            const { main, date } = splitLabel(c.label);
            return (
              <li key={c.date}>
                <label className="relative block">
                  <input
                    type="radio"
                    name={name}
                    value={c.date}
                    checked={choice === c.date}
                    onChange={() => {
                      setChoice(c.date);
                      setError(null);
                    }}
                    className="peer sr-only"
                  />
                  <span className={optionClass}>
                    {main}
                    {date && <span className="text-right text-small font-normal text-muted tabular-nums">{date}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>
      {choice === OTHER && (
        <Field label="Date de début" hint="Du mois dernier à dans deux ans.">
          <input
            type="date"
            required
            min={min}
            max={max}
            value={other}
            onChange={(event) => {
              setOther(event.target.value);
              setError(null);
            }}
            className={inputClass}
          />
        </Field>
      )}
      {question && (
        <label className="flex min-h-10 items-center gap-3 text-fg">
          <input type="checkbox" checked={handled} onChange={(event) => setHandled(event.target.checked)} className={checkClass} />
          Sa question est réglée
        </label>
      )}
      {error && <FormMessage>{error}</FormMessage>}
      <div className="space-y-2">
        <Button type="submit" variant="primary" className="h-12 w-full" loading={pending}>
          {pending ? "Enregistrement…" : "Enregistrer la date"}
        </Button>
        <Button variant="ghost" className="w-full" onClick={onCancel} disabled={pending}>
          Annuler
        </Button>
      </div>
    </form>
  );
}

/**
 * Début des travaux sur « Chantier signé » : sans date, le bouton principal « Fixer le début des travaux » ; avec une date,
 * l'avis « Début des travaux : … » et les boutons « Prévenir le client » (mailto, rien ne part tout seul) et « Modifier la
 * date ». children : les autres boutons secondaires (appeler, itinéraire, voir le devis), toujours affichés.
 */
export function WorksStart({
  kind,
  id,
  startOn,
  startLabel,
  notifyHref,
  choices,
  min,
  max,
  question,
  children,
}: {
  kind: "devis" | "envoi";
  id: string;
  /** Date enregistrée (AAAA-MM-JJ), sinon null. */
  startOn: string | null;
  /** « lundi 1er mars 2027 ». */
  startLabel: string | null;
  /** mailto « Prévenir le client », avec la date dans le texte. */
  notifyHref: string | null;
  choices: Choice[];
  min: string;
  max: string;
  /** Une question du client est ouverte : la feuille propose de la marquer comme réglée. */
  question: boolean;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Change à chaque ouverture : la feuille repart de la date enregistrée.
  const [opening, setOpening] = useState(0);
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState<{ day: string; message: string } | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  // Le bouton qui a ouvert la feuille disparaît avec la nouvelle date : le focus va sur l'avis qui la donne.
  useEffect(() => {
    if (saved && saved.day === startOn) noticeRef.current?.focus();
  }, [saved, startOn]);

  function show() {
    setOpening((n) => n + 1);
    setOpen(true);
  }

  function save(day: string, handleMessages: boolean) {
    return new Promise<string | null>((resolve) => {
      startTransition(async () => {
        const result = await setWorksStart(kind, id, day, { handleMessages });
        // Une erreur reste affichée dans la feuille, même « Date enregistrée, mais… » : la page montre déjà la nouvelle date.
        if (!result.message) return resolve(result.error ?? "Enregistrement impossible.");
        setSaved({ day, message: result.message });
        setOpen(false);
        resolve(null);
      });
    });
  }

  return (
    <section aria-label="Début des travaux" className="space-y-3">
      {startOn && (
        <div ref={noticeRef} tabIndex={-1} className="rounded-control">
          <Notice tone="success" icon={<CalendarCheck aria-hidden />}>
            Début des travaux : {startLabel}. Il figure dans l&apos;agenda.
          </Notice>
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {startOn ? (
          <>
            {notifyHref && (
              <a href={notifyHref} className={buttonClass()}>
                <Mail aria-hidden />
                Prévenir le client
              </a>
            )}
            <Button icon={<CalendarClock aria-hidden />} onClick={show}>
              Modifier la date
            </Button>
          </>
        ) : (
          <Button variant="primary" icon={<CalendarPlus aria-hidden />} className="h-12" onClick={show}>
            Fixer le début des travaux
          </Button>
        )}
        {children}
      </div>
      <p role="status" className="sr-only">
        {saved?.message}
      </p>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        locked={pending}
        title="Début des travaux"
        description="La date entre dans l'agenda. Le client n'est pas prévenu automatiquement."
      >
        <StartForm
          key={opening}
          kind={kind}
          id={id}
          choices={choices}
          current={startOn}
          min={min}
          max={max}
          question={question}
          pending={pending}
          onSubmit={save}
          onCancel={() => setOpen(false)}
        />
      </Sheet>
    </section>
  );
}

/**
 * Question encore ouverte du client et « Marquer comme répondu » (le patron a répondu hors de l'application). Rendu à la
 * même place une fois la question réglée, pour dire « Noté. » à l'endroit où était le bouton.
 */
export function ClientQuestion({ quoteId, text }: { quoteId: string; text: string | null }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ error?: string; message?: string } | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const done = !text && Boolean(result?.message);

  useEffect(() => {
    if (done) doneRef.current?.focus();
  }, [done]);

  if (done) {
    return (
      <div ref={doneRef} tabIndex={-1} className="rounded-control">
        <FormMessage tone="success">{result!.message}</FormMessage>
      </div>
    );
  }
  if (!text) return null;
  return (
    <div className="space-y-2">
      <Notice icon={<MessageCircleQuestion aria-hidden />}>{text}</Notice>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button
          variant="ghost"
          size="sm"
          loading={pending}
          className="self-start"
          onClick={() =>
            startTransition(async () => {
              setResult(await markClientMessagesHandled(quoteId));
            })
          }
        >
          Marquer comme répondu
        </Button>
        {result?.error && <FormMessage className="min-w-0 flex-1">{result.error}</FormMessage>}
      </div>
    </div>
  );
}
