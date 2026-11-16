"use client";

import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { Bouton } from "@/kit/bouton";
import { Champ, ZoneTexte } from "@/kit/champ";
import { cn } from "@/kit/cn";
import type { SorteDeClient } from "@/quotes/carnet";

// La fiche d'un client à taper (nouveau, ou modifier) : nom, sorte, e-mail, téléphone, adresse, notes. Les contrôles sont ceux
// du serveur (lireClientSaisi) ; l'écran dit seulement ce qu'il refuse, à côté.

export const SORTES: Record<SorteDeClient, string> = {
  particulier: "Particulier",
  regie: "Régie",
  architecte: "Architecte",
  entreprise: "Entreprise",
  autre: "Autre",
};

export type Saisie = { name: string; kind: string; email: string; phone: string; address: string; notes: string };

export function FormulaireClient({
  initial,
  erreur,
  enCours,
  libelle,
  onEnregistrer,
}: {
  initial: Partial<Saisie>;
  erreur: string | null;
  enCours: boolean;
  libelle: string;
  onEnregistrer: (s: Saisie) => void;
}) {
  const [s, setS] = useState<Saisie>({ name: "", kind: "", email: "", phone: "", address: "", notes: "", ...initial });
  const champ = (cle: keyof Saisie) => ({ value: s[cle], onChange: (e: { target: { value: string } }) => setS((x) => ({ ...x, [cle]: e.target.value })) });
  return (
    <div className="flex flex-col gap-3.5">
      <Champ label="Nom" {...champ("name")} maxLength={200} placeholder="Nom, régie, bureau…" data-autofocus />
      <fieldset>
        <legend className="mx-1 mb-1.5 text-second font-semibold text-encre-2">C&apos;est (facultatif)</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(SORTES) as SorteDeClient[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={s.kind === k}
              onClick={() => setS((x) => ({ ...x, kind: x.kind === k ? "" : k }))}
              className={cn("min-h-12 rounded-full px-4 text-courant font-semibold", s.kind === k ? "bg-encre text-fond" : "shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte-2")}
            >
              {SORTES[k]}
            </button>
          ))}
        </div>
      </fieldset>
      <Champ label="E-mail (facultatif)" type="email" inputMode="email" {...champ("email")} maxLength={320} />
      <Champ label="Téléphone (facultatif)" type="tel" inputMode="tel" {...champ("phone")} maxLength={40} />
      <ZoneTexte label="Adresse (facultatif)" {...champ("address")} maxLength={500} placeholder={"Rue et numéro\nNPA et localité"} className="[&_textarea]:min-h-24" />
      <ZoneTexte label="Notes pour l'équipe (facultatif)" {...champ("notes")} maxLength={2000} className="[&_textarea]:min-h-20" />
      {erreur && (
        <p role="alert" className="flex items-start gap-1.5 text-second font-semibold text-erreur">
          <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
          {erreur}
        </p>
      )}
      <Bouton large enCours={enCours} disabled={!s.name.trim()} onClick={() => onEnregistrer(s)}>
        {libelle}
      </Bouton>
    </div>
  );
}
