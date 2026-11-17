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
  assert.deepEqual(r, { version: 6, companyId: C, adresseChangee: false });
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
  assert.deepEqual(premier, { version: 6, companyId: C, adresseChangee: false });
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
  assert.match(action, /return \{ message: "Devis enregistré\.", version: r\.version \};/);
  // Deux onglets : le second enregistrement, parti avec l'ancienne version, rend conflit: true jusqu'à l'écran.
  const d = devis();
  const base = fausseBase(d, BIBLIO);
  await enregistrerDevis(base, Q, saisie(5, [{ origin: 0, designation: "Carrelage (Essai)", quantity: "21", unit: "m2", unit_price: "100" }]));
  const r = await enregistrerDevis(base, Q, saisie(5, [{ origin: 0, designation: "Carrelage (Essai)", quantity: "30", unit: "m2", unit_price: "100" }]));
  assert.equal("conflit" in r && r.conflit, true);
});
