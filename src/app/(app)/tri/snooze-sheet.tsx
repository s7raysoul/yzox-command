"use client";

import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, inputClass } from "@/components/ui/field";
import { addDays } from "@/documents/status";
import { shortDate } from "@/lib/format";
import { sheetOptionClass } from "./reason-sheet";

export type SnoozeChoice = { until?: string; permit?: boolean };

// Même borne que snoozeProject : un report va de demain à six mois.
const MAX_SNOOZE_DAYS = 180;

/**
 * Feuille « Revoir ce chantier quand ? » : dans 3 jours, dans une semaine, à la fin de l'enquête, au permis délivré (Vaud),
 * ou à une date choisie. Ne décide rien elle-même : onChoose reçoit le report.
 * inquiryEnd : fin d'enquête (proposée si elle est à venir). permit : le report au permis est possible (Vaud).
 */
export function SnoozeSheet({
  open,
  onClose,
  onChoose,
  today,
  inquiryEnd,
  permit,
}: {
  open: boolean;
  onClose: () => void;
  onChoose: (choice: SnoozeChoice) => void;
  today: string;
  inquiryEnd: string | null;
  permit: boolean;
}) {
  const tomorrow = addDays(today, 1);
  const last = addDays(today, MAX_SNOOZE_DAYS);
  const [picking, setPicking] = useState(false);
  const [day, setDay] = useState("");

  function close() {
    setPicking(false);
    setDay("");
    onClose();
  }

  function choose(choice: SnoozeChoice) {
    setPicking(false);
    setDay("");
    onChoose(choice);
  }

  const options = [
    { label: "Dans 3 jours", day: addDays(today, 3) },
    { label: "Dans une semaine", day: addDays(today, 7) },
    ...(inquiryEnd && inquiryEnd >= tomorrow && inquiryEnd <= last
      ? [{ label: `À la fin de l'enquête (${shortDate(inquiryEnd, today)})`, day: inquiryEnd, hideDate: true }]
      : []),
  ];
  const validDay = day >= tomorrow && day <= last;

  return (
    <Sheet open={open} onClose={close} title="Revoir ce chantier quand ?">
      <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-5">
        {picking ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (validDay) choose({ until: day });
            }}
          >
            <Field label="Date" hint="De demain à dans six mois.">
              <input
                type="date"
                name="until"
                autoFocus
                required
                min={tomorrow}
                max={last}
                value={day}
                onChange={(event) => setDay(event.target.value)}
                className={inputClass}
              />
            </Field>
            <Button type="submit" variant="primary" className="h-12 w-full" disabled={!validDay}>
              Reporter
            </Button>
          </form>
        ) : (
          <ul className="space-y-2">
            {options.map((option) => (
              <li key={option.label}>
                <button type="button" className={sheetOptionClass} onClick={() => choose({ until: option.day })}>
                  {option.label}
                  {!("hideDate" in option) && <span className="text-small font-normal text-muted tabular-nums">{shortDate(option.day, today)}</span>}
                </button>
              </li>
            ))}
            {permit && (
              <li>
                <button type="button" className={sheetOptionClass} onClick={() => choose({ permit: true })}>
                  <span className="min-w-0">
                    <span className="block">Quand le permis sera délivré</span>
                    <span className="mt-0.5 block text-small font-normal text-muted">
                      Utile pour la plâtrerie, la peinture et le carrelage, qui interviennent après le gros œuvre.
                    </span>
                  </span>
                </button>
              </li>
            )}
            <li>
              <button type="button" className={sheetOptionClass} onClick={() => setPicking(true)}>
                Choisir une date
                <ChevronRight className="size-4 text-muted" aria-hidden />
              </button>
            </li>
          </ul>
        )}
        <Button variant="ghost" className="mt-3 w-full" onClick={close}>
          Annuler
        </Button>
      </div>
    </Sheet>
  );
}
