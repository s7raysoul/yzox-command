import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Gel de la vitrine (v3.4) : l'espace client du devis et son aperçu gardent l'allure v3.3 quels que soient les jetons, le
// kit et le réglage d'Affichage de la coque. Le test lit les fichiers du dépôt, rien n'est rendu.

const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const rel = (path: string) => relative(SRC, path).split(sep).join("/");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/** Fin d'une chaîne CSS ouverte en i (guillemet ou apostrophe), sans la suivre si elle n'est pas fermée. */
function stringEnd(code: string, i: number): number {
  for (let j = i + 1; j < code.length; j++) {
    if (code[j] === "\\") j++;
    else if (code[j] === code[i]) return j;
  }
  return code.length - 1;
}

// Attributs JSX dont la valeur n'est jamais une classe : id="vitrine" (ancre de la fiche entreprise), aria-label…
const NON_CLASSES = /^(?:id|htmlFor|aria-[\w-]+)$/;

/**
 * Littéraux de chaîne d'un fichier .ts ou .tsx, parties fixes des gabarits comprises, hors valeurs des attributs id,
 * htmlFor et aria-* : une classe peut passer par une constante, une clé className ou un appel de fonction. Lus par le
 * compilateur TypeScript, pour que ni les commentaires ni le texte JSX (« l'équipe ») ne soient pris pour des chaînes.
 */
function stringLiteralsOf(path: string): { line: number; text: string }[] {
  const file = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true,
    path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: { line: number; text: string }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node) && NON_CLASSES.test(node.name.getText(file))) return;
    if (ts.isStringLiteral(node) || ts.isTemplateLiteralToken(node)) {
      out.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, text: node.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return out;
}

type CssBlock = { prelude: string; parents: string[]; declarations: string[]; start: number };

/** Blocs d'une feuille CSS, commentaires retirés : sélecteur ou règle @, blocs parents, déclarations propres au bloc. */
function cssBlocks(css: string): CssBlock[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks: CssBlock[] = [];
  const stack: { prelude: string; start: number; own: string[] }[] = [];
  let mark = 0;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    if (ch === '"' || ch === "'") i = stringEnd(code, i);
    else if (ch === "{") {
      stack.push({ prelude: code.slice(mark, i).trim().replace(/\s+/g, " "), start: i, own: [] });
      mark = i + 1;
    } else if (ch === ";" || ch === "}") {
      const text = code.slice(mark, i).trim().replace(/\s+/g, " ");
      const top = stack.at(-1);
      if (text && top) {
        const colon = text.indexOf(":");
        top.own.push(`${text.slice(0, colon).trim()}: ${text.slice(colon + 1).trim()}`);
      }
      if (ch === "}" && top) {
        stack.pop();
        blocks.push({ prelude: top.prelude, parents: stack.map((block) => block.prelude), declarations: top.own, start: top.start });
      }
      mark = i + 1;
    }
  }
  return blocks.sort((a, b) => a.start - b.start);
}

const css = read("app/globals.css");
const blocks = cssBlocks(css);
const DARK = "@media (prefers-color-scheme: dark)";
const FIGE = ":root:has(.vitrine):not(:has(.coque))";
const find = (prelude: string, parents: string[]) =>
  blocks.filter((block) => block.prelude === prelude && JSON.stringify(block.parents) === JSON.stringify(parents));

// Valeurs v3.3 relevées sur le code intact (.playwright-mcp/v34/reference-vitrine/LISEZMOI.md), mot pour mot.
const FIGE_CLAIR = [
  "--bg: #f1f2ee", "--surface: #ffffff", "--surface-2: #f6f7f4", "--line: #e3e5df", "--line-strong: #cdd0c8",
  "--fg: #17191c", "--fg-2: #3b3f45", "--muted: #656a72", "--faint: #9a9fa6",
  "--accent: #1f4fd8", "--accent-hover: #1a43b8", "--accent-soft: #e7edfc",
  "--signal: #ffce1f", "--signal-soft: #fff5cc", "--on-signal: #17191c",
  "--success: #137545", "--success-soft: #e3f3ea", "--warning: #a15c00", "--warning-soft: #fdf1dc",
  "--danger: #c2331f", "--danger-soft: #fce9e6", "--on-solid: #ffffff",
  "--ink: #17191c", "--ink-hover: #2a2d32", "--on-ink: #ffffff", "--bande-connexion: #17191c",
  "--overlay-shadow: 0 16px 40px -12px rgba(16, 24, 40, 0.25)", "--backdrop: rgba(23, 25, 28, 0.32)",
  "--taille-petite: 13px", "--interligne-petite: 18px", "--trait-champ: 1px",
  "color-scheme: light",
];
const FIGE_SOMBRE = [
  "--bg: #0f1113", "--surface: #171a1d", "--surface-2: #1e2226",
  "--line: rgba(255, 255, 255, 0.08)", "--line-strong: rgba(255, 255, 255, 0.14)",
  "--fg: #eceef0", "--fg-2: #c4c8cd", "--muted: #8d939a", "--faint: #5f656c",
  "--accent: #7fa2ff", "--accent-hover: #9db8ff", "--accent-soft: rgba(127, 162, 255, 0.14)",
  "--signal: #ffd43b", "--signal-soft: rgba(255, 212, 59, 0.14)", "--on-signal: #17191c",
  "--success: #4cc38a", "--success-soft: rgba(76, 195, 138, 0.12)", "--warning: #f2b441", "--warning-soft: rgba(242, 180, 65, 0.12)",
  "--danger: #ff7a66", "--danger-soft: rgba(255, 122, 102, 0.12)", "--on-solid: #111316",
  "--ink: #eceef0", "--ink-hover: #ffffff", "--on-ink: #111316",
  "--overlay-shadow: 0 16px 40px -12px rgba(0, 0, 0, 0.6)", "--backdrop: rgba(0, 0, 0, 0.55)",
  "color-scheme: dark",
];
// Bloc .vitrine de main 5ed2a56 : encre de l'entreprise, tailles de la page du client.
const VITRINE = [
  "--accent: var(--vitrine-brand, #17191c)",
  "--accent-hover: color-mix(in srgb, var(--vitrine-brand, #17191c) 86%, #000)",
  "--accent-soft: color-mix(in srgb, var(--vitrine-brand, #17191c) 8%, #fff)",
  "--on-solid: #fff",
  "--ink: var(--vitrine-brand, #17191c)",
  "--ink-hover: color-mix(in srgb, var(--vitrine-brand, #17191c) 86%, #000)",
  "--on-ink: #fff",
  "--control-h: 2.5rem",
  "--control-h-primary: 2.5rem",
  "--panel-title-size: 17px",
  "--panel-title-leading: 24px",
  "--sceau-hachure: 0.35",
];
const VITRINE_SOMBRE = [
  "--accent: #eceef0", "--accent-hover: #fff", "--accent-soft: rgba(255, 255, 255, 0.08)",
  "--on-solid: #111316", "--ink: #eceef0", "--ink-hover: #fff", "--on-ink: #111316",
];
// Jetons du bloc :root que la vitrine n'a pas à figer : nouveaux de la coque, ou redéfinis par le bloc .vitrine.
const EXEMPTES = new Set([
  "--sorti", "--on-sorti", "--barre-pouce-h", "--barre-pouce-principal-h", "--barre-pouce-reserve", "--tab-bar-height",
  "--control-h", "--control-h-primary", "--panel-title-size", "--panel-title-leading", "--sceau-hachure",
  "--ease-outil", "--duree-cran", "--duree-zoom",
]);
const propertyOf = (declaration: string) => declaration.slice(0, declaration.indexOf(":"));

test("aucune classe vitrine dans la coque : :has(.vitrine) ne vise jamais une page de l'équipe", () => {
  // Le bloc 3 exclut .vitrine : une seule classe égarée couperait la nuit de l'appareil sur toute une page de l'équipe.
  const files = [...walk(join(SRC, "app/(app)")), ...walk(join(SRC, "components")), ...walk(join(SRC, "kit")), ...walk(join(SRC, "brand")), join(SRC, "app/layout.tsx")]
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts"));
  const found: string[] = [];
  for (const file of files) {
    for (const { line, text } of stringLiteralsOf(file)) {
      for (const word of text.split(/\s+/)) {
        if (word === "vitrine" || word.endsWith(":vitrine")) found.push(`${rel(file)}:${line} : ${word}`);
      }
    }
  }
  assert.deepEqual(found, []);
});

test("bloc figé : une fois en clair, une fois dans la nuit de l'appareil, valeurs v3.3 mot pour mot", () => {
  const clair = find(FIGE, []);
  const sombre = find(FIGE, [DARK]);
  assert.equal(clair.length, 1);
  assert.equal(sombre.length, 1);
  assert.equal(blocks.filter((block) => block.prelude === FIGE).length, 2);
  assert.equal(css.split(`${FIGE} {`).length - 1, 2);
  assert.deepEqual(clair[0].declarations, FIGE_CLAIR);
  assert.deepEqual(sombre[0].declarations, FIGE_SOMBRE);
  assert.equal(FIGE_CLAIR.length, 32);
  assert.equal(FIGE_SOMBRE.length, 28);
});

test("bloc figé placé après tout bloc :root qui redéfinit un de ses jetons (à spécificité égale, l'ordre décide)", () => {
  const [clair] = find(FIGE, []);
  const [sombre] = find(FIGE, [DARK]);
  const figes = new Set(FIGE_CLAIR.map(propertyOf));
  const after = blocks.filter(
    (block) =>
      block.prelude.startsWith(":root") &&
      block.prelude !== FIGE &&
      block.start > clair.start &&
      block.declarations.some((declaration) => figes.has(propertyOf(declaration))),
  );
  assert.deepEqual(after.map((block) => [...block.parents, block.prelude].join(" ")), []);
  assert.ok(sombre.start > clair.start);
});

test("aucun jeton oublié : chaque jeton du bloc :root est figé, redéfini par .vitrine ou exempté par écrit", () => {
  const roots = find(":root", []);
  assert.equal(roots.length, 1);
  const covered = new Set([...find(FIGE, [])[0].declarations, ...find(".vitrine", [])[0].declarations].map(propertyOf));
  const missing = roots[0].declarations
    .map(propertyOf)
    .filter((property) => property.startsWith("--") && !EXEMPTES.has(property) && !covered.has(property));
  assert.deepEqual(missing, []);
});

test("bloc .vitrine d'origine présent mot pour mot, avec ses liens soulignés", () => {
  const clair = find(".vitrine", []);
  const sombre = find(".vitrine", [DARK]);
  assert.equal(clair.length, 1);
  assert.equal(sombre.length, 1);
  assert.deepEqual(clair[0].declarations, VITRINE);
  assert.deepEqual(sombre[0].declarations, VITRINE_SOMBRE);
  assert.deepEqual(find(".vitrine :where(a.text-accent)", [])[0]?.declarations, [
    "text-decoration-line: underline",
    "text-underline-offset: 3px",
  ]);
});

test("kit figé : Notice, Badge et FormMessage de l'espace client viennent de vitrine-kit, lu nulle part ailleurs", () => {
  const kit = read("app/devis/accepter/[token]/vitrine-kit.tsx");
  assert.ok(kit.startsWith("// Copie figée du kit v3.3 pour l'espace client : ne pas modifier, ne pas importer ailleurs."));
  const exported = [...kit.matchAll(/^export (?:function|const|type) (\w+)/gm)].map((match) => match[1]).sort();
  assert.deepEqual(exported, ["Badge", "BadgeTone", "FormMessage", "Notice", "NoticeTone", "badgeClass"]);

  const FIGES = new Set(["Notice", "NoticeTone", "Badge", "badgeClass", "BadgeTone", "FormMessage"]);
  for (const name of ["client-space", "sections", "message-forms", "accept-form"]) {
    const code = read(`app/devis/accepter/[token]/${name}.tsx`);
    assert.match(code, /^import \{[^}]*\} from "\.\/vitrine-kit";$/m, name);
    for (const [, names, from] of code.matchAll(/^import (?:type )?\{([^}]*)\} from "([^"]+)";$/gm)) {
      if (!from.startsWith("@/components/ui")) continue;
      assert.ok(from !== "@/components/ui/notice" && from !== "@/components/ui/badge", `${name} : ${from}`);
      const imported = names.split(",").map((part) => part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]);
      assert.deepEqual(imported.filter((part) => FIGES.has(part)), [], `${name} : ${from}`);
    }
  }

  const readers = walk(SRC)
    .filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".test.ts"))
    .filter((path) => /(?:from|import\()\s*["'][^"']*vitrine-kit["']/.test(readFileSync(path, "utf8")))
    .map(rel)
    .filter((path) => !path.startsWith("app/devis/accepter/"));
  assert.deepEqual(readers, []);
});

test("pas de liste déroulante côté client : ni selectClass ni select-chevron (non figés)", () => {
  const found = [...walk(join(SRC, "app/devis")), ...walk(join(SRC, "app/apercu"))]
    .filter((path) => /selectClass|select-chevron/.test(readFileSync(path, "utf8")))
    .map(rel);
  assert.deepEqual(found, []);
});

test("exports lus par l'espace client hors du kit : shortCompanyName et addDays gardent leur nom", () => {
  assert.match(read("app/(app)/tri/labels.ts"), /^export function shortCompanyName\(name: string\)/m);
  assert.match(read("documents/status.ts"), /^export function addDays\(day: string, days: number\)/m);
});

test("viewport des pages du client : theme-color v3.3, jamais celui de la coque", () => {
  // Une seule définition (src/app/devis/tete-client.ts), reprise par chaque page du client.
  const viewport = read("app/devis/tete-client.ts").match(/^export const VIEWPORT_CLIENT: Viewport = \{([\s\S]*?)^\};$/m)?.[1] ?? "";
  assert.match(viewport, /\{ media: "\(prefers-color-scheme: light\)", color: "#f1f2ee" \}/);
  assert.match(viewport, /\{ media: "\(prefers-color-scheme: dark\)", color: "#0f1113" \}/);
  for (const page of ["app/devis/accepter/[token]/page.tsx", "app/apercu/devis/[quoteId]/page.tsx", "app/devis/[[...reste]]/page.tsx"]) {
    const code = read(page);
    assert.match(code, /^export const viewport(: Viewport)? = VIEWPORT_CLIENT;$/m, page);
    assert.doesNotMatch(code, /generateViewport/, page);
  }
});
