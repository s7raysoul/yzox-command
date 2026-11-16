import { PLACEHOLDER_RE } from "@/offers/holes";

// L'écran « La lettre » (lot 4) montre la lettre telle qu'elle partira, avec ses « [à compléter] » à toucher sur place. Ce
// module pur découpe un texte en morceaux : du texte, et des passages à compléter qui portent leur rang dans le champ entier
// (le rang de draft_holes, que fillHole demande). Un bloc affiché à part (l'objet d'une lettre, un paragraphe) garde le rang
// qu'il a dans le texte complet : c'est sa position dans ce texte qui le donne, jamais un compte fait à l'écran.

export type Morceau = { sorte: "texte"; texte: string } | { sorte: "trou"; jeton: string; rang: number };

/** Les jetons « [à compléter …] » d'un texte, dans l'ordre, avec leur position (copie du motif global). */
function jetons(texte: string) {
  return [...texte.matchAll(new RegExp(PLACEHOLDER_RE.source, PLACEHOLDER_RE.flags))].map((m) => ({ jeton: m[0], at: m.index }));
}

/** Le texte entier d'un champ, en morceaux ; rang 1 pour le premier passage à compléter. */
export function decouper(texte: string): Morceau[] {
  return decouperBloc(texte, texte, 0).morceaux;
}

/**
 * Un bloc tiré d'un texte complet (un paragraphe, la ligne de l'objet), cherché à partir de depuis : ses morceaux, avec les
 * rangs du texte complet, et la position qui suit le bloc (pour chercher le bloc suivant). Bloc introuvable : rangs inconnus
 * (null), aucun passage n'est alors proposé à compléter sur place.
 */
export function decouperBloc(complet: string, bloc: string, depuis: number): { morceaux: Morceau[]; fin: number } {
  const at = complet.indexOf(bloc, depuis);
  const tous = jetons(complet);
  const locaux = jetons(bloc);
  if (at < 0) return { morceaux: locaux.length ? morceauxSansRang(bloc) : [{ sorte: "texte", texte: bloc }], fin: depuis };
  const avant = tous.filter((j) => j.at < at).length;
  const morceaux: Morceau[] = [];
  let curseur = 0;
  locaux.forEach((j, i) => {
    if (j.at > curseur) morceaux.push({ sorte: "texte", texte: bloc.slice(curseur, j.at) });
    morceaux.push({ sorte: "trou", jeton: j.jeton, rang: avant + i + 1 });
    curseur = j.at + j.jeton.length;
  });
  if (curseur < bloc.length) morceaux.push({ sorte: "texte", texte: bloc.slice(curseur) });
  return { morceaux, fin: at + bloc.length };
}

function morceauxSansRang(bloc: string): Morceau[] {
  return [{ sorte: "texte", texte: bloc }];
}

/** Paragraphes d'un texte (séparés par une ligne vide), sans les vides. */
export function paragraphes(texte: string): string[] {
  return texte
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Les paragraphes d'une partie d'un texte (texte, tiré de complet), chacun en morceaux, avec les rangs du texte complet. */
export function paragraphesEnMorceaux(complet: string, texte: string = complet): Morceau[][] {
  let curseur = 0;
  return paragraphes(texte).map((p) => {
    const { morceaux, fin } = decouperBloc(complet, p, curseur);
    curseur = fin;
    return morceaux;
  });
}

/** Combien de passages à compléter dans un texte. */
export function nombreATrouer(texte: string | null | undefined): number {
  return texte ? jetons(texte).length : 0;
}

/** « 1 chose à compléter », « 3 choses à compléter ». */
export function texteACompleter(n: number): string {
  return `${n} chose${n > 1 ? "s" : ""} à compléter`;
}
