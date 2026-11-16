"use client";

import { Search } from "lucide-react";
import { BoutonTache } from "@/app/(app)/_outils/bouton-tache";
import { startArchitectSearch } from "@/app/(app)/(coque)/jobs-actions";

/** Recherche sur le web de l'e-mail officiel de ce bureau (tâche de fond, environ 30 secondes, par l'IA). */
export function FindButton({ architectId, hasEmail }: { architectId: string; hasEmail: boolean }) {
  return (
    <BoutonTache
      start={() => startArchitectSearch(architectId)}
      label={hasEmail ? "Chercher à nouveau son e-mail" : "Chercher son e-mail"}
      enCoursLabel="Recherche sur le web…"
      aide="Environ 30 secondes."
      icone={<Search aria-hidden />}
      variante={hasEmail ? "secondaire" : "principal"}
      large
      className="sm:[&>button]:w-auto"
    />
  );
}
