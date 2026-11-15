import { cn } from "./cn";

// Mot à compléter dans un texte (maquette D, la lettre) : surligné en orangé tant qu'il manque, cerclé quand c'est la
// question en cours, en vert doux une fois rempli. Le nom lu dit l'état, pas seulement la couleur.

export type EtatTrou = "vide" | "courant" | "rempli";

export function MotACompleter({ etat, className, children }: { etat: EtatTrou; className?: string; children: React.ReactNode }) {
  return (
    <mark
      className={cn(
        "rounded-[6px] px-1.5 py-px [box-decoration-break:clone]",
        etat === "rempli" ? "bg-action-douce font-semibold text-action-texte" : "bg-presse-fond font-bold text-presse",
        etat === "courant" && "shadow-[0_0_0_2px_var(--presse-point)]",
        className,
      )}
    >
      <span className="sr-only">{etat === "rempli" ? "complété : " : "à compléter : "}</span>
      {children}
    </mark>
  );
}

/** Le texte d'une lettre, sur sa carte blanche (16 px, interligne aéré). */
export function TexteLettre({ destinataire, className, children }: { destinataire?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <article className={cn("rounded-carte bg-carte px-5 pt-5 pb-2 text-courant leading-[1.55] shadow-carte [&_p]:mb-3", className)}>
      {destinataire && <div className="mb-4 text-[15px] text-encre-2">{destinataire}</div>}
      {children}
    </article>
  );
}
