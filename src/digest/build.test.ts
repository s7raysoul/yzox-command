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
