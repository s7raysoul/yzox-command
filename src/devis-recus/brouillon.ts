import { MAX_QUOTE_POSITIONS, quoteLineTotal, type QuotePosition } from "@/quotes/positions";
import { memesUnites, type LigneComparee, type PosteDuPatron } from "./comparaison";
import { motsDuPatron, posteToujoursLeMeme, type PostesConnus } from "./gestes";

// « Préparer mon devis » (lot « devis reçus ») : la partie pure qui fabrique les postes d'un brouillon de devis du patron à
// partir d'une comparaison. Rien n'est envoyé : le brouillon naît « prêt » (comme un devis tapé à la main,
// src/quotes/vide.ts), il le relit et le corrige dans l'éditeur de devis, qui a déjà l'aide devant un poste sans prix.
//
// Règles :
//   1. Ses mots, jamais ceux du devis reçu. Un des devis remis le 11.12.2026 interdit en toutes lettres de reprendre son
//      texte ; et ce que lit le client doit être le patron. Chaque poste porte la désignation d'un de SES postes (relu par
//      son identifiant dans `connus`, ce que le serveur a lu lui-même) ou les mots qu'il a écrits pour un prix saisi
//      (recontrôlés : jamais leur désignation). Sinon, la ligne va dans `aCompleter`, avec la raison.
//   2. Ses prix, jamais les leurs : le prix d'un poste est celui de son poste relu, ou celui qu'il a tapé ; jamais `leur`.
//   3. Le prix d'achat ne passe jamais : ce module reçoit les lignes sans le champ `interne` (sansInterne) et n'écrit que les
//      champs d'un poste de devis.
//   4. Les unités se comparent directement (leur unité et celle de son poste) ; une ligne de rabais n'est jamais reprise.
//   5. Seule une ligne « comparée », et pas en alerte non confirmée, devient un poste ; toutes les autres vont dans
//      « à compléter », avec leur raison (deuxième relecture du 11.12.2026).
// Seule la quantité est reprise du devis reçu : c'est une mesure du chantier, pas un texte ni un prix.

/** Une ligne de comparaison sans ce qui est réservé au patron. */
export type LignePourBrouillon = Omit<LigneComparee, "interne">;

export type ACompleter = { rang: number; raison: string };

export type Brouillon = {
  positions: QuotePosition[];
  /** Les éléments du devis reçu qui ne deviennent pas un poste, avec la raison : à compléter par lui dans l'éditeur. */
  aCompleter: ACompleter[];
};

/** La note interne d'un poste (jamais montrée au client : ni sur la page du devis, ni sur le PDF, ni dans l'Excel). */
const NOTE = "Repris de la comparaison d'un devis reçu : quantité du devis reçu, votre prix.";

function poste(p: PosteDuPatron, quantite: number, prix: number, { option, confiance }: { option: boolean; confiance: "haute" | null }): QuotePosition {
  return {
    cfc: null,
    designation: p.designation.slice(0, 500),
    quantity: quantite,
    unit: p.unite,
    matched_item_id: p.article,
    item_label: p.article ? p.designation.slice(0, 200) : null,
    unit_price: prix,
    total: quoteLineTotal(quantite, prix),
    confidence: confiance,
    source: "Quantité du devis reçu",
    note: NOTE,
    ...(option ? { option: true } : {}),
  };
}

/**
 * Les postes du brouillon, dans l'ordre du devis reçu. Une option, une variante ou un chapitre « pour information » devient
 * une option (hors du total, toujours chiffrée). `connus` : ses postes lus par le serveur (bibliothèque, son devis).
 */
export function preparerBrouillon(lignes: readonly LignePourBrouillon[], connus: PostesConnus): Brouillon {
  const positions: QuotePosition[] = [];
  const aCompleter: ACompleter[] = [];
  const reste = (rang: number, raison: string) => aCompleter.push({ rang, raison });
  for (const l of lignes) {
    const option = l.hors_total;
    const v = l.vous;
    if (l.sorte === "deduction") {
      reste(l.rang, "Une déduction de l'autre entreprise : pas reprise (vos rabais se règlent dans votre devis).");
      continue;
    }
    // Seule une ligne comparée, et pas en alerte non confirmée, devient un poste : sinon sa quantité ou son poste ne sont pas
    // sûrs (unité différente, ligne qui ne tombe pas juste, chapitre au forfait rapproché d'un seul poste, sans prix…).
    if (l.etat !== "comparee" || !v) {
      reste(l.rang, l.raison ?? (l.leur.prixNet === null ? "Pas de prix chez eux : ajoutez votre poste dans le devis si ce travail est à faire." : "Vous n'avez pas de prix : ajoutez votre poste dans le devis."));
      continue;
    }
    if (l.horsVerdict) {
      reste(l.rang, "Écart très grand, pas confirmé : vérifiez que c'est le même travail avant de le reprendre.");
      continue;
    }
    if (v.postes && v.postes.length > 0) {
      const relus = v.postes.map((x) => ({ p: posteToujoursLeMeme(x.poste, connus), q: x.quantite }));
      if (relus.some((x) => !x.p)) {
        reste(l.rang, "Un de vos postes a changé ou n'est plus dans vos prix : recomposez ce prix.");
        continue;
      }
      for (const x of relus) if (x.q > 0) positions.push(poste(x.p!, x.q, x.p!.prix, { option, confiance: null }));
      continue;
    }
    const q = l.leur.quantite !== null && l.leur.quantite > 0 ? l.leur.quantite : null;
    if (v.trace === "saisi") {
      const mots = motsDuPatron(v.designation ?? "", l.leur.designation);
      if ("refus" in mots) {
        reste(l.rang, "Votre prix est saisi, mais sans vos mots : écrivez la désignation du poste dans le devis.");
        continue;
      }
      const p: PosteDuPatron = { id: "saisi", designation: mots.mots, unite: v.unite, prix: v.prix, article: null };
      positions.push(poste(p, q ?? 1, v.prix, { option, confiance: null }));
      continue;
    }
    const relu = v.poste ? posteToujoursLeMeme(v.poste, connus) : null;
    if (!relu) {
      reste(l.rang, "Votre poste a changé ou n'est plus dans vos prix : choisissez-le à nouveau.");
      continue;
    }
    if (!memesUnites(l.leur.unite, relu.unite)) {
      reste(l.rang, `Unité différente (${l.leur.unite ?? "sans unité"} chez eux, ${relu.unite ?? "sans unité"} chez vous) : la quantité est à reprendre dans votre unité.`);
      continue;
    }
    if (q === null) {
      reste(l.rang, "Pas de quantité sur le devis reçu : indiquez la vôtre.");
      continue;
    }
    positions.push(poste(relu, q, relu.prix, { option, confiance: v.par === "patron" ? null : "haute" }));
  }
  if (positions.length > MAX_QUOTE_POSITIONS) {
    aCompleter.push({ rang: -1, raison: `${positions.length - MAX_QUOTE_POSITIONS} postes au-delà de ${MAX_QUOTE_POSITIONS} par devis : non repris.` });
    positions.length = MAX_QUOTE_POSITIONS;
  }
  return { positions, aCompleter };
}
