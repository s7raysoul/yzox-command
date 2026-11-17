import assert from "node:assert/strict";
import { test } from "node:test";
import { DEVIS_SIGNE } from "./garde-envoi";
import { lireSuivi, noterSigneSurPapier, noterSuivi } from "./papier";

const Q = "44444444-4444-4444-8444-444444444444";
type Ligne = Record<string, unknown>;
function fausseBase(devis: Ligne, reservations: Ligne[] = []) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const vises = () => (table === "quotes" ? [devis] : table === "quote_send_reservations" ? reservations : []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        is: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        update: (v: Ligne) => ((valeurs = v), b),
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
const poste = { cfc: null, designation: "Poste (Essai)", quantity: 2, unit: "m", matched_item_id: null, item_label: null, unit_price: 50, total: 100, confidence: null, source: null, note: null };
const devis = (plus: Ligne = {}): Ligne => ({
  id: Q, company_id: "c1", status: "done", version: 3, positions: [poste], total: 100, created_at: "2026-11-01T10:00:00Z", accepted_at: null, outcome: "devis",
  outcome_note: null, outcome_amount: 100, signed_on_paper_on: null, ...plus,
});

test("signé sur papier : le devis passe en Signés (gagné), avec le jour, le montant final et qui l'a noté", async () => {
  const d = devis();
  assert.deepEqual(await noterSigneSurPapier(fausseBase(d), "u1", Q, { date: "2026-11-15", montant: "95.50" }, "2026-11-17"), { companyId: "c1" });
  assert.deepEqual([d.signed_on_paper_on, d.signed_on_paper_by, d.outcome, d.outcome_amount], ["2026-11-15", "u1", "gagne", 95.5]);
  const sansMontant = devis();
  await noterSigneSurPapier(fausseBase(sansMontant), "u1", Q, { date: "2026-11-17" }, "2026-11-17");
  assert.equal(sansMontant.outcome_amount, 100);
});

test("signé sur papier : refus en clair (futur, avant la création, déjà signé, sans poste, prix manquant)", async () => {
  const refus = async (plus: Ligne, date = "2026-11-15") => {
    const r = await noterSigneSurPapier(fausseBase(devis(plus)), "u1", Q, { date }, "2026-11-17");
    return "error" in r ? r.error : "";
  };
  assert.match(await refus({}, "2026-11-18"), /futur/);
  assert.match(await refus({}, "2026-10-01"), /avant la création/);
  assert.equal(await refus({ accepted_at: "2026-11-12T10:00:00Z" }), DEVIS_SIGNE);
  assert.match(await refus({ outcome: "gagne" }), /déjà noté signé/);
  assert.match(await refus({ positions: [] }), /aucun poste/);
  assert.match(await refus({ positions: [{ ...poste, unit_price: null, total: null }] }), /n'a pas de prix/);
});

test("le suivi : note interne et montant final, lus et écrits (une clé absente ne change rien)", async () => {
  const d = devis({ accepted_at: "2026-11-12T10:00:00Z" });
  assert.deepEqual(await noterSuivi(fausseBase(d), Q, { note: "  Rappeler en janvier (Essai)  " }), { companyId: "c1" });
  assert.deepEqual([d.outcome_note, d.outcome_amount], ["Rappeler en janvier (Essai)", 100]);
  await noterSuivi(fausseBase(d), Q, { montantFinal: "2'000" });
  // Le montant tapé est une saisie : son origine et son moment reviennent avec lui (formes-base.md, u).
  const lu = await lireSuivi(fausseBase(d), Q);
  assert.deepEqual({ ...lu, montantSaisiLe: typeof lu?.montantSaisiLe }, { note: "Rappeler en janvier (Essai)", montantFinal: 2000, origineMontant: "saisi", montantSaisiLe: "string", signeSurPapierLe: null });
  assert.deepEqual(await noterSuivi(fausseBase(d), Q, { montantFinal: "beaucoup" }), { error: "Montant invalide : indiquez un montant en CHF, par exemple 2'098.35." });
});

test("N2 : signé sur papier pendant un e-mail réservé : refusé, rien n'est écrit", async () => {
  const { ENVOI_EN_COURS_PAPIER } = await import("./papier");
  const d = devis();
  const r = await noterSigneSurPapier(fausseBase(d, [{ quote_id: Q, channel: "email" }]), "u1", Q, { date: "2026-11-15" }, "2026-11-17");
  assert.deepEqual(r, { error: ENVOI_EN_COURS_PAPIER });
  assert.equal(ENVOI_EN_COURS_PAPIER, "Un envoi de ce devis est en cours : répondez d'abord s'il est parti.");
  assert.deepEqual([d.signed_on_paper_on, d.outcome], [null, "devis"]);
});

test("N2 : « Oui, il est parti » sur un devis signé sur papier entre-temps libère la réservation au lieu d'échouer à chaque essai", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
  const enregistrer = send.slice(send.indexOf("async enregistrer(quoteId, r, messageId)"));
  assert.match(enregistrer.slice(0, 600), /accepted_at, signed_on_paper_on"/);
  assert.match(enregistrer, /if \(estSigne\(quote\)\) \{\n\s+await admin\.from\("quote_send_reservations"\)\.delete\(\)/);
  const { MESSAGE_SIGNE_PENDANT_L_ENVOI } = await import("./envoi-reserve");
  assert.match(MESSAGE_SIGNE_PENDANT_L_ENVOI, /sur papier/);
});

test("la signature (en ligne ou sur papier) efface la prochaine relance dans la base, plus dans le code (20261117260000)", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  // La base le fait dans la même écriture que la signature (accept_quote_signed, quotes_signe_sur_papier, quotes_signe_relances) :
  const migration = readFileSync(join(process.cwd(), "supabase/migrations/20261117260000_devis_derniere_relecture.sql"), "utf8");
  assert.match(migration, /next_action_on := null/);
  assert.match(migration, /quotes_signe_relances/);
  // le code ne le refait plus (ni effacement après la signature en ligne, ni retrait des relances après la signature sur papier).
  const accept = readFileSync(join(process.cwd(), "src/quotes/accept.ts"), "utf8");
  assert.doesNotMatch(accept, /\.update\(\{ next_action_on: null \}\)/);
  assert.doesNotMatch(accept, /from\("follow_ups"\)\.delete\(\)/);
  const papier = readFileSync(join(process.cwd(), "src/quotes/papier.ts"), "utf8");
  assert.doesNotMatch(papier, /next_action_on: null/);
  const actions = readFileSync(join(process.cwd(), "src/app/(app)/_devis/actions.ts"), "utf8");
  const action = actions.slice(actions.indexOf("export async function noterSigneSurPapier("), actions.indexOf("export async function noterSigneSurPapier(") + 900);
  assert.doesNotMatch(action, /follow_ups/);
});

test("note de suivi : le même montant retapé autrement (« 2'098.35 », « 2098.35 ») n'est pas une saisie, il continue de suivre les envois", async () => {
  const d = devis({ outcome_amount: 2098.35, outcome_amount_origine: "envoi", outcome_amount_saisi_le: null });
  for (const tape of ["2098.35", "2'098.35", 2098.35]) {
    assert.deepEqual(await noterSuivi(fausseBase(d), Q, { montantFinal: tape }), { companyId: "c1" });
    assert.deepEqual([d.outcome_amount, d.outcome_amount_origine, d.outcome_amount_saisi_le], [2098.35, "envoi", null], String(tape));
  }
  // Avec la note : la note est écrite, le montant inchangé garde son origine.
  assert.ok("companyId" in (await noterSuivi(fausseBase(d), Q, { montantFinal: "2'098.35", note: "Rappeler (Essai)" })));
  assert.deepEqual([d.outcome_note, d.outcome_amount_origine], ["Rappeler (Essai)", "envoi"]);
  // Un autre montant : une saisie, datée.
  assert.ok("companyId" in (await noterSuivi(fausseBase(d), Q, { montantFinal: "2100" })));
  assert.deepEqual([d.outcome_amount, d.outcome_amount_origine, typeof d.outcome_amount_saisi_le], [2100, "saisi", "string"]);
});
