import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { ACTION_MAX } from "@/kit/message";
import { DELAI_AVANT_REDACTION_MS, MARGE_AVANT_REDACTION_MS, executeJob, retirerRedactionsEnFile } from "./run";

// B3 : « Garder » puis « Annuler » : la lettre n'est ni écrite ni payée après l'annulation. Faux client, fausse rédaction
// (aucun appel à l'IA), fausse attente : aucune base, aucun service.

type Ligne = Record<string, unknown>;
const P = "e11b7000-0000-4000-8000-000000000001";
const C = "e11b7000-0000-4000-8000-0000000000a0";
const AUTRE = "e11b7000-0000-4000-8000-0000000000b0";
const T0 = "2026-11-18T09:00:00.000Z";

const tache = (id: string, plus: Ligne = {}): Ligne => ({ id, type: "draft", status: "queued", created_at: T0, started_at: null, created_by: null, payload: { projectId: P, companyId: C, nouveau: true }, ...plus });
const garde = (company_id = C): Ligne => ({ project_id: P, company_id, decision: "garder", cochees: [] });

function monde(jobs: Ligne[], triage: Ligne[] = [garde()]) {
  let n = 0;
  const c = clientLot(
    {
      jobs,
      project_company_triage: triage,
      offer_drafts: [],
      projects: [{ id: P, kind: "enquete", title: "(Essai) Villa", contact_email: null, architects: { email: "bureau@exemple.invalid", phone: null, address: null } }],
      companies: [{ id: C, name: "(Essai) Chauffage SA" }],
      project_analyses: [],
      project_matches: [],
      tender_dossiers: [],
      company_documents: [],
    },
    {
      // La base donne à la lettre son identifiant et ses deux dates (égales à la création).
      avantInsertion: (table, l) => {
        if (table === "offer_drafts") Object.assign(l, { id: `lettre-${++n}`, created_at: "2026-11-18T09:00:20.000Z", updated_at: "2026-11-18T09:00:20.000Z", sent_at: null, send_error: null });
        return true;
      },
    },
  );
  const redactions: string[] = [];
  const rediger = (async () => (redactions.push("lettre"), { content: { subject: "(Essai) Objet", body: "(Essai) Texte" }, model: "essai", usage: { input: 1, output: 1 } })) as never;
  const maintenant = () => Date.parse(T0) + 1_000;
  return { c, redactions, rediger, maintenant };
}

test("le délai avant la rédaction couvre la durée la plus longue du message « Gardé » (la même constante, plus une marge)", async () => {
  const { regleDuMessage } = await import("@/kit/message");
  // Le message « Gardé » porte « Annuler », sans durée à lui : il part de lui-même au plus tard à regle.max.
  const regle = regleDuMessage({ annuler: () => {} });
  assert.equal(regle.max, ACTION_MAX);
  assert.ok(DELAI_AVANT_REDACTION_MS > regle.max, `${DELAI_AVANT_REDACTION_MS} > ${regle.max}`);
  assert.equal(DELAI_AVANT_REDACTION_MS, ACTION_MAX + MARGE_AVANT_REDACTION_MS, "lu à la même source : allonger le message allonge l'attente");
  // Le serveur lit la constante du module pur, jamais une copie.
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync("src/jobs/run.ts", "utf8"), /export const DELAI_AVANT_REDACTION_MS = ACTION_MAX \+ MARGE_AVANT_REDACTION_MS;/);
  assert.match(readFileSync("src/kit/message.tsx", "utf8"), /import \{ ACTION_MAX, ACTION_MIN, DUREE_SANS_ACTION, PAUSE_MAX \} from "\.\/durees";/);
});

test("« Annuler » pendant l'attente : la tâche est retirée, rien n'est rédigé ni payé, aucune lettre", async () => {
  const m = monde([tache("j1")]);
  const attentes: number[] = [];
  const attendre = async (ms: number) => {
    attentes.push(ms);
    // « Annuler » : la décision défaite, puis les rédactions en file de ce « Garder » retirées.
    m.c.tables.project_company_triage = [];
    assert.equal(await retirerRedactionsEnFile(m.c as never, P, [C], T0), 1);
  };
  await executeJob("j1", { supabase: m.c as never, rediger: m.rediger, attendre, maintenant: m.maintenant });
  assert.deepEqual(attentes, [DELAI_AVANT_REDACTION_MS - 1_000], "elle attend la fin des dix secondes (et la marge)");
  assert.deepEqual(m.redactions, [], "aucun appel à l'IA");
  assert.deepEqual(m.c.tables.jobs, []);
  assert.deepEqual(m.c.tables.offer_drafts, []);
});

test("« Annuler » après l'attente, avant la rédaction : la tâche se prend, revérifie, s'arrête sans appeler l'IA", async () => {
  const m = monde([tache("j1")]);
  await executeJob("j1", { supabase: m.c as never, rediger: m.rediger, attendre: async () => void (m.c.tables.project_company_triage = []), maintenant: m.maintenant });
  assert.deepEqual(m.redactions, []);
  assert.deepEqual(m.c.tables.offer_drafts, []);
  assert.deepEqual([m.c.tables.jobs[0].status, m.c.tables.jobs[0].result], ["done", { projectId: P, companyId: C, skipped: true }]);
});

test("« Annuler » pendant la rédaction : l'IA a répondu, mais rien n'est écrit (la lettre ne reste pas sur un chantier à trier)", async () => {
  const m = monde([tache("j1")]);
  const rediger = (async () => ((m.c.tables.project_company_triage = []), m.redactions.push("lettre"), { content: { subject: "x", body: "x" }, model: "essai", usage: { input: 1, output: 1 } })) as never;
  await executeJob("j1", { supabase: m.c as never, rediger, attendre: async () => {}, maintenant: m.maintenant });
  assert.deepEqual(m.redactions, ["lettre"]);
  assert.deepEqual(m.c.tables.offer_drafts, []);
  assert.equal((m.c.tables.jobs[0].result as Ligne).skipped, true);
});

test("« Annuler » entre l'écriture de la lettre et l'enregistrement du résultat : la tâche se relit et retire sa lettre", async () => {
  const m = monde([tache("j1")]);
  const c = clientLot(m.c.tables, {
    avantInsertion: (table, l) => (table === "offer_drafts" && Object.assign(l, { id: "lettre-1", created_at: "2026-11-18T09:00:20.000Z", updated_at: "2026-11-18T09:00:20.000Z", sent_at: null, send_error: null }), true),
    // « Annuler » passe au moment où la tâche enregistre son résultat (il n'a pas vu la lettre).
    apresModification: (table, valeurs, _t, tables) => {
      if (table === "jobs" && valeurs.status === "done") tables.project_company_triage = [];
    },
  });
  await executeJob("j1", { supabase: c as never, rediger: m.rediger, attendre: async () => {}, maintenant: m.maintenant });
  assert.equal((c.tables.jobs[0].result as Ligne).draftId, "lettre-1");
  assert.deepEqual(c.tables.offer_drafts, [], "retirée après coup");
});

test("« Garder » sans annulation : la lettre est écrite une fois ; « Garder » refait après une annulation : une seule lettre aussi", async () => {
  const m = monde([tache("j1")]);
  await executeJob("j1", { supabase: m.c as never, rediger: m.rediger, attendre: async () => {}, maintenant: m.maintenant });
  assert.equal(m.c.tables.offer_drafts.length, 1);
  assert.equal((m.c.tables.jobs[0].result as Ligne).draftId, "lettre-1");
  // Relancée (déjà faite) : rien.
  await executeJob("j1", { supabase: m.c as never, rediger: m.rediger, attendre: async () => {}, maintenant: m.maintenant });
  assert.deepEqual(m.redactions, ["lettre"]);

  // Garder, Annuler pendant l'attente, Garder de nouveau : la première tâche est retirée, la seconde écrit la lettre.
  const r = monde([tache("j1")]);
  r.c.tables.project_company_triage = [];
  assert.equal(await retirerRedactionsEnFile(r.c as never, P, [C], T0), 1);
  r.c.tables.project_company_triage = [garde()];
  r.c.tables.jobs.push(tache("j2", { created_at: "2026-11-18T09:00:05.000Z" }));
  await executeJob("j1", { supabase: r.c as never, rediger: r.rediger, attendre: async () => {}, maintenant: r.maintenant });
  await executeJob("j2", { supabase: r.c as never, rediger: r.rediger, attendre: async () => {}, maintenant: r.maintenant });
  assert.deepEqual(r.redactions, ["lettre"]);
  assert.equal(r.c.tables.offer_drafts.length, 1);
});

test("ce que retire « Annuler » : seulement les rédactions de ce « Garder » encore en file, pour ces entreprises, depuis le geste", async () => {
  const m = monde([
    tache("a"),
    tache("reecriture", { payload: { projectId: P, companyId: C, reecrire: true, lu: "x" } }),
    tache("commencee", { status: "running" }),
    tache("refaire", { payload: { projectId: P, companyId: C, refaire: true } }),
    tache("autre-entreprise", { payload: { projectId: P, companyId: AUTRE, nouveau: true } }),
    tache("autre-chantier", { payload: { projectId: "e11b7000-0000-4000-8000-000000000002", companyId: C, nouveau: true } }),
    tache("avant", { created_at: "2026-11-18T08:00:00.000Z" }),
  ]);
  assert.equal(await retirerRedactionsEnFile(m.c as never, P, [C], T0), 2);
  assert.deepEqual(m.c.tables.jobs.map((j) => j.id).sort(), ["autre-chantier", "autre-entreprise", "avant", "commencee", "refaire"]);
  assert.equal(await retirerRedactionsEnFile(m.c as never, P, [], T0), 0);
});

test("« Annuler » (et « Changer » qui défait) retire les rédactions en file, sauf pour les entreprises restées cochées", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("src/app/(app)/_decisions/gestes-actions.ts", "utf8");
  assert.match(src, /await retirerRedactionsEnFile\(createAdminClient\(\), projectId, ids\.filter\(\(id\) => !\(options\.garderPour \?\? \[\]\)\.includes\(id\)\), debut\);/);
});
