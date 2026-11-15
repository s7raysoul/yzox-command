import assert from "node:assert/strict";
import { test } from "node:test";
import { remettreAvec } from "./actions";
import { CHANGE, RETRIE, signature, type Annonce } from "./reprise";

// remettreATrier avec un faux client : une petite base en mémoire qui comprend les filtres utilisés (in, eq, is), la
// suppression qui rend les lignes supprimées (select), l'insertion sans écraser (upsert ignoreDuplicates), et un crochet
// « avant » pour simuler ce qui se passe entre la lecture et les suppressions (une lettre qui part, qui passe « à imprimer »).

type Ligne = Record<string, unknown>;
type Tables = Record<string, Ligne[]>;

function fauxClient(tables: Tables, avant?: (table: string, tables: Tables) => void) {
  const supprimes: Record<string, number> = {};
  const client = {
    rpc() {
      // Relecture du chantier (lireChantier) : il n'est sur aucune liste dans cette base en mémoire.
      const r = { eq: () => r, limit: () => Promise.resolve({ data: [], error: null }) };
      return r;
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let mode: "lire" | "supprimer" | "inserer" = "lire";
      let aInserer: Ligne[] = [];
      let cle = "id";
      const b = {
        select: () => b,
        order: () => b,
        limit: () => b,
        in: (col: string, vals: unknown[]) => (filtres.push((l) => vals.includes(l[col])), b),
        eq: (col: string, val: unknown) => (filtres.push((l) => l[col] === val), b),
        is: (col: string, val: unknown) => (filtres.push((l) => (l[col] ?? null) === val), b),
        neq: (col: string, val: unknown) => (filtres.push((l) => l[col] !== val), b),
        delete: () => ((mode = "supprimer"), b),
        upsert: (lignes: Ligne[] | Ligne, o: { onConflict: string }) => ((mode = "inserer"), (aInserer = Array.isArray(lignes) ? lignes : [lignes]), (cle = o.onConflict), b),
        then(resoudre: (r: { data: Ligne[]; error: null }) => unknown) {
          const lignes = (tables[table] ??= []);
          if (mode === "supprimer") {
            avant?.(table, tables);
            const vises = lignes.filter((l) => filtres.every((f) => f(l)));
            tables[table] = lignes.filter((l) => !vises.includes(l));
            supprimes[table] = (supprimes[table] ?? 0) + vises.length;
            return Promise.resolve({ data: vises, error: null }).then(resoudre);
          }
          if (mode === "inserer") {
            const nouvelles = aInserer.filter((n) => !lignes.some((l) => l[cle] === n[cle]));
            lignes.push(...nouvelles.map((n) => ({ ...n })));
            return Promise.resolve({ data: nouvelles, error: null }).then(resoudre);
          }
          return Promise.resolve({ data: lignes.filter((l) => filtres.every((f) => f(l))), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return { client: client as never, supprimes };
}

const P = "00000000-0000-4000-8000-0000000000a1";
const DECIDE = "2026-11-15T09:00:00.000Z";
const MODIF = "2026-11-15T08:00:00.000Z";

function base(): Tables {
  return {
    project_triage: [{ project_id: P, decision: "garder", decided_at: DECIDE, company_ids: ["c1"] }],
    offer_drafts: [{ id: "d1", project_id: P, kind: "offre", status: "brouillon", sent_at: null, updated_at: MODIF }],
    project_contacts: [{ id: "m1", project_id: P, status: "pret", sent_at: null, updated_at: MODIF }],
    quotes: [],
    jobs: [],
    follow_ups: [],
  };
}
const ANNONCE: Annonce = { decidedAt: DECIDE, brouillons: [signature({ id: "d1", updated_at: MODIF })], messages: [signature({ id: "m1", updated_at: MODIF })] };

test("remettreATrier : supprime exactement ce qui était annoncé, et rend la liste relue", async () => {
  const tables = base();
  const { client } = fauxClient(tables);
  const r = await remettreAvec(client, P, ANNONCE, null, () => {});
  assert.deepEqual(r, { liste: null, relu: true, annulable: null });
  assert.deepEqual([tables.project_triage.length, tables.offer_drafts.length, tables.project_contacts.length], [0, 0, 0]);
});

test("remettreATrier : une offre apparue après l'affichage fait refuser, sans rien toucher (R1)", async () => {
  const tables = base();
  tables.offer_drafts.push({ id: "d2", project_id: P, kind: "offre", status: "brouillon", sent_at: null, updated_at: MODIF });
  const { client, supprimes } = fauxClient(tables);
  assert.deepEqual(await remettreAvec(client, P, ANNONCE, null, () => {}), { error: CHANGE });
  assert.deepEqual(supprimes, {});
  // Pareil pour une décision prise entre-temps.
  assert.deepEqual(await remettreAvec(fauxClient(base()).client, P, { ...ANNONCE, decidedAt: "2026-11-15T10:00:00.000Z" }, null, () => {}), { error: RETRIE });
});

test("remettreATrier : une lettre passée « à imprimer » entre la lecture et la suppression n'est pas supprimée, et tout est remis (R2)", async () => {
  const tables = base();
  // Juste avant la première suppression (la décision), le message passe « à imprimer ».
  const { client } = fauxClient(tables, (table, t) => {
    if (table === "project_triage") t.project_contacts[0].status = "a_imprimer";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, () => {});
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.equal(tables.project_contacts[0]?.status, "a_imprimer", "la lettre à imprimer est intacte");
  assert.equal(tables.project_triage.length, 1, "la décision est remise");
  assert.equal(tables.offer_drafts.length, 1, "l'offre n'a pas été touchée");
});

test("remettreATrier : un message parti dans l'intervalle n'est pas supprimé, la décision est remise (R2)", async () => {
  const tables = base();
  const { client } = fauxClient(tables, (table, t) => {
    if (table === "project_triage") Object.assign(t.project_contacts[0], { status: "envoye", sent_at: "2026-11-15T09:30:00.000Z" });
  });
  const r = await remettreAvec(client, P, ANNONCE, null, () => {});
  assert.ok("error" in r);
  assert.equal(tables.project_contacts[0].status, "envoye");
  assert.equal(tables.project_triage.length, 1);
});

test("remettreATrier sans rien à supprimer : « Annuler » reçoit la décision d'avant, telle quelle", async () => {
  const tables = base();
  tables.offer_drafts = [];
  tables.project_contacts = [];
  tables.project_triage[0] = { project_id: P, decision: "ecarter", reason: "trop_loin", note: "loin", decided_at: DECIDE, company_ids: ["c1"], updated_at: "x" };
  const { client } = fauxClient(tables);
  const r = await remettreAvec(client, P, { decidedAt: DECIDE, brouillons: [], messages: [] }, null, () => {});
  assert.ok(!("error" in r));
  assert.deepEqual(!("error" in r) && r.annulable, { project_id: P, decision: "ecarter", reason: "trop_loin", note: "loin", decided_at: DECIDE, company_ids: ["c1"] });
});
