import assert from "node:assert/strict";
import { test } from "node:test";
import { bordereauDEssai } from "./bordereau-essai";
import type { EstimatePosition } from "./positions";
import { RAISONS } from "./remplir";
import { reprendreLesPrixSaisis } from "./run";
import { chiffrerLesOffres, choisirLaSerie, lireSerie } from "./series";

// Les séries de prix gardées et le chiffrage tout seul (lot 4, base 20261116170000). Classeurs fabriqués, faux client, fausse
// tâche : aucun fichier réel, aucune base, aucun appel à l'IA.

test("série : un .xlsx qui se lit comme un bordereau est une série remplissable ; un PDF seulement si son nom le dit, jamais remplissable", async () => {
  const s = await lireSerie("Dossier.zip › Série de prix CFC 281.xlsx", await bordereauDEssai());
  assert.ok(s);
  assert.deepEqual([s.format, s.lisible, s.remplissable, s.raison, s.postes], ["xlsx", true, true, null, 6]);
  assert.equal(s.empreinte.length, 64);
  assert.equal(await lireSerie("Plan rez.pdf", new Uint8Array([37, 80, 68, 70])), null, "un plan n'est pas une série");
  assert.deepEqual(
    (({ lisible, remplissable, raison }) => ({ lisible, remplissable, raison }))((await lireSerie("Série de prix CFC 281.pdf", new Uint8Array([37, 80, 68, 70])))!),
    { lisible: false, remplissable: false, raison: RAISONS.pdf },
  );
  assert.equal(await lireSerie("Notes.docx", new Uint8Array([1])), null);
});

type Ligne = Record<string, unknown>;
function fauxClient(tables: Record<string, Ligne[]>) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const vises = () => (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => l[k] !== v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        maybeSingle: async () => ({ data: vises()[0] ?? null, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
          if (valeurs) for (const l of v) Object.assign(l, valeurs);
          return Promise.resolve({ data: v, error: null, count: v.length }).then(r);
        },
      };
      return b;
    },
  } as never;
}

test("chiffrage tout seul : une fois par série et par entreprise dont l'offre est en préparation ; jamais une offre déposée ni sans bibliothèque", async () => {
  const tables: Record<string, Ligne[]> = {
    dossier_series: [{ id: "s1", project_id: "p1", empreinte: "a".repeat(64), path: "x", name: "s.xlsx", lisible: true, choisie: false }],
    offer_drafts: [
      { project_id: "p1", kind: "offre", company_id: "c1", status: "brouillon", depose_le: null },
      { project_id: "p1", kind: "offre", company_id: "c2", status: "pret", depose_le: "2026-11-16T08:00:00.000Z" },
      { project_id: "p1", kind: "offre", company_id: "c3", status: "brouillon", depose_le: null },
      { project_id: "p1", kind: "offre", company_id: "c4", status: "brouillon", depose_le: null },
    ],
    estimates: [{ project_id: "p1", company_id: "c3", source_empreinte: "a".repeat(64), status: "done" }],
    price_items: [{ company_id: "c1" }, { company_id: "c2" }, { company_id: "c3" }],
  };
  const lances: unknown[] = [];
  assert.equal(await chiffrerLesOffres(fauxClient(tables), "p1", async (p) => void lances.push(p)), 1);
  assert.deepEqual(lances, [{ projectId: "p1", companyId: "c1", serieId: "s1" }], "c2 déposée, c3 déjà chiffrée sur cette série, c4 sans bibliothèque");
  // Deux séries lisibles, aucune choisie : rien n'est lancé tant que le patron n'a pas choisi.
  tables.dossier_series.push({ id: "s2", project_id: "p1", empreinte: "b".repeat(64), path: "y", name: "t.xlsx", lisible: true, choisie: false });
  assert.equal(await chiffrerLesOffres(fauxClient(tables), "p1", async () => undefined), 0);
  assert.deepEqual(await choisirLaSerie(fauxClient(tables), "p1", "s2"), {});
  assert.deepEqual(tables.dossier_series.map((s) => s.choisie), [false, true]);
  assert.deepEqual(await choisirLaSerie(fauxClient(tables), "p2", "s2"), { error: "Série introuvable : rechargez la page." });
});

const poste = (row: number, designation: string, plus: Partial<EstimatePosition> = {}): EstimatePosition => ({
  row,
  feuille_rang: 2,
  position: `1.${row}`,
  designation,
  context: null,
  quantity: 2,
  unit: "m2",
  matched_item_id: null,
  item_label: null,
  unit_price: null,
  total: null,
  confidence: null,
  note: null,
  ...plus,
});

test("M4 : relancer un chiffrage reprend les prix saisis à la main sur le même poste (clé et désignation) ; les autres sont à revoir", () => {
  const avant = [poste(5, "[Essai] Chape", { unit_price: 41, edited: true }), poste(6, "[Essai] Plinthe", { unit_price: 9, edited: true }), poste(7, "[Essai] Faïence", { unit_price: 60 })];
  const apres = [poste(5, "[Essai] Chape", { unit_price: 38, confidence: "haute" }), poste(6, "[Essai] Plinthe bois"), poste(7, "[Essai] Faïence", { unit_price: 58 })];
  const r = reprendreLesPrixSaisis(avant, apres);
  assert.deepEqual([r.repris, r.aRevoir], [1, 1]);
  assert.deepEqual(r.positions.map((p) => [p.unit_price, p.edited ?? false, p.total]), [[41, true, 82], [null, false, null], [58, false, null]]);
});
