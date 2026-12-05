"use client";

import { Bouton, type TailleBouton, type VarianteBouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import type { JobStart } from "../(coque)/jobs-actions";
import { useJob } from "../(coque)/use-job";

/**
 * Bouton v4 qui lance une tâche de fond (la collecte, la recherche des e-mails, le récapitulatif de test) et dit dessous ce
 * qu'il se passe, puis le résultat. Même tâche et même suivi que l'ancien JobButton ((coque)/job-button.tsx, laissé tel quel
 * pour les écrans qui l'emploient encore) : seule l'allure change.
 */
export function BoutonTache({
  start,
  label,
  enCoursLabel,
  aide,
  icone,
  variante = "secondaire",
  taille = "compacte",
  large = false,
  suiviBorne = false,
  className,
  lienPlafond,
}: {
  start: () => Promise<JobStart>;
  label: string;
  enCoursLabel: string;
  /** Phrase montrée pendant la tâche (« En arrière-plan : quelques minutes. »). */
  aide?: string;
  /**
   * L'icône déjà dessinée (<RefreshCw />), jamais le composant lui-même : une page serveur ne peut pas passer une fonction à ce
   * bouton, qui vit dans le navigateur.
   */
  icone?: React.ReactNode;
  variante?: VarianteBouton;
  taille?: TailleBouton;
  large?: boolean;
  /** Le suivi s'espace et s'arrête toujours (la recherche des coordonnées relancée d'une fiche) ; sinon, comme avant. */
  suiviBorne?: boolean;
  className?: string;
  /**
   * Sous un résultat qui parle du plafond : le lien « Régler le plafond » (administrateur), ou null (un membre : la phrase « Un
   * administrateur peut régler le plafond dans les Réglages. ») ; rien si le bouton ne concerne pas le plafond (non donné).
   */
  lienPlafond?: string | null;
}) {
  const { run, running, message, error } = useJob(undefined, { borne: suiviBorne });
  const note = running ? aide : (error ?? message);
  return (
    <div className={cn("flex min-w-0 flex-col items-start gap-1.5", className)}>
      <Bouton variante={variante} taille={taille} large={large} enCours={running} onClick={() => run(start)}>
        {!running && icone}
        {running ? enCoursLabel : label}
      </Bouton>
      {/* Zone d'annonce toujours présente : le lecteur d'écran lit l'avancement et le résultat. */}
      <p role={!running && error ? "alert" : "status"} className={cn("px-1 text-second", !note && "sr-only", running ? "text-encre-2" : error ? "font-semibold text-erreur" : "font-semibold text-action-texte")}>
        {note}
      </p>
      {!running && message && /plafond/i.test(message) && lienPlafond !== undefined && (
        lienPlafond ? (
          <a href={lienPlafond} className="px-1 text-second font-bold text-action-texte underline">
            Régler le plafond
          </a>
        ) : (
          <p className="px-1 text-second text-encre-2">Un administrateur peut régler le plafond dans les Réglages.</p>
        )
      )}
    </div>
  );
}
