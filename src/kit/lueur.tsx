import { cn } from "./cn";

// Lueur verte en haut de page (maquette D : l'écran Aujourd'hui, en clair et en sombre). Décor seulement : un écran la pose en
// tête de son contenu quand il en veut une. Elle se place derrière l'en-tête et les pastilles (la colonne de la coque est
// « isolate »), défile avec la page et ne capte aucun appui.
export function Lueur({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-0 top-0 -z-10 h-[460px] bg-[radial-gradient(120%_70%_at_30%_0%,var(--lueur),var(--lueur-0)_75%)] lg:h-[620px] lg:bg-[radial-gradient(70%_60%_at_20%_0%,var(--lueur),var(--lueur-0)_80%)]",
        className,
      )}
    />
  );
}
