import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Bande } from "./bande";
import { ScoreBars } from "./score";

// Jetons v4 (maquette D) et anciens noms qui les relaient, utilitaires de la mise en couleur (v3.4) : le test lit globals.css ; ScoreBars,
// Deadline, Avancement, Cote, Bande et Mur sont rendus (règle du rouge, lexique du § 6.4, formes qui tiennent en Soleil).

const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8");

/** Fin d'une chaîne CSS ouverte en i (guillemet ou apostrophe). */
function stringEnd(code: string, i: number): number {
  for (let j = i + 1; j < code.length; j++) {
    if (code[j] === "\\") j++;
    else if (code[j] === code[i]) return j;
  }
  return code.length - 1;
}

type CssBlock = { prelude: string; parents: string[]; declarations: [string, string][]; start: number };

/** Blocs de la feuille, commentaires retirés : sélecteur ou règle @, blocs parents, déclarations propres au bloc. */
function cssBlocks(source: string): CssBlock[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks: CssBlock[] = [];
  const stack: { prelude: string; start: number; own: [string, string][] }[] = [];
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
        top.own.push([text.slice(0, colon).trim(), text.slice(colon + 1).trim()]);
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

const blocks = cssBlocks(css);
function block(prelude: string, parents: string[] = []): CssBlock {
  const found = blocks.filter((b) => b.prelude === prelude && JSON.stringify(b.parents) === JSON.stringify(parents));
  assert.equal(found.length, 1, `${parents.join(" ")} ${prelude}`);
  return found[0];
}

const DARK = "@media (prefers-color-scheme: dark)";
const COARSE = "@media (pointer: coarse)";
const MORE = "@media (prefers-contrast: more)";
const MORE_LIGHT = "@media (prefers-contrast: more) and (prefers-color-scheme: light)";

// v4 (lot 1a, maquette D) : les jetons v4 vivent dans quatre blocs (jour, soir de l'appareil, soir choisi, Soleil) qui
// excluent l'espace client ; les anciens noms du kit v3 restent dans :root, branchés sur eux par var(), pour les anciens écrans.
const JOUR = block(":root:not(:has(.vitrine))");
const SOIR = block(':root:not(:has(.coque[data-theme="clair"], .vitrine))', [DARK]);
const SOIR_CHOISI = block(':root:has(.coque[data-theme="sombre"])');
const SOLEIL = block(":root:has(.coque[data-soleil])");
const SOLEIL_DOIGT = block(":root:has(.coque[data-soleil])", [COARSE]);
const PLUS_CLAIR = block(':root:has(.coque[data-theme="clair"])', [MORE]);
const PLUS_APPAREIL = block(':root:has(.coque[data-theme="appareil"])', [MORE_LIGHT]);
const ANCIENS = block(":root");
const FIGE = block(":root:has(.vitrine):not(:has(.coque))");

const valeur = (b: CssBlock, name: string) => b.declarations.find(([n]) => n === name)?.[1];
const noms = (b: CssBlock) => b.declarations.map(([n]) => n).filter((n) => n.startsWith("--"));

// Valeurs de la maquette D (concept-d.html), écrites sans dièse : le contrôle n° 11 du § 14.1 n'admet aucune couleur en dur
// sous src/components. Colonnes : jeton, jour, soir.
const MAQUETTE: [string, string, string][] = [
  ["--fond", "edf1f0", "0a1013"],
  ["--carte", "ffffff", "131c20"],
  ["--carte-2", "e3e9e7", "1d282d"],
  ["--filet", "d3dcd9", "27353b"],
  ["--encre", "0a1512", "eef4f2"],
  ["--encre-2", "45534f", "a0b2b0"],
  ["--action", "0a6b4f", "5fe3b9"],
  ["--sur-action", "ffffff", "032a1d"],
  ["--action-douce", "d9f0e6", "123a2e"],
  ["--presse", "9a3a00", "ffb27a"],
  ["--presse-fond", "ffe8d4", "33200f"],
  // Seul écart à la maquette (#e2600b) : des lettres blanches de 15 px (« NE ») y demandent 4,5:1.
  ["--presse-point", "b84f08", "ff8a3d"],
];
const diese = (value: string) => `#${value}`;

// Anciens noms (kit v3) et le jeton v4 qui les porte.
const ANCIENS_NOMS: [string, string][] = [
  ["--bg", "var(--fond)"],
  ["--surface", "var(--carte)"],
  ["--surface-2", "var(--carte-2)"],
  ["--line", "var(--filet)"],
  ["--line-strong", "var(--filet-fort)"],
  ["--fg", "var(--encre)"],
  ["--fg-2", "var(--encre)"],
  ["--muted", "var(--encre-2)"],
  ["--faint", "var(--encre-3)"],
  ["--accent", "var(--action-texte)"],
  ["--accent-hover", "var(--action)"],
  ["--accent-soft", "var(--action-douce)"],
  ["--signal", "var(--erreur)"],
  ["--signal-soft", "var(--erreur-douce)"],
  ["--on-signal", "var(--sur-erreur)"],
  ["--success", "var(--action)"],
  ["--success-soft", "var(--action-douce)"],
  ["--warning", "var(--encre-2)"],
  ["--warning-soft", "var(--carte-2)"],
  ["--danger", "var(--erreur)"],
  ["--danger-soft", "var(--erreur-douce)"],
  ["--on-solid", "var(--sur-action)"],
  ["--ink", "var(--action)"],
  ["--ink-hover", "var(--action-appui)"],
  ["--on-ink", "var(--sur-action)"],
  ["--bande-connexion", "#0a1512"],
  ["--overlay-shadow", "var(--ombre-flottante)"],
  ["--backdrop", "var(--voile)"],
];

test("v4 : jour, soir de l'appareil, soir choisi et Soleil déclarent les mêmes jetons, dans le même ordre", () => {
  const reference = noms(JOUR);
  assert.ok(reference.length >= 30, `${reference.length} jetons`);
  for (const b of [SOIR, SOIR_CHOISI]) assert.deepEqual(noms(b), reference, b.prelude);
  assert.deepEqual(noms(SOLEIL), [...reference, "--trait-champ"]);
  // Le soir choisi est le soir de l'appareil, mot pour mot.
  assert.deepEqual(SOIR_CHOISI.declarations, SOIR.declarations);
});

test("v4 : valeurs de la maquette D, le jour et le soir", () => {
  for (const [name, jour, soir] of MAQUETTE) {
    assert.equal(valeur(JOUR, name), diese(jour), `jour ${name}`);
    assert.equal(valeur(SOIR, name), diese(soir), `soir ${name}`);
  }
  assert.equal(valeur(SOIR, "color-scheme"), "dark");
  assert.equal(valeur(SOLEIL, "color-scheme"), "light");
  assert.equal(valeur(SOLEIL, "--trait-champ"), "2px");
});

test("v4 : aucun bloc v4 n'atteint l'espace client (chacun exclut .vitrine ou exige la coque)", () => {
  for (const b of [JOUR, SOIR, SOIR_CHOISI, SOLEIL, SOLEIL_DOIGT, PLUS_CLAIR, PLUS_APPAREIL]) {
    assert.ok(/:not\(:has\([^)]*\.vitrine/.test(b.prelude) || b.prelude.includes(".coque"), b.prelude);
  }
  // Les jetons v4 ne sont posés nulle part ailleurs que dans ces blocs.
  const v4 = new Set(noms(JOUR));
  const ailleurs = blocks.filter((b) => ![JOUR, SOIR, SOIR_CHOISI, SOLEIL, PLUS_CLAIR, PLUS_APPAREIL].includes(b) && b.declarations.some(([n]) => v4.has(n) && !["--trait-champ", "--sorti", "--on-sorti"].includes(n)));
  assert.deepEqual(ailleurs.map((b) => b.prelude), []);
});

test("anciens écrans : :root garde les 28 anciens noms de couleur, branchés sur les jetons v4", () => {
  for (const [name, attendu] of ANCIENS_NOMS) assert.equal(valeur(ANCIENS, name), attendu, name);
  assert.deepEqual(
    ANCIENS.declarations.map(([n]) => n).filter((n) => ANCIENS_NOMS.some(([a]) => a === n)),
    ANCIENS_NOMS.map(([n]) => n),
  );
  // Chaque var() vise un jeton v4 du jour.
  const v4 = new Set(noms(JOUR));
  for (const [, attendu] of ANCIENS_NOMS) {
    const cible = /^var\((--[\w-]+)\)$/.exec(attendu)?.[1];
    if (cible) assert.ok(v4.has(cible), cible);
  }
});

test("Soleil et contraste accru : le jour renforcé, sans aucune taille ; tailles au doigt seulement", () => {
  const TAILLE = /^--(barre-pouce-|tab-bar-height|taille-petite|interligne-petite|control-h)/;
  for (const b of [SOLEIL, PLUS_CLAIR, PLUS_APPAREIL]) assert.deepEqual(b.declarations.filter(([name]) => TAILLE.test(name)), [], b.prelude);
  assert.deepEqual(PLUS_APPAREIL.declarations, PLUS_CLAIR.declarations);
  for (const [name, v] of PLUS_CLAIR.declarations) if (name !== "--trait-champ") assert.equal(v, valeur(SOLEIL, name), name);
  assert.deepEqual(SOLEIL_DOIGT.declarations, [
    ["--barre-pouce-h", "4rem"],
    ["--barre-pouce-principal-h", "5.5rem"],
  ]);
  assert.deepEqual(block(":root:has(.coque)", [COARSE]).declarations, [
    ["--taille-petite", "14px"],
    ["--interligne-petite", "20px"],
    ["--barre-pouce-h", "4rem"],
    ["--barre-pouce-principal-h", "4rem"],
  ]);
  assert.deepEqual(block(':root:has([data-barre-pouce="page"])', ["@media (width < 64rem)"]).declarations, [
    ["--barre-pouce-reserve", "calc(var(--barre-pouce-principal-h) + 1rem + 1px)"],
  ]);
  // Barre d'onglets : 3,5rem comme avant pour l'espace client, 4rem (6 + 52 + 6 px) dans la coque v4.
  assert.equal(valeur(ANCIENS, "--tab-bar-height"), "3.5rem");
  assert.equal(valeur(block(":root:has(.coque)"), "--tab-bar-height"), "4rem");
  // Jaune « sorti » : l'espace client garde les valeurs d'avant la v4.
  assert.equal(valeur(ANCIENS, "--sorti"), diese("fdd625"));
  assert.equal(valeur(ANCIENS, "--on-sorti"), diese("141638"));
});

test("ordre : jour, soir de l'appareil, soir choisi, Soleil, contraste accru, anciens noms, puis le bloc figé du client", () => {
  const order = [JOUR, SOIR, SOIR_CHOISI, SOLEIL, PLUS_CLAIR, PLUS_APPAREIL, ANCIENS, SOLEIL_DOIGT, FIGE].map((b) => b.start);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

// Contraste WCAG (sRGB) entre deux couleurs #rrggbb.
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contraste(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test("v4 : contrastes AA dans les trois thèmes (texte 4,5:1, bords de champ et anneau de focus 3:1)", () => {
  const TEXTE: [string, string][] = [
    ["--encre", "--fond"], ["--encre", "--carte"], ["--encre", "--carte-2"],
    ["--encre-2", "--fond"], ["--encre-2", "--carte"], ["--encre-2", "--carte-2"], ["--encre-2", "--presse-fond"], ["--encre-2", "--pastille-fond"],
    ["--encre-3", "--carte"], ["--encre-3", "--fond"],
    ["--sur-action", "--action"], ["--action-texte", "--carte"], ["--action-texte", "--action-douce"],
    ["--presse", "--presse-fond"], ["--erreur", "--carte"], ["--sur-erreur", "--erreur"],
    ["--fond", "--encre"], ["--message-lien", "--encre"], ["--encre-2", "--barre"], ["--sur-presse-point", "--presse-point"],
  ];
  // Anneaux : bleu sur la page et les cartes ; sur la bande du message de retour (fond --encre), l'anneau d'« Annuler » prend
  // --fond (le bleu du soir n'y donnerait que 2,27:1).
  const BORDS: [string, string][] = [["--filet-fort", "--carte"], ["--focus", "--fond"], ["--focus", "--carte"], ["--fond", "--encre"]];
  for (const b of [JOUR, SOIR, SOLEIL]) {
    const c = (n: string) => valeur(b, n) ?? "";
    for (const [t, f] of TEXTE) assert.ok(contraste(c(t), c(f)) >= 4.5, `${b.prelude} ${t} sur ${f} : ${contraste(c(t), c(f)).toFixed(2)}`);
    for (const [t, f] of BORDS) assert.ok(contraste(c(t), c(f)) >= 3, `${b.prelude} ${t} sur ${f} : ${contraste(c(t), c(f)).toFixed(2)}`);
  }
});

test("@theme inline : petit texte en variable, jaune sorti en couleur ; v4 : police, couleurs, tailles jamais sous 14 px", () => {
  const theme = block("@theme inline");
  assert.equal(valeur(theme, "--text-small"), "var(--taille-petite)");
  assert.equal(valeur(theme, "--text-small--line-height"), "var(--interligne-petite)");
  assert.equal(valeur(theme, "--color-sorti"), "var(--sorti)");
  assert.equal(valeur(theme, "--color-on-sorti"), "var(--on-sorti)");
  // L'espace client garde Instrument Sans (font-sans) ; la coque v4 lit Figtree (font-app).
  assert.match(valeur(theme, "--font-sans") ?? "", /^var\(--font-instrument\)/);
  assert.match(valeur(theme, "--font-app") ?? "", /^var\(--font-figtree\)/);
  for (const name of noms(JOUR)) {
    if (/^--(ombre|lueur|voile|trait-champ|sorti|on-sorti)/.test(name)) continue;
    assert.equal(valeur(theme, `--color-${name.slice(2)}`), `var(${name})`, name);
  }
  for (const taille of ["titre", "phrase", "titre-panneau", "titre-carte", "bouton", "courant", "second"]) {
    const px = parseFloat(valeur(theme, `--text-${taille}`) ?? "0");
    assert.ok(px >= 14, `--text-${taille} : ${px}px`);
  }
  assert.equal(valeur(theme, "--text-courant"), "16px");
  assert.equal(valeur(theme, "--text-second"), "14px");
});

test("utilitaires biffure, barrage et a-verifier ; chemin du barrage sans segment parasite", () => {
  const biffure = block("@utility biffure");
  const barrage = block("@utility barrage");
  const aVerifier = block("@utility a-verifier");
  assert.equal(valeur(biffure, "background-color"), "var(--sorti)");
  assert.equal(valeur(biffure, "box-shadow"), "inset 0 0 0 1px var(--on-sorti)");
  assert.equal(valeur(barrage, "background-color"), "var(--danger)");
  assert.match(valeur(barrage, "background-image") ?? "", /d='M-2 6l4 4M0 0l8 8M6-2l4 4'/);
  assert.equal(valeur(barrage, "background-size"), "8px 8px");
  assert.equal(valeur(aVerifier, "border"), "1px dashed var(--accent)");
  assert.equal(valeur(aVerifier, "background-color"), "var(--warning-soft)");
});

test("liens de pièces soulignés dans la coque ; flèche des listes sans média interne", () => {
  assert.equal(css.split(":where(.coque) a.text-accent").length - 1, 1);
  assert.deepEqual(block("@utility select-chevron").declarations.map(([name]) => name), ["background-image"]);
  assert.match(valeur(block("@utility select-chevron"), "background-image") ?? "", /stroke='%2345534f'/);
});

test("ScoreBars : vides en bg-line (jamais line-strong) ; sur l'encre, pleines en on-ink", () => {
  for (const sur of ["surface", "encre"] as const) {
    for (const forme of ["colonnes", "rangee"] as const) {
      for (const score of [0, 1, 2, 3]) {
        const html = renderToStaticMarkup(createElement(ScoreBars, { score, sur, forme }));
        assert.doesNotMatch(html, /bg-line-strong/, `${sur} ${forme} ${score}`);
        const full = (html.match(sur === "encre" ? /bg-on-ink(?!\/)/g : /bg-accent/g) ?? []).length;
        assert.equal(full, Math.min(score, 3), `${sur} ${forme} ${score}`);
      }
    }
  }
  assert.match(renderToStaticMarkup(createElement(ScoreBars, { score: 1 })), /bg-line(?!-)/);
  assert.match(renderToStaticMarkup(createElement(ScoreBars, { score: 1, sur: "encre" })), /bg-on-ink\/30/);
});

test("Bande : le gagné en double trait vert, jamais la forme du rouge plein (daltonisme)", () => {
  const bande = (ton: Parameters<typeof Bande>[0]["ton"]) => renderToStaticMarkup(createElement(Bande, { ton }));
  assert.match(bande("gagne"), /w-\[5px\] border-x-2 border-success/);
  assert.doesNotMatch(bande("gagne"), /bg-success/);
  assert.match(bande("plein"), /w-\[5px\] bg-signa[l]/);
  assert.equal(bande("aucune"), "");
});
