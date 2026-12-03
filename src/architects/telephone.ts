// Les téléphones des fiches d'architectes (module pur) : une forme unique pour comparer, une forme lisible pour enregistrer,
// et la vérification qu'un numéro figure bien sur une page. Seuls les numéros suisses sont gardés : la recherche porte sur
// des bureaux et des personnes de Suisse romande ; un numéro étranger se saisit à la main.

/**
 * Le numéro suisse ramené à ses dix chiffres nationaux (« 0213124567 »), quelle que soit son écriture : espaces, points,
 * tirets, barres, parenthèses, « +41 », « 0041 », « +41 (0)21 … » ; null si ce n'est pas un numéro suisse complet.
 * La même règle que telephoneComparable (src/quotes/carnet.ts : +41 = 0), en plus stricte : dix chiffres exactement.
 */
export function telephoneSuisse(texte: string | null | undefined): string | null {
  if (!texte) return null;
  // « +41 (0)21 … » : le zéro entre parenthèses ne se compose pas après l'indicatif.
  const sansZeroEntreParentheses = texte.replace(/\(\s*0\s*\)/g, "");
  let c = sansZeroEntreParentheses.replace(/\D/g, "");
  const international = /^\s*(\+|00)/.test(sansZeroEntreParentheses);
  if (c.startsWith("0041")) c = `0${c.slice(4)}`;
  else if (international && c.startsWith("41")) c = `0${c.slice(2)}`;
  else if (!international && c.startsWith("41") && c.length === 11) c = `0${c.slice(2)}`;
  // Dix chiffres, un zéro en tête suivi d'un indicatif (jamais « 00 »).
  return /^0[1-9]\d{8}$/.test(c) ? c : null;
}

/** La forme enregistrée sur la fiche : « 021 312 45 67 » (comme telephoneLisible de src/chantiers/chantiers.ts). */
export function telephoneEnregistre(texte: string | null | undefined): string | null {
  const c = telephoneSuisse(texte);
  return c ? `${c.slice(0, 3)} ${c.slice(3, 6)} ${c.slice(6, 8)} ${c.slice(8, 10)}` : null;
}

/** Un numéro mobile suisse (075 à 079) : chez une personne, il peut être privé. */
export function estUnMobile(texte: string | null | undefined): boolean {
  const c = telephoneSuisse(texte);
  return c !== null && /^07[5-9]/.test(c);
}

/** Les suites qui ressemblent à un numéro de téléphone dans un texte (chiffres, espaces, points, tirets, barres, parenthèses). */
const SUITE = /(?:\+|00)?\d[\d\s.\-/()\u00a0\u202f]*\d/g;

/** Le texte d'une page ramené à une forme simple pour y lire les numéros (entités HTML, espaces insécables, liens « tel: »). */
function texteDePage(html: string) {
  return html
    .replace(/&nbsp;|&#0*160;|&#x0*a0;/gi, " ")
    .replace(/&#0*43;|&#x0*2b;|&plus;/gi, "+")
    .replace(/&#0*40;/g, "(")
    .replace(/&#0*41;/g, ")")
    .replace(/%2B/gi, "+")
    .replace(/%20/g, " ")
    // Les balises coupent les suites (« <span>021</span> <span>312 45 67</span> » reste lisible après leur retrait).
    .replace(/<[^>]*>/g, (balise) => {
      const tel = /href\s*=\s*["']?tel:([^"'\s>]+)/i.exec(balise);
      return tel ? ` ${tel[1]} ` : "";
    });
}

/** Le numéro (déjà ramené à sa forme nationale) figure-t-il sur la page, sous une écriture ou une autre ? */
export function pageMontreLeTelephone(html: string, numero: string): boolean {
  const cherche = telephoneSuisse(numero);
  if (!cherche) return false;
  for (const m of texteDePage(html).matchAll(SUITE)) {
    // Une suite peut coller deux numéros (« 021 312 45 67 / 079 123 45 67 ») : chaque enchaînement de groupes de chiffres
    // voisins est essayé, avec le « + » ou le « (0) » qui le précède.
    const groupes = [...m[0].matchAll(/(\+|00)?\s*(\(\s*0\s*\)\s*)?\d+/g)].map((g) => g[0]);
    for (let i = 0; i < groupes.length; i++) {
      let essai = "";
      for (let j = i; j < groupes.length && j < i + 6; j++) {
        essai += ` ${groupes[j]}`;
        if (telephoneSuisse(essai.trim()) === cherche) return true;
      }
    }
  }
  return false;
}
