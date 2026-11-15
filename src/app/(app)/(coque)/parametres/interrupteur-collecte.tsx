"use client";

import { useId, useState, useTransition } from "react";
import { FormMessage } from "@/components/ui/field";
import { cn } from "@/kit/cn";
import { reglerCollecte } from "./collecte-actions";

/**
 * Interrupteur « Collecte automatique chaque matin ». La position change tout de suite à l'écran et revient si
 * l'enregistrement échoue. arreteeLe : « Arrêtée le 15.11.2026 par … », écrit par le serveur quand elle est arrêtée.
 * Zone tactile de 48 px de haut ; l'état est dit en mots à côté de l'interrupteur (pas seulement par sa couleur).
 */
export function InterrupteurCollecte({ active: enregistree, arreteeLe, illisible }: { active: boolean; arreteeLe: string | null; illisible: boolean }) {
  const titre = useId();
  const phrase = useId();
  const [active, setActive] = useState(enregistree);
  // La page relue après l'enregistrement (ou changée par un autre membre) donne la nouvelle position.
  const [vue, setVue] = useState(enregistree);
  if (vue !== enregistree) {
    setVue(enregistree);
    setActive(enregistree);
  }
  const [enCours, startTransition] = useTransition();
  const [retour, setRetour] = useState<{ error?: string; message?: string } | null>(null);

  function basculer() {
    if (enCours) return;
    const voulue = !active;
    setActive(voulue);
    setRetour(null);
    startTransition(async () => {
      const rendu = await reglerCollecte(voulue).catch(() => ({ error: "Le réglage n'a pas été enregistré : réessayez dans un instant." }));
      if (rendu.error) setActive(!voulue);
      setRetour(rendu);
    });
  }

  return (
    <div className="px-[18px] py-3">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h3 id={titre} className="text-courant font-bold text-encre">
            Collecte automatique chaque matin
          </h3>
          <p id={phrase} className="mt-0.5 text-second text-encre-2">
            Chaque matin, l&apos;IA cherche les nouvelles mises à l&apos;enquête et les appels d&apos;offres, puis les trie pour vos
            entreprises. Arrêtée, la recherche, le tri et la recherche des architectes s&apos;arrêtent ; les rappels de délais des
            chantiers gardés continuent, et « Lancer la collecte » reste possible.
          </p>
          {!active && (
            <p className="mt-1.5 text-second font-bold text-presse">
              {enregistree === false && arreteeLe ? arreteeLe : "Arrêtée."}
            </p>
          )}
          {illisible && (
            <p className="mt-1.5 text-second font-semibold text-presse">
              Le réglage n&apos;a pas pu être lu : dans le doute, la collecte part chaque matin.
            </p>
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={active}
          aria-labelledby={titre}
          aria-describedby={phrase}
          aria-busy={enCours || undefined}
          onClick={basculer}
          className="-my-1 -mr-2 flex min-h-12 shrink-0 flex-col items-center justify-center gap-1 rounded-tuile px-2 aria-busy:cursor-wait"
        >
          <span
            aria-hidden
            className={cn(
              "relative h-8 w-[52px] rounded-full transition-colors motion-reduce:transition-none",
              active ? "bg-action" : "bg-filet-fort",
            )}
          >
            <span
              className={cn(
                "absolute top-1 left-1 size-6 rounded-full bg-carte shadow-carte transition-transform motion-reduce:transition-none",
                active && "translate-x-5",
              )}
            />
          </span>
          <span aria-hidden className={cn("text-second font-bold", active ? "text-action-texte" : "text-encre-2")}>
            {active ? "En marche" : "Arrêtée"}
          </span>
        </button>
      </div>
      <div aria-live="polite" className="empty:hidden">
        {retour?.error && <FormMessage className="mt-3">{retour.error}</FormMessage>}
        {retour?.message && (
          <FormMessage tone="success" className="mt-3">
            {retour.message}
          </FormMessage>
        )}
      </div>
    </div>
  );
}
