import { Check, History, X } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { BoutonRond } from "./bouton";
import { cn } from "./cn";
import { deciderPuisGarderLeFocus, LieuEtCanton } from "./ligne";
import { Pastille } from "./pastille";

// Ligne à décider v4 (appels d'offres qui ferment, chantiers à trier) : le texte garde toute la largeur de la carte, les ronds
// ✕ ✓ ne la lui volent pas.
//   1re ligne : le lieu (« Bex, VD ») à gauche, le délai en gras à droite (« Demain 12 h »), jamais coupé ;
//   2e        : ce qui se fait, sur deux lignes entières ;
//   3e        : pour quelles entreprises, à gauche, et les ronds ✕ ✓ à droite (ou l'état de la décision, et « Changer »).
// Toute la ligne s'ouvre au toucher (lien étendu sur le lieu) ; les ronds restent des boutons à part, au-dessus.

export type LigneADeciderProps = {
  lieu: string;
  /** « VD » : écrit après le lieu, en gris. */
  canton?: string | null;
  /** Le délai, à droite de la première ligne (« Demain 12 h ») ; presse : en orangé. */
  delai?: { texte: string; presse?: boolean } | null;
  /** Ce qui se fait (deux lignes au plus). */
  objet?: React.ReactNode;
  /** Une précision sur toute la largeur, sous l'objet (la raison de la note de l'entreprise choisie), déjà coupée entre deux mots. */
  precision?: React.ReactNode;
  /** Pour quelles entreprises (« Chauffage et Plâtrerie », « Menuiserie + 4 autres »). */
  entreprises?: React.ReactNode;
  href?: string;
  ecarter: { label: string; onClick: () => void };
  garder: { label: string; onClick: () => void };
  /** Décision prise : les ronds laissent la place à l'état ; la ligne reste en place. */
  decision?: "garde" | "ecarte" | "plus_tard" | null;
  /** Une écriture est en cours sur cette ligne : ni ✕ ni ✓ (aucune seconde décision ne part). */
  enCours?: boolean;
  /** À côté de l'état : un geste qui précise la décision (« Changer »). */
  apresDecision?: React.ReactNode;
  /** Erreur de cette ligne (la décision n'a pas pu s'écrire), dite sur la ligne même, sans effacer le message d'une autre. */
  erreur?: string | null;
  /** Aucun geste de tri possible (toutes les entreprises ont déjà décidé) : ce texte à la place de ✕ ✓. */
  sansGeste?: string | null;
  /** Ligne posée sur une tuile grise : le rond ✕ passe en blanc. */
  surTuile?: boolean;
  /**
   * Ordinateur large (xl) : la ligne en une rangée (le lieu et ce qui se fait, le délai, les entreprises, ✕ ✓), dans une liste
   * pleine largeur. En dessous de xl, la ligne garde sa forme habituelle.
   */
  rangee?: boolean;
  className?: string;
};

export function LigneADecider({
  lieu,
  canton,
  delai,
  objet,
  precision,
  entreprises,
  href,
  ecarter,
  garder,
  decision = null,
  enCours = false,
  apresDecision,
  erreur,
  sansGeste = null,
  surTuile = false,
  rangee = false,
  className,
}: LigneADeciderProps) {
  // En rangée (xl) : une grille de quatre colonnes ; les deux enveloppes (lieu et délai, entreprises et ronds) s'effacent
  // (display: contents) pour que leurs morceaux se rangent chacun dans sa colonne.
  const r = rangee;
  const id = useId();
  const titre = <LieuEtCanton lieu={lieu} canton={canton} />;
  return (
    <div
      data-ligne
      className={cn(
        "relative px-[18px] py-3 transition-opacity motion-reduce:transition-none",
        (decision === "ecarte" || decision === "plus_tard") && "opacity-60",
        r && "xl:grid xl:grid-cols-[minmax(0,1fr)_12rem_minmax(9rem,15rem)_auto] xl:items-center xl:gap-x-6 xl:border-t xl:border-filet xl:py-2.5",
        href && "hover:bg-carte-2/60 has-[[data-ouvre]:focus-visible]:outline-3 has-[[data-ouvre]:focus-visible]:-outline-offset-3 has-[[data-ouvre]:focus-visible]:outline-focus group-data-[ton=presse]/carte:hover:bg-presse-filet/40",
        className,
      )}
    >
      {/* Le lieu d'abord et en entier : il ne rétrécit jamais sous sa largeur ; s'il ne tient pas à côté du délai, le délai passe
          dessous, à droite (jamais un lieu réduit à rien par une date longue). */}
      <div className={cn("flex flex-wrap items-baseline justify-between gap-x-3", r && "xl:contents")}>
        {href ? (
          <Link
            href={href}
            data-ouvre
            aria-describedby={`${id}-d`}
            className={cn(
              "max-w-full shrink-0 text-courant leading-[1.3] font-semibold after:absolute after:inset-0 after:content-[''] focus-visible:outline-none",
              r && "xl:col-start-1 xl:row-start-1",
            )}
          >
            {titre}
          </Link>
        ) : (
          <span className={cn("max-w-full shrink-0 text-courant leading-[1.3] font-semibold", r && "xl:col-start-1 xl:row-start-1")}>{titre}</span>
        )}
        {delai && (
          <span
            className={cn(
              "ml-auto max-w-full shrink-0 text-right text-courant font-bold",
              delai.presse ? "text-presse" : "text-encre",
              r && "xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:ml-0 xl:text-left",
            )}
          >
            {delai.texte}
          </span>
        )}
      </div>
      <div id={`${id}-d`} className={cn(r && "xl:col-start-1 xl:row-start-2")}>
        {/* Avec une précision (la raison de la note), l'objet tient sur une ligne au téléphone : deux avis visibles à 390. */}
        {objet && <p className={cn("mt-0.5 text-second text-encre-2", precision ? "line-clamp-1 sm:line-clamp-2" : "line-clamp-2")}>{objet}</p>}
        {precision && <p className="mt-0.5 text-second text-encre">{precision}</p>}
      </div>
      {/* Une fois décidée, les entreprises gardent une largeur lisible : faute de place (colonne étroite, « Gardé » et
          « Changer »), l'état passe à la ligne au lieu d'écraser le nom en lettres empilées. */}
      <div className={cn("mt-1 flex min-h-12 items-center justify-between gap-x-3 gap-y-1", decision && "flex-wrap", r && "xl:contents")}>
        <span
          className={cn(
            "text-second font-semibold text-encre",
            decision ? "min-w-[9rem] flex-1 [overflow-wrap:break-word]" : "min-w-0 [overflow-wrap:break-word]",
            r && "xl:col-start-3 xl:row-span-2 xl:row-start-1 xl:min-w-0",
          )}
        >
          {entreprises}
        </span>
        <span className={cn("relative z-10 flex shrink-0 items-center gap-2", r && "xl:col-start-4 xl:row-span-2 xl:row-start-1 xl:justify-end")}>
          {enCours ? (
            // Pendant l'écriture : ni ✕ ni ✓, et le mot juste (le message ne vient qu'à la réponse du serveur).
            <span className="text-second font-semibold text-encre-2" aria-live="polite">
              Enregistrement…
            </span>
          ) : decision ? (
            <>
              <Pastille ton={decision === "garde" ? "action" : "neutre"} icone={decision === "garde" ? Check : decision === "plus_tard" ? History : X}>
                {decision === "garde" ? "Gardé" : decision === "plus_tard" ? "Plus tard" : "Écarté"}
              </Pastille>
              {apresDecision}
            </>
          ) : sansGeste ? (
            <span className="text-second font-semibold text-encre-2">{sansGeste}</span>
          ) : (
            <>
              <BoutonRond icone={X} label={ecarter.label} variante={surTuile ? "blanc" : "doux"} onClick={(e) => deciderPuisGarderLeFocus(e, ecarter.onClick)} className="[&_svg]:stroke-[2.6]" />
              <BoutonRond icone={Check} label={garder.label} variante="principal" onClick={(e) => deciderPuisGarderLeFocus(e, garder.onClick)} className="[&_svg]:stroke-[2.6]" />
            </>
          )}
        </span>
      </div>
      {erreur && (
        // Pas d'annonce ici : le message de retour (zone polie) dit déjà l'erreur, une seule fois.
        <p className={cn("relative z-10 mt-1 text-second font-semibold text-erreur", r && "xl:col-span-4")}>
          {erreur}
        </p>
      )}
    </div>
  );
}
