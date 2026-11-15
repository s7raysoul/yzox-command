import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";

// Garde-fous de fin de version (v3.4, § 14 du cahier) : les contrôles grep du § 14.1 et les règles du rouge, en JavaScript.
// Lancés par pnpm test : ils gardent les règles après la version ; GARDE_FOUS=0 les saute pendant une construction à plusieurs
// lots en parallèle. Les expressions sont écrites pour ne pas se trouver elles-mêmes (« [ ] », « [s] ») : les grep du shell
// restent justes.

const skip = process.env.GARDE_FOUS === "0";
const ROOT = process.cwd();
const SELF = "src/garde-fous.test.ts";

function walk(dir: string): string[] {
  const abs = join(ROOT, dir);
  try {
    if (!statSync(abs).isDirectory()) return [dir];
  } catch {
    return [];
  }
  return readdirSync(abs, { withFileTypes: true }).flatMap((entry) => {
    const path = join(abs, entry.name);
    return entry.isDirectory() ? walk(relative(ROOT, path)) : [relative(ROOT, path).split(sep).join("/")];
  });
}

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const files = (dirs: string[], filter: (path: string) => boolean = () => true) =>
  dirs.flatMap(walk).filter((path) => path !== SELF && filter(path));
const tsx = (path: string) => path.endsWith(".tsx");
const tsOrTsx = (path: string) => /\.tsx?$/.test(path);
const notTest = (path: string) => !path.includes(".test.");

/** Lignes « fichier:n° : texte » qui vérifient re (comme grep -n), sauf celles que skipLine écarte. */
function grep(paths: string[], re: RegExp, skipLine?: (line: string) => boolean): string[] {
  return paths.flatMap((path) =>
    read(path)
      .split("\n")
      .flatMap((line, index) => (re.test(line) && !skipLine?.(line) ? [`${path}:${index + 1}: ${line.trim()}`] : [])),
  );
}

test("§ 14.1 n° 1 : « Garder » partout, ni « On y va » ni « On répond » hors commentaire", { skip }, () => {
  assert.deepEqual(grep(files(["src/app", "src/components"], tsx), /On[ ]y va|On[ ]répond/, (line) => /^\s*(\/\/|\/?\*|\{\/\*)/.test(line)), []);
});

test("§ 14.1 n° 2 : « Fin d'enquête aujourd'hui », jamais « Ferme » seul", { skip }, () => {
  assert.deepEqual(grep(files(["src"]), /Ferme[ ]aujourd'hui|Ferme[ ]demain|"Ferm[e]"/), []);
});

test("§ 14.1 n° 3 : aucune variante dark: dans la coque ni le kit", { skip }, () => {
  assert.deepEqual(grep(files(["src/app/(app)", "src/components"]), /(^|[^A-Za-z0-9_-])dar[k]:/), []);
});

test("§ 14.1 n° 4 : le vert n'est jamais un bouton", { skip }, () => {
  assert.deepEqual(grep(files(["src"]), /variant=\{?"succes[s]"|variant:[ ]"success"/), []);
});

test("§ 14.1 n° 5 : jamais le texte rouge sur le lavis des trous", { skip }, () => {
  assert.deepEqual(grep(files(["src"]), /bg-signal-sof[t][^"]*text-on-signal|text-on-signal[^"]*bg-signal-sof[t]/), []);
});

test("§ 14.1 n° 6 : le jaune sorti est toujours cerclé d'encre", { skip }, () => {
  assert.deepEqual(grep(files(["src"], tsOrTsx), /bg-sort[i]([ "`]|$)/, (line) => line.includes("ring-on-sorti")), []);
});

test("§ 14.1 n° 7 : TRI_BATCH défini une seule fois, dans src/triage/config.ts", { skip }, () => {
  assert.deepEqual(
    grep(files(["src"]), /export[ ]const TRI_BATCH/).map((line) => line.split(":")[0]),
    ["src/triage/config.ts"],
  );
});

test("§ 14.1 n° 8 : le lavis rouge (signal-soft) seulement sur les trous de la lettre", { skip }, () => {
  assert.deepEqual(
    [...new Set(grep(files(["src"], (path) => tsOrTsx(path) && notTest(path)), /signal-sof[t]/).map((line) => line.split(":")[0]))],
    ["src/app/(app)/(coque)/projets/[id]/offre/[companyId]/trous.tsx"],
  );
});

test("§ 14.1 n° 9 et 10 : « Délai d'offre », et le passé dit par l'échelle du temps", { skip }, () => {
  assert.deepEqual(grep(files(["src"]), /Remise[ ]des offres/), []);
  assert.deepEqual(grep(files(["src"], tsOrTsx), /Dépass[é]/), []);
});

test("§ 14.1 n° 13 et 14 : ni points d'étape du Suivi ni icônes teintées de l'accueil", { skip }, () => {
  assert.deepEqual(grep(files(["src"]), /STAGE_DOT[S]/), []);
  assert.deepEqual(grep(files(["src"]), /geste-ico[n]/), []);
});

test("§ 14.1 n° 20 : aucun emploi brut de warning hors du kit", { skip }, () => {
  assert.deepEqual(
    grep(files(["src/app/(app)", "src/offers", "src/documents"]), /(text-warnin[g]|bg-warning-sof[t]|bg-warnin[g]|marker:text-warnin[g])\b/),
    [],
  );
});

test("§ 14.1 n° 21 : lexique des décisions (« Plus tard », « Délai d'offre », « après la fin d'enquête »)", { skip }, () => {
  assert.deepEqual(grep(files(["src"], (path) => tsOrTsx(path) && notTest(path)), /Offres[ ]à rendre|Reporter[ ]les|après[ ]l'enquête/), []);
});

test("§ 14.2 n° 2 : chaque classe bg-sorti est cerclée d'encre (ring-on-sorti) ou est un biffure", { skip }, () => {
  const found: string[] = [];
  for (const path of files(["src"], (p) => tsOrTsx(p) && notTest(p))) {
    for (const match of read(path).matchAll(/"([^"\n]*)"|`([^`]*)`/g)) {
      const tokens = (match[1] ?? match[2]).split(/\s+/);
      if (tokens.includes("bg-sorti") && !tokens.includes("ring-on-sorti") && !tokens.includes("biffure")) found.push(`${path} : ${match[0]}`);
    }
  }
  assert.deepEqual(found, []);
});

test("§ 14.2 n° 3 : aucun montant teint (Montant sans text-signal, text-success, text-danger ni text-warning)", { skip }, () => {
  const found: string[] = [];
  for (const path of files(["src/app/(app)"], tsx)) {
    for (const [element] of read(path).matchAll(/<Montant\b[\s\S]*?\/>/g)) {
      if (/\btext-(signal|success|danger|warning)\b/.test(element)) found.push(`${path} : ${element.replace(/\s+/g, " ")}`);
    }
  }
  assert.deepEqual(found, []);
});

test("§ 14.2 n° 4 : les tons de l'accueil ont leurs noms de la v3.4", { skip }, () => {
  assert.doesNotMatch(read("src/today/rules.ts"), /tone: "(signal|success|warning|danger|neutral|exige|aujourdhui)"/);
});

test("§ 14.2 n° 5 : « Ensuite » n'a pas de bouton principal", { skip }, () => {
  assert.doesNotMatch(read("src/app/(app)/(coque)/_accueil/geste-row.tsx"), /variant="primary"/);
});

test("§ 14.2 n° 6 : la coque n'importe jamais le kit figé de la vitrine", { skip }, () => {
  assert.deepEqual(grep(files(["src/app/(app)"], tsOrTsx), /@\/app\/devis\/accepter\/\[token\]\/vitrine-ki[t]/), []);
});

// Décision 3 : le rouge plein marque aujourd'hui, les compteurs, les trous et les erreurs. Une entrée de plus demande l'accord
// du chef de projet. Intégration : la carte du Tri (bandeau « Fin d'enquête aujourd'hui », § 8.3 et arbitrage 1) et le point
// d'enregistrement de la dictée (inchangé depuis la v3.3, figé avec l'espace client par le § 2.2), à acter par le chef de projet.
const ROUGE_PERMIS = [
  /^src\/components\/ui\/(badge|deadline|bande|cote|dictation-button)\.tsx$/,
  /^src\/app\/\(app\)\/\(coque\)\/agenda\/agenda-days\.tsx$/,
  /^src\/app\/\(app\)\/\(coque\)\/a-valider\/[^/]+$/,
  /^src\/app\/\(app\)\/\(coque\)\/projets\/\[id\]\/offre\/\[companyId\]\/trous\.tsx$/,
  /^src\/app\/\(app\)\/\(coque\)\/tri\/triage-card\.tsx$/,
];

test("§ 14.2 n° 7 : le rouge plein seulement dans les fichiers permis (§ 14.1 n° 23)", { skip }, () => {
  // badgeClass("signal") pose bg-signal sans l'écrire : compté aussi.
  const rouge = /bg-signal([^-]|$)|ring-signa[l]|text-signa[l]|bg-dange[r]|tone="signa[l]"|tone: "signa[l]"|badgeClass\(\s*"signa[l]"/m;
  const found = files(["src/app/(app)", "src/components", "src/today"])
    .filter((path) => rouge.test(read(path)))
    .filter((path) => !ROUGE_PERMIS.some((re) => re.test(path)));
  assert.deepEqual(found, []);
});

// v3.5 « Pour quelle entreprise » (§ 12.2 du cahier) : le choix de l'entreprise est un cookie de l'appareil, lu à un seul
// endroit ; les listes ne l'écrivent jamais dans leurs liens ; les décomptes du jour le reçoivent ; l'icône compte toutes les
// entreprises et « Ailleurs » se calcule clé par clé. Mêmes conventions que plus haut : rien ne se trouve soi-même.

/** Texte d'un appel, de son nom à sa parenthèse fermante : les arguments peuvent tenir sur plusieurs lignes. */
function appel(source: string, start: number): string {
  let depth = 0;
  for (let i = source.indexOf("(", start); i >= 0 && i < source.length; i++) {
    if (source[i] === "(") depth++;
    else if (source[i] === ")" && --depth === 0) return source.slice(start, i + 1);
  }
  return source.slice(start);
}

test("v3.5 n° 1 : le nom du cookie du choix n'est écrit que dans src/companies/choix.ts", { skip }, () => {
  // choix.test.ts compare la constante à une chaîne assemblée : la seule chaîne écrite est celle de la constante.
  assert.deepEqual(
    grep(files(["src"]), /["']yzox-entrepris[e]["']/).map((line) => line.split(":")[0]),
    ["src/companies/choix.ts"],
  );
});

test("v3.5 n° 2 : le cookie du choix n'est lu que par src/companies/choix-serveur.ts", { skip }, () => {
  const sources = files(["src"], tsOrTsx);
  const nom = /\bCOOKIE_ENTREPRIS[E]\b/;
  // Le nom circule entre le module pur, le module serveur, l'action et le test du module pur (§ 12.1 n° 2), nulle part ailleurs.
  assert.deepEqual(
    sources.filter((path) => nom.test(read(path))).sort(),
    ["src/app/(app)/shell/entreprise-actions.ts", "src/companies/choix-serveur.ts", "src/companies/choix.test.ts", "src/companies/choix.ts"],
  );
  const importeCookies = /import\s*\{[^}]*\bcookies\b[^}]*\}\s*from\s*["']next\/headers["']/;
  assert.deepEqual(
    sources.filter((path) => importeCookies.test(read(path)) && nom.test(read(path))).sort(),
    ["src/app/(app)/shell/entreprise-actions.ts", "src/companies/choix-serveur.ts"],
  );
  // L'action pose et efface le cookie, elle ne le lit jamais : la seule lecture est celle de choix-serveur.ts.
  assert.deepEqual(grep(["src/app/(app)/shell/entreprise-actions.ts"], /\.get(All)?\(/), []);
});

test("v3.5 n° 3 : Projets, Carte et Suivi n'ont plus d'onglets d'entreprise et n'ajoutent jamais entreprise=", { skip }, () => {
  assert.deepEqual(grep(files(["src/app"]), /label="Filtrer par entrepris[e]"/), []);
  // Le lien d'origine se garde par la valeur lue de l'adresse (lien) ; « Voir toutes les entreprises » écrit LIEN_TOUTES.
  const listes = [
    "src/app/(app)/(coque)/projets/page.tsx",
    "src/app/(app)/(coque)/projets/project-filters.tsx",
    "src/app/(app)/(coque)/carte/page.tsx",
    "src/app/(app)/(coque)/carte/map-filters.tsx",
    "src/app/(app)/(coque)/carte/top-communes.tsx",
    "src/app/(app)/(coque)/suivi/page.tsx",
  ];
  assert.deepEqual(
    grep(listes, /set\("entrepris[e]", entreprise\)|entrepris[e]: company\?\.id|entrepris[e]: c\.id|entrepris[e]=\$\{/),
    [],
  );
});

test("v3.5 n° 4 : les fonctions du plan du jour sont appelées avec p_company", { skip }, () => {
  const rpc = /rpc\("day_(count[s]|gesture[s]|stake[s])"/;
  assert.deepEqual(
    grep(files(["src"]), rpc).map((line) => line.split(":")[0]),
    ["src/today/plan.ts", "src/today/plan.ts", "src/today/plan.ts"],
  );
  // Sans p_company, l'accueil et les pastilles compteraient toutes les entreprises sous le sceau de l'une d'elles.
  const plan = read("src/today/plan.ts");
  const sans = [...plan.matchAll(new RegExp(rpc.source, "g"))].map((m) => appel(plan, m.index)).filter((call) => !call.includes("p_company"));
  assert.deepEqual(sans, []);
});

test("v3.5 n° 5 : l'icône de l'application compte toutes les entreprises", { skip }, () => {
  const layout = read("src/app/(app)/layout.tsx");
  const toutes = "toutes?.gestures ?? ";
  // L'alerte du matin part pour l'équipe, sans cookie : le badge que la coque repose doit dire le même nombre qu'elle.
  assert.ok(layout.includes(toutes), `layout.tsx doit passer à AppBadge ${toutes}…`);
  const badges = layout.match(/<AppBadge\b[^>]*\/>/g) ?? [];
  assert.equal(badges.length, 1);
  if (!badges[0].includes(toutes)) {
    // Le badge lit un champ des décomptes de la mise en page : ce champ n'est rempli que par l'expression de toutes (ou 0).
    const champ = /count=\{\w+\.(\w+)\}/.exec(badges[0])?.[1] ?? "";
    const remplit = layout.split("\n").filter((line) => champ && new RegExp(`\\b${champ}:\\s`).test(line));
    assert.ok(remplit.some((line) => line.includes(toutes)), `${badges[0]} doit lire un champ rempli par ${toutes}…`);
    assert.deepEqual(remplit.filter((line) => !line.includes(toutes) && !new RegExp(`\\b${champ}:\\s*0\\b`).test(line)), []);
  }
  // Aucun autre emploi : seuls restent le zéro d'un échec des décomptes et le badge lui-même.
  assert.deepEqual(
    layout.split("\n").filter((line) => /\bgesture[s]\b/.test(line) && !line.includes(toutes) && !/\bgestures: 0\b/.test(line) && !/<AppBadge\b/.test(line)),
    [],
  );
});

test("v3.5 n° 6 : aucune couleur d'entreprise", { skip }, () => {
  // Une entreprise se distingue par son sceau et sa matière ; le filtre actif se dit à l'encre, jamais par une teinte.
  const choix = ["src/app/(app)/shell/entreprise-choix.tsx", "src/companies/choix.ts", "src/companies/choix-serveur.ts"];
  assert.deepEqual(
    grep(choix, /brand_colo[r]|brandColo[r]|--maiso[n]|--vitrine-bran[d]|vitrineStyl[e]|#[0-9a-fA-F]{6}\b|\b(rgb|hsl|oklch)a?\(|\bcolo[r]:|backgroundColo[r]|borderColo[r]/),
    [],
  );
});

test("v3.5 n° 7 : « Ailleurs » se calcule clé par clé", { skip }, () => {
  const plan = read("src/today/plan.ts");
  // La différence des nombres de choses à faire cache des groupes entiers et peut devenir négative (§ 7.2 du cahier).
  assert.doesNotMatch(plan, /toutes\??\.gesture[s]\s*[-−]|gestureCoun[t]\([^)]*\)\s*[-−]/);
  assert.match(plan, /\bailleursDe\(/);
});

test("v3.5 n° 8 : la clé du lot du Tri contient le choix", { skip }, () => {
  const page = read("src/app/(app)/(coque)/tri/page.tsx");
  // Le lot est un état local du Deck, que refresh() ne remet pas à zéro : sans le choix dans la clé, un nouveau choix
  // laisserait les cartes de l'ancien sous le Mètre du nouveau.
  const decks = [...page.matchAll(/<Deck\b(?:(?!<[A-Za-z/])[\s\S])*?\bkey=(\{`[^`]*`\}|\{[^\n]*?\}(?=\s)|"[^"]*")/g)];
  assert.equal(decks.length, (page.match(/<Deck\b/g) ?? []).length, "chaque <Deck> doit avoir une key");
  for (const [, cle] of decks) {
    const nom = /^\{(\w+)\}$/.exec(cle)?.[1];
    const valeur = nom ? (new RegExp(`\\b(?:const|let)\\s+${nom}\\s*=([^;]*)`).exec(page)?.[1] ?? "") : cle;
    assert.match(valeur, /\bchoi[x]\b/, `la key du Deck (${cle}) doit contenir le choix`);
  }
});
