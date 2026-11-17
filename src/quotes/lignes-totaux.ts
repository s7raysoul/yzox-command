import { formatAmount } from "@/estimates/numbers";
import { libelleRabais, phraseEscompte } from "./ecriture";
import { pourcentEcrit, VAT_RATE, type Remise } from "./positions";

// Les lignes des totaux telles que le client les lit, sur sa page et sur le PDF (module pur, maquette du 17.11.2026, écrans
// 24b et 34b) : « Total des travaux » et la ligne du rabais seulement s'il y en a un, puis « Total hors TVA » et la TVA ;
// l'escompte s'écrit sous le total TVA comprise. Sans rabais ni escompte : exactement les lignes d'avant.

type Totaux = { travaux: number; rabais: number; net: number; vat: number; escompte: { pourcent: number; jours: number; apres: number } | null };

/** Lignes au-dessus du total TVA comprise, dans l'ordre ; le montant du rabais est négatif. */
export function lignesDesTotaux(totals: Totaux, remise: Remise): { libelle: string; montant: number }[] {
  return [
    ...(remise.rabais
      ? [
          { libelle: "Total des travaux", montant: totals.travaux },
          { libelle: libelleRabais(remise.rabais), montant: -totals.rabais },
        ]
      : []),
    { libelle: "Total hors TVA", montant: totals.net },
    { libelle: `TVA ${(VAT_RATE * 100).toFixed(1)} %`, montant: totals.vat },
  ];
}

/**
 * Un rabais en pour cent vaut aussi pour les options que le client coche (quoteTotals : il porte sur les travaux, options
 * choisies comprises) : décision du patron du 17.11.2026, la phrase le dit, sur sa page et sur le PDF, seulement quand le
 * devis a un rabais en pour cent et des options. Sinon null : rien ne change chez le client. Un rabais en montant ne change
 * pas avec les options : pas de phrase.
 */
export function ligneRabaisOptions(remise: Remise, nombreOptions: number): string | null {
  const r = remise.rabais;
  return r && r.sorte === "pourcent" && nombreOptions > 0 ? `Le rabais de ${pourcentEcrit(r.valeur)} s'applique aussi aux options choisies.` : null;
}

/** Phrase de l'escompte sous le total ; null sans escompte. */
export function ligneEscompte(totals: Totaux): string | null {
  return totals.escompte ? phraseEscompte(totals.escompte) : null;
}

/** Montant d'une ligne des totaux : « 2'208.80 », le rabais avec un tiret moyen « –110.45 » (lisible aussi sur le PDF). */
export function montantEcrit(montant: number): string {
  return montant < 0 ? `–${formatAmount(-montant)}` : formatAmount(montant);
}
