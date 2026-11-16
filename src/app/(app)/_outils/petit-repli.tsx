import { ChevronDown } from "lucide-react";
import { cn } from "@/kit/cn";

/**
 * Petit détail replié dans une carte (« Ce qui s'arrête, ce qui continue », « Serveur et port », « Comment la zone trie les
 * chantiers ») : un lien vert de 48 px de haut avec sa flèche, qui se retourne quand le détail est ouvert. Vrai <details> : il
 * s'ouvre sans script, au clavier comme au doigt. Une seule allure pour tous ces détails des outils.
 */
export function PetitRepli({ titre, className, children }: { titre: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <details className={cn("group/petit", className)}>
      <summary className="-mx-1 inline-flex min-h-12 cursor-pointer list-none items-center gap-1.5 rounded-full px-1 text-second font-bold text-action-texte hover:underline focus-visible:outline-3 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        {titre}
        <ChevronDown aria-hidden className="size-4 shrink-0 stroke-2 transition-transform group-open/petit:rotate-180 motion-reduce:transition-none" />
      </summary>
      {children}
    </details>
  );
}
