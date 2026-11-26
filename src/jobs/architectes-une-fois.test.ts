import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { ARCHITECTES_DEJA_EN_COURS, ARCHITECTES_EN_COURS_MS, ARCHITECTES_EN_FILE_MS, executeJob, uneAutreRechercheDesArchitectes } from "./run";

// Deux recherches des architectes en même temps (la tâche du matin et « Chercher les e-mails maintenant ») : une seule
// cherche. La recherche d'un seul bureau (« Chercher l'e-mail ») n'est jamais retenue. Faux client, aucune base, aucune
// recherche sur le web.

const M = Date.parse("2026-11-26T05:20:00Z");
const tache = (id: string, created_at: string, plus: Record<string, unknown> = {}) => ({ id, type: "architects", status: "queued", created_at, started_at: null, created_by: null, payload: {}, ...plus });
const enCours = (id: string, created_at: string, plus: Record<string, unknown> = {}) => tache(id, created_at, { status: "running", started_at: created_at, ...plus });

test("la plus ancienne en file ou en cours continue ; la plus récente s'arrête", async () => {
  const moi = { id: "b", created_at: "2026-11-26T05:19:30Z" };
  const avec = (...jobs: Record<string, unknown>[]) => uneAutreRechercheDesArchitectes(clientLot({ jobs }) as never, moi, M);
  assert.equal(await avec(enCours("a", "2026-11-26T05:10:00Z", { payload: { matin: true } })), true, "celle du matin tourne : l'appui s'arrête");
  assert.equal(await avec(tache("a", "2026-11-26T05:19:00Z")), true, "en file depuis une minute, pas encore prise : elle passe d'abord");
  assert.equal(await avec(enCours("c", "2026-11-26T05:19:40Z")), false, "plus récente : c'est elle qui s'arrête");
  assert.equal(await avec(enCours("a", "2026-11-26T05:19:30Z")), true, "même instant : le plus petit identifiant");
  assert.equal(await avec(enCours("c", "2026-11-26T05:19:30Z")), false, "même instant, identifiant plus grand");
  assert.equal(await avec(tache("a", new Date(M - ARCHITECTES_EN_FILE_MS - 1).toISOString())), false, "restée en file plus de deux minutes (déclenchement raté) : ne bloque pas");
  assert.equal(await avec(tache("a", new Date(M - ARCHITECTES_EN_FILE_MS + 1_000).toISOString())), true, "en file depuis moins de deux minutes : elle va partir");
  assert.equal(await avec(enCours("a", "2026-11-26T05:00:00Z", { created_at: "2026-11-26T04:50:00Z", started_at: "2026-11-26T05:06:00Z" })), true, "en cours : compté depuis son début, pas sa création");
  assert.equal(await avec(tache("a", "2026-11-26T05:00:00Z", { status: "done" })), false, "finie");
  const vieille = new Date(M - ARCHITECTES_EN_COURS_MS - 1).toISOString();
  assert.equal(await avec(enCours("a", vieille)), false, "restée « en cours » depuis plus d'un quart d'heure : ne bloque pas");
  assert.equal(await avec(enCours("a", "2026-11-26T05:10:00Z", { payload: { architectId: "x" } })), false, "la recherche d'un seul bureau ne compte pas");
  assert.equal(await avec(tache("a", "2026-11-26T05:10:00Z", { type: "followups" })), false, "une autre sorte de tâche ne compte pas");
});

test("une lecture des tâches en échec : la recherche part quand même", async () => {
  const enPanne = {
    from: () => {
      const b = {
        select: () => b,
        eq: () => b,
        in: () => b,
        neq: () => Promise.resolve({ data: null, error: { message: "base injoignable" } }),
      };
      return b;
    },
  };
  assert.equal(await uneAutreRechercheDesArchitectes(enPanne as never, { id: "b", created_at: "2026-11-26T05:15:00Z" }, M), false);
});

async function executer(jobs: Record<string, unknown>[], id: string) {
  const c = clientLot({ jobs });
  const cle = process.env.ANTHROPIC_API_KEY;
  // Sans clé, la recherche qui part s'arrête avant le web (IA_PAS_BRANCHEE) : aucun appel réel.
  delete process.env.ANTHROPIC_API_KEY;
  try {
    await executeJob(id, { supabase: c as never, maintenant: () => M });
  } finally {
    if (cle !== undefined) process.env.ANTHROPIC_API_KEY = cle;
  }
  return { c, ligne: c.tables.jobs.find((j) => j.id === id)! };
}

test("la plus récente s'arrête sans rien chercher, avec une phrase simple dans son résultat", async () => {
  const { c, ligne } = await executer([enCours("a", "2026-11-26T05:10:00Z", { payload: { matin: true } }), tache("b", "2026-11-26T05:15:00Z")], "b");
  assert.deepEqual([ligne.status, ligne.result], ["done", { skipped: ARCHITECTES_DEJA_EN_COURS }]);
  assert.equal(c.tables.offer_drafts, undefined, "aucune lettre lue");
  assert.equal(c.tables.architects, undefined, "aucun bureau lu ni relié");
});

test("la plus ancienne continue : elle relie et cherche comme avant", async () => {
  const { ligne } = await executer([tache("a", "2026-11-26T05:10:00Z"), enCours("b", "2026-11-26T05:15:00Z")], "a");
  assert.equal(ligne.status, "done");
  assert.notEqual((ligne.result as Record<string, unknown>).skipped, ARCHITECTES_DEJA_EN_COURS);
  assert.ok("linked" in (ligne.result as Record<string, unknown>), "les projets ont été reliés à leurs bureaux");
});

test("une tâche restée en file (déclenchement raté) ne fait pas sauter la recherche du matin", async () => {
  const { ligne } = await executer([tache("a", "2026-11-26T05:10:00Z"), tache("b", "2026-11-26T05:19:00Z")], "b");
  assert.equal(ligne.status, "done");
  assert.notEqual((ligne.result as Record<string, unknown>).skipped, ARCHITECTES_DEJA_EN_COURS);
});

test("la recherche d'un seul bureau n'est jamais retenue par une recherche en cours", async () => {
  // Le bureau n'existe pas dans le faux client : la recherche part, et s'arrête sur « Architecte introuvable. » (pas sur la garde).
  const { ligne } = await executer([enCours("a", "2026-11-26T05:10:00Z", { payload: { matin: true } }), tache("b", "2026-11-26T05:15:00Z", { payload: { architectId: "bureau-1" } })], "b");
  assert.deepEqual([ligne.status, ligne.error], ["error", "Architecte introuvable."]);
});
