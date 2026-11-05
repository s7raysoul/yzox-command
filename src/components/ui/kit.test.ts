import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { avancementDe } from "@/offers/avancement";
import { Avancement } from "./avancement";
import { Bande } from "./bande";
import { Cote } from "./cote";
import { Deadline } from "./deadline";
import { Metre } from "./metre";
import { Mur } from "./mur";
import { ScoreBars } from "./score";

// Jetons et utilitaires de la mise en couleur (v3.4, § 2.1 et § 2.3.1 du cahier) : le test lit globals.css ; ScoreBars,
// Deadline, Avancement, Cote, Mètre, Bande et Mur sont rendus (règle du rouge, lexique du § 6.4, formes qui tiennent en Soleil).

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

const B1 = block(":root");
const B3 = block(':root:not(:has(.coque[data-theme="clair"], .vitrine))', [DARK]);
const B4 = block(':root:has(.coque[data-theme="sombre"])');
const B5 = block(":root:has(.coque[data-soleil])");
const B6 = block(":root:has(.coque[data-soleil])", [COARSE]);
const B7A = block(':root:has(.coque[data-theme="clair"])', [MORE]);
const B7B = block(':root:has(.coque[data-theme="appareil"])', [MORE_LIGHT]);
const FIGE = block(":root:has(.vitrine):not(:has(.coque))");

// Colonnes du § 2.1.1, dans l'ordre du tableau : jeton, clair (« le tirage »), sombre (« la nuit »). Les couleurs sont écrites
// sans dièse (diese() le remet) : le contrôle n° 11 du § 14.1 n'admet aucune couleur en dur sous src/components.
const COULEURS: [string, string, string][] = [
  ["--bg", "fafafc", "0e0f13"],
  ["--surface", "ffffff", "25272f"],
  ["--surface-2", "f0f1fd", "2f323b"],
  ["--line", "d2d4e7", "3e414d"],
  ["--line-strong", "8a8fb7", "767a8c"],
  ["--fg", "141638", "eceef8"],
  ["--fg-2", "363864", "c9cce0"],
  ["--muted", "565a82", "a7abc6"],
  ["--faint", "8386a8", "80859f"],
  ["--accent", "48449c", "b3b6fd"],
  ["--accent-hover", "393289", "c9ccff"],
  ["--accent-soft", "eaebfe", "363a66"],
  ["--signal", "c31214", "ff6f64"],
  ["--signal-soft", "ffd4d1", "4a2229"],
  ["--on-signal", "ffffff", "0e1017"],
  ["--sorti", "fdd625", "c9aa36"],
  ["--on-sorti", "141638", "0e1017"],
  ["--success", "0b6e37", "7bdba3"],
  ["--success-soft", "dcf1e2", "1b3727"],
  ["--warning", "363864", "c9cce0"],
  ["--warning-soft", "f0f1fd", "2f323b"],
  ["--danger", "c31214", "ff6f64"],
  ["--danger-soft", "ffd4d1", "4a2229"],
  ["--on-solid", "ffffff", "0e1017"],
  ["--ink", "141638", "c5c9ee"],
  ["--ink-hover", "292a57", "d9dcf5"],
  ["--on-ink", "ffffff", "0e1017"],
  ["--bande-connexion", "141638", "141638"],
  ["--overlay-shadow", "0 16px 40px -12px rgba(20, 22, 56, 0.28)", "0 16px 40px -12px rgba(0, 0, 0, 0.6)"],
  ["--backdrop", "rgba(20, 22, 56, 0.34)", "rgba(0, 0, 0, 0.55)"],
];
// Soleil : le clair, renforcé sur ces cinq jetons (bloc 5, et bloc 7 à l'identique).
const SOLEIL: Record<string, string> = { "--bg": "ffffff", "--line": "8a8fb7", "--line-strong": "141638", "--muted": "363864", "--faint": "565a82" };
const diese = (value: string) => (/^[0-9a-f]{6}$/.test(value) ? `#${value}` : value);
const NOMS = COULEURS.map(([name]) => name);
// Seule latitude du lot 2 (décision 8) : le filet clair peut monter de d2d4e7 jusqu'à c5c8e0, canal par canal.
const canaux = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function lineAdmis(value: string | undefined) {
  if (!value || !/^#[0-9a-f]{6}$/.test(value)) return false;
  const [lo, hi, v] = [canaux(diese("c5c8e0")), canaux(diese("d2d4e7")), canaux(value)];
  return v.every((c, i) => c >= lo[i] && c <= hi[i]);
}

const couleursDe = (b: CssBlock) => b.declarations.filter(([name]) => NOMS.includes(name));
const valeur = (b: CssBlock, name: string) => b.declarations.find(([n]) => n === name)?.[1];

test("blocs 1, 3, 4, 5 et 7 : chacun déclare les 30 jetons de couleur, une fois, dans l'ordre du tableau", () => {
  assert.equal(COULEURS.length, 30);
  for (const b of [B1, B3, B4, B5, B7A, B7B]) {
    assert.deepEqual(
      couleursDe(b).map(([name]) => name),
      NOMS,
      b.prelude,
    );
  }
});

test("bloc 1 : valeurs de la colonne « Clair » ; blocs 3 et 4 : valeurs de la colonne « Sombre »", () => {
  for (const [name, clair, sombre] of COULEURS) {
    if (name === "--line") assert.ok(lineAdmis(valeur(B1, name)), `--line clair ${valeur(B1, name)}`);
    else assert.equal(valeur(B1, name), diese(clair), name);
    assert.equal(valeur(B3, name), diese(sombre), `bloc 3 ${name}`);
    assert.equal(valeur(B4, name), diese(sombre), `bloc 4 ${name}`);
  }
  assert.equal(valeur(B1, "color-scheme"), "light");
  assert.equal(valeur(B3, "color-scheme"), "dark");
  assert.equal(valeur(B4, "color-scheme"), "dark");
});

test("Soleil (bloc 5) et contraste accru (bloc 7) : le clair renforcé, mêmes déclarations, trait des champs à 2 px", () => {
  for (const [name, clair] of COULEURS) {
    const attendu = SOLEIL[name] ? diese(SOLEIL[name]) : name === "--line" ? valeur(B1, "--line") : diese(clair);
    assert.equal(valeur(B5, name), attendu, name);
  }
  assert.equal(valeur(B5, "--trait-champ"), "2px");
  assert.equal(valeur(B5, "color-scheme"), "light");
  assert.deepEqual(B7A.declarations, B5.declarations);
  assert.deepEqual(B7B.declarations, B5.declarations);
});

test("tailles : jamais dans les blocs de couleur de Soleil ni du contraste accru ; au doigt seulement (bloc 6)", () => {
  const TAILLE = /^--(barre-pouce-|tab-bar-height|taille-petite|interligne-petite|control-h)/;
  for (const b of [B5, B7A, B7B]) assert.deepEqual(b.declarations.filter(([name]) => TAILLE.test(name)), [], b.prelude);
  assert.deepEqual(B6.declarations, [
    ["--barre-pouce-h", "4rem"],
    ["--barre-pouce-principal-h", "5.5rem"],
    ["--tab-bar-height", "4rem"],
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
});

test("ordre : nuit de l'appareil, nuit choisie, Soleil, contraste accru, puis le bloc figé de l'espace client", () => {
  const order = [B1, B3, B4, B5, B6, B7A, B7B, FIGE].map((b) => b.start);
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test("@theme inline : petit texte en variable, jaune sorti en couleur", () => {
  const theme = block("@theme inline");
  assert.equal(valeur(theme, "--text-small"), "var(--taille-petite)");
  assert.equal(valeur(theme, "--text-small--line-height"), "var(--interligne-petite)");
  assert.equal(valeur(theme, "--color-sorti"), "var(--sorti)");
  assert.equal(valeur(theme, "--color-on-sorti"), "var(--on-sorti)");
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
  assert.match(valeur(block("@utility select-chevron"), "background-image") ?? "", /stroke='%23565a82'/);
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

// Règle du rouge (arbitrage 1) et lexique du § 6.4, sur le rendu du kit, le lundi 2 novembre 2026. Les expressions du rouge
// s'écrivent « signa[l] », « dange[r] » pour ne pas se trouver elles-mêmes (garde-fou du rouge permis, § 14.2 n° 7).
const TODAY = "2026-11-02";
const deadline = (props: Parameters<typeof Deadline>[0]) => renderToStaticMarkup(createElement(Deadline, { today: TODAY, ...props }));
/** Texte vu à l'écran : texte lu (sr-only) et balises retirées (l'info-bulle avec), entités rendues, blancs ramenés à une espace. */
const vu = (html: string) =>
  html
    .replace(/<span class="sr-only">[^<]*<\/span>/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

test("Deadline : une fenêtre passée sort du dossier en jaune biffé, le libellé du passé dans la pastille, rien devant", () => {
  const html = deadline({ date: "2026-10-30", label: "Fin d'enquête", passe: "Enquête close" });
  assert.equal(vu(html), "Enquête close le 30 oct.");
  assert.match(html, /bg-sorti/);
  assert.match(html, /ring-on-sorti/);
  assert.match(html, /biffure/);
  assert.doesNotMatch(html, /bg-signa[l]/);
  // « Fin d'enquête » reste dans l'info-bulle seulement.
  assert.match(html, /title="Fin d&#x27;enquête : /);
  assert.equal(vu(deadline({ date: "2026-10-30", label: "Délai d'offre", passe: "Délai d'offre passé" })), "Délai d'offre passé le 30 oct.");
  assert.equal(vu(deadline({ date: "2026-10-30" })), "Fermé le 30 oct.");
});

test("Deadline : une prochaine action passée est « En retard », en rouge, jamais sortie", () => {
  const html = deadline({ date: "2026-10-30", label: "Prochaine action", kind: "action", showDate: true });
  assert.equal(vu(html), "Prochaine action En retard prévue le 30 oct.");
  assert.match(html, /bg-signa[l] text-on-signal/);
  assert.doesNotMatch(html, /bg-sorti|biffure/);
  assert.equal(vu(deadline({ date: "2026-10-30", label: "Prochaine action", kind: "action" })), "Prochaine action En retard");
});

test("Deadline : le rouge le jour même seulement ; de demain à J-7 un contour d'encre ; plus loin la date courte", () => {
  for (const kind of ["fenetre", "action"] as const) {
    const jour = deadline({ date: TODAY, label: "Fin d'enquête", kind });
    assert.equal(vu(jour), "Fin d'enquête Aujourd'hui", kind);
    assert.match(jour, /bg-signa[l] text-on-signal/, kind);
    for (let n = 1; n <= 7; n++) {
      const html = deadline({ date: `2026-11-0${2 + n}`, kind });
      assert.doesNotMatch(html, /bg-signa[l]|ring-signa[l]|text-signa[l]/, `${kind} J-${n}`);
      assert.match(html, /ring-1 ring-inset ring-ink/, `${kind} J-${n}`);
      assert.equal(vu(html), n === 1 ? "Demain" : `J-${n}`, `${kind} J-${n}`);
    }
    const loin = deadline({ date: "2026-11-10", kind });
    assert.equal(vu(loin), "10 nov.", kind);
    assert.doesNotMatch(loin, /bg-signa[l]|ring-ink|rounded-full/, kind);
  }
  assert.equal(vu(deadline({ date: "2026-11-05", showDate: true })), "J-3 5 nov.");
});

test("Deadline : l'heure le jour même et la veille, jamais un minuit par défaut", () => {
  // 11 h 30 à Zurich (heure d'hiver, UTC+1).
  assert.equal(vu(deadline({ date: "2026-11-02T10:30:00Z", label: "Délai d'offre" })), "Délai d'offre Aujourd'hui 11 h 30");
  assert.equal(vu(deadline({ date: "2026-11-03T11:00:00Z" })), "Demain 12 h");
  // Minuit à Zurich le 3 novembre : « Demain », sans heure.
  assert.equal(vu(deadline({ date: "2026-11-02T23:00:00Z" })), "Demain");
});

test("Avancement : l'étape lue, franchies à l'encre, la suivante cerclée d'encre et plus haute, signé en vert, perdu biffé", () => {
  const rendu = (a: Parameters<typeof Avancement>[0]) => renderToStaticMarkup(createElement(Avancement, a));
  const compte = (html: string, re: RegExp) => (html.match(re) ?? []).length;
  // La case en cours : seule à h-3 (les autres h-2), contour d'encre de 2 px ; la forme tient en Soleil (line-strong = encre).
  const EN_COURS = /-my-0\.5 h-3 bg-surface ring-2 ring-inset ring-ink/g;

  const envoi = rendu(avancementDe("devis", "envoi"));
  assert.match(envoi, /aria-label="Étape 4 sur 5 : devis envoyé"/);
  assert.equal(compte(envoi, /w-6/g), 5);
  assert.equal(compte(envoi, /h-3/g), 1);
  assert.equal(compte(envoi, EN_COURS), 1);
  assert.equal(compte(envoi, /h-2/g), 4);
  assert.equal(compte(envoi, /bg-ink/g), 4);
  assert.equal(compte(envoi, /ring-2 ring-inset ring-ink/g), 1);
  assert.equal(vu(envoi), "Devis envoyé");

  const devis = rendu(avancementDe(null, "devis"));
  assert.match(devis, /aria-label="Étape 1 sur 3 : devis envoyé"/);
  assert.equal(compte(devis, /w-6/g), 3);
  assert.equal(compte(devis, /h-3/g), 1);
  assert.equal(compte(devis, EN_COURS), 1);
  assert.equal(compte(devis, /bg-ink/g), 1);
  assert.equal(compte(devis, /ring-line-strong/g), 1);

  // Une affaire perdue : toutes les cases biffées, aucune « en cours », et aucun numéro d'étape lu (aucune n'est franchie).
  const perdu = rendu(avancementDe("perdu", "envoi"));
  assert.match(perdu, /aria-label="Affaire perdue"/);
  assert.doesNotMatch(perdu, /Étape/);
  assert.equal(compte(perdu, /biffure/g), 5);
  assert.doesNotMatch(perdu, /bg-ink|ring-2|h-3/);
  assert.match(rendu(avancementDe("perdu", "devis")), /aria-label="Affaire perdue"/);

  const signe = rendu(avancementDe("gagne", "devis"));
  assert.match(signe, /aria-label="Étape 3 sur 3 : signé"/);
  assert.equal(compte(signe, /bg-success/g), 3);
  assert.doesNotMatch(signe, /h-3/);
  assert.match(signe, /<svg[^>]*text-success/);
  assert.equal(vu(signe), "Signé");
  assert.doesNotMatch(signe + perdu + envoi + devis, /bg-signa[l]|bg-dange[r]/);
});

test("Mètre : la case en cours plus haute que les autres (marges négatives : la rangée garde sa hauteur), jamais rouge", () => {
  const rendu = (size: "lg" | "sm") => renderToStaticMarkup(createElement(Metre, { target: 5, segments: ["garder", "ecarter"], size }));
  const lg = rendu("lg");
  assert.equal((lg.match(/-my-0\.5 h-4 bg-surface ring-2 ring-inset ring-ink/g) ?? []).length, 1);
  assert.equal((lg.match(/h-3/g) ?? []).length, 4);
  assert.doesNotMatch(lg, /h-3[^"]*h-4|h-4[^"]*h-3/);
  const sm = rendu("sm");
  assert.equal((sm.match(/-my-0\.5 h-2\.5 bg-surface ring-2 ring-inset ring-ink/g) ?? []).length, 1);
  assert.equal((sm.match(/h-1\.5/g) ?? []).length, 4);
  // Sans case en cours (accueil, current=false) : toutes à la même hauteur.
  const sansCours = renderToStaticMarkup(createElement(Metre, { target: 5, segments: ["garder"], current: false }));
  assert.doesNotMatch(sansCours, /-my-0\.5|ring-2/);
  assert.doesNotMatch(lg + sm, /bg-signa[l]/);
});

test("Cote : le repère est un point d'encre cerclé ; rouge le seul jour de l'échéance", () => {
  const cote = (end: string, size: "md" | "sm" = "sm") =>
    renderToStaticMarkup(createElement(Cote, { start: "2026-10-20", end, endLabel: "Fin d'enquête", today: TODAY, size }));
  for (const end of ["2026-11-03", "2026-11-09", "2026-11-20"]) {
    for (const size of ["md", "sm"] as const) {
      const html = cote(end, size);
      assert.match(html, /rounded-full ring-2 bg-ink ring-surface/, `${end} ${size}`);
      assert.doesNotMatch(html.replace(/<div class="mt-1\.5[\s\S]*$/, ""), /bg-signa[l]/, `${end} ${size}`);
    }
  }
  const jour = cote(TODAY);
  assert.match(jour, /rounded-full ring-2 bg-signa[l] ring-ink/);
  assert.doesNotMatch(jour, /bg-ink ring-surface/);
  // Fin dépassée : carré biffé, ni point d'encre ni rouge.
  const passe = cote("2026-10-30");
  assert.match(passe, /biffure/);
  assert.doesNotMatch(passe, /bg-signa[l]|bg-ink ring-surface/);
});

test("Bande : le gagné en double trait vert, jamais la forme du rouge plein (daltonisme)", () => {
  const bande = (ton: Parameters<typeof Bande>[0]["ton"]) => renderToStaticMarkup(createElement(Bande, { ton }));
  assert.match(bande("gagne"), /w-\[5px\] border-x-2 border-success/);
  assert.doesNotMatch(bande("gagne"), /bg-success/);
  assert.match(bande("plein"), /w-\[5px\] bg-signa[l]/);
  assert.equal(bande("aucune"), "");
});

test("Mur : les mois sans gain en filets line, jamais line-strong (l'encre en Soleil, plus lourde que les gains)", () => {
  const html = renderToStaticMarkup(createElement(Mur, { rows: [{ months: [1, 2, 3], label: "janv. à mars" }] }));
  assert.equal((html.match(/h-0\.5 bg-line"/g) ?? []).length, 3);
  assert.doesNotMatch(html, /bg-line-strong/);
});
