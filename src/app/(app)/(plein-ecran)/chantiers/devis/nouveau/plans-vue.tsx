"use client";

import { FileText, FileUp, Map as MapIcon, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { DictationButton } from "@/components/ui/dictation-button";
import { ZoneTexte } from "@/kit/champ";
import { cn } from "@/kit/cn";
import type { DevisDuDepot } from "@/quotes/depot-plans";
import { PLANS_ACCEPTES } from "./plans";

// « Partir des plans » dans la feuille du nouveau devis (lot 5) : choisir les plans (ou les glisser), dire les travaux à
// chiffrer (dictée possible), et, depuis un chantier, joindre le plan publié ou les plans gardés de son dossier. Vue
// contrôlée : la feuille garde l'état, dépose les plans et lance la lecture d'un seul geste.

export type PlanDuDossier = { id: string; nom: string; octets: number; coche: boolean };

const taille = (o: number) => (o < 1024 * 1024 ? `${Math.max(1, Math.round(o / 1024))} ko` : `${(o / 1024 / 1024).toFixed(1)} Mo`);

export function DepotDesPlans({
  fichiers,
  onAjouter,
  onRetirer,
  description,
  onDescription,
  publie,
  onPublie,
  dossier,
  onDossier,
  refus,
  refusTravaux,
  desactive,
}: {
  fichiers: File[];
  onAjouter: (liste: File[]) => void;
  onRetirer: (rang: number) => void;
  description: string;
  onDescription: (texte: string) => void;
  /** Le plan publié du SITN : null s'il n'y en a pas pour ce chantier ; sinon coché ou non. */
  publie: boolean | null;
  onPublie: (oui: boolean) => void;
  dossier: PlanDuDossier[];
  onDossier: (id: string, oui: boolean) => void;
  /** Un refus sur les plans (format, poids, nombre, aucun plan) : dit sous la liste des plans, là où l'on regarde. */
  refus: string | null;
  /** Un refus sur les travaux à chiffrer : dit sous leur champ. */
  refusTravaux?: string | null;
  /** Pendant le dépôt et la création : plus rien ne change. */
  desactive: boolean;
}) {
  const champ = useRef<HTMLInputElement>(null);
  const [survol, setSurvol] = useState(false);
  const dejaDesPlans = fichiers.length > 0 || publie === true || dossier.some((p) => p.coche);
  return (
    <div id="depot-des-plans" className="flex scroll-mt-4 flex-col gap-3.5 rounded-tuile bg-carte-2/60 px-3.5 py-3.5">
      <p className="mx-1 -mb-2 text-second font-semibold text-encre-2">Les plans</p>
      {publie !== null && (
        <label className="flex min-h-12 items-start gap-3 px-1 text-courant">
          <input type="checkbox" checked={publie} disabled={desactive} onChange={(e) => onPublie(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-(--action)" />
          <span>
            <span className="flex items-center gap-1.5 font-semibold">
              <MapIcon aria-hidden className="size-4 stroke-2" />
              Joindre le plan publié du chantier
            </span>
            <span className="block text-second text-encre-2">Celui de l&apos;avis officiel : rien à déposer pour lui.</span>
          </span>
        </label>
      )}

      {dossier.length > 0 && (
        <fieldset>
          <legend className="mx-1 mb-1 text-second font-semibold text-encre-2">Plans gardés du dossier du chantier</legend>
          {dossier.map((p) => (
            <label key={p.id} className="flex min-h-11 items-center gap-3 px-1 text-courant">
              <input type="checkbox" checked={p.coche} disabled={desactive} onChange={(e) => onDossier(p.id, e.target.checked)} className="size-6 shrink-0 accent-(--action)" />
              <span className="min-w-0 flex-1 truncate">{p.nom}</span>
              <span className="shrink-0 text-second text-encre-2">{taille(p.octets)}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div>
        <input
          ref={champ}
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          disabled={desactive}
          onChange={(e) => {
            onAjouter(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        {/* Toucher ouvre le choix des fichiers ; sur ordinateur, on peut aussi y glisser les plans. */}
        <button
          type="button"
          disabled={desactive}
          onClick={() => champ.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setSurvol(true);
          }}
          onDragLeave={() => setSurvol(false)}
          onDrop={(e) => {
            e.preventDefault();
            setSurvol(false);
            if (!desactive) onAjouter(Array.from(e.dataTransfer.files));
          }}
          className={cn(
            "flex min-h-16 w-full items-center gap-3 rounded-champ border-2 border-dashed px-4 py-3 text-left transition-colors disabled:opacity-60",
            survol ? "border-action-texte bg-action-douce" : "border-filet-fort hover:bg-carte",
          )}
        >
          <FileUp aria-hidden className="size-6 shrink-0 stroke-2 text-action-texte" />
          <span className="min-w-0">
            {/* Sur ordinateur, on dit qu'on peut glisser ; pendant le survol, on dit quoi faire (vu au navigateur : le survol
                ne changeait qu'un filet). */}
            <span className="block text-courant font-bold">
              {survol ? (
                "Lâchez les plans ici"
              ) : (
                <>
                  {dejaDesPlans ? "Ajouter d'autres plans" : "Choisir les plans"}
                  <span className="font-normal text-encre-2 max-lg:hidden"> ou les glisser ici</span>
                </>
              )}
            </span>
            <span className="block text-second text-encre-2">{PLANS_ACCEPTES}</span>
          </span>
        </button>
        {fichiers.length > 0 && (
          <ul className="mt-2 flex flex-col">
            {fichiers.map((f, i) => (
              <li key={`${f.name}-${f.size}-${f.lastModified}`} className="flex min-h-11 items-center gap-2 text-courant">
                <FileText aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="shrink-0 text-second text-encre-2">{taille(f.size)}</span>
                <button
                  type="button"
                  disabled={desactive}
                  aria-label={`Retirer ${f.name}`}
                  onClick={() => onRetirer(i)}
                  className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-carte disabled:opacity-50"
                >
                  <X aria-hidden className="size-5 stroke-2" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {refus && (
          <p id="refus-plans" role="alert" className="mx-1 mt-2 scroll-mb-28 text-second font-semibold text-erreur">
            {refus}
          </p>
        )}
      </div>

      <div>
        <ZoneTexte
          label="Les travaux à chiffrer"
          value={description}
          maxLength={10_000}
          disabled={desactive}
          onChange={(e) => onDescription(e.target.value)}
          placeholder="Par exemple : carrelage des salles d'eau et de la cuisine, plinthes comprises."
          aide="L'IA ne chiffre que ce qui est décrit ici."
          erreur={refusTravaux}
        />
        <DictationButton
          className="mt-2"
          aide="Parlez, le texte s'écrit."
          classeBouton="h-11"
          disabled={desactive}
          onText={(texte) => onDescription(`${description.trim()} ${texte}`.trim())}
        />
      </div>

    </div>
  );
}

/**
 * La mise en garde d'une entreprise sans prix (la même pour « Partir des plans » et « Joindre des plans ») : la lecture des plans
 * a besoin de sa bibliothèque ; le lien mène à ses prix.
 */
export function SansPrix({ id, entreprises, className }: { id?: string; entreprises: { id: string; court: string }[]; className?: string }) {
  if (entreprises.length === 0) return null;
  return (
    <p id={id} className={cn("mx-1 text-second text-encre-2", className)}>
      Pas encore de prix pour{" "}
      {entreprises.map((e, i) => (
        <span key={e.id}>
          <a href={`/entreprises/${e.id}/prix`} className="font-bold text-action-texte underline">
            {e.court}
          </a>
          {i < entreprises.length - 1 ? ", " : ""}
        </span>
      ))}{" "}
      : la lecture des plans a besoin de sa bibliothèque.
    </p>
  );
}

/**
 * L'étape du dépôt (« Envoi du plan 2 sur 3… ») dite aux lecteurs d'écran : le bouton change de mots, mais un bouton désactivé
 * ne s'annonce pas. La zone est toujours là (vide au repos) pour que chaque nouvelle étape soit lue.
 */
export function AnnonceDuDepot({ etape }: { etape: string | null }) {
  return (
    <p role="status" aria-live="polite" className="sr-only">
      {etape ?? ""}
    </p>
  );
}

/**
 * L'état d'un devis né d'un dépôt. `preparation` : les plans se préparent encore (aucune lecture lancée), ou leur préparation a
 * échoué. Sans cette information (undefined), « lecture des plans en cours » vaut pour les deux, comme dans les listes.
 */
export function etatDuDevisNe(d: { status: string; preparation?: boolean }): string | null {
  if (d.status === "processing") return d.preparation === undefined ? "lecture des plans en cours" : d.preparation ? "les plans se préparent" : "l'IA lit les plans";
  if (d.status === "error") return d.preparation ? "la préparation des plans a échoué" : "la lecture a échoué";
  if (d.status === "done") return "prêt";
  return null;
}

/** Les devis nés d'un dépôt de plans (lireLeDevisDuDossier) : chacun s'ouvre d'un appui, avec son entreprise et son état. */
export function DevisDuDepotListe({ devis }: { devis: (DevisDuDepot & { preparation?: boolean })[] }) {
  if (devis.length === 0) return null;
  return (
    // Le numéro en lien, l'entreprise et l'état dessous (vu au navigateur : sur une ligne, l'état se coupait en colonne à part).
    <ul className="flex flex-col gap-1">
      {devis.map((d) => (
        <li key={d.id}>
          <Link href={d.lien} className="-mx-2 flex min-h-11 flex-col justify-center rounded-champ px-2 py-1 hover:bg-carte">
            <span className="text-courant font-bold text-action-texte underline">Devis n° {d.number}</span>
            {(d.entreprise || etatDuDevisNe(d)) && (
              <span className="text-second text-encre-2">{[d.entreprise, etatDuDevisNe(d)].filter(Boolean).join(" · ")}</span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
