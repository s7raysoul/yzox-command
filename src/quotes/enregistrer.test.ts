import assert from "node:assert/strict";
import { test } from "node:test";
import { CONFLIT_DE_VERSION, enregistrerDevis, lirePostesSaisis } from "./enregistrer";
import type { QuotePosition } from "./positions";

// Enregistrement d'un devis (saveQuote) : fausse base en mémoire ; la bibliothèque de prix n'y est que lue.

const C = "11111111-1111-4111-8111-111111111111";
const ARTICLE = "22222222-2222-4222-8222-222222222222";
const AUTRE = "33333333-3333-4333-8333-333333333333";
const Q = "44444444-4444-4444-8444-444444444444";

const lu = (designation: string, unit: string, matched: string | null = null): QuotePosition => ({
  cfc: "281.6", designation, quantity: 20, unit, matched_item_id: matched, item_label: matched ? "Article (Essai)" : null, unit_price: 100, total: 2000,
  confidence: "faible", source: "Plan (Essai)", note: null,
});

test("poste lu par l'IA : l'unité se change (l'article ne vaut plus pour lui), le CFC reste celui de la lecture", () => {
  const r = lirePostesSaisis([{ origin: 0, cfc: "999", designation: "Carrelage (Essai)", quantity: "20", unit: "m", unit_price: "100" }], [lu("Carrelage (Essai)", "m2", ARTICLE)]);
  assert.ok("positions" in r);
  assert.deepEqual([r.positions[0].unit, r.positions[0].cfc, r.positions[0].matched_item_id, r.content], ["m", "281.6", null, true]);
  // Même unité écrite autrement (« m² » pour « m2 ») : l'article reste.
  const meme = lirePostesSaisis([{ origin: 0, designation: "Carrelage (Essai)", quantity: "20", unit: "m²", unit_price: "100" }], [lu("Carrelage (Essai)", "m2", ARTICLE)]);
  assert.ok("positions" in meme);
  assert.equal(meme.positions[0].matched_item_id, ARTICLE);
});

test("poste neuf : l'article choisi est retenu pour vérification ; une question de l'IA reste tant qu'on n'y répond pas", () => {
  const avecQuestion = { ...lu("Plinthe (Essai)", "m"), question: { texte: "Quelle hauteur ?", choix: [{ libelle: "8 cm", quantite: 8 }] } };
  const r = lirePostesSaisis(
    [
      { origin: 0, designation: "Plinthe (Essai)", quantity: "20", unit: "m", unit_price: "100" },
      { origin: null, designation: "Faïence (Essai)", quantity: "3", unit: "m²", unit_price: "45", item_id: ARTICLE },
    ],
    [avecQuestion],
  );
  assert.ok("positions" in r);
  assert.deepEqual([...r.articles], [[1, ARTICLE]]);
  assert.equal(r.positions[0].question?.texte, "Quelle hauteur ?");
  const repondue = lirePostesSaisis([{ origin: 0, designation: "Plinthe (Essai)", quantity: "8", unit: "m", unit_price: "100" }], [avecQuestion]);
  assert.ok("positions" in repondue);
  assert.equal(repondue.positions[0].question, undefined);
  assert.deepEqual(lirePostesSaisis([{ origin: null, designation: "X", quantity: "1", item_id: "pas-un-uuid" }], []), { error: "Postes illisibles : rechargez la page." });
});

type Ligne = Record<string, unknown>;
/** Le résultat sans l'empreinte (vérifiée à part). */
const sansEmpreinte = (r: unknown) => {
  const { empreinte, ...reste } = r as Record<string, unknown>;
  assert.ok(typeof empreinte === "string" || empreinte === undefined);
  return reste;
};
/** Fausse base : le devis (mis à jour seulement à la bonne version), la bibliothèque (lue), aucune réservation. */
function fausseBase(devis: Ligne, bibliotheque: Ligne[], ecritures: string[] = []) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const lignes = () => (table === "quotes" ? [devis] : table === "price_items" ? bibliotheque : []);
      const vises = () => lignes().filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        update: (v: Ligne) => (ecritures.push(table), (valeurs = v), b),
        insert: () => (ecritures.push(`insert:${table}`), b),
        delete: () => (ecritures.push(`delete:${table}`), b),
        maybeSingle: async () => ({ data: vises()[0] ? { ...vises()[0] } : null, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
          if (valeurs) for (const l of v) Object.assign(l, valeurs);
          return Promise.resolve({ data: v.map((l) => ({ ...l })), error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
}

const devis = (): Ligne => ({
  id: Q, company_id: C, status: "done", version: 5, positions: [lu("Carrelage (Essai)", "m2")], title: "Balcons (Essai)", client_name: null, client_email: null,
  client_address: null, accepted_at: null, sent_at: null, sent_version: null, sent_channel: null, discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null,
});
const saisie = (version: number, positions: unknown[]) => {
  const f = new FormData();
  f.set("version", String(version));
  f.set("title", "Balcons (Essai)");
  f.set("positions", JSON.stringify(positions));
  return f;
};
const BIBLIO = [{ id: ARTICLE, company_id: C, designation: "Faïence murale (Essai)" }, { id: AUTRE, company_id: "autre-entreprise", designation: "Autre (Essai)" }];

test("enregistrement : la version écrite est rendue ; l'article d'un poste neuf est gardé, vérifié dans la bibliothèque de l'entreprise", async () => {
  const d = devis();
  const ecritures: string[] = [];
  const lignes = [
    { origin: 0, designation: "Carrelage (Essai)", quantity: "20", unit: "m2", unit_price: "100" },
    { origin: null, designation: "Faïence (Essai)", quantity: "3", unit: "m²", unit_price: "45", item_id: ARTICLE },
  ];
  const r = await enregistrerDevis(fausseBase(d, BIBLIO, ecritures), Q, saisie(5, lignes));
  assert.deepEqual(sansEmpreinte(r), { version: 6, companyId: C, adresseChangee: false });
  const postes = d.positions as QuotePosition[];
  assert.deepEqual([postes[1].matched_item_id, postes[1].item_label], [ARTICLE, "Faïence murale (Essai)"]);
  // La bibliothèque n'est que lue : seule la ligne du devis est écrite.
  assert.deepEqual(ecritures, ["quotes"]);

  const autre = await enregistrerDevis(fausseBase(devis(), BIBLIO), Q, saisie(5, [{ ...lignes[1], item_id: AUTRE }]));
  assert.match("error" in autre ? autre.error : "", /n'est pas dans la bibliothèque de cette entreprise/);
});

test("enregistrements qui se croisent : le second, parti avec l'ancienne version, est refusé en clair, rien n'est écrasé", async () => {
  const d = devis();
  const base = fausseBase(d, BIBLIO);
  const premier = await enregistrerDevis(base, Q, saisie(5, [{ origin: 0, designation: "Carrelage (Essai)", quantity: "21", unit: "m2", unit_price: "100" }]));
  assert.deepEqual(sansEmpreinte(premier), { version: 6, companyId: C, adresseChangee: false });
  const second = await enregistrerDevis(base, Q, saisie(5, [{ origin: 0, designation: "Carrelage (Essai)", quantity: "22", unit: "m2", unit_price: "100" }]));
  assert.deepEqual(second, { error: CONFLIT_DE_VERSION, conflit: true });
  assert.equal((d.positions as QuotePosition[])[0].quantity, 21);
});

test("B1 : un écran ouvert pendant la lecture des plans ne peut pas effacer les postes trouvés par l'IA", async () => {
  const { LECTURE_EN_COURS } = await import("./enregistrer");
  // Pendant la lecture : refusé comme un conflit.
  const enLecture = { ...devis(), status: "processing", version: 0, positions: [] };
  assert.deepEqual(await enregistrerDevis(fausseBase(enLecture, BIBLIO), Q, saisie(0, [{ origin: null, designation: "Poste tapé (Essai)", quantity: "1", unit_price: "10" }])), {
    error: LECTURE_EN_COURS,
    conflit: true,
  });
  // Lecture finie (version 0 → 1, deux postes trouvés) pendant que l'écran tient encore la version 0 et un seul poste tapé.
  const finie = { ...devis(), version: 1, positions: [lu("Carrelage (Essai)", "m2"), lu("Plinthe (Essai)", "m")] };
  const r = await enregistrerDevis(fausseBase(finie, BIBLIO), Q, saisie(0, [{ origin: null, designation: "Poste tapé (Essai)", quantity: "1", unit_price: "10" }]));
  assert.deepEqual(r, { error: CONFLIT_DE_VERSION, conflit: true });
  assert.deepEqual((finie.positions as QuotePosition[]).map((p) => p.designation), ["Carrelage (Essai)", "Plinthe (Essai)"]);
});

test("saveQuote transmet tel quel le refus (conflit, aConfirmer) et rend la version écrite", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const source = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/[id]/devis/actions.ts"), "utf8");
  const action = source.slice(source.indexOf("export async function saveQuote("), source.indexOf("export async function locateQuoteSite"));
  assert.match(action, /Promise<ResultatEnregistrement>/);
  assert.match(action, /if \("error" in r\) return r;/);
  assert.match(action, /\{ message: messageEnregistre\(\), version: r\.version, empreinte: r\.empreinte \}/);
  assert.match(action, /\{ message: messageEnregistre\(r\.champs\), version: r\.version, empreinte: r\.empreinte, champs: r\.champs \}/);
  // Deux onglets : le second enregistrement, parti avec l'ancienne version, rend conflit: true jusqu'à l'écran.
  const d = devis();
  const base = fausseBase(d, BIBLIO);
  await enregistrerDevis(base, Q, saisie(5, [{ origin: 0, designation: "Carrelage (Essai)", quantity: "21", unit: "m2", unit_price: "100" }]));
  const r = await enregistrerDevis(base, Q, saisie(5, [{ origin: 0, designation: "Carrelage (Essai)", quantity: "30", unit: "m2", unit_price: "100" }]));
  assert.equal("conflit" in r && r.conflit, true);
});

const POSTE = (quantite: string) => [{ origin: 0, designation: "Carrelage (Essai)", quantity: quantite, unit: "m2", unit_price: "100" }];

test("e-mail ou téléphone du client mal écrit : le reste est enregistré, l'ancienne valeur gardée, la phrase revient pour le champ", async () => {
  const { EMAIL_NON_VALABLE, TELEPHONE_NON_VALABLE, messageEnregistre } = await import("./enregistrer");
  const d: Ligne = { ...devis(), client_email: "ancien@exemple.ch", client_phone: "021 000 00 00" };
  const f = saisie(5, POSTE("24"));
  f.set("client_email", "nouveau@exemple");
  f.set("client_phone", "abc");
  const r = await enregistrerDevis(fausseBase(d, BIBLIO), Q, f);
  assert.deepEqual(sansEmpreinte(r), { version: 6, companyId: C, adresseChangee: false, champs: { client_email: EMAIL_NON_VALABLE, client_phone: TELEPHONE_NON_VALABLE } });
  assert.equal((d.positions as QuotePosition[])[0].quantity, 24);
  assert.equal(d.client_email, "ancien@exemple.ch");
  assert.equal(d.client_phone, "021 000 00 00");
  assert.equal(messageEnregistre("champs" in r ? r.champs : undefined), "Devis enregistré, sauf l'e-mail du client et le téléphone du client : corrigez le champ en rouge.");
  assert.equal(messageEnregistre(), "Devis enregistré.");
  // Bien écrits : pris, sans phrase.
  const g = saisie(6, POSTE("24"));
  g.set("client_email", "nouveau@exemple.ch");
  g.set("client_phone", "079 123 45 67");
  assert.deepEqual(sansEmpreinte(await enregistrerDevis(fausseBase(d, BIBLIO), Q, g)), { version: 7, companyId: C, adresseChangee: false });
  assert.deepEqual([d.client_email, d.client_phone], ["nouveau@exemple.ch", "079 123 45 67"]);
});

test("enregistrement tout seul : on tape pendant qu'un enregistrement part ; le suivant repart de la version rendue, rien ne se perd", async () => {
  const d = devis();
  const base = fausseBase(d, BIBLIO);
  // L'écran envoie la quantité 21 à la version 5, l'utilisateur tape 22 pendant ce temps.
  const premier = await enregistrerDevis(base, Q, saisie(5, POSTE("21")));
  assert.ok("version" in premier);
  // L'enregistrement suivant part avec la version rendue (6) et ce qui est à l'écran (22) : pris.
  const suivant = await enregistrerDevis(base, Q, saisie(premier.version, POSTE("22")));
  assert.deepEqual(sansEmpreinte(suivant), { version: 7, companyId: C, adresseChangee: false });
  assert.equal((d.positions as QuotePosition[])[0].quantity, 22);
  // Un écran qui n'attend pas la réponse et renvoie avec la version 5 : refusé en conflit, rien n'est écrasé.
  assert.deepEqual(await enregistrerDevis(base, Q, saisie(5, POSTE("99"))), { error: CONFLIT_DE_VERSION, conflit: true });
  assert.equal((d.positions as QuotePosition[])[0].quantity, 22);
});

test("enregistrement tout seul, coupure : la réponse s'est perdue ; le même envoi rejoué est refusé en conflit, ce qui est écrit reste", async () => {
  const d = devis();
  const base = fausseBase(d, BIBLIO);
  // Écrit en base (version 6), mais la réponse n'arrive pas à l'écran (réseau coupé) : l'écran tient toujours la version 5.
  await enregistrerDevis(base, Q, saisie(5, POSTE("21")));
  const rejoue = await enregistrerDevis(base, Q, saisie(5, POSTE("21")));
  assert.deepEqual(rejoue, { error: CONFLIT_DE_VERSION, conflit: true });
  assert.deepEqual([d.version, (d.positions as QuotePosition[])[0].quantity], [6, 21]);
  // Rien n'est écrit quand la base ne répond pas : la lecture du devis échoue, le refus est clair, aucune écriture.
  const ecritures: string[] = [];
  const coupee = {
    from: (table: string) => {
      const b = { select: () => b, eq: () => b, update: () => (ecritures.push(table), b), maybeSingle: async () => ({ data: null, error: { message: "fetch failed" } }) };
      return b;
    },
  } as never;
  const { PAS_ENREGISTRE } = await import("./enregistrer");
  assert.deepEqual(await enregistrerDevis(coupee, Q, saisie(6, POSTE("30"))), { error: PAS_ENREGISTRE });
  assert.deepEqual(ecritures, []);
});

test("même version, postes écrits entre-temps (article rattaché, question écartée chez le client) : l'enregistrement automatique est refusé en conflit", async () => {
  const { empreinteDesPostes } = await import("./empreinte");
  // Devis chez le client : la version 5 est celle qui est partie.
  const d: Ligne = { ...devis(), sent_at: "2026-11-10T10:00:00Z", sent_version: 5, sent_channel: "email" };
  const base = fausseBase(d, BIBLIO);
  const lue = empreinteDesPostes(d.positions);
  // Une écriture qui garde la version (question écartée) change les postes.
  d.positions = [{ ...(d.positions as QuotePosition[])[0], matched_item_id: ARTICLE, item_label: "Faïence murale (Essai)" }];
  const f = saisie(5, POSTE("20"));
  f.set("empreinte", lue);
  assert.deepEqual(await enregistrerDevis(base, Q, f), { error: CONFLIT_DE_VERSION, conflit: true });
  assert.equal((d.positions as QuotePosition[])[0].matched_item_id, ARTICLE);
  // Avec l'empreinte à jour, l'enregistrement passe et rend l'empreinte des postes écrits, la même qu'à la relecture.
  const g = saisie(5, POSTE("22"));
  g.set("empreinte", empreinteDesPostes(d.positions));
  g.set("confirme_correction", "1");
  const r = await enregistrerDevis(base, Q, g);
  assert.ok("version" in r);
  assert.equal(r.empreinte, empreinteDesPostes(d.positions));
  // Sans empreinte (ancien écran) : seule la version compte.
  const sans = await enregistrerDevis(base, Q, saisie(r.version, POSTE("21")));
  assert.ok("version" in sans, JSON.stringify(sans));
});

test("empreinte des postes : la même liste lue deux fois, clés dans un autre ordre, donne la même empreinte", async () => {
  const { empreinteDesPostes } = await import("./empreinte");
  const a = [{ designation: "A (Essai)", quantity: 8, unit_price: 17.1, question: { texte: "Q ?", choix: [{ libelle: "a" }] } }];
  const b = [{ unit_price: 17.1, question: { choix: [{ libelle: "a" }], texte: "Q ?" }, quantity: 8, designation: "A (Essai)" }];
  assert.equal(empreinteDesPostes(a), empreinteDesPostes(b));
  assert.equal(empreinteDesPostes(JSON.parse(JSON.stringify(a))), empreinteDesPostes(a));
  assert.notEqual(empreinteDesPostes(a), empreinteDesPostes([{ ...a[0], quantity: 9 }]));
  assert.equal(empreinteDesPostes(null), empreinteDesPostes([]));
});
