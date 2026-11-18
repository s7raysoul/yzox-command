import ts from "typescript";

// Outil des garde-fous (tests seulement, jamais importé par l'application).

/**
 * Les textes d'un fichier de code qui peuvent être affichés ou rendus (chaînes, gabarits, texte des écrans en JSX, valeurs des
 * attributs), lus par l'analyseur de TypeScript : ni les commentaires, ni les noms (variables, types, classes), ni les chemins
 * des import et export. Rend chaque texte avec sa ligne.
 */
export function textesAffichables(chemin: string, texte: string): { ligne: number; texte: string }[] {
  const source = ts.createSourceFile(chemin, texte, ts.ScriptTarget.Latest, true, /\.tsx$/.test(chemin) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const K = ts.SyntaxKind;
  const sortie: { ligne: number; texte: string }[] = [];
  const chemins = (n: ts.Node) =>
    (ts.isImportDeclaration(n.parent) || ts.isExportDeclaration(n.parent) || ts.isExternalModuleReference(n.parent)) && (n.parent as { moduleSpecifier?: ts.Node }).moduleSpecifier === n
      ? true
      : ts.isCallExpression(n.parent) && (n.parent.expression.kind === K.ImportKeyword || (ts.isIdentifier(n.parent.expression) && n.parent.expression.text === "require"));
  const visiter = (n: ts.Node) => {
    let t: string | null = null;
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && !chemins(n)) t = n.text;
    else if (n.kind === K.TemplateHead || n.kind === K.TemplateMiddle || n.kind === K.TemplateTail) t = (n as ts.TemplateLiteralLikeNode).text;
    else if (ts.isJsxText(n)) t = n.text;
    if (t !== null && t.trim()) sortie.push({ ligne: source.getLineAndCharacterOfPosition(n.getStart(source)).line + 1, texte: t });
    ts.forEachChild(n, visiter);
  };
  visiter(source);
  return sortie;
}
