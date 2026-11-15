import ts from "typescript";

// Outil des garde-fous (tests seulement, jamais importé par l'application).

/**
 * Le texte d'un fichier sans ses commentaires. Code (TS, TSX, JS) : lu par l'analyseur lexical de TypeScript, qui distingue
 * un commentaire d'une chaîne (« https:// » dans une chaîne reste), suit les gabarits `…${…}…` et les expressions régulières.
 * CSS : sans les blocs « /* … *\/ ». HTML et SVG : sans « <!-- … --> ». JSON : tel quel.
 */
export function sansCommentaires(chemin: string, texte: string) {
  if (/\.css$/.test(chemin)) return texte.replace(/\/\*[\s\S]*?\*\//g, "");
  if (/\.(html|svg)$/.test(chemin)) return texte.replace(/<!--[\s\S]*?-->/g, "");
  if (/\.(json|webmanifest)$/.test(chemin)) return texte;
  const K = ts.SyntaxKind;
  const sc = ts.createScanner(ts.ScriptTarget.Latest, false, /\.tsx$/.test(chemin) ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, texte);
  const avantDivision = new Set([K.Identifier, K.NumericLiteral, K.StringLiteral, K.CloseParenToken, K.CloseBracketToken, K.ThisKeyword, K.NoSubstitutionTemplateLiteral, K.TemplateTail]);
  const pile: ("gabarit" | "accolade")[] = [];
  const morceaux: string[] = [];
  let dernier: ts.SyntaxKind = K.Unknown;
  for (let k = sc.scan(); k !== K.EndOfFileToken; k = sc.scan()) {
    if (k === K.SingleLineCommentTrivia || k === K.MultiLineCommentTrivia) continue;
    if ((k === K.SlashToken || k === K.SlashEqualsToken) && !avantDivision.has(dernier)) k = sc.reScanSlashToken();
    if (k === K.TemplateHead) pile.push("gabarit");
    else if (k === K.OpenBraceToken) pile.push("accolade");
    else if (k === K.CloseBraceToken) {
      if (pile.at(-1) === "gabarit") {
        k = sc.reScanTemplateToken(false);
        if (k === K.TemplateTail) pile.pop();
      } else pile.pop();
    }
    morceaux.push(sc.getTokenText());
    if (k !== K.WhitespaceTrivia && k !== K.NewLineTrivia) dernier = k;
  }
  return morceaux.join("");
}
