"use client";

import { Sparkles } from "lucide-react";
import { Bouton } from "@/kit/bouton";
import { cn } from "@/kit/cn";
import { Option } from "@/kit/panneau";
import type { Disponibilite } from "./consigne-ecran";

// Les entrées de « Modifier avec l'IA » (carte Postes, menu « ⋯ », panneau d'un poste, sous « Ajouter un poste ») : la même pilule
// partout, grisée avec sa raison dessous pendant une lecture des plans, absente pour un devis signé ou perdu.

export function BoutonIA({ dispo, children, onClick, taille, className }: { dispo: Disponibilite; children?: React.ReactNode; onClick: () => void; taille?: "compacte"; className?: string }) {
  if (dispo.sorte === "absente") return null;
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <Bouton variante="secondaire" taille={taille} icone={Sparkles} large disabled={dispo.sorte === "grisee"} onClick={onClick}>
        {children}
      </Bouton>
      {dispo.sorte === "grisee" && <p className="mx-2 text-second text-encre-2">{dispo.raison}</p>}
    </div>
  );
}

/** La première ligne du menu « ⋯ ». */
export function OptionIA({ dispo, onClick }: { dispo: Disponibilite; onClick: () => void }) {
  if (dispo.sorte === "absente") return null;
  return (
    <Option
      icone={Sparkles}
      titre="Modifier avec l'IA"
      detail={dispo.sorte === "grisee" ? dispo.raison : "Dites ce qu'il faut changer : l'IA propose, vous vérifiez"}
      disabled={dispo.sorte === "grisee"}
      onClick={onClick}
    />
  );
}
