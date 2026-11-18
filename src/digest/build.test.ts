import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { DEPUIS_LE_DERNIER_RECAP, depuisDuRecap, digestSubject, nombreARelancer, sectionCollecteManquee, sectionFinProche, sectionLettresEtOffres, sectionNouveauxAvis } from "./build";

// Le récapitulatif du matin (lot 13) : les nouveaux avis pour le groupe puis par entreprise, notés 4 ou 5 d'abord, les autres
// comptés (jamais écartés), chaque nombre pris dans les comptes de la base.

const link = (path: string) => `https://exemple.invalid${path}`;
const C = { id: "c1", name: "FS Carrelage" };
const avis = (i: number, note: number | null) => ({
  project_id: `p${i}`,
  sorte: i % 2 ? "appel_offres" : "enquete",
  titre: `[Essai] Chantier ${i}`,
  titre_court: null,
  commune: "Vevey",
  canton: "VD",
  note_tri: note,
  notes: [{ entreprise: "c1", note, raison: note === null ? null : `Raison ${i}.` }],
});
const dixForts = Array.from({ length: 10 }, (_, i) => avis(i, i < 6 ? 5 : 4));

test("par entreprise : les dix premiers notés 4 ou 5 (dix lignes lues), les nombres de la base au-delà de ce qui est lu", () => {
  // 545 avis pour elle, dont 420 forts (plus que les 300 lignes qu'on lisait avant) et 25 pas encore notés.
  const s = sectionNouveauxAvis([{ company: C, compte: { total: 545, forts: 420, sansNote: 25 }, lignes: dixForts }], { total: 545, forts: 460, sansNote: 25 }, link);
  assert.equal(s.groups[0].lines[0].text, "Pour le groupe : 545 nouveaux avis ce matin, dont 460 notés 4 ou 5 et 25 pas encore notés pour au moins une entreprise.");
  assert.match(s.groups[0].lines[0].detail ?? "", /ne s'additionnent pas/);
  const g = s.groups[1];
  assert.equal(g.title, "Pour FS Carrelage : 545 nouveaux avis, dont 420 notés 4 ou 5 et 25 pas encore notés");
  assert.equal(g.lines.length, 10);
  assert.equal(g.lines[0].text, "5/5 · [Essai] Chantier 0");
  assert.equal(g.lines[0].detail, "Raison 0. · Mise à l'enquête · Vevey, VD");
  assert.deepEqual(g.more, {
    text: "et 410 autres notés 4 ou 5, 100 autres notés 3 ou moins, 25 avis pas encore notés, dans Nouveau",
    href: "https://exemple.invalid/chantiers?etape=nouveau&entreprise=c1",
  });
});

test("l'IA n'a pas encore lu les avis : « pas encore notés », jamais « notés 3 ou moins »", () => {
  const s = sectionNouveauxAvis([{ company: C, compte: { total: 45, forts: 0, sansNote: 45 }, lignes: [avis(1, null)] }], { total: 45, forts: 0, sansNote: 45 }, link);
  assert.equal(s.groups[0].lines[0].text, "Pour le groupe : 45 nouveaux avis ce matin, pas encore notés.");
  assert.equal(s.groups[1].title, "Pour FS Carrelage : 45 nouveaux avis, pas encore notés");
  assert.equal(s.groups[1].more?.text, "45 avis pas encore notés, dans Nouveau");
  assert.equal(sectionNouveauxAvis([], { total: 0, forts: 0, sansNote: 0 }, link).groups[0].lines[0].text, "Aucun nouvel avis ce matin.");
});

test("appels d'offres qui finissent dans 7 jours : le nombre de la base, le lien vers la liste « fin_proche »", () => {
  const lignes = [{ ...avis(1, 5), etape: "nouveau", delai_offre_jour: "2026-11-18", delai_offre_heure: "12:00" }, { ...avis(3, 3), etape: "garde" }];
  const s = sectionFinProche(lignes, 140, link)!;
  assert.equal(s.title, "Appels d'offres : fin dans 7 jours (140)");
  assert.equal(s.groups[0].lines[0].text, "5/5 · [Essai] Chantier 1");
  assert.match(s.groups[0].lines[0].detail ?? "", /^Délai d'offre mercredi 18\.11 12:00 · Pas encore décidé · Vevey, VD$/);
  assert.equal(s.groups[0].lines[0].urgent, true);
  assert.match(s.groups[0].lines[1].detail ?? "", /Gardé/);
  assert.deepEqual(s.groups[0].more, { text: "et 138 autres", href: "https://exemple.invalid/chantiers?liste=fin_proche" });
  assert.equal(sectionFinProche([], 0, link), null);
});

test("l'objet compte les chantiers du groupe, et le dit", () => {
  assert.match(digestSubject({ date: "16.11.2026", projects: 545, forts: 356 }), /: 545 nouveaux avis pour le groupe, dont 356 notés 4 ou 5$/);
  assert.match(digestSubject({ date: "16.11.2026", projects: 45, forts: 0, sansNote: 45 }), /: 45 nouveaux avis pour le groupe, pas encore notés$/);
});

// ——— Le récapitulatif compte depuis le précédent (migration 20261115240000) ———

const recap = (iso: string) => new Date(iso);

test("récapitulatif : toujours depuis le précédent ; « ce matin » seulement quand ce n'est que la collecte de ce matin", () => {
  // Mardi 6 h 45 : le précédent lundi 6 h 45, la collecte de mardi 5 h faite, rien entre les deux.
  const d = depuisDuRecap({ since: recap("2026-11-16T05:45:00Z"), collecte: "faite", debutDuMatin: "2026-11-17T04:00:00Z", avisAvant: 0 });
  assert.deepEqual(d, { sorte: "instant", instant: "2026-11-16T05:45:00.000Z", libelle: "ce matin" });
  // Collecte de ce matin pas faite : jamais « ce matin ».
  for (const collecte of ["arretee", "en_erreur", "pas_encore", null] as const) {
    assert.equal(depuisDuRecap({ since: recap("2026-11-16T05:45:00Z"), collecte, debutDuMatin: null, avisAvant: 0 }).libelle, DEPUIS_LE_DERNIER_RECAP);
  }
  // Premier récapitulatif, ou envoi de test : « depuis 24 heures ».
  assert.equal(depuisDuRecap({ since: recap("2026-11-16T05:45:00Z"), collecte: "arretee", debutDuMatin: null, avisAvant: 0, sansPrecedent: true }).libelle, "depuis 24 heures");
});

test("un avis entré à 16 h la veille (collecte à la main) est dans le récapitulatif du lendemain, une seule fois", () => {
  // Lundi : récapitulatif à 6 h 45 ; collecte à la main à 16 h ; mardi : collecte à 5 h, récapitulatif à 6 h 45.
  const mardi = depuisDuRecap({ since: recap("2026-11-16T05:45:00Z"), collecte: "faite", debutDuMatin: "2026-11-17T04:00:00Z", avisAvant: 1 });
  // Il compte depuis lundi 6 h 45 : l'avis de 16 h y est, et le texte ne dit pas « ce matin ».
  assert.ok(new Date(mardi.sorte === "instant" ? mardi.instant : 0) < new Date("2026-11-16T15:00:00Z"));
  assert.equal(mardi.sorte === "instant" && mardi.libelle, DEPUIS_LE_DERNIER_RECAP);
  // Mercredi compte depuis mardi 6 h 45 : l'avis de lundi 16 h n'y est plus (annoncé une seule fois).
  const mercredi = depuisDuRecap({ since: recap("2026-11-17T05:45:00Z"), collecte: "faite", debutDuMatin: "2026-11-18T04:00:00Z", avisAvant: 0 });
  assert.ok(mercredi.sorte === "instant" && new Date(mercredi.instant) > new Date("2026-11-16T15:00:00Z"));
  assert.equal(mercredi.sorte === "instant" && mercredi.libelle, "ce matin");
});

test("deux jours d'arrêt puis reprise ; lundi après un week-end : depuis le dernier récapitulatif parti, rien d'oublié", () => {
  // Arrêtée samedi et dimanche, rien d'autre à dire : ces récapitulatifs ne partent pas, le dernier reste vendredi 6 h 45.
  // Lundi, reprise : les lots arrêtés n'ont rien collecté (avisAvant 0) ; les avis comptent depuis vendredi.
  const reprise = depuisDuRecap({ since: recap("2026-11-13T05:45:00Z"), collecte: "faite", debutDuMatin: "2026-11-16T04:00:00Z", avisAvant: 0 });
  assert.deepEqual(reprise, { sorte: "instant", instant: "2026-11-13T05:45:00.000Z", libelle: "ce matin" });
  // Week-end collecté sans récapitulatif parti : les collectes de samedi et dimanche comptent, lundi le dit.
  const lundi = depuisDuRecap({ since: recap("2026-11-13T05:45:00Z"), collecte: "faite", debutDuMatin: "2026-11-16T04:00:00Z", avisAvant: 2 });
  assert.deepEqual(lundi, { sorte: "instant", instant: "2026-11-13T05:45:00.000Z", libelle: DEPUIS_LE_DERNIER_RECAP });
});

test("l'état de la collecte de ce matin, en tête du récapitulatif et dans l'objet", () => {
  const lien = (path: string) => `https://exemple.invalid${path}`;
  assert.equal(sectionCollecteManquee("en_erreur", lien)?.title, "Collecte du matin en erreur");
  assert.match(sectionCollecteManquee("en_erreur", lien)!.groups[0].lines[0].text, /^Pas de collecte ce matin : elle a échoué/);
  assert.equal(sectionCollecteManquee("pas_encore", lien)?.title, "Pas de collecte ce matin");
  assert.equal(sectionCollecteManquee("faite", lien), null);
  assert.equal(sectionCollecteManquee("arretee", lien), null, "l'arrêt a sa propre rubrique");
  assert.match(digestSubject({ date: "16.11.2026", projects: 0, collecte: "en_erreur" }), /: collecte du matin en erreur$/);
  assert.match(digestSubject({ date: "16.11.2026", projects: 0, collecte: "pas_encore" }), /: pas de collecte ce matin$/);
  assert.match(digestSubject({ date: "16.11.2026", projects: 4, forts: 1, collecte: "faite" }), /: 4 nouveaux avis pour le groupe, dont 1 noté 4 ou 5$/);
  // Les avis d'une collecte à la main de la veille, et la collecte de ce matin en erreur : les deux sont dits.
  assert.match(digestSubject({ date: "16.11.2026", projects: 4, forts: 1, collecte: "en_erreur" }), /dont 1 noté 4 ou 5 ; collecte du matin en erreur$/);
});

test("plafond de 7 jours : le texte dit « depuis 7 jours », pas « depuis le dernier récapitulatif » (point 14)", () => {
  const d = depuisDuRecap({ since: recap("2026-11-09T05:45:00Z"), collecte: "faite", debutDuMatin: "2026-11-16T04:00:00Z", avisAvant: 3, plafonne: true });
  assert.deepEqual(d, { sorte: "instant", instant: "2026-11-09T05:45:00.000Z", libelle: "depuis 7 jours" });
  assert.equal(depuisDuRecap({ since: recap("2026-11-09T05:45:00Z"), collecte: "arretee", debutDuMatin: null, avisAvant: 0, plafonne: true }).libelle, "depuis 7 jours");
});

test("collecte en cours ou état inconnu : « La collecte de ce matin n'est pas terminée », jamais traité comme « faite »", () => {
  const lien = (path: string) => `https://exemple.invalid${path}`;
  for (const etat of ["en_cours", null] as const) {
    assert.equal(sectionCollecteManquee(etat, lien)?.title, "La collecte de ce matin n'est pas terminée");
    assert.match(digestSubject({ date: "16.11.2026", projects: 0, collecte: etat }), /: collecte du matin pas terminée$/);
  }
});

test("panne du matin relancée à la main avec succès : la base rend « faite » et le début du lot à la main ; « ce matin »", () => {
  // Lot du matin en erreur à 5 h, collecte relancée à la main à 6 h 05 (début rendu par la base), aucun avis d'avant.
  const d = depuisDuRecap({ since: recap("2026-11-15T05:45:00Z"), collecte: "faite", debutDuMatin: "2026-11-16T05:05:00Z", avisAvant: 0 });
  assert.equal(d.libelle, "ce matin");
  // Des avis encore dans Nouveau entrés avant elle (collecte à la main de la veille) : « depuis le dernier récapitulatif ».
  assert.equal(depuisDuRecap({ since: recap("2026-11-15T05:45:00Z"), collecte: "faite", debutDuMatin: "2026-11-16T05:05:00Z", avisAvant: 4 }).libelle, DEPUIS_LE_DERNIER_RECAP);
});

test("« Vos lettres et offres » : un nombre par sujet, chacun vers sa liste ; une relance de devis n'est jamais comptée avec les lettres", () => {
  // La tâche du matin a proposé la relance d'un devis, et rien pour les lettres : une seule ligne, vers la liste des devis.
  const devisSeul = sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 0, devisARelancer: 1 }, link);
  assert.deepEqual(devisSeul?.groups[0].lines, [{ text: "1 devis à relancer", href: "https://exemple.invalid/chantiers?etape=devis" }]);
  const lesDeux = sectionLettresEtOffres({ drafts: 2, courrier: 1, followUps: 3, devisARelancer: 2 }, link);
  assert.equal(lesDeux?.title, "Vos lettres et offres");
  assert.deepEqual(lesDeux?.groups[0].lines, [
    { text: "2 lettres et offres à relire", href: "https://exemple.invalid/lettres-et-offres" },
    { text: "1 lettre à imprimer, pour la poste", href: "https://exemple.invalid/lettres-a-imprimer" },
    { text: "3 relances de lettres et d'offres à relire", href: "https://exemple.invalid/lettres-et-offres?famille=a_relancer" },
    { text: "2 devis à relancer", href: "https://exemple.invalid/chantiers?etape=devis" },
  ]);
  assert.equal(sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 0, devisARelancer: 0 }, link), null);
});

test("e-mail du matin : les devis à relancer sont les lignes de la liste « À relancer » de Chantiers › Devis, lues de la même façon", () => {
  const source = readFileSync("src/digest/build.ts", "utf8");
  // La même lecture que la page Chantiers › Devis (lireLesDevisParEtat), dont nombres.a_relancer est listes.a_relancer.length.
  assert.match(source, /lireLesDevisParEtat\(admin\)/);
  assert.match(source, /devisARelancer: devis\.nombres\.a_relancer/);
  // Les relances des lettres et des offres seules : jamais celles d'un devis.
  assert.match(source, /\.eq\("status", "a_valider"\)\.is\("quote_id", null\)/);
  const parEtat = readFileSync("src/quotes/par-etat.ts", "utf8");
  assert.match(parEtat, /a_relancer: listes\.a_relancer\.length,/);
});

test("« Vos lettres et offres » : le nombre des lettres à relancer, une fois lu, est celui de la liste ouverte, et remplace les relances préparées", () => {
  // Quatre lignes dans la famille « à relancer » (dont des dates de relance arrivées sans relance préparée), deux relances préparées :
  // une seule ligne, avec le nombre de la liste.
  const lu = sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 2, devisARelancer: 0, aRelancer: 4 }, link);
  assert.deepEqual(lu?.groups[0].lines, [{ text: "4 lettres et offres à relancer", href: "https://exemple.invalid/lettres-et-offres?famille=a_relancer" }]);
  assert.deepEqual(sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 0, devisARelancer: 0, aRelancer: 1 }, link)?.groups[0].lines, [
    { text: "1 lettre ou offre à relancer", href: "https://exemple.invalid/lettres-et-offres?famille=a_relancer" },
  ]);
  // La liste est vide : rien n'est annoncé, même avec une relance préparée (elle ne serait pas dans la liste ouverte).
  assert.equal(sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 1, devisARelancer: 0, aRelancer: 0 }, link), null);
  // Pas encore lu (null) : l'ancienne ligne, comme aujourd'hui.
  assert.deepEqual(sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 3, devisARelancer: 0, aRelancer: null }, link)?.groups[0].lines, [
    { text: "3 relances de lettres et d'offres à relire", href: "https://exemple.invalid/lettres-et-offres?famille=a_relancer" },
  ]);
});

test("lettres à relancer : lues par lettres_et_offres_comptes (toutes les entreprises) ; une lecture manquée rend null, jamais zéro", async () => {
  const familles = (aRelancer: unknown) => [
    { famille: "lettres_a_relire", famille_ordre: 1, nombre: 7, devis: 0 },
    { famille: "est_elle_partie", famille_ordre: 2, nombre: 3, devis: 1 },
    { famille: "offres_a_preparer", famille_ordre: 3, nombre: 2, devis: 0 },
    { famille: "lettres_a_imprimer", famille_ordre: 4, nombre: 1, devis: 0 },
    ...(aRelancer === undefined ? [] : [{ famille: "a_relancer", famille_ordre: 5, nombre: aRelancer, devis: 0 }]),
  ];
  const appels: unknown[][] = [];
  const base = (r: () => Promise<{ data: unknown; error: unknown }>) => ({ rpc: (...a: unknown[]) => (appels.push(a), r()) }) as never;
  const erreurs = console.error;
  console.error = () => {};
  try {
    assert.equal(await nombreARelancer(base(async () => ({ data: familles(4), error: null }))), 4);
    assert.deepEqual(appels[0], ["lettres_et_offres_comptes", {}], "toutes les entreprises (p_companies par défaut)");
    assert.equal(await nombreARelancer(base(async () => ({ data: familles(0), error: null }))), 0, "un vrai zéro lu reste zéro");
    // Lecture manquée, ligne absente, nombre illisible, appel qui lève : null (le récapitulatif garde la ligne des relances préparées).
    assert.equal(await nombreARelancer(base(async () => ({ data: null, error: { code: "PGRST202", message: "absente" } }))), null);
    assert.equal(await nombreARelancer(base(async () => ({ data: familles(undefined), error: null }))), null);
    assert.equal(await nombreARelancer(base(async () => ({ data: familles(null), error: null }))), null);
    assert.equal(await nombreARelancer(base(async () => Promise.reject(new Error("réseau coupé")))), null);
  } finally {
    console.error = erreurs;
  }
  // null : la ligne d'avant, avec son nombre vrai ; un e-mail part, sans affirmer « rien à relancer ».
  assert.deepEqual(sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 2, devisARelancer: 0, aRelancer: null }, link)?.groups[0].lines, [
    { text: "2 relances de lettres et d'offres à relire", href: "https://exemple.invalid/lettres-et-offres?famille=a_relancer" },
  ]);
});

// Les deux lignes nouvelles du récapitulatif (accord du patron du 18.11.2026) : la collecte du matin en panne, et le rappel
// d'un devis un mois après « Ne pas relancer ». Rien d'autre ne change : sans elles, la sortie entière (texte et HTML) est
// celle d'avant, au caractère près (empreintes prises avant le changement). Horloge fixée, aucune base, aucun envoi.
const rendre = async (sections: unknown[]) => {
  const { renderDigest } = await import("./build");
  return renderDigest({ heading: "Récapitulatif du mercredi 18 novembre 2026", sections: sections.filter(Boolean) as never, footer: { text: "E-mail interne.", href: link("/parametres") } });
};
const empreinte = async (t: string) => (await import("node:crypto")).createHash("sha256").update(t).digest("hex");
// Le 18 novembre 2026 à 7 h 45 à Zurich (6 h 45 UTC, l'heure du récapitulatif), et à 5 h 30 UTC (avant l'heure prévue + marge).
const MATIN = Date.parse("2026-11-18T06:45:00Z");
const TROP_TOT = Date.parse("2026-11-18T05:30:00Z");

test("récapitulatif sans les deux lignes : la sortie entière d'avant, au caractère près", async () => {
  const { sectionCollecteArretee } = await import("./build");
  const attendu: Record<string, [string, string]> = {
    "collecte null": ["278700ddcba91c4d5edb27ca9ca9927b0136b54ece64b5d30d46cf63ee8292ab", "209a1c33a185050af22ee65e0941e6f280e41bc748b513ebbbcc6728b5cd9f0b"],
    "collecte en_cours": ["278700ddcba91c4d5edb27ca9ca9927b0136b54ece64b5d30d46cf63ee8292ab", "209a1c33a185050af22ee65e0941e6f280e41bc748b513ebbbcc6728b5cd9f0b"],
    "collecte en_erreur": ["2d8446f102ba61931a2c37b9699f724f56dfe09a6ea404db5ff7ae27f9e37e8d", "430be19d5f5f2ffdcad1365ac8877200944f91399bf3692e33708b8e2d5d28b1"],
    "collecte pas_encore": ["bcb8890113621a372c74f4dca3207dd32f7306e06efd876deb41526484c0ef5f", "0e8458900113448716a99e4d70a467a4415269cb6e9b9fc5169020f02b2e27bc"],
    "collecte faite": ["0195f78b173cc844d2713cf19e6031b779d58fb4485bc5c31c5b425c52cbb4b3", "b863dc7c1500207f35a8a2ba4aaf36d69f6b5c9c269ceca72ab0db70ddbb9b2a"],
    "arretee": ["f9939937534f79eb90c89bf3c3af2cbb68b82cbd4528e83c9d2eaa23a7e57ffb", "557681cf656a305f118fffb36a25cb8eb8fc78737fe17d7bfc1e3f29ef98ee74"],
    "lettres 0": ["0195f78b173cc844d2713cf19e6031b779d58fb4485bc5c31c5b425c52cbb4b3", "b863dc7c1500207f35a8a2ba4aaf36d69f6b5c9c269ceca72ab0db70ddbb9b2a"],
    "lettres tout": ["6d01c8d393f27cb5ee8d876484e4c6671392403d7dfc7afa934e180844c1ab37", "5fb36a18d2af5c9f1905a393bc1be98b0bc9f17906631f614eea928658e1b54e"],
    "lettres un devis": ["9263628768d959cc0ce7b5c2c45246b71ce8eef31c95b8b59df94e9febd09150", "68ed642a09937c94f225db5c22559bd6d6c7083b31593258a3f95345e58fcf02"],
    "lettres relances": ["5d38d2c8681f0c22cd35806f91a5d01e84e4b0d516c2fa3987ebbd3504005da8", "0d1cc9a96e2d557a602d3922af14b95b1f09f3d013a5b627cbb2aa604b58c46b"],
    "pas_encore + lettres": ["3152c31ba43b024e694aa111df0c1ea1969feb3a6eb11821039aab3ce921cd0a", "0c28e1c23508c050ee527d7bf9817db9ab1ea76a78e240db4ea43ced8ffeca12"],
  };
  const cas: Record<string, unknown[]> = {};
  for (const e of [null, "en_cours", "en_erreur", "pas_encore", "faite"] as const) cas[`collecte ${e}`] = [sectionCollecteManquee(e, link)];
  cas["arretee"] = [sectionCollecteArretee(link)];
  cas["lettres 0"] = [sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 0, devisARelancer: 0, aRelancer: 0, rappelsDevis: 0 }, link)];
  cas["lettres tout"] = [sectionLettresEtOffres({ drafts: 2, courrier: 1, followUps: 3, devisARelancer: 2, aRelancer: 4, rappelsDevis: null }, link)];
  cas["lettres un devis"] = [sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 0, devisARelancer: 1, aRelancer: null }, link)];
  cas["lettres relances"] = [sectionLettresEtOffres({ drafts: 1, courrier: 0, followUps: 2, devisARelancer: 0, rappelsDevis: 0 }, link)];
  cas["pas_encore + lettres"] = [sectionCollecteManquee("pas_encore", link, null), sectionLettresEtOffres({ drafts: 2, courrier: 1, followUps: 3, devisARelancer: 2, aRelancer: 4 }, link)];
  for (const [nom, sections] of Object.entries(cas)) {
    const r = await rendre(sections);
    assert.deepEqual([await empreinte(r.text), await empreinte(r.html)], attendu[nom], nom);
  }
});

test("collecte en panne (la règle de l'accueil) : « Collecte du matin en panne », depuis quand, et l'écran Réglages", async () => {
  const { etatVuDeLaCollecte } = await import("@/today/collecte-vue");
  // La décision : la même fonction que l'accueil. 6 h 45 UTC sans tâche du matin, dernière collecte le 6 novembre : en panne ;
  // 5 h 30 UTC : en retard seulement (les mots d'avant) ; interrupteur arrêté : « arretee » (la rubrique de l'arrêt).
  const lu = (maintenant: number, active = true, changeeLe: string | null = null) =>
    etatVuDeLaCollecte("pas_encore", { active, derniereReussie: "2026-11-06T05:20:00Z", maintenant, changeeLe });
  assert.equal(lu(MATIN), "en_panne");
  assert.equal(lu(TROP_TOT), "en_panne", "la dernière collecte date d'avant hier : en panne même avant l'heure");
  assert.equal(etatVuDeLaCollecte("pas_encore", { active: true, derniereReussie: "2026-11-17T05:20:00Z", maintenant: TROP_TOT }), "pas_encore", "en retard seulement");
  assert.equal(lu(MATIN, false), "arretee");
  assert.equal(etatVuDeLaCollecte("pas_encore", { active: true, derniereReussie: "2026-11-06T05:20:00Z", maintenant: MATIN, changeeLe: "2026-11-18T06:30:00Z" }), "reprend_demain", "remise en marche ce matin après l'heure");

  const panne = sectionCollecteManquee("pas_encore", link, { derniereReussie: "2026-11-06T05:20:00Z", maintenant: MATIN });
  assert.deepEqual(panne, {
    title: "Collecte du matin en panne",
    groups: [{ lines: [{ text: "Aucune collecte depuis le 6 novembre : la collecte automatique n'a pas tourné ce matin. Voyez l'écran Réglages.", href: "https://exemple.invalid/parametres#collecte-du-matin", urgent: true }] }],
  });
  const r = await rendre([panne]);
  assert.match(r.text, /^COLLECTE DU MATIN EN PANNE$/m);
  assert.match(r.text, /Aucune collecte depuis le 6 novembre : la collecte automatique n'a pas tourné ce matin\. Voyez l'écran Réglages\./);
  assert.match(r.html, /Collecte du matin en panne/);
  assert.match(r.html, /href="https:\/\/exemple\.invalid\/parametres#collecte-du-matin"/);
  assert.doesNotMatch(r.text, /PAS DE COLLECTE CE MATIN|n'a pas encore eu lieu/);
  // Une collecte lancée à la main aujourd'hui, ou aucune collecte encore : les mots de l'accueil.
  assert.equal(
    sectionCollecteManquee("pas_encore", link, { derniereReussie: "2026-11-18T06:10:00Z", maintenant: MATIN })?.groups[0].lines[0].text,
    "La collecte automatique de ce matin n'a pas eu lieu : voyez Réglages.",
  );
  assert.equal(sectionCollecteManquee("pas_encore", link, { derniereReussie: null, maintenant: MATIN })?.groups[0].lines[0].text, "Aucune collecte n'a encore eu lieu : voyez Réglages.");
  // La panne ne touche qu'à « pas encore » : erreur, en cours, faite gardent leurs mots.
  for (const e of ["en_erreur", "en_cours", "faite"] as const) {
    assert.deepEqual(sectionCollecteManquee(e, link, { derniereReussie: null, maintenant: MATIN }), sectionCollecteManquee(e, link), e);
  }
  // Le récapitulatif décide par etatVuDeLaCollecte (une seule source), jamais par une copie de la règle.
  const build = readFileSync("src/digest/build.ts", "utf8");
  assert.match(build, /etatVuDeLaCollecte\("pas_encore"/);
  assert.doesNotMatch(build, /collecteAttendueLe|MARGE_COLLECTE_MS|COLLECTE_PREVUE_UTC/);
});

test("rappel d'un devis : une ligne avec les devis, au singulier et au pluriel, vers Aujourd'hui ; absente sans rappel", async () => {
  const base = { drafts: 0, courrier: 0, followUps: 0, devisARelancer: 2, aRelancer: 0 };
  const un = sectionLettresEtOffres({ ...base, rappelsDevis: 1 }, link);
  assert.deepEqual(un?.groups[0].lines, [
    { text: "2 devis à relancer", href: "https://exemple.invalid/chantiers?etape=devis" },
    { text: "1 devis attend une réponse depuis un mois : gagné, perdu, ou le laisser ?", href: "https://exemple.invalid/" },
  ]);
  assert.equal(sectionLettresEtOffres({ ...base, rappelsDevis: 3 }, link)?.groups[0].lines[1].text, "3 devis attendent une réponse depuis un mois : gagné, perdu, ou le laisser ?");
  for (const rien of [0, null, undefined]) assert.equal(sectionLettresEtOffres({ ...base, rappelsDevis: rien }, link)?.groups[0].lines.length, 1, String(rien));
  // Seule, elle fait la rubrique (et le récapitulatif).
  const seule = sectionLettresEtOffres({ drafts: 0, courrier: 0, followUps: 0, devisARelancer: 0, aRelancer: 0, rappelsDevis: 2 }, link);
  assert.equal(seule?.title, "Vos lettres et offres");
  const r = await rendre([seule]);
  assert.match(r.text, /2 devis attendent une réponse depuis un mois : gagné, perdu, ou le laisser \?/);
  assert.match(r.html, /2 devis attendent une réponse depuis un mois : gagné, perdu, ou le laisser \?/);
});

test("ce qui fait partir le récapitulatif : un rappel de devis à lui seul, une panne (comme « pas encore ») ; rien d'autre ne change", async () => {
  const { recapVide } = await import("./build");
  const zero = { projects: 0, forts: 0, finProche: 0, drafts: 0, courrier: 0, followUps: 0, devisARelancer: 0, rappelsDevis: 0, deadlines: 0, documents: 0, actions: 0 };
  assert.equal(recapVide(zero, "faite"), true);
  assert.equal(recapVide(zero, "arretee"), true);
  assert.equal(recapVide({ ...zero, rappelsDevis: 1 }, "faite"), false, "un rappel seul fait partir l'e-mail");
  assert.equal(recapVide(zero, "pas_encore"), false, "pas encore faite (ou en panne) : l'e-mail part, comme avant");
  assert.equal(recapVide({ ...zero, forts: 3 }, "faite"), true, "« dont notés 4 ou 5 » seul : rien, comme avant");
});
