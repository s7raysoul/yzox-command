import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { sansCommentaires } from "@/outils-de-test/sans-commentaires";
import {
  aRegarder,
  champsImprimes,
  adresseArticle,
  adressePrixAchat,
  cleArticleLue,
  etatDocument,
  fournisseurCourt,
  fournisseursDe,
  noteDeLecture,
  nomDocument,
  parMois,
  parUnite,
  pastilleProposee,
  phraseDocuments,
  prixEnClair,
  quantiteEnMots,
  releverArticle,
  sorteLue,
  type LigneAchat,
} from "./prix-achat";

test("prix d'achat : au centime dès 1 franc, jusqu'à 4 décimales en dessous, jamais arrondi à zéro", () => {
  assert.equal(prixEnClair(723), "723.00");
  assert.equal(prixEnClair(1342.7), "1'342.70");
  assert.equal(prixEnClair(25.6342), "25.63");
  assert.equal(prixEnClair(0.0579), "0.0579");
  assert.equal(prixEnClair(0.935), "0.935");
  assert.equal(prixEnClair(0.5), "0.50");
  assert.equal(prixEnClair(0.0094), "0.0094");
});

test("unités : « CHF la pièce », « CHF le m² » ; inconnue telle qu'imprimée ; quantités au singulier sous 2", () => {
  assert.equal(parUnite("PCE"), "CHF la pièce");
  assert.equal(parUnite("M2"), "CHF le m²");
  assert.equal(parUnite("m3"), "CHF le m³");
  assert.equal(parUnite("ML"), "CHF le mètre");
  assert.equal(parUnite("t"), "CHF la tonne");
  assert.equal(parUnite("BOU"), "CHF / BOU");
  assert.equal(parUnite(null), "CHF");
  assert.equal(parUnite("KG", "EUR"), "EUR le kilo");
  assert.equal(quantiteEnMots(1200, "PCE"), "1'200 pièces");
  assert.equal(quantiteEnMots(1, "PCE"), "1 pièce");
  assert.equal(quantiteEnMots(1.5, "RL"), "1.5 rouleau");
  assert.equal(quantiteEnMots(9, "RL"), "9 rouleaux");
  assert.equal(quantiteEnMots(6.474, "M3"), "6.474 m³");
  assert.equal(quantiteEnMots(8.09, "t"), "8.09 t");
  assert.equal(quantiteEnMots(3, "A"), "3 A");
});

test("fournisseur : sans sa forme juridique, jamais vide", () => {
  assert.equal(fournisseurCourt("Würth AG"), "Würth");
  assert.equal(fournisseurCourt("Gétaz-Miauton SA"), "Gétaz-Miauton");
  assert.equal(fournisseurCourt("Chris Transport Levage Sàrl"), "Chris Transport Levage");
  assert.equal(fournisseurCourt("FNM Group Company Limited (sino-sourcing)"), "FNM Group");
  assert.equal(fournisseurCourt("SA"), "SA");
});

test("adresses : la liste garde texte, sorte et fournisseur ; la fiche se relit telle quelle ; une clé incomplète est refusée", () => {
  assert.equal(adressePrixAchat(), "/prix-achat");
  assert.equal(adressePrixAchat({ q: " vis ", sorte: "offres", f: "wurth ag" }), "/prix-achat?q=vis&sorte=offres&f=wurth+ag");
  const cle = { f: "wurth ag", a: "n:019014580", u: "pce", m: "CHF" };
  const url = new URL(adresseArticle(cle, "factures", "vis"), "http://x");
  assert.equal(url.pathname, "/prix-achat/article");
  assert.deepEqual(cleArticleLue(Object.fromEntries(url.searchParams)), cle);
  assert.equal(sorteLue(url.searchParams.get("sorte") ?? undefined), "factures");
  assert.equal(cleArticleLue({ f: "wurth ag", a: "019014580", u: "pce", m: "CHF" }), null, "sans n: ni d:");
  assert.equal(cleArticleLue({ a: "n:1", m: "CHF" }), null, "sans fournisseur");
  assert.equal(cleArticleLue({ f: "x", a: "n:1", m: "chf" }), null);
  assert.equal(sorteLue("offres"), "offres");
  assert.equal(sorteLue("n'importe"), "factures");
});

test("fournisseurs du filtre : le plus fourni d'abord, chacun avec son nombre", () => {
  const a = (cle_fournisseur: string, fournisseur: string) => ({ cle_fournisseur, fournisseur });
  assert.deepEqual(fournisseursDe([a("w", "Würth AG"), a("g", "Gétaz-Miauton SA"), a("g", "Gétaz-Miauton SA"), a("r", "Roulin Frères SA")]), [
    { cle: "g", nom: "Gétaz-Miauton", n: 2 },
    { cle: "r", nom: "Roulin Frères", n: 1 },
    { cle: "w", nom: "Würth", n: 1 },
  ]);
});

function ligne(o: Partial<LigneAchat> & { type?: string; date?: string; doc?: string }): LigneAchat {
  return {
    id: o.id ?? Math.random().toString(),
    rang: o.rang ?? 1,
    article: "019014580",
    designation: "Vis à bois",
    complement: null,
    quantite: o.quantite ?? 100,
    unite: o.unite ?? "PCE",
    prix_net_unitaire: o.prix_net_unitaire ?? 0.05,
    montant: o.montant ?? 5,
    hors_total: o.hors_total ?? false,
    nature: o.nature ?? "article",
    controle: "exact",
    explication: null,
    document: {
      id: o.doc ?? "d1",
      fournisseur: "Würth AG",
      type_document: o.type ?? "facture",
      numero_document: "1",
      version: null,
      date_document: o.date ?? "2026-10-01",
      monnaie: "CHF",
      depose_le: "2026-11-26T10:00:00Z",
    },
  };
}

test("fiche : un prix proposé ne remplace jamais le dernier prix payé ; mêmes règles que la base (unité, variantes, frais)", () => {
  const { payes, proposes } = releverArticle(
    [
      ligne({ id: "a", date: "2026-07-30", prix_net_unitaire: 0.0558, doc: "f1" }),
      ligne({ id: "b", date: "2026-11-06", prix_net_unitaire: 0.0579, doc: "f2" }),
      ligne({ id: "c", date: "2026-11-06", prix_net_unitaire: 0.06, doc: "f2", rang: 2 }),
      ligne({ id: "d", date: "2026-11-20", prix_net_unitaire: 0.04, type: "offre", doc: "o1" }),
      ligne({ id: "e", date: "2026-11-21", prix_net_unitaire: 0.01, hors_total: true, doc: "f3" }),
      ligne({ id: "f", date: "2026-11-22", prix_net_unitaire: 9, nature: "frais", doc: "f4" }),
      ligne({ id: "g", date: "2026-11-23", prix_net_unitaire: 1, unite: "PQT", doc: "f5" }),
    ],
    "pce",
  );
  assert.ok(payes && proposes);
  assert.equal(payes.dernier.id, "c", "même facture : la ligne de plus haut rang, comme la base");
  assert.equal(payes.plusBas, 0.0558);
  assert.equal(payes.plusHaut, 0.06);
  assert.equal(payes.achats, 2, "deux lignes d'une même facture font un achat");
  assert.deepEqual(payes.lignes.map((l) => l.id), ["c", "b", "a"]);
  assert.equal(proposes.dernier.id, "d");
  assert.equal(releverArticle([ligne({ type: "offre" })], "pce").payes, null);
});

test("documents : l'état en mots, jamais le code ; l'écart et les deux nombres ; les lignes mises de côté", () => {
  const base = { type_document: "facture", total_ht_imprime: 100, somme_des_lignes: 100, ecart: 0, lignes_non_lues: 0, monnaie: "CHF" };
  assert.deepEqual(etatDocument({ ...base, verdict: "juste" }), { ton: "juste", titre: "Lue, total juste", detail: null });
  assert.equal(etatDocument({ ...base, type_document: "avoir", verdict: "juste" }).titre, "Lu, total juste");
  const ecart = etatDocument({ ...base, verdict: "écart", total_ht_imprime: 63.35, somme_des_lignes: 310.5, ecart: -247.15, lignes_non_lues: 1 });
  assert.equal(ecart.ton, "ecart");
  assert.equal(ecart.titre, "Total différent de 247.15 CHF");
  assert.equal(ecart.detail, "Les lignes font 310.50, le document dit 63.35. 1 ligne mise de côté.");
  assert.equal(etatDocument({ ...base, verdict: "non lu", total_ht_imprime: null }).titre, "Pas lue");
  assert.equal(aRegarder({ verdict: "juste", lignes_non_lues: 0 }), false);
  assert.equal(aRegarder({ verdict: "juste", lignes_non_lues: 2 }), true);
  assert.equal(aRegarder({ verdict: "écart", lignes_non_lues: 0 }), true);
});

test("note de la lecture : sans redire l'écart ; une ligne mise de côté se lit telle qu'imprimée", () => {
  assert.equal(
    noteDeLecture("écart de -0.01 : toutes les lignes sont lues, probablement un arrondi du fournisseur, non prouvé"),
    "Toutes les lignes sont lues, probablement un arrondi du fournisseur, non prouvé.",
  );
  assert.equal(noteDeLecture("lignes non lues : 0996890001 090 1 2 1 -247.15"), "Telle qu'imprimée : 0996890001 090 1 2 1 -247.15.");
  assert.equal(noteDeLecture("  "), null);
});

test("documents : nom, mois, phrase du haut", () => {
  assert.equal(nomDocument({ type_document: "facture", numero_document: "28620361", version: null }), "Facture 28620361");
  assert.equal(nomDocument({ type_document: "offre", numero_document: "12", version: "2" }), "Offre 12, version 2");
  assert.equal(pastilleProposee("confirmation de commande"), "Commande");
  assert.equal(pastilleProposee("offre"), "Offre");
  assert.deepEqual(
    parMois([{ date_document: "2026-10-03" }, { date_document: null }, { date_document: "2026-11-01" }, { date_document: "2026-10-20" }]).map((g) => [g.cle, g.docs.length]),
    [["2026-11", 1], ["2026-10", 2], ["", 1]],
  );
  assert.equal(
    phraseDocuments([{ type_document: "facture" }, { type_document: "facture" }, { type_document: "offre" }, { type_document: "avoir" }]),
    "4 documents : 2 factures, 1 offre et 1 avoir.",
  );
  assert.equal(phraseDocuments([]), "Aucun document déposé pour l'instant.");
});

// Les pièges relevés par l'ergonome : un prix d'achat ne prend jamais l'allure d'un prix posé, et rien ne le fait entrer dans
// la bibliothèque de prix (price_items) ni dans ce que voit un client.
test("prix d'achat : aucun écran n'écrit, ne lit price_items, ni ne propose « l'ajouter à ma bibliothèque »", () => {
  const racines = ["src/achats", "src/app/(app)/(coque)/prix-achat", "src/app/(app)/(plein-ecran)/prix-achat", "src/app/api/achats"];
  // Les seuls fichiers qui écrivent (dépôt des factures) : la tâche de lecture et les gestes de l'écran. Ils n'écrivent les
  // prix d'achat que par les fonctions de la base (jamais une table des prix directement) ; ailleurs, rien n'écrit.
  const ecrivent = new Set(["src/achats/tache.ts", "src/app/(app)/(coque)/prix-achat/actions.ts"]);
  const lister = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? lister(join(dir, e.name)) : /\.tsx?$/.test(e.name) && !e.name.endsWith(".test.ts") ? [join(dir, e.name)] : [],
    );
  const fichiers = racines.flatMap(lister);
  assert.ok(fichiers.length >= 5);
  for (const f of fichiers) {
    const code = sansCommentaires(f, readFileSync(f, "utf8"));
    assert.doesNotMatch(code, /price_items/, `${f} : la bibliothèque de prix`);
    assert.doesNotMatch(code, /ma bibliothèque|Ajouter à (mes|vos) prix/i, `${f} : proposer de l'ajouter`);
    if (!ecrivent.has(f)) assert.doesNotMatch(code, /\.(insert|update|upsert|delete)\(|prix_achat_(enregistrer|retirer|garder|ligne_de_cote)/, `${f} : une écriture`);
    assert.doesNotMatch(code, /from\("prix_achat_(documents|lignes)"\)\s*\.(insert|update|upsert|delete)\(/, `${f} : une écriture directe dans une table des prix d'achat`);
    assert.doesNotMatch(code, /vitrine/, `${f} : l'espace du client`);
    // Mêmes règles que le kit v4 (src/kit/kit.test.ts) : ni couleur en dur, ni variante sombre, ni texte sous 14 px, ni ancien kit.
    assert.doesNotMatch(code, /#[0-9a-fA-F]{6}\b|\b(rgb|hsl)a?\(/, `${f} : couleur en dur`);
    assert.doesNotMatch(code, /(^|[^A-Za-z0-9_-])dar[k]:/, `${f} : variante sombre`);
    assert.doesNotMatch(code, /text-(xs|micro|small)\b|text-\[1[0-3]px\]/, `${f} : texte sous 14 px`);
    assert.doesNotMatch(code, /from\s+["']@\/components\/ui/, `${f} : ancien kit`);
  }
  for (const f of ecrivent) assert.ok(fichiers.includes(f), `${f} est bien contrôlé`);
});

// Aucun prix d'achat n'atteint ce que voit un client (pages de la vitrine, PDF, e-mails, exports Excel et Word) : hors du
// module et de ses écrans, seuls la tâche de fond (qui lance la lecture) et le classement des lectures le nomment.
const lister = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? lister(join(dir, e.name)) : /\.(tsx?|mts)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );

/** Ce que lit un fichier (import, export … from, import()), résolu en fichiers de src ; les paquets sont laissés de côté. */
function importsDe(fichier: string): string[] {
  const texte = sansCommentaires(fichier, readFileSync(fichier, "utf8"));
  const specs = [...texte.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s*)["']([^"']+)["']/gm)].map((m) => m[1]);
  return specs.flatMap((s) => {
    const base = s.startsWith("@/") ? join("src", s.slice(2)) : s.startsWith(".") ? join(dirname(fichier), s) : null;
    if (!base) return [];
    const trouve = [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, join(base, "index.ts"), join(base, "index.tsx")].find((c) => existsSync(c) && statSync(c).isFile());
    return trouve ? [trouve] : [];
  });
}

/** Tous les fichiers de src qu'un fichier charge, de proche en proche (lui compris) ; les imports des `arrets` ne sont pas suivis. */
function charge(depart: string, arrets: ReadonlySet<string> = new Set()): Set<string> {
  const vus = new Set<string>();
  const pile = [depart];
  while (pile.length) {
    const f = pile.pop()!;
    if (vus.has(f)) continue;
    vus.add(f);
    if (!arrets.has(f)) pile.push(...importsDe(f));
  }
  return vus;
}

/** L'aide devant un poste sans prix : ses écrans, ses lectures, son calcul. */
const AIDE = (f: string) => f.startsWith("src/app/(app)/_poste-materiel/") || /^src\/achats\/(poste-materiel|poste-materiel-actions|aide-poste|poste-sans-prix)\.ts$/.test(f);

test("prix d'achat : rien de ce que voit un client ne lit les prix d'achat", () => {
  // Le module des achats, ses écrans, et l'aide devant un poste sans prix (lot « poste-materiel », _poste-materiel).
  // Les devis reçus (src/devis-recus/) ne sont PAS permis en bloc (relecture du 11.12.2026) : seuls les fichiers qui chargent
  // réellement un module des achats, et exactement ces modules-là (les décimales exactes et la lecture des factures, la
  // préparation du dépôt, les acheteurs du groupe), jamais une table ni un seau des prix d'achat. Un nouvel import fait
  // échouer l'essai : à décider en connaissance de cause.
  const permis = ["src/achats/", "src/app/(app)/(coque)/prix-achat/", "src/app/(app)/(plein-ecran)/prix-achat/", "src/app/api/achats/", "src/app/(app)/_poste-materiel/"];
  const devisRecus: Record<string, string[]> = {
    "src/devis-recus/chapitres-ia.ts": ["@/achats/lecture-facture"],
    "src/devis-recus/depot.ts": ["@/achats/depot"],
    "src/devis-recus/entreprises.ts": ["@/achats/lecture-facture"],
    "src/devis-recus/lecture-devis-ia.ts": ["@/achats/lecture-facture-ia"],
    "src/devis-recus/lecture-devis.ts": ["@/achats/lecture-facture"],
    "src/devis-recus/tache.ts": ["@/achats/acheteurs", "@/achats/lecture-facture"],
    "src/devis-recus/totaux.ts": ["@/achats/lecture-facture"],
  };
  for (const [f, modules] of Object.entries(devisRecus)) {
    const code = sansCommentaires(f, readFileSync(f, "utf8"));
    assert.deepEqual([...new Set([...code.matchAll(/from\s+["'](@\/achats[^"']*)["']/g)].map((m) => m[1]))].sort(), modules, f);
    assert.doesNotMatch(code, /prix_achat|poste_materiel|_poste-materiel|SEAU_ACHATS|from\(["']achats["']\)/, f);
  }
  // Les seuls fichiers du reste de l'application qui y touchent (lot « poste-materiel ») : le panneau d'un poste du devis, les
  // postes à chiffrer d'une offre, et le panneau d'un prix posé (la liste et sa page, qui lit les liens). Rien d'autre.
  const panneaux = new Set([
    "src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/panneau-poste.tsx",
    "src/app/(app)/_offre/postes-sans-prix.tsx",
    "src/app/(app)/(plein-ecran)/entreprises/[id]/prix/liste-prix.tsx",
    "src/app/(app)/(plein-ecran)/entreprises/[id]/prix/page.tsx",
  ]);
  const exceptions = new Set(["src/jobs/run.ts", "src/lib/supabase/file-lectures.ts", "src/lib/database.types.ts"]);
  // Le dépôt d'un devis à comparer (lot « devis reçus », administrateurs seulement) prépare son fichier comme le dépôt des
  // factures (format, photo réduite, empreinte) : il ne charge que cette préparation et l'empreinte md5, rien des prix.
  const depotDevis = "src/app/(app)/(plein-ecran)/a-comparer/nouveau/depot.tsx";
  assert.deepEqual(
    [...sansCommentaires(depotDevis, readFileSync(depotDevis, "utf8")).matchAll(/from\s+["'](@\/achats[^"']*)["']/g)].map((m) => m[1]),
    ["@/achats/fichier-navigateur", "@/achats/md5"],
    "le dépôt d'un devis à comparer ne charge que la préparation des fichiers et l'empreinte",
  );
  assert.doesNotMatch(sansCommentaires(depotDevis, readFileSync(depotDevis, "utf8")), /prix_achat|poste_materiel|SEAU_ACHATS/);
  const fautes = lister("src")
    .filter((f) => !permis.some((p) => f.startsWith(p)) && !exceptions.has(f) && !panneaux.has(f) && f !== depotDevis && !(f in devisRecus))
    .filter((f) => /@\/achats|prix_achat|poste_materiel|_poste-materiel|SEAU_ACHATS|from\(["']achats["']\)/.test(sansCommentaires(f, readFileSync(f, "utf8"))));
  assert.deepEqual(fautes, [], "un fichier hors du module lit les prix d'achat");
  // Les panneaux permis : rien de plus que l'aide (aucune lecture directe des tables des prix d'achat), et de @/achats ou de
  // l'aide, exactement ces imports-là (un nouvel import, même d'un type, fait échouer l'essai : à décider en connaissance de cause).
  for (const f of panneaux) assert.doesNotMatch(sansCommentaires(f, readFileSync(f, "utf8")), /prix_achat|SEAU_ACHATS/, f);
  const importsPermis: Record<string, string[]> = {
    "src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/panneau-poste.tsx": ['import { ACCUEIL_POSTE, AideMateriel } from "@/app/(app)/_poste-materiel/aide";'],
    "src/app/(app)/_offre/postes-sans-prix.tsx": ['import { AideMateriel } from "@/app/(app)/_poste-materiel/aide";'],
    "src/app/(app)/(plein-ecran)/entreprises/[id]/prix/liste-prix.tsx": [
      'import type { LienVu } from "@/achats/poste-materiel";',
      'import { ACCUEIL_PRIX, MaterielDuPrixPose } from "@/app/(app)/_poste-materiel/materiel-du-prix";',
    ],
    "src/app/(app)/(plein-ecran)/entreprises/[id]/prix/page.tsx": ['import { lireBibliotheque, type LienVu } from "@/achats/poste-materiel";'],
  };
  assert.deepEqual(Object.keys(importsPermis).sort(), [...panneaux].sort());
  for (const f of panneaux) {
    const lus = sansCommentaires(f, readFileSync(f, "utf8"))
      .split("\n")
      .filter((l) => /^import .* from "@\/(achats\/|app\/\(app\)\/_poste-materiel\/)/.test(l.trim()))
      .map((l) => l.trim());
    assert.deepEqual(lus, importsPermis[f], f);
  }
  // Et en particulier, les pièces que voit le client : aucune ne vient du module.
  for (const f of ["src/quotes/pdf.tsx", "src/quotes/email.ts", "src/quotes/email-html.ts", "src/quotes/xlsx.ts", "src/app/devis/accepter/[token]/vitrine-kit.tsx"]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /achats|prix_achat|poste_materiel|poste-materiel/, f);
  }
});

test("prix d'achat : ni le PDF, ni l'Excel, ni les e-mails, ni la page du client, ni les exports, ni l'IA du devis ne chargent l'aide, même de loin", () => {
  // De proche en proche (imports résolus) : aucun de ces fichiers ne charge le module des achats ni l'aide d'un poste.
  const departs = [
    "src/quotes/pdf.tsx",
    "src/quotes/email.ts",
    "src/quotes/email-html.ts",
    "src/quotes/xlsx.ts",
    "src/quotes/accept.ts",
    "src/estimates/xlsx.ts",
    "src/estimates/sheet.ts",
    "src/offers/docx.ts",
    "src/contacts/letters.tsx",
    "src/dossiers/files.ts",
    // Les envois et la lecture d'un devis par le client.
    "src/quotes/send.ts",
    "src/mail/send.ts",
    "src/offers/send.ts",
    "src/quotes/read.ts",
    ...lister("src/app/devis"),
    ...lister("src/app/apercu"),
    ...lister("src/app/api/devis"),
    ...lister("src/app/api/offres"),
    ...lister("src/app/api/estimations"),
    ...lister("src/app/api/courrier"),
    ...lister("src/app/(app)/(plein-ecran)/entreprises/[id]").filter((f) => /vitrine/.test(f)),
    "src/app/(app)/(coque)/entreprises/vitrine-actions.ts",
    // « Modifier un devis avec l'IA » : la consigne part du texte du patron et du devis enregistré, rien de l'aide.
    "src/app/(app)/_devis/consigne-actions.ts",
    ...lister("src/quotes").filter((f) => /\/(consigne|texte-ia)/.test(f)),
    // Le PDF d'un devis et sa mise en page (pdf.tsx, pdf-layout.ts, pdf-signe.ts, pdf-envoye.ts…).
    ...lister("src/quotes").filter((f) => /\/pdf[^/]*$/.test(f) && !f.endsWith(".test.ts")),
  ];
  assert.ok(departs.length > 25, "les pièces du client sont bien listées");
  // src/jobs/run.ts lance les tâches de fond, dont la lecture d'une facture (src/achats/tache.ts, exception du test d'avant) :
  // ses imports ne sont pas suivis ici, mais il ne charge rien de l'aide (vérifié juste après).
  const arrets = new Set(["src/jobs/run.ts"]);
  // Les devis reçus (« Devis à comparer ») aussi : les prix des autres entreprises et le prix d'achat qu'ils liront restent
  // aux administrateurs, jamais dans ce que voit un client.
  const interdits = (f: string) => f.startsWith("src/achats/") || f.startsWith("src/app/(app)/_poste-materiel/") || f.startsWith("src/devis-recus/");
  const fautes = departs.flatMap((d) => [...charge(d, arrets)].filter(interdits).map((f) => `${d} → ${f}`));
  assert.deepEqual(fautes, []);
  assert.deepEqual([...charge("src/jobs/run.ts")].filter(AIDE), [], "les tâches de fond ne chargent rien de l'aide");
  // Et le contraire : le panneau du poste charge bien l'aide (le test voit les imports).
  assert.ok([...charge("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/panneau-poste.tsx")].some(AIDE));
});

test("« Taper le prix » pré-rempli de ce qui est imprimé ; jamais la ligne brute comme désignation ; rien de deviné", () => {
  assert.deepEqual(champsImprimes("2 | 0100000002 | Action d'été | 998001 | 1 | -247.15 | pour 1 | -247.23", -247.23), {
    designation: "Action d'été",
    quantite: "1",
    unite: "",
    prix: "-247.15",
    prixPour: "1",
    montant: "-247.23",
  });
  assert.deepEqual(champsImprimes("10 | 123 | Vis d'essai | 28 PCE | 12.30 -5 % 11.69 | 327.18"), {
    designation: "Vis d'essai",
    quantite: "28",
    unite: "PCE",
    prix: "11.69",
    prixPour: "",
    montant: "327.18",
  });
  // Une ligne illisible recopiée librement : seulement le montant que la base a gardé.
  assert.deepEqual(champsImprimes("0996890001 090 1 2 1 -247.15 1 -247.23", -247.23), { designation: "", quantite: "", unite: "", prix: "", prixPour: "", montant: "-247.23" });
});

test("à regarder : un doute ou un écart non gardé, une ligne de côté à voir ; réglé une fois gardé ou décidé", () => {
  const base = { verdict: "juste", lignes_non_lues: 0 } as const;
  assert.equal(aRegarder({ ...base, a_regarder: true }), true);
  assert.equal(aRegarder({ ...base, compte: false, garde_le: null }), true);
  assert.equal(aRegarder({ ...base, compte: true, lignes_de_cote: [{ rang: 1, texte: "x", raison: "y", etat: "laissee" }] }), false);
  assert.equal(aRegarder({ ...base, compte: true, lignes_de_cote: [{ rang: 1, texte: "x", raison: "y", etat: "a_voir" }] }), true);
});
