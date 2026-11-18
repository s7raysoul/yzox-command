import { Check, ChevronRight, History, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Fragment, useId } from "react";
import { BoutonRond } from "./bouton";
import { cn } from "./cn";
import { Pastille } from "./pastille";

// Ligne de liste v4 (maquette D) : pastille ronde à gauche, titre, ligne grise, chiffre ou état à droite ; en option les
// actions rondes ✕ et ✓ (trier sur place). Toute la ligne s'ouvre au toucher quand elle a un href ou un onClick ; les actions
// rondes restent des boutons à part, posés au-dessus (jamais un bouton dans un bouton).

export type TonPastilleRonde = "neutre" | "presse" | "document";

const PASTILLES: Record<TonPastilleRonde, string> = {
  neutre: "bg-carte-2 text-encre",
  // Dans une carte « presse » : pastille orangée pleine (ce qui presse se voit d'abord).
  presse: "bg-presse-point text-sur-presse-point",
  document: "bg-action-douce text-action-texte",
};

/** Pastille ronde de 44 px : une icône (22 px) ou deux lettres (« NE »). */
export function PastilleRonde({ ton = "neutre", className, children }: { ton?: TonPastilleRonde; className?: string; children: React.ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn("grid size-11 shrink-0 place-items-center rounded-full text-[15px] font-bold [&_svg]:size-[22px] [&_svg]:stroke-2", PASTILLES[ton], className)}
    >
      {children}
    </span>
  );
}

type Actions = {
  /** « Écarter Fribourg » : nom lu du rond ✕. */
  ecarter: { label: string; onClick: () => void };
  /** « Garder Fribourg » : nom lu du rond ✓. */
  garder: { label: string; onClick: () => void };
};

/**
 * Après ✕ ou ✓ au clavier, le rond touché disparaît : le focus va sur « Annuler » du message de retour (qui attend tant qu'il a
 * le focus), sinon sur la ligne suivante, sinon sur la précédente. Au doigt ou à la souris, rien ne bouge (le message part seul),
 * sauf si le message cache la ligne touchée elle-même (bas de l'écran) : elle seule remonte juste au-dessus (kit/message.tsx).
 */
export function deciderPuisGarderLeFocus(event: React.MouseEvent<HTMLButtonElement>, action: () => void) {
  const clavier = event.currentTarget.matches(":focus-visible") || event.detail === 0;
  const ligne = event.currentTarget.closest("[data-ligne]");
  action();
  if (!clavier || !ligne) return;
  setTimeout(() => {
    const annuler = document.querySelector<HTMLElement>('[role="status"] button');
    if (annuler) return annuler.focus();
    const voisine = (el: Element | null | undefined) => el?.closest("[data-ligne]") ?? null;
    let suivante = ligne.nextElementSibling;
    while (suivante && !suivante.matches("[data-ligne]")) suivante = suivante.nextElementSibling;
    const cible = (voisine(suivante) ?? voisine(ligne.previousElementSibling))?.querySelector<HTMLElement>("[data-ouvre], button");
    cible?.focus();
  }, 50);
}

/**
 * Le lieu d'une ligne et son canton (« Corcelles - Cormondrèche, NE »). Un nom de lieu ne se coupe jamais en son milieu
 * (« Payer-ne ») : chaque mot passe à la ligne entier, et un mot plus large que la colonne se tronque avec « … » (son nom
 * entier reste lu et dans l'infobulle) ; un nom composé peut passer à la ligne à ses traits d'union. La virgule reste collée au
 * dernier mot ; faute de place, le canton passe dessous.
 */
export function LieuEtCanton({ lieu, canton }: { lieu: string; canton?: string | null }) {
  const mots = lieu.split(/\s+/).filter(Boolean);
  return (
    <span title={canton ? `${lieu}, ${canton}` : lieu}>
      {mots.map((mot, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          {/* Un nom composé (« Chavannes-près-Renens ») peut passer à la ligne à ses propres traits d'union, jamais au milieu d'une
              syllabe ; un mot simple trop large se tronque avec « … ». */}
          <span className={cn("inline-block max-w-full align-top", mot.includes("-") ? "[overflow-wrap:normal]" : "truncate")}>
            {mot}
            {i === mots.length - 1 && canton && <span className="font-normal text-encre-2">,</span>}
          </span>
        </Fragment>
      ))}
      {/* Le canton, après la virgule collée au nom : faute de place, il passe dessous (« Carouge, » puis « GE »), jamais coupé. */}
      {canton && (
        <>
          {" "}
          <span className="inline-block font-normal whitespace-nowrap text-encre-2">{canton}</span>
        </>
      )}
    </span>
  );
}

export type LigneProps = {
  pastille?: React.ReactNode;
  tonPastille?: TonPastilleRonde;
  titre: React.ReactNode;
  /** Ligne grise sous le titre. */
  sousTitre?: React.ReactNode;
  /** Ligne grise sur deux lignes au plus, au lieu d'une (lignes à trier). */
  sousTitreLong?: boolean;
  /** Ligne grise entière, jamais coupée (ce qui se construit, quand il faut le lire pour décider). */
  sousTitreEntier?: boolean;
  /** Troisième ligne en gras (« Chauffage et Charpente ») : elle passe à la ligne, jamais coupée par des points de suspension. */
  detail?: React.ReactNode;
  /** Chiffre ou heure à droite, en gras. */
  chiffre?: React.ReactNode;
  /** Petite ligne sous le chiffre (« demain »). */
  sousChiffre?: React.ReactNode;
  /** Pastille d'état à droite, à la place du chiffre. */
  etat?: React.ReactNode;
  /** Flèche à droite : la ligne mène à une autre page. */
  fleche?: boolean;
  href?: string;
  onClick?: () => void;
  /** Bouton d'envoi d'un formulaire (« Se déconnecter ») : toute la ligne envoie le formulaire qui l'entoure. */
  envoi?: boolean;
  actions?: Actions;
  /** Un seul rond à droite, au-dessus du lien étendu (« Ne pas l'envoyer » sur la ligne d'un devis). */
  actionRonde?: { icone: LucideIcon; label: string; onClick: () => void };
  /**
   * Décision prise par les ronds ✕ ✓ : la ligne reste en place (rien ne glisse sous le doigt), les ronds laissent la place à
   * « Gardé » ou « Écarté », et un second appui ne décide rien. Le parent retire la ligne quand le message « Annuler » est parti
   * (option onFin de useMessage). « plus_tard » : reporté, comme écarté (pâli) mais avec son propre mot.
   */
  decision?: "garde" | "ecarte" | "plus_tard" | null;
  /**
   * Sous l'état de la décision, à la même place : un geste qui la précise (« Changer » les entreprises d'un chantier gardé).
   * Un bouton de 48 px au moins, posé au-dessus du lien étendu.
   */
  apresDecision?: React.ReactNode;
  /** Titre sur deux lignes au plus au lieu d'une (par défaut quand la ligne a des ronds ✕ ✓ : on décide en lisant le nom). */
  titreSurDeuxLignes?: boolean;
  /** Titre entier, jamais coupé (une chose à faire qui se lit d'un bout à l'autre : « …gagné, perdu, ou le laisser ? »). */
  titreEntier?: boolean;
  /** Ligne posée sur une tuile grise : le rond ✕ passe en blanc pour rester visible. */
  surTuile?: boolean;
  className?: string;
};

export function Ligne({
  pastille,
  tonPastille,
  titre,
  sousTitre,
  sousTitreLong = false,
  sousTitreEntier = false,
  detail,
  chiffre,
  sousChiffre,
  etat,
  fleche = false,
  href,
  onClick,
  envoi = false,
  actions,
  actionRonde,
  decision = null,
  apresDecision,
  titreSurDeuxLignes,
  titreEntier = false,
  surTuile = false,
  className,
}: LigneProps) {
  const id = useId();
  const ouvrable = Boolean(href || onClick || envoi);
  const deuxLignes = titreSurDeuxLignes ?? Boolean(actions);
  // Le lien ou le bouton ne porte que le titre (son nom lu) ; le reste de la ligne le décrit. after: l'étend à toute la ligne.
  const etendu = "text-left after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:outline-none";
  const titreClass = cn("text-courant leading-[1.3] font-semibold", titreEntier ? "block [overflow-wrap:anywhere]" : deuxLignes ? "line-clamp-2 [overflow-wrap:anywhere]" : "block truncate");
  const decrit = sousTitre || detail ? `${id}-d` : undefined;

  return (
    <div
      data-ligne
      className={cn(
        "relative flex min-h-[68px] w-full items-center gap-3.5 px-[18px] py-2.5 transition-opacity motion-reduce:transition-none",
        (decision === "ecarte" || decision === "plus_tard") && "opacity-60",
        (sousTitreLong || sousTitreEntier) && "items-start",
        // Sous 360 px, les ronds ✕ ✓ passent sous le texte : la colonne de texte garde toute la largeur.
        actions && "max-[359px]:flex-wrap",
        ouvrable && "hover:bg-carte-2/60 has-[[data-ouvre]:focus-visible]:outline-3 has-[[data-ouvre]:focus-visible]:-outline-offset-3 has-[[data-ouvre]:focus-visible]:outline-focus group-data-[ton=presse]/carte:hover:bg-presse-filet/40",
        className,
      )}
    >
      {pastille && (
        <PastilleRonde ton={tonPastille ?? "neutre"} className={cn((sousTitreLong || sousTitreEntier) && "mt-0.5", "group-data-[ton=presse]/carte:bg-presse-point group-data-[ton=presse]/carte:text-sur-presse-point")}>
          {pastille}
        </PastilleRonde>
      )}
      <div className="min-w-0 flex-1">
        {href ? (
          <Link href={href} data-ouvre aria-describedby={decrit} className={cn(titreClass, etendu)}>
            {titre}
          </Link>
        ) : onClick || envoi ? (
          <button type={envoi ? "submit" : "button"} data-ouvre aria-describedby={decrit} onClick={onClick} className={cn(titreClass, "w-full", etendu)}>
            {titre}
          </button>
        ) : (
          <span className={titreClass}>{titre}</span>
        )}
        <span id={decrit} className="block">
          {sousTitre && (
            <span className={cn("mt-0.5 text-second text-encre-2", sousTitreEntier ? "block [overflow-wrap:anywhere]" : sousTitreLong ? "line-clamp-2" : "block truncate")}>
              {sousTitre}
            </span>
          )}
          {detail && <span className="mt-0.5 block text-second font-semibold text-encre [overflow-wrap:anywhere]">{detail}</span>}
        </span>
      </div>
      {(chiffre !== undefined || sousChiffre) && (
        <span className="shrink-0 text-right text-courant font-bold group-data-[ton=presse]/carte:text-[17px] group-data-[ton=presse]/carte:text-presse">
          {chiffre}
          {sousChiffre && <span className="mt-0.5 block text-second font-semibold text-encre-2 group-data-[ton=presse]/carte:text-presse">{sousChiffre}</span>}
        </span>
      )}
      {etat && <span className="shrink-0">{etat}</span>}
      {fleche && <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />}
      {actionRonde && !actions && (
        <span className="relative z-10 flex shrink-0 self-center">
          <BoutonRond icone={actionRonde.icone} label={actionRonde.label} variante="doux" onClick={actionRonde.onClick} />
        </span>
      )}
      {actions && !decision && (
        <span className="relative z-10 flex shrink-0 gap-2 self-center max-[359px]:w-full max-[359px]:justify-end">
          <BoutonRond icone={X} label={actions.ecarter.label} variante={surTuile ? "blanc" : "doux"} onClick={(event) => deciderPuisGarderLeFocus(event, actions.ecarter.onClick)} className="[&_svg]:stroke-[2.6]" />
          <BoutonRond icone={Check} label={actions.garder.label} variante="principal" onClick={(event) => deciderPuisGarderLeFocus(event, actions.garder.onClick)} className="[&_svg]:stroke-[2.6]" />
        </span>
      )}
      {actions && decision && (
        // Même place que les ronds, au-dessus du lien étendu : un second appui ici n'ouvre ni ne décide rien.
        <span
          className={cn(
            apresDecision ? "relative z-10 flex w-26 shrink-0 flex-col items-center justify-center self-center pt-1" : "relative z-10 flex h-12 w-26 shrink-0 items-center justify-center self-center",
            "max-[359px]:w-full max-[359px]:flex-row max-[359px]:justify-end max-[359px]:gap-2",
          )}
        >
          <Pastille ton={decision === "garde" ? "action" : "neutre"} icone={decision === "garde" ? Check : decision === "plus_tard" ? History : X}>
            {decision === "garde" ? "Gardé" : decision === "plus_tard" ? "Plus tard" : "Écarté"}
          </Pastille>
          {apresDecision}
        </span>
      )}
    </div>
  );
}
