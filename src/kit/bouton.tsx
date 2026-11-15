import { LoaderCircle, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";
import { cn } from "./cn";

// Boutons v4 (maquette D) : des pilules pleines, jamais de contour. Principal en vert, secondaire sur le gris des cartes,
// discret en texte vert (« Voir les 14 autres »), encre pour le geste fort hors formulaire (« Faire le tour »).
// Deux tailles seulement, toutes deux tactiles : 52 px (défaut) et 48 px (compacte).

export type VarianteBouton = "principal" | "secondaire" | "discret" | "encre";
export type TailleBouton = "normale" | "compacte";

// Un libellé trop long pour la largeur passe à la ligne, centré, plutôt que de déborder de la pilule (320–360 px).
const BASE =
  "inline-flex min-w-0 max-w-full shrink-0 items-center justify-center gap-2 rounded-full py-2 text-center leading-tight font-bold text-balance select-none transition-[background-color,color,scale] duration-150 active:scale-[.98] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:opacity-45 aria-disabled:cursor-not-allowed aria-disabled:opacity-45 [&_svg]:shrink-0 [&_svg]:stroke-2";

const VARIANTES: Record<VarianteBouton, string> = {
  principal: "bg-action text-sur-action hover:bg-action-appui",
  secondaire: "bg-carte-2 text-encre hover:bg-filet",
  discret: "text-action-texte hover:bg-carte-2",
  encre: "bg-encre text-fond hover:opacity-90",
};

const TAILLES: Record<TailleBouton, string> = {
  normale: "min-h-13 px-[22px] text-bouton [&_svg]:size-[22px]",
  compacte: "min-h-12 px-[18px] text-courant [&_svg]:size-5",
};

/** Classes d'un bouton v4, pour un élément qui n'est ni un bouton ni un lien (étiquette d'un champ fichier). */
export function boutonClass({
  variante = "principal",
  taille = "normale",
  large = false,
  className,
}: { variante?: VarianteBouton; taille?: TailleBouton; large?: boolean; className?: string } = {}) {
  return cn(BASE, VARIANTES[variante], TAILLES[taille], large && "w-full", className);
}

type Commun = {
  variante?: VarianteBouton;
  taille?: TailleBouton;
  /** Toute la largeur (panneau, pied de page du téléphone). */
  large?: boolean;
  /** Icône posée avant le libellé. */
  icone?: LucideIcon;
};

/**
 * Bouton v4. enCours : action partie, l'icône tourne (sans animation si l'appareil la réduit) et le bouton ne répond plus ;
 * il reste focalisable (aria-disabled, pas disabled) pour que le focus clavier ne tombe pas sur la page.
 */
export function Bouton({
  variante,
  taille,
  large,
  icone: Icone,
  enCours = false,
  className,
  children,
  disabled,
  onClick,
  type = "button",
  ...props
}: Commun & ComponentProps<"button"> & { enCours?: boolean }) {
  return (
    <button
      // Le type ne change jamais : un formulaire à un seul champ sans bouton d'envoi partirait à la touche Entrée. Pendant
      // l'envoi, c'est le clic qui est bloqué, y compris celui que le navigateur simule pour la touche Entrée.
      type={type}
      disabled={disabled}
      aria-disabled={enCours || undefined}
      aria-busy={enCours || undefined}
      onClick={(event) => {
        if (enCours) event.preventDefault();
        else onClick?.(event);
      }}
      className={boutonClass({ variante, taille, large, className })}
      {...props}
    >
      {enCours ? <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" /> : Icone && <Icone aria-hidden />}
      {children}
    </button>
  );
}

/** Lien qui a l'allure d'un bouton v4. */
export function BoutonLien({ variante, taille, large, icone: Icone, className, children, ...props }: Commun & ComponentProps<typeof Link>) {
  return (
    <Link className={boutonClass({ variante, taille, large, className })} {...props}>
      {Icone && <Icone aria-hidden />}
      {children}
    </Link>
  );
}

// ——— Bouton rond à icône ———

export type VarianteRond = "flottant" | "doux" | "blanc" | "principal" | "nu";

const RONDS: Record<VarianteRond, string> = {
  // Sur le fond de page : rond blanc (le soir, gris bleuté) posé avec son ombre, comme le « + » de l'en-tête.
  flottant: "bg-rond text-encre shadow-carte hover:bg-carte-2",
  // Dans une carte : le « ✕ » d'une ligne à trier.
  doux: "bg-carte-2 text-encre hover:bg-filet",
  // Sur une tuile grise (carte-2) : le même « ✕ », en blanc pour rester visible.
  blanc: "bg-carte text-encre hover:bg-fond",
  // Le « ✓ » : l'action qui fait avancer.
  principal: "bg-action text-sur-action hover:bg-action-appui",
  nu: "text-encre-2 hover:bg-carte-2 hover:text-encre",
};

const RONDS_BASE =
  "inline-grid shrink-0 place-items-center rounded-full transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:stroke-2";

/** Classes d'un rond v4 : 48 px, ou 56 px (grand). */
export function rondClass({ variante = "flottant", grand = false, className }: { variante?: VarianteRond; grand?: boolean; className?: string } = {}) {
  return cn(RONDS_BASE, RONDS[variante], grand ? "size-14 [&_svg]:size-6" : "size-12 [&_svg]:size-[22px]", className);
}

type CommunRond = {
  icone: LucideIcon;
  /** Nom lu (le rond n'a pas de texte visible) : « Écarter Fribourg », « Nouveau devis sur plans ». */
  label: string;
  variante?: VarianteRond;
  grand?: boolean;
};

/** Bouton rond à icône (48 px). Son nom vient de label, montré aussi en info-bulle à la souris. */
export function BoutonRond({ icone: Icone, label, variante, grand, className, type = "button", ...props }: CommunRond & Omit<ComponentProps<"button">, "children">) {
  return (
    <button type={type} aria-label={label} title={label} className={rondClass({ variante, grand, className })} {...props}>
      <Icone aria-hidden />
    </button>
  );
}

/** Lien rond à icône (retour, nouveau devis). */
export function RondLien({ icone: Icone, label, variante, grand, className, ...props }: CommunRond & Omit<ComponentProps<typeof Link>, "children">) {
  return (
    <Link aria-label={label} title={label} className={rondClass({ variante, grand, className })} {...props}>
      <Icone aria-hidden />
    </Link>
  );
}
