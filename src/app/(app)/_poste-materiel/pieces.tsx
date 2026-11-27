import { ReceiptSwissFranc } from "lucide-react";
import { bornesDuPrix } from "@/achats/poste-sans-prix";
import { parUnite, prixEnClair, quantiteEnMots, titreArticle } from "@/achats/prix-achat";
import type { ArticleVu } from "@/achats/poste-materiel";
import { shortDate } from "@/lib/format";
import { cn } from "@/kit/cn";

// Les petites pièces de l'aide devant un poste sans prix (lot « poste-materiel », maquette validée le 27.11.2026). Le prix
// d'achat a sa propre allure, partout la même : l'icône du reçu, en gris, dans une phrase ; jamais dans une case ni dans la
// colonne des prix du devis.

/** Le signe du prix d'achat : l'icône du reçu, en gris. */
export function Recu({ className }: { className?: string }) {
  return <ReceiptSwissFranc aria-hidden className={cn("size-4 shrink-0 stroke-2 text-encre-2", className)} />;
}

export const LIEN = "-my-2 inline-flex min-h-11 items-center font-bold text-action-texte hover:underline";
export const LIEN_GRIS = "-my-2 inline-flex min-h-11 items-center font-semibold text-encre-2 underline decoration-filet-fort underline-offset-4 hover:text-encre";

/** Une unité en mots, sans nombre : « m² », « pièce », « m ». */
export const uniteEnMots = (u: string | null | undefined) => quantiteEnMots(1, u).replace(/^1\s*/, "") || "unité";

/** Le nom d'un article dans une phrase : sa désignation, à défaut son numéro. */
export const nomArticle = (a: Pick<ArticleVu, "designation" | "numero">) => titreArticle({ designation: a.designation, article: a.numero });

/** « 2 m² par m² », « 0.028 m³ par m » : la quantité de matériel d'un lien, par unité du poste. */
export const quantiteParUnite = (q: number, uniteArticle: string | null | undefined, unitePoste: string | null | undefined) =>
  `${String(Number(q.toFixed(6)))} ${uniteEnMots(uniteArticle)} par ${uniteEnMots(unitePoste)}`;

/** « 2 × », la quantité par unité du poste quand elle n'est pas 1. */
export const fois = (q: number) => (q !== 1 ? `${Number(q.toFixed(6))} × ` : "");

/**
 * « 27.42 CHF le m² (payé le 16 sept.) » ; payé à des prix très différents (plus de 15 %) : les deux bornes, « de 13.49 à
 * 20.75 CHF le m² (2 factures, la dernière le 14 oct.) » (décision du 27.11.2026), jamais un seul chiffre qui tromperait.
 */
export function PrixDuMateriel({ a, aujourdhui }: { a: ArticleVu; aujourdhui: string }) {
  const bornes = bornesDuPrix(a);
  const unite = parUnite(a.unite, a.monnaie);
  const le = shortDate(a.dernier_le, aujourdhui);
  if (bornes) {
    return (
      <>
        <b className="font-bold text-encre">{`de ${prixEnClair(bornes[0])} à ${prixEnClair(bornes[1])} ${unite}`}</b>
        {` (${a.achats} factures${le ? `, la dernière le ${le}` : ""})`}
      </>
    );
  }
  return (
    <>
      <b className="font-bold text-encre">{`${prixEnClair(a.dernier_prix)} ${unite}`}</b>
      {le ? ` (payé le ${le})` : ""}
    </>
  );
}

/** Le texte court de la ligne compacte (postes à chiffrer d'une offre) : « 13.49 à 20.75 » ou « 27.42 le m² ». */
export function prixCourt(a: ArticleVu): string {
  const bornes = bornesDuPrix(a);
  return bornes ? `${prixEnClair(bornes[0])} à ${prixEnClair(bornes[1])}` : `${prixEnClair(a.dernier_prix)} ${parUnite(a.unite, "").trim()}`.trim();
}
