"use client";

import { FileUp } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent } from "react";
import { cn } from "@/kit/cn";
import { garderLesPlans } from "@/quotes/plans-en-attente";

const porteDesFichiers = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");

/**
 * Autour de la carte « Le dossier officiel » : un fichier lâché à côté du cadre de dépôt n'est jamais ouvert par le navigateur
 * à la place de l'application (le curseur dit qu'on ne peut pas le lâcher là). Le cadre et le lien de dépôt, eux, l'acceptent.
 */
export function SansOuvrirLesFichiers({ children }: { children: React.ReactNode }) {
  return (
    <div
      onDragOver={(e) => {
        if (e.defaultPrevented || !porteDesFichiers(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "none";
      }}
      onDrop={(e) => {
        if (porteDesFichiers(e)) e.preventDefault();
      }}
    >
      {children}
    </div>
  );
}

/** Les gestes de lâcher communs au cadre et au lien : garder les plans pour la feuille du nouveau devis, puis l'ouvrir. */
function useLacher(href: string, projet: string, membre: string) {
  const router = useRouter();
  const [survol, setSurvol] = useState(false);
  // Les entrées et sorties comptées : passer sur le texte ou l'icône du cadre ne compte pas comme le quitter (sans cela, le
  // texte changeait à chaque élément survolé).
  const dedans = useRef(0);
  const gestes = {
    onDragEnter: (e: DragEvent) => {
      if (!porteDesFichiers(e)) return;
      dedans.current += 1;
      if (dedans.current === 1) setSurvol(true);
    },
    onDragOver: (e: DragEvent) => {
      if (!porteDesFichiers(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e: DragEvent) => {
      if (!porteDesFichiers(e)) return;
      dedans.current = Math.max(0, dedans.current - 1);
      if (dedans.current === 0) setSurvol(false);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      dedans.current = 0;
      setSurvol(false);
      const fichiers = Array.from(e.dataTransfer.files);
      if (fichiers.length === 0) return;
      garderLesPlans(projet, membre, fichiers);
      router.push(href);
    },
  };
  return { survol, gestes };
}

/**
 * Le cadre de dépôt de la page du chantier : un appui ouvre la feuille du nouveau devis, le dépôt des plans ouvert ; sur
 * ordinateur, on peut aussi y lâcher les plans, que la feuille reprend (plans-en-attente). Ses mots disent si le bouton du
 * dossier officiel mène à des plans à télécharger, ou s'il faut les avoir reçus d'ailleurs.
 */
export function DepotVersDevis({ href, projet, membre, plansEnLigne }: { href: string; projet: string; membre: string; plansEnLigne: boolean }) {
  const { survol, gestes } = useLacher(href, projet, membre);
  return (
    <Link
      href={href}
      {...gestes}
      className={cn(
        "flex min-h-16 w-full items-center gap-3 rounded-champ border-2 border-dashed px-4 py-3 text-left transition-colors",
        survol ? "border-action-texte bg-action-douce" : "border-filet-fort hover:bg-carte-2",
      )}
    >
      <FileUp aria-hidden className="size-6 shrink-0 stroke-2 text-action-texte" />
      <span className="min-w-0">
        <span className="block text-courant font-bold">
          {survol ? "Lâchez les plans ici" : plansEnLigne ? "Déposez ici les plans téléchargés" : "Vous avez reçu les plans (de la commune ou de l'architecte) ?"}
        </span>
        <span className="block text-second text-encre-2">
          {plansEnLigne ? "L'IA les lira et proposera les postes du devis." : "Déposez-les ici : l'IA les lira et proposera les postes du devis."}
        </span>
      </span>
    </Link>
  );
}

/** Le lien discret « Déposer d'autres plans… » (le chantier a déjà un devis sur plans) : il accepte aussi un lâcher. */
export function LienDepotVersDevis({ href, projet, membre }: { href: string; projet: string; membre: string }) {
  const { survol, gestes } = useLacher(href, projet, membre);
  return (
    <Link
      href={href}
      {...gestes}
      className={cn("inline-flex min-h-12 items-center gap-2 rounded-champ text-courant font-bold text-action-texte hover:underline", survol && "bg-action-douce")}
    >
      <FileUp aria-hidden className="size-5 stroke-2" />
      Déposer d&apos;autres plans pour un nouveau devis
    </Link>
  );
}
