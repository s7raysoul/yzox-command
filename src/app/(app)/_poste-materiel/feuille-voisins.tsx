"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import type { PosteVoisinVu } from "@/achats/aide-poste";
import { normaliser } from "@/achats/poste-sans-prix";
import { formatAmount } from "@/estimates/numbers";
import { cn } from "@/kit/cn";
import { ChampRecherche } from "@/kit/champ";
import { Panneau } from "@/kit/panneau";
import { SousTitreGroupe } from "@/kit/tuile";

// « Choisir le poste voisin » : un poste de la bibliothèque de l'entreprise, de même unité, qui sert de départ au calcul. Les
// postes proches (même ouvrage, mots proches) d'abord, puis tous les autres de même unité, filtrés par un mot. Le pris est coché.
// Aucune lecture : la liste vient de la réponse de « Proposer un prix ».

export function FeuilleVoisins({
  ouvert,
  onFermer,
  liste,
  pris,
  parUnite,
  onChoisir,
}: {
  ouvert: boolean;
  onFermer: () => void;
  liste: readonly PosteVoisinVu[];
  pris: string | null;
  /** « CHF le m² ». */
  parUnite: string;
  onChoisir: (id: string) => void;
}) {
  return (
    <Panneau ouvert={ouvert} onFermer={onFermer} titre="Choisir le poste voisin" intro="Un poste de votre bibliothèque qui ressemble à celui-ci. Son prix posé sert de départ au calcul.">
      {ouvert && <Contenu liste={liste} pris={pris} parUnite={parUnite} onChoisir={onChoisir} />}
    </Panneau>
  );
}

function Contenu({ liste, pris, parUnite, onChoisir }: { liste: readonly PosteVoisinVu[]; pris: string | null; parUnite: string; onChoisir: (id: string) => void }) {
  const [q, setQ] = useState("");
  const mots = normaliser(q).split(" ").filter(Boolean);
  const vus = mots.length ? liste.filter((p) => mots.every((m) => normaliser(p.designation).includes(m))) : liste;
  const proches = vus.filter((p) => p.proche);
  const autres = vus.filter((p) => !p.proche);
  const ligne = (p: PosteVoisinVu) => {
    const choisi = p.id === pris;
    const materiel = !p.lien
      ? "Matériel pas encore dit"
      : p.lien.etat === "a_confirmer"
        ? "Matériel à reconfirmer : le poste a changé"
        : `Matériel retenu : ${p.lien.designation ?? "un article"}`;
    return (
      <li key={p.id} className="border-t border-filet first:border-t-0">
        <button type="button" role="radio" aria-checked={choisi} onClick={() => onChoisir(p.id)} className="flex min-h-15 w-full items-start gap-3 px-4 py-3 text-left hover:bg-carte-2">
          <span aria-hidden className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", choisi ? "bg-action text-sur-action" : "shadow-[inset_0_0_0_2px_var(--filet-fort)]")}>
            {choisi && <Check className="size-4 stroke-[3]" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="line-clamp-3 text-courant leading-snug font-semibold">{p.designation}</span>
            <span className="mt-0.5 block text-second text-encre-2">{materiel}</span>
          </span>
          <span className="shrink-0 text-right text-courant font-bold tabular-nums">
            {formatAmount(p.prix)}
            <span className="mt-0.5 block text-second font-semibold text-encre-2">{parUnite}</span>
          </span>
        </button>
      </li>
    );
  };
  return (
    <div className="flex flex-col gap-3">
      {liste.length > 8 && <ChampRecherche label="Chercher dans votre bibliothèque" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Un mot de la désignation" className="shadow-[inset_0_0_0_1.5px_var(--filet-fort)]" />}
      <div role="radiogroup" aria-label="Postes voisins" className="overflow-hidden rounded-tuile bg-carte shadow-[inset_0_0_0_1.5px_var(--filet)]">
        {proches.length > 0 && (
          <>
            <SousTitreGroupe className="pt-3">Les plus proches</SousTitreGroupe>
            <ul>{proches.map(ligne)}</ul>
          </>
        )}
        {autres.length > 0 && (
          <>
            <SousTitreGroupe className="pt-3">{proches.length > 0 ? "Les autres, même unité" : "Vos postes de même unité"}</SousTitreGroupe>
            <ul>{autres.slice(0, 80).map(ligne)}</ul>
          </>
        )}
        {vus.length === 0 && <p className="px-4 py-4 text-second text-encre-2">{q.trim() ? `Rien pour « ${q.trim()} ».` : "Aucun poste de même unité dans votre bibliothèque."}</p>}
      </div>
    </div>
  );
}
