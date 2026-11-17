import assert from "node:assert/strict";
import { test } from "node:test";
import {
  renvoiAValider,
  renvoiAncienDevis,
  renvoiAncienEditeur,
  renvoiAncienneFiche,
  renvoiAncienneListe,
  renvoiCourrier,
  renvoiDevisDeLEntreprise,
  renvoiFeuille,
  renvoiGagneDevis,
  renvoiGagneEnvoi,
  renvoiNouveauDevis,
  renvoiSuivi,
  renvoiTri,
} from "./renvois";

const P = "11111111-1111-4111-8111-111111111111";
const C = "22222222-2222-4222-8222-222222222222";
const Q = "33333333-3333-4333-8333-333333333333";

test("/tri/courrier : les lettres à imprimer", () => {
  assert.equal(renvoiCourrier(), "/lettres-a-imprimer");
});

test("/suivi : un devis mène à sa page (depuis gardé), sinon Chantiers › Devis avec l'entreprise du lien ; un identifiant abîmé ne casse rien", () => {
  assert.equal(renvoiSuivi({ devis: Q }), `/chantiers/devis/${Q}`);
  assert.equal(renvoiSuivi({ devis: Q, depuis: "accueil" }), `/chantiers/devis/${Q}?depuis=accueil`);
  assert.equal(renvoiSuivi({}), "/chantiers?etape=devis");
  assert.equal(renvoiSuivi({ vue: "a-signer", entreprise: C }), `/chantiers?etape=devis&entreprise=${C}`);
  assert.equal(renvoiSuivi({ entreprise: "toutes" }), "/chantiers?etape=devis&entreprise=toutes");
  assert.equal(renvoiSuivi({ devis: "pas-un-id", entreprise: "<x>" }), "/chantiers?etape=devis");
});

test("/gagne/devis et /gagne/envoi : la page du devis, ou celle de la lettre ou de l'offre ; inconnu : Chantiers › Signés", () => {
  assert.equal(renvoiGagneDevis(Q, { depuis: "accueil" }), `/chantiers/devis/${Q}?depuis=accueil`);
  assert.equal(renvoiGagneDevis("abîmé", {}), "/chantiers?etape=signe");
  assert.equal(renvoiGagneEnvoi({ kind: "prise_de_contact", project_id: P, company_id: C }, {}), `/chantiers/${P}/lettre/${C}`);
  assert.equal(renvoiGagneEnvoi({ kind: "offre", project_id: P, company_id: C }, { depuis: "statistiques" }), `/chantiers/${P}/offre/${C}?depuis=statistiques`);
  assert.equal(renvoiGagneEnvoi(null, {}), "/chantiers?etape=signe");
});

test("ancien devis d'une entreprise : la page du devis ; la liste : Chantiers › Devis pour l'entreprise", () => {
  assert.equal(renvoiAncienDevis(Q, {}), `/chantiers/devis/${Q}`);
  assert.equal(renvoiAncienDevis(Q.toUpperCase(), { depuis: "suivi" }), `/chantiers/devis/${Q}?depuis=suivi`);
  assert.equal(renvoiAncienDevis("x", {}), "/chantiers?etape=devis");
  assert.equal(renvoiDevisDeLEntreprise(C), `/chantiers?etape=devis&entreprise=${C}`);
  assert.equal(renvoiDevisDeLEntreprise("inconnue"), "/chantiers?etape=devis");
});

test("/devis/nouveau : le nouveau devis, avec le chantier, l'entreprise et le client ; une valeur abîmée est laissée", () => {
  assert.equal(renvoiNouveauDevis({}), "/chantiers/devis/nouveau");
  assert.equal(renvoiNouveauDevis({ projet: P, entreprise: C }), `/chantiers/devis/nouveau?projet=${P}&entreprise=${C}`);
  assert.equal(renvoiNouveauDevis({ projet: "<script>", client: Q }), `/chantiers/devis/nouveau?client=${Q}`);
});

test("/entreprises/feuille : la carte de l'entreprise demandée, sinon la liste des entreprises", () => {
  assert.equal(renvoiFeuille({ entreprise: C, depuis: "accueil" }), `/carte-entreprise/${C}`);
  assert.equal(renvoiFeuille({}), "/entreprises");
  assert.equal(renvoiFeuille({ entreprise: "x" }), "/entreprises");
});

test("/a-valider : « Vos lettres et offres », à la famille de l'ancienne vue", () => {
  assert.equal(renvoiAValider({}), "/lettres-et-offres");
  assert.equal(renvoiAValider({ vue: "relances" }), "/lettres-et-offres?famille=a_relancer");
  assert.equal(renvoiAValider({ vue: "lettres", mes: "1" }), "/lettres-et-offres?famille=lettres_a_relire");
  assert.equal(renvoiAValider({ vue: "questions" }), "/lettres-et-offres?famille=offres_a_preparer");
  // Les vues de v3.3 encore dans d'anciens e-mails.
  assert.equal(renvoiAValider({ vue: "partir" }), "/lettres-et-offres?famille=lettres_a_relire");
  assert.equal(renvoiAValider({ vue: "inconnue" }), "/lettres-et-offres");
});

test("ancien éditeur : la page de la lettre ou de l'offre selon le chantier ; chantier introuvable : sa page ; abîmé : Chantiers", () => {
  assert.equal(renvoiAncienEditeur(P, C, { kind: "enquete" }, { retour: "chantier", depuis: "accueil" }), `/chantiers/${P}/lettre/${C}?depuis=accueil`);
  assert.equal(renvoiAncienEditeur(P, C, { kind: "appel_offres" }, {}), `/chantiers/${P}/offre/${C}`);
  assert.equal(renvoiAncienEditeur(P, C, null, {}), `/chantiers/${P}`);
  assert.equal(renvoiAncienEditeur(P, "x", { kind: "enquete" }, {}), `/chantiers/${P}`);
  assert.equal(renvoiAncienEditeur("x", C, null, {}), "/chantiers");
});

test("/tri : Nouveau, avec l'entreprise du lien ; le reste de la requête de l'ancien Tri ne sert plus", () => {
  assert.equal(renvoiTri({}), "/chantiers?etape=nouveau");
  assert.equal(renvoiTri({ reserve: "1", carte: "x" }), "/chantiers?etape=nouveau");
  assert.equal(renvoiTri({ entreprise: C }), `/chantiers?etape=nouveau&entreprise=${C}`);
});

test("/projets : recherche et commune sans canton vers Chercher, commune et canton vers sa liste, tout le reste vers Chantiers", () => {
  assert.equal(renvoiAncienneListe({ q: "pompe", vue: "tous" }), "/chercher?q=pompe");
  assert.equal(renvoiAncienneListe({ q: "" }), "/chercher");
  assert.equal(renvoiAncienneListe({ commune: "Lancy" }), "/chercher?q=Lancy");
  assert.equal(renvoiAncienneListe({ commune: "Lancy", canton: "GE", entreprise: C }), `/chantiers?commune=Lancy&canton=GE&entreprise=${C}`);
  // Le cas qu'aucune règle de next.config.ts ne prenait : une commune vide (page introuvable avant).
  assert.equal(renvoiAncienneListe({ commune: "" }), "/chantiers");
  assert.equal(renvoiAncienneListe({ commune: " ", etat: "ecartes" }), "/chantiers?etat=ecartes");
  assert.equal(renvoiAncienneListe({}), "/chantiers");
  // Les anciens filtres suivent : Chantiers les relit (adresseDepuisAncienFiltre).
  assert.equal(renvoiAncienneListe({ vue: "tous", entreprise: "toutes" }), "/chantiers?vue=tous&entreprise=toutes");
  assert.equal(renvoiAncienneListe({ canton: ["VD", "GE"] }), "/chantiers?canton=VD&canton=GE");
});

test("/projets/{id} : la page du chantier, ?fiche=complete et la requête compris ; identifiant abîmé : Chantiers", () => {
  assert.equal(renvoiAncienneFiche(P, {}), `/chantiers/${P}`);
  assert.equal(renvoiAncienneFiche(P.toUpperCase(), { fiche: "complete", depuis: "agenda" }), `/chantiers/${P}?fiche=complete&depuis=agenda`);
  assert.equal(renvoiAncienneFiche("pas-un-id", { fiche: "complete" }), "/chantiers");
});

test("next.config.ts ne renvoie rien : ses renvois passeraient avant le proxy, donc aussi chez le client", async () => {
  const config = (await import("../../next.config")).default;
  assert.equal(config.redirects, undefined);
  assert.equal(config.rewrites, undefined);
});

test("chaque ancienne page ne fait plus que son renvoi (après le proxy : jamais sur l'adresse des devis d'un client)", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const C = "src/app/(app)/(coque)";
  const pages: [string, string][] = [
    [`${C}/tri/courrier/page.tsx`, "renvoiCourrier("],
    [`${C}/suivi/page.tsx`, "renvoiSuivi("],
    [`${C}/gagne/[kind]/[id]/page.tsx`, "renvoiGagneEnvoi("],
    [`${C}/entreprises/[id]/devis/page.tsx`, "renvoiDevisDeLEntreprise("],
    [`${C}/entreprises/[id]/devis/[quoteId]/page.tsx`, "renvoiAncienDevis("],
    [`${C}/devis/nouveau/page.tsx`, "renvoiNouveauDevis("],
    [`${C}/entreprises/feuille/page.tsx`, "renvoiFeuille("],
    [`${C}/a-valider/page.tsx`, "renvoiAValider("],
    [`${C}/projets/[id]/offre/[companyId]/page.tsx`, "renvoiAncienEditeur("],
    [`${C}/projets/page.tsx`, "renvoiAncienneListe("],
    [`${C}/projets/[id]/page.tsx`, "renvoiAncienneFiche("],
  ];
  for (const [page, renvoi] of pages) {
    const texte = readFileSync(page, "utf8");
    assert.ok(texte.includes(renvoi) && texte.includes("redirect("), page);
    // Rien d'autre dans le dossier de l'ancienne page : ses pièces sont parties avec elle.
    const dossier = page.slice(0, page.lastIndexOf("/"));
    assert.deepEqual(readdirSync(dossier, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name), ["page.tsx"], dossier);
  }
  assert.ok(readFileSync(`${C}/gagne/[kind]/[id]/page.tsx`, "utf8").includes("renvoiGagneDevis("));
  // /tri : son dossier garde des pièces de la lettre commune (return-check, reason-sheet…), la page ne fait que renvoyer.
  const tri = readFileSync(`${C}/tri/page.tsx`, "utf8");
  assert.ok(tri.includes("renvoiTri(") && tri.includes("redirect("));
  // /devis/nouveau reste une page de l'équipe pour le proxy (sinon elle passerait pour une page du client).
  assert.match(readFileSync("src/lib/chemins-client.ts", "utf8"), /const PAGES_EQUIPE = new Set\(\["\/devis\/nouveau"\]\);/);
});

test("garde-fou : aucun fichier vivant de src/ ne cite une ancienne adresse (hors les renvois, leurs pages et le message commun)", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { sansCommentaires } = await import("@/outils-de-test/sans-commentaires");
  const fichiers = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? fichiers(join(dir, e.name)) : /\.(ts|tsx|js|mjs)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
  // Une adresse écrite en entier dans une chaîne : "/suivi", `/projets/${id}`, "/entreprises/feuille", `/entreprises/${id}/devis`…
  const ANCIENNE = /["'`](\/(suivi|a-valider|tri|gagne|projets)(?=[/?"'`])|\/entreprises\/feuille|\/devis\/nouveau|\/entreprises\/\$\{[^}]+\}\/devis)/;
  const trouves: string[] = [];
  for (const f of fichiers("src")) {
    if (f === join("src", "lib", "renvois.ts")) continue;
    let code = sansCommentaires(f, readFileSync(f, "utf8"));
    // Les pages-renvois : elles ne font que redirect(renvoi…()).
    if (/\/page\.tsx$/.test(f) && /redirect\(renvoi[A-Za-z]+\(/.test(code)) continue;
    // Le message commun vit encore sous /projets/{id}/contact (en attente du patron) ; l'onglet Chantiers s'y allume.
    code = code.replace(/`\/projets\/\$\{[^}]+\}\/contact/g, "");
    if (f.endsWith(join("_coque", "navigation.ts"))) code = code.replace('aussi: ["/projets"]', "");
    // Le proxy doit savoir que /devis/nouveau (une page-renvoi) est une page de l'équipe, pas une page du client.
    if (f.endsWith(join("lib", "chemins-client.ts"))) code = code.replace('new Set(["/devis/nouveau"])', "");
    for (const [i, ligne] of code.split("\n").entries()) if (ANCIENNE.test(ligne)) trouves.push(`${f}:${i + 1} ${ligne.trim().slice(0, 120)}`);
  }
  assert.deepEqual(trouves, []);
});
