"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/cn";
import { Sheet } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";

/**
 * Collecte en retard, au téléphone : une pastille « À vérifier » dans la ligne du titre (cible de 44 px) qui ouvre une feuille,
 * au lieu d'un avis qui prendrait le haut du premier écran. text : « Collecte en retard : dernière le 28 oct. ».
 */
export function CollecteAVerifier({ text, className }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={cn("-my-2 inline-flex h-11 shrink-0 items-center rounded-full", className)}
      >
        <Badge tone="warning">À vérifier</Badge>
        {/* Nom lu par le lecteur d'écran : la pastille seule ne dit pas ce qu'il faut vérifier. */}
        <span className="sr-only">{`\u00a0: ${text}`}</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="À vérifier">
        <div className="space-y-2 px-5 pt-3 pb-5">
          <Notice tone="warning">{text}</Notice>
          <Link href="/parametres#collecte" className="inline-flex min-h-11 items-center font-medium text-accent">
            Voir les sources
          </Link>
        </div>
      </Sheet>
    </>
  );
}
