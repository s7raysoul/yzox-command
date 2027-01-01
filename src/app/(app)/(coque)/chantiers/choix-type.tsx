import Link from "next/link";
import type { TypeChantier } from "@/chantiers/type-chantier";
import { BoutonLien } from "@/kit/bouton";
import { cn } from "@/kit/cn";

const TYPES = [
  { type: null, texte: "Tout" },
  { type: "appel_offres", texte: "Appels d’offres" },
  { type: "enquete", texte: "Mises à l’enquête" },
] as const;

/** L'allure de Bascule, avec 48 px utiles, des libellés sur deux lignes si nécessaire et sans précharger les listes. */
export function ChoixType({ type, href }: { type: TypeChantier; href: (choix: TypeChantier) => string }) {
  return (
    <nav aria-label="Type de chantier" className="w-full max-w-[420px]">
      <ul className="grid grid-cols-[minmax(3rem,0.52fr)_1fr_1.16fr] gap-1 rounded-full bg-carte-2 p-1">
        {TYPES.map((choix) => {
          const pris = type === choix.type;
          return (
            <li key={choix.texte} className="min-w-0">
              <Link
                href={href(choix.type)}
                prefetch={false}
                aria-current={pris ? "page" : undefined}
                className={cn(
                  "flex h-full min-h-12 items-center justify-center rounded-full px-1.5 py-1 text-center text-[15px] leading-tight font-bold text-balance transition-colors motion-reduce:transition-none sm:text-courant",
                  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  pris ? "bg-carte text-encre shadow-carte outline-[1.5px] -outline-offset-[1.5px] outline-filet-fort" : "text-encre-2 hover:text-encre",
                )}
              >
                {choix.texte}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function aucunDuType(type: NonNullable<TypeChantier>) {
  return type === "appel_offres" ? "Aucun appel d’offres" : "Aucune mise à l’enquête";
}

export function RetourTout({ href }: { href: string }) {
  return (
    <BoutonLien href={href} prefetch={false} variante="secondaire" taille="compacte">
      Revenir à Tout
    </BoutonLien>
  );
}
