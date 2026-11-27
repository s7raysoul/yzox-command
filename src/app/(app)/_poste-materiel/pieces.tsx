import { ReceiptSwissFranc } from "lucide-react";
import { bornesDuPrix, uniteDite, unitesEgales } from "@/achats/poste-sans-prix";
import { parUnite, prixEnClair, titreArticle } from "@/achats/prix-achat";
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

/** Une unité en mots, sans nombre : « m² », « pièce » (« pièces » au pluriel), « mètre ». */
export const uniteEnMots = (u: string | null | undefined, pluriel = false) => uniteDite(u, pluriel);

/** Le nom d'un article dans une phrase : sa désignation, à défaut son numéro. */
export const nomArticle = (a: Pick<ArticleVu, "designation" | "numero">) => titreArticle({ designation: a.designation, article: a.numero });

/** Un nombre écrit simplement : « 2 », « 2.9 », « 0.028 ». */
export const nombre = (q: number) => String(Number(q.toFixed(6)));

/** « 2 m² par m² », « 2.9 mètres par m² » : la quantité de matériel par unité du poste. */
export const quantiteParUnite = (q: number, uniteArticle: string | null | undefined, unitePoste: string | null | undefined) =>
  `${nombre(q)} ${uniteEnMots(uniteArticle, q >= 2)} par ${uniteEnMots(unitePoste)}`;

/** « 2 × », la quantité par unité du poste quand elle n'est pas 1. */
export const fois = (q: number) => (q !== 1 ? `${nombre(q)} × ` : "");

/** Un texte coupé à un mot entier, avec « … » : jamais au milieu d'un mot. */
export function coupe(t: string, max: number): string {
  if (t.length <= max) return t;
  const debut = t.slice(0, max - 1);
  const espace = debut.lastIndexOf(" ");
  return `${(espace > max / 2 ? debut.slice(0, espace) : debut).replace(/[\s,;:(]+$/, "")}…`;
}

/**
 * Ce que coûte le matériel par unité du poste, quand la quantité n'est pas 1 ou que les unités diffèrent : « 2.9 mètres ×
 * 0.935 = 2.71 CHF par m² ». null sinon (le prix de l'article le dit déjà).
 */
export function coutParUnite(a: Pick<ArticleVu, "dernier_prix" | "unite" | "monnaie">, quantite: number, unitePoste: string | null): string | null {
  if (quantite === 1 && unitesEgales(a.unite, unitePoste)) return null;
  return `${nombre(quantite)} ${uniteEnMots(a.unite, quantite >= 2)} × ${prixEnClair(a.dernier_prix)} = ${prixEnClair(quantite * a.dernier_prix)} ${a.monnaie} par ${uniteEnMots(unitePoste)}`;
}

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

/** Le texte court de la ligne compacte (postes à chiffrer d'une offre) : « 13.49 à 20.75 », « 27.42 le m² » ; la monnaie dite quand ce n'est pas le franc. */
export function prixCourt(a: ArticleVu): string {
  const bornes = bornesDuPrix(a);
  const monnaie = a.monnaie === "CHF" ? "" : ` ${a.monnaie}`;
  return bornes ? `${prixEnClair(bornes[0])} à ${prixEnClair(bornes[1])}${monnaie}` : `${prixEnClair(a.dernier_prix)}${monnaie} ${parUnite(a.unite, "").trim()}`.trim();
}
