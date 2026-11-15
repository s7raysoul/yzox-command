import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { cn } from "./cn";
import { LieuEtCanton } from "./ligne";

// Ligne d'un chantier suivi (lot 3 : listes Gardé, Contacté, Devis, Signé et les autres listes) : la sœur de LigneADecider, sans
// les ronds ✕ ✓. Le texte garde toute la largeur ; rien de ce qui sert à décider n'est coupé.
//   1re ligne : le lieu (« Bex, VD ») à gauche, le délai ou le montant en gras à droite, jamais coupé ;
//   2e        : ce qui se fait, sur deux lignes au plus ;
//   3e        : l'état, en couleur (« Lettre prête à relire », « Il manque à qui écrire », « Relance à faire ») ;
//   4e        : pour quelles entreprises.
// Toute la ligne s'ouvre au toucher (lien étendu sur le lieu) ; une action à part (« Remettre à trier ») se pose dessous,
// au-dessus du lien.

export type TonEtat = "pret" | "presse" | "bloque" | "neutre";

const TONS: Record<TonEtat, string> = {
  pret: "text-action-texte",
  presse: "text-presse",
  bloque: "text-presse",
  neutre: "text-encre-2",
};

const POINTS: Record<TonEtat, string> = {
  pret: "bg-action",
  presse: "bg-presse-point",
  bloque: "bg-presse-point",
  neutre: "bg-encre-3",
};

export type LigneSuiviProps = {
  lieu: string;
  canton?: string | null;
  /** À droite de la première ligne : un délai (« Ven. 12 h ») ou un montant (« CHF 136.80 »). */
  droite?: { texte: string; presse?: boolean } | null;
  objet?: React.ReactNode;
  /** L'objet en entier, sans le couper à deux lignes (un devis : son numéro, puis son client, chacun sur sa ligne). */
  objetEntier?: boolean;
  /** La prochaine échéance, sous le lieu (« Questions d'ici mar. 17 nov. ») : elle dit pourquoi la ligne est à cette place. */
  echeance?: { texte: string; presse?: boolean } | null;
  etat?: { texte: string; ton: TonEtat } | null;
  entreprises?: React.ReactNode;
  href?: string | null;
  /** Geste à part, sous la ligne (bouton de 48 px au moins), posé au-dessus du lien étendu. */
  action?: React.ReactNode;
  /** Erreur de ce geste, dite sur la ligne même. */
  erreur?: string | null;
  /** Ligne posée sur une tuile grise (colonnes de l'ordinateur). */
  surTuile?: boolean;
  className?: string;
};

export function LigneSuivi({ lieu, canton, droite, objet, objetEntier = false, echeance, etat, entreprises, href, action, erreur, surTuile = false, className }: LigneSuiviProps) {
  const id = useId();
  const titre = <LieuEtCanton lieu={lieu} canton={canton} />;
  return (
    <div
      data-ligne
      className={cn(
        "relative py-3",
        // Sur une tuile, 10 px de côté : un nom de lieu comme « Cormondrèche, » tient entier dans une colonne de 150 px.
        surTuile ? "rounded-tuile bg-carte-2 px-2.5" : "px-[18px]",
        href &&
          (surTuile
            ? "hover:brightness-[.98] has-[[data-ouvre]:focus-visible]:outline-3 has-[[data-ouvre]:focus-visible]:outline-focus"
            : "hover:bg-carte-2/60 has-[[data-ouvre]:focus-visible]:outline-3 has-[[data-ouvre]:focus-visible]:-outline-offset-3 has-[[data-ouvre]:focus-visible]:outline-focus"),
        className,
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        {href ? (
          <Link
            href={href}
            data-ouvre
            aria-describedby={`${id}-d`}
            className={cn(
              "max-w-full min-w-0 leading-[1.3] font-semibold after:absolute after:inset-0 after:content-[''] focus-visible:outline-none",
              surTuile ? "text-[15px] font-bold after:rounded-tuile" : "text-courant",
            )}
          >
            {titre}
          </Link>
        ) : (
          <span className={cn("min-w-0 leading-[1.3] font-semibold", surTuile ? "text-[15px] font-bold" : "text-courant")}>{titre}</span>
        )}
        {droite && !surTuile ? (
          <span className={cn("ml-auto max-w-full shrink-0 text-right font-bold", surTuile ? "text-[15px]" : "text-courant", droite.presse ? "text-presse" : "text-encre")}>
            {droite.texte}
          </span>
        ) : (
          href && !surTuile && <ChevronRight aria-hidden className="size-5 shrink-0 self-center stroke-2 text-encre-2" />
        )}
      </div>
      <div id={`${id}-d`}>
        {/* Sur une tuile étroite (colonne de l'ordinateur), le délai ou le montant passe sous le lieu : le lieu garde la largeur. */}
        {droite && surTuile && <p className={cn("text-second font-bold", droite.presse ? "text-presse" : "text-encre")}>{droite.texte}</p>}
        {echeance && <p className={cn("text-second font-bold", echeance.presse ? "text-presse" : "text-encre")}>{echeance.texte}</p>}
        {objet && <p className={cn("mt-0.5 text-second text-encre-2", !objetEntier && "line-clamp-2")}>{objet}</p>}
        {etat && (
          <p className={cn("mt-1 flex items-start gap-2 text-second font-bold", TONS[etat.ton])}>
            <span aria-hidden className={cn("mt-[7px] size-2 shrink-0 rounded-full", POINTS[etat.ton])} />
            <span className="min-w-0">{etat.texte}</span>
          </p>
        )}
        {entreprises && <p className="mt-0.5 text-second font-semibold text-encre [overflow-wrap:anywhere]">{entreprises}</p>}
      </div>
      {action && <div className="relative z-10 mt-1.5 flex flex-wrap gap-2">{action}</div>}
      {erreur && (
        // Pas d'annonce ici : le message de retour (zone polie) dit déjà l'erreur, une seule fois.
        <p className="relative z-10 mt-1 text-second font-semibold text-erreur">
          {erreur}
        </p>
      )}
    </div>
  );
}
