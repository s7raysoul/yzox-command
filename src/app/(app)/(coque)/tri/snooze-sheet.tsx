"use client";

import { ChevronRight, Info } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { Field, inputClass } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { addDays } from "@/documents/status";
import { shortDate } from "@/lib/format";
import { apresFenetre, avisPlusTard, type FinFenetre } from "@/triage/liasses";
import { sheetChoiceClass } from "./reason-sheet";

export type SnoozeChoice = { until?: string; permit?: boolean };

// Même borne que snoozeProject : un report va de demain à six mois.
const MAX_SNOOZE_DAYS = 180;

/**
 * Feuille « Plus tard » : dans 3 jours, dans une semaine, à la fin de l'enquête, au permis délivré (Vaud), ou à une date
 * choisie. Ne décide rien elle-même : onChoose reçoit la date de retour.
 * inquiryEnd : fin d'enquête (proposée si elle est à venir). permit : le report au permis est possible (Vaud).
 * partage (Tri filtré, carte qui concerne aussi d'autres entreprises) : l'avis « la décision vaut pour toutes » en tête, et
 * chaque date après finFenetre le dit ; la date reste choisissable. Sans partage, la feuille de v3.4.
 */
export function SnoozeSheet({
  open,
  onClose,
  onChoose,
  today,
  inquiryEnd,
  permit,
  partage = null,
  finFenetre = null,
}: {
  open: boolean;
  onClose: () => void;
  onChoose: (choice: SnoozeChoice) => void;
  today: string;
  inquiryEnd: string | null;
  permit: boolean;
  /** Noms courts des autres entreprises concernées par la carte. */
  partage?: { autres: readonly string[] } | null;
  finFenetre?: FinFenetre | null;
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
  const avis = partage ? avisPlusTard(partage.autres) : null;
  // Sous-ligne réservée à la carte partagée du Tri filtré : la feuille de « Toutes » et de la fiche du lieu reste celle de v3.4.
  const fin = avis ? finFenetre : null;
  const tardChoisi = validDay ? apresFenetre(day, fin, today) : null;

  return (
    <Sheet open={open} onClose={close} title="Plus tard">
      <div className="min-h-0 overflow-y-auto px-5 pt-4 pb-5">
        {avis && (
          <Notice icon={<Info aria-hidden />} className="mb-3 text-fg">
            {avis}
          </Notice>
        )}
        {picking ? (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (validDay) choose({ until: day });
            }}
          >
            <Field label="Date" hint={tardChoisi ? `De demain à dans six mois. ${tardChoisi}` : "De demain à dans six mois."}>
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
              Choisir cette date
            </Button>
          </form>
        ) : (
          <ul className="space-y-2">
            {options.map((option) => {
              const tard = apresFenetre(option.day, fin, today);
              return (
                <li key={option.label}>
                  <button type="button" className={sheetChoiceClass} onClick={() => choose({ until: option.day })}>
                    {tard ? (
                      <span className="min-w-0">
                        <span className="block">{option.label}</span>
                        <span className="mt-0.5 block text-small font-normal text-muted">{tard}</span>
                      </span>
                    ) : (
                      option.label
                    )}
                    {!("hideDate" in option) && (
                      <span className="shrink-0 text-small font-normal text-muted tabular-nums">{shortDate(option.day, today)}</span>
                    )}
                  </button>
                </li>
              );
            })}
            {permit && (
              <li>
                <button type="button" className={sheetChoiceClass} onClick={() => choose({ permit: true })}>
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
              <button type="button" className={sheetChoiceClass} onClick={() => setPicking(true)}>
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
