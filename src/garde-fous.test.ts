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

// Contrôle d'ensemble (G4, 18.11.2026) : un seul mot par geste, dans les écrans, les panneaux et les messages. « Écarter »
// (jamais « Pas pour nous ») ; « Plus tard » (jamais « Revoir à une date », « Plutôt le revoir », « Reportée au »).
test("un seul mot par geste : « Écarter » et « Plus tard », hors commentaire", { skip }, () => {
  assert.deepEqual(
    grep(files(["src/app", "src/chantiers", "src/kit"], (path) => tsOrTsx(path) && notTest(path)), /Pas[ ]pour nous|Revoir[ ]à une date|Plutôt[ ]le revoir|Report[é]e au/, (line) =>
      /^\s*(\/\/|\/?\*|\{\/\*)/.test(line),
    ),
    [],
  );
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

// 20261117556000 : l'ancien Tri (son lot de 20 cartes, sa ligne « Tri », son compteur) est parti de day_counts et du code ;
// TRI_BATCH avec lui. Le garde-fou empêche qu'un second lot de cartes revienne en douce.
test("§ 14.1 n° 7 : plus de lot de cartes de l'ancien Tri (TRI_BATCH), nulle part", { skip }, () => {
  assert.deepEqual(grep(files(["src"]), /TRI[_]BATCH/), []);
});

test("§ 14.1 n° 8 : le lavis rouge (signal-soft) n'est plus employé (le mode « trou par trou » de l'ancien éditeur est parti, lot 8)", { skip }, () => {
  assert.deepEqual(
    [...new Set(grep(files(["src"], (path) => tsOrTsx(path) && notTest(path)), /signal-sof[t]/).map((line) => line.split(":")[0]))],
    [],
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

test("§ 14.2 n° 6 : la coque n'importe jamais le kit figé de la vitrine", { skip }, () => {
  assert.deepEqual(grep(files(["src/app/(app)"], tsOrTsx), /@\/app\/devis\/accepter\/\[token\]\/vitrine-ki[t]/), []);
});

// Décision 3 : le rouge plein marque aujourd'hui, les compteurs, les trous et les erreurs. Une entrée de plus demande l'accord
// du chef de projet. Intégration : la carte du Tri (bandeau « Fin d'enquête aujourd'hui », § 8.3 et arbitrage 1) et le point
// d'enregistrement de la dictée (inchangé depuis la v3.3, figé avec l'espace client par le § 2.2), à acter par le chef de projet.
const ROUGE_PERMIS = [
  /^src\/components\/ui\/(badge|bande|dictation-button)\.tsx$/,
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
    "src/app/(app)/(coque)/carte/page.tsx",
    // Lot 7a : les filtres et la liste des communes de la carte v4.
    "src/app/(app)/(coque)/carte/filtres.tsx",
    "src/app/(app)/(coque)/carte/carte-et-communes.tsx",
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
    // computeDayPlan (trois), computeRappels (day_gestures, écran Aujourd'hui) et rappelDuDevis (day_gestures, page du devis,
    // 20261117550000) : tous dans plan.ts, tous avec p_company.
    ["src/today/plan.ts", "src/today/plan.ts", "src/today/plan.ts", "src/today/plan.ts", "src/today/plan.ts"],
  );
  // Sans p_company, l'accueil et les pastilles compteraient toutes les entreprises sous le sceau de l'une d'elles.
  const plan = read("src/today/plan.ts");
  const sans = [...plan.matchAll(new RegExp(rpc.source, "g"))].map((m) => appel(plan, m.index)).filter((call) => !call.includes("p_company"));
  assert.deepEqual(sans, []);
});

test("v3.5 n° 5 : l'icône de l'application compte toutes les entreprises", { skip }, () => {
  // L'alerte du matin part pour l'équipe, sans cookie : la pastille que la coque repose doit dire le même nombre qu'elle (lot 13 :
  // pastilleDuJour, sur les décomptes de toutes et les nombres de la pastille, toujours de toutes, depuis minuit à Zurich).
  const layout = read("src/app/(app)/layout.tsx");
  const request = read("src/today/request.ts");
  const badges = layout.match(/<AppBadge\b[^>]*\/>/g) ?? [];
  assert.ok(badges.every((b) => /count=\{(count|null)\}/.test(b)), `${badges.join(" ")} : seulement la pastille lue, ou null`);
  assert.ok(layout.includes("await getPastille()") || layout.includes("getPastille().catch"), "layout.tsx lit la pastille par getPastille");
  assert.ok(request.includes("enDernier(() => calculerPastille("), "getPastille : calculerPastille, en dernier dans la file");
  // calculerPastille (20261125100000) : les décomptes de toutes, et les nombres de la pastille de toutes les entreprises,
  // depuis la fonction pastille (day_counts(jour, nul)) ou, en repli, les lectures d'avant.
  const pastille = read("src/today/pastille.ts");
  assert.ok(pastille.includes("pastilleDuJour(dayCountsDe(l.dayCounts, null), l.nombres)"), "calculerPastille : les décomptes de toutes (pastille)");
  assert.equal(pastille.split("pastilleDuJour(counts.toutes ?? counts, nombres)").length - 1, 2, "calculerPastille : les décomptes de toutes (accueil, repli)");
  assert.ok(pastille.includes("lireNombresDeLaPastilleEnCache(client, { membre, maintenant })"), "calculerPastille : le repli lit les nombres d'avant (toutes les entreprises)");
  const alerte = read("src/push/send.ts");
  assert.ok(alerte.includes("lireNombresDeLaPastille(admin)") && alerte.includes("pastilleDuJour(p.counts, pastille)"), "l'alerte : la même pastille");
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

test("v3.5 n° 8 : l'ancienne page du Tri est retirée, son adresse mène toujours à Nouveau", { skip }, async () => {
  // Lot 8 (ménage) : la page /tri ne fait plus que renvoyer, après le proxy (jamais chez le client), quelle que soit la
  // requête (?reserve=1, ?carte=…) ; les liens anciens (raccourci de l'icône, e-mails du matin) y mènent encore.
  const page = read("src/app/(app)/(coque)/tri/page.tsx");
  assert.match(page, /redirect\(renvoiTri\(await searchParams\)\)/);
  const { renvoiTri } = await import("./lib/renvois");
  assert.equal(renvoiTri({ reserve: "1", carte: "x" }), "/chantiers?etape=nouveau");
});

// Relecture du 18.11.2026 : « Clé API Anthropic manquante » et « Recherche web non activée pour l'organisation Anthropic »
// étaient du jargon pour le patron. Les phrases de l'IA vivent dans un seul module (src/lib/ia.ts) ; aucun texte affiché ou
// rendu (chaîne, gabarit, texte d'un écran) ne nomme le fournisseur de l'IA ni « Clé API ». Les noms de variables, de classes et
// de modèles, les chemins des import, les commentaires ne sont pas concernés.
test("l'IA en mots simples : ses phrases définies une fois, jamais « Clé API » ni le nom du fournisseur dans un texte", { skip }, async () => {
  const { textesAffichables } = await import("./outils-de-test/textes");
  const code = files(["src", "netlify"], (path) => /\.(ts|tsx|mts)$/.test(path) && notTest(path) && !path.startsWith("src/outils-de-test/"));
  const fautes = code.flatMap((path) => textesAffichables(path, read(path)).filter((t) => /anthropic|[Cc]lé[ ]API/i.test(t.texte)).map((t) => `${path}:${t.ligne}: ${t.texte}`));
  assert.deepEqual(fautes, []);
  const fichiers = (re: RegExp) => grep(code, re).map((l) => l.split(":")[0]);
  assert.deepEqual(fichiers(/n'est pas[ ]branchée : sa clé/), ["src/lib/ia.ts"]);
  assert.deepEqual(fichiers(/n'est pas activée[ ]pour l'IA/), ["src/lib/ia.ts"]);
});
