import Link from "next/link";
import { cn } from "./cn";

// Cartes v4 : un bloc blanc arrondi de 24 px posé sur le fond (sans ombre le soir), qui range une liste de lignes sous un titre
// et un compteur. « presse » : ce qui ne peut pas attendre (à rendre demain), sur l'orangé, sans ombre, lignes séparées d'un
// filet orangé. Une page en compte peu ; les lignes font le reste.

export type TonCarte = "normal" | "presse";

/** Titre d'une carte ou d'une section, avec son compteur à droite ; « presse » : point orangé et texte orangé. */
export function TitreSection({
  children,
  compteur,
  ton = "normal",
  niveau = 2,
  className,
}: {
  children: React.ReactNode;
  compteur?: number | string;
  ton?: TonCarte;
  niveau?: 2 | 3;
  className?: string;
}) {
  const Balise = niveau === 2 ? "h2" : "h3";
  const presse = ton === "presse";
  return (
    <Balise className={cn("flex items-baseline justify-between gap-3 px-[18px] pt-3 pb-1.5 text-titre-carte font-bold", presse && "text-presse", className)}>
      <span className="flex min-w-0 items-center gap-2">
        {presse && <span aria-hidden className="size-2.5 shrink-0 self-center rounded-full bg-presse-point" />}
        <span className="min-w-0">{children}</span>
      </span>
      {compteur !== undefined && (
        <span className={cn("shrink-0 text-[15px] font-semibold", presse ? "text-presse" : "text-encre-2")}>
          <span className="sr-only">, </span>
          {compteur}
        </span>
      )}
    </Balise>
  );
}

/**
 * Carte v4. titre et compteur : un TitreSection en tête ; sans titre, la carte reste un bloc (le rail des étapes). Les Ligne
 * posées directement dedans sont séparées d'un filet dans une carte « presse ».
 */
export function Carte({
  ton = "normal",
  titre,
  compteur,
  niveauTitre = 2,
  as: Balise = "section",
  className,
  children,
  ...props
}: {
  ton?: TonCarte;
  titre?: React.ReactNode;
  compteur?: number | string;
  niveauTitre?: 2 | 3;
  as?: "section" | "div" | "article";
  className?: string;
  children: React.ReactNode;
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  const presse = ton === "presse";
  return (
    <Balise
      data-ton={ton}
      className={cn(
        "group/carte rounded-carte py-2",
        presse ? "bg-presse-fond [&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-presse-filet" : "bg-carte shadow-carte",
        className,
      )}
      {...props}
    >
      {titre !== undefined && (
        <TitreSection ton={ton} compteur={compteur} niveau={niveauTitre}>
          {titre}
        </TitreSection>
      )}
      {children}
    </Balise>
  );
}

const PIED = "flex min-h-12 w-full items-center justify-center px-4 py-3 text-courant font-bold text-action-texte hover:underline";

/** Lien plein largeur en bas d'une carte : « Voir les 14 autres ». */
export function LienCarte({ className, ...props }: React.ComponentProps<typeof Link>) {
  return <Link className={cn(PIED, className)} {...props} />;
}

/** Même pied de carte, pour un geste sur place (déplier la liste). */
export function BoutonCarte({ className, type = "button", ...props }: React.ComponentProps<"button">) {
  return <button type={type} className={cn(PIED, className)} {...props} />;
}
