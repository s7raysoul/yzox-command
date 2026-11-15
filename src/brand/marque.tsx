import Link from "next/link";
import { cn } from "@/kit/cn";
import { NOM_APPLICATION } from "./nom";

// La marque de l'application : Erigo, un nom et un signe. Toute l'interface les prend ici (coque, connexion, titres d'onglet) ;
// le nom lui-même est écrit une seule fois dans ./nom.ts, que lisent aussi les fonctions de fond. Le signe est un « e » dont la barre dépasse comme une poutre, repris à l'identique
// des fichiers validés par le patron (marque/serie-2/erigo/erigo-signe.svg). D'une seule couleur, celle de l'action (vert le
// jour, menthe le soir), posé sur le fond sans tuile ; le nom à côté, aux proportions de la planche : signe = 27/23 de la
// taille du nom, écart = 0,3 fois la taille du nom, nom en gras (700).
// L'espace client n'affiche jamais cette marque : les devis portent la marque de l'entreprise.

export { NOM_APPLICATION };

/** Le signe Erigo, de la couleur du texte (currentColor) ; text-action par défaut. Décoratif : le nom l'accompagne toujours. */
export function Signe({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden focusable="false" fill="currentColor" className={cn("size-[27px] shrink-0 text-action", className)}>
      <g transform="translate(-1.5 -1)">
        <path d="M36 25A14 14 0 1 0 32.4 34.37" fill="none" stroke="currentColor" strokeWidth="8.5" />
        <rect x="9" y="21" width="38" height="7" rx="1.5" />
      </g>
    </svg>
  );
}

/**
 * Signe et nom, lien vers Aujourd'hui. taille : « entete » (téléphone : nom à 23 px, signe à 27 px) ou « menu » (ordinateur :
 * nom à 25 px, signe à 29 px), comme sur la planche de la marque.
 */
export function Marque({ taille = "entete", className }: { taille?: "entete" | "menu"; className?: string }) {
  const menu = taille === "menu";
  return (
    <Link
      href="/"
      aria-label={`${NOM_APPLICATION}, aujourd'hui`}
      className={cn("inline-flex min-h-12 min-w-0 items-center rounded-menu pr-2", menu ? "gap-[7.5px]" : "gap-[7px]", className)}
    >
      <Signe className={menu ? "size-[29px]" : "size-[27px]"} />
      <span className={cn("truncate leading-none font-bold tracking-[-0.008em] text-encre", menu ? "text-[25px]" : "text-[23px]")}>{NOM_APPLICATION}</span>
    </Link>
  );
}

/** Le signe en grand et le nom dessous : écrans hors menu (connexion, mot de passe, invitation). Titre de page : le h1 du formulaire. */
export function MarqueEnGrand({ className }: { className?: string }) {
  return (
    <p className={cn("flex flex-col items-center gap-2", className)}>
      <Signe className="size-[76px]" />
      <span className="text-[34px] leading-none font-bold tracking-[-0.008em] text-encre">{NOM_APPLICATION}</span>
    </p>
  );
}
