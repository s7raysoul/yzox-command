"use client";

import { FileUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/kit/cn";
import { garderLesPlans } from "@/quotes/plans-en-attente";

/**
 * « Déposez ici les plans téléchargés » (page du chantier) : un appui ouvre la feuille du nouveau devis, le dépôt des plans
 * ouvert ; sur ordinateur, on peut aussi y lâcher les plans, qui y sont repris (plans-en-attente). Sans cela, le navigateur
 * ouvrirait le fichier lâché à la place de l'application.
 */
export function DepotVersDevis({ href, projet }: { href: string; projet: string }) {
  const router = useRouter();
  const [survol, setSurvol] = useState(false);
  return (
    <Link
      href={href}
      onDragOver={(e) => {
        e.preventDefault();
        setSurvol(true);
      }}
      onDragLeave={() => setSurvol(false)}
      onDrop={(e) => {
        e.preventDefault();
        setSurvol(false);
        garderLesPlans(projet, Array.from(e.dataTransfer.files));
        router.push(href);
      }}
      className={cn(
        "flex min-h-16 w-full items-center gap-3 rounded-champ border-2 border-dashed px-4 py-3 text-left transition-colors",
        survol ? "border-action-texte bg-action-douce" : "border-filet-fort hover:bg-carte-2",
      )}
    >
      <FileUp aria-hidden className="size-6 shrink-0 stroke-2 text-action-texte" />
      <span className="min-w-0">
        <span className="block text-courant font-bold">{survol ? "Lâchez les plans ici" : "Déposez ici les plans téléchargés"}</span>
        <span className="block text-second text-encre-2">Le devis se prépare tout seul : l&apos;IA lit les plans et propose les postes.</span>
      </span>
    </Link>
  );
}
