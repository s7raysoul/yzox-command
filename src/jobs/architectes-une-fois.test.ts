import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { ARCHITECTES_DEJA_EN_COURS, ARCHITECTES_EN_COURS_MS, executeJob, uneAutreRechercheDesArchitectes } from "./run";

// Deux recherches des architectes en même temps (la tâche du matin et « Chercher les coordonnées maintenant ») : une seule
// cherche. Seules les tâches en cours comptent, départagées par leur début. La recherche d'un seul bureau (« Chercher
// l'e-mail ») n'est jamais retenue. Faux client, aucune base, aucune recherche sur le web.
//
// Les heures partent de l'horloge réelle : la prise d'une tâche (executeJob) écrit son début avec elle.

const M = Date.now();
const il = (ms: number) => new Date(M - ms).toISOString();
const tache = (id: string, created_at: string, plus: Record<string, unknown> = {}) => ({ id, type: "architects", status: "queued", created_at, started_at: null, created_by: null, payload: {}, ...plus });
const enCours = (id: string, started_at: string, plus: Record<string, unknown> = {}) => tache(id, started_at, { status: "running", started_at, ...plus });

test("seule une autre recherche en cours, commencée avant, arrête celle-ci", async () => {
  const moi = { id: "b", started_at: il(30_000) };
  const avec = (...jobs: Record<string, unknown>[]) => uneAutreRechercheDesArchitectes(clientLot({ jobs }) as never, moi, M);
  assert.equal(await avec(enCours("a", il(5 * 60_000), { payload: { matin: true } })), true, "celle du matin tourne : l'appui s'arrête");
  assert.equal(await avec(enCours("c", il(10_000))), false, "commencée après : c'est elle qui s'arrête");
  assert.equal(await avec(tache("a", il(60 * 60_000))), false, "en file (même créée bien avant) : n'arrête personne");
  assert.equal(await avec(enCours("a", il(1_000), { created_at: il(60 * 60_000) })), false, "créée avant mais partie après : départagées par le début");
  assert.equal(await avec(tache("a", il(60_000), { status: "done", started_at: il(60_000) })), false, "finie");
  assert.equal(await avec(enCours("a", il(ARCHITECTES_EN_COURS_MS + 1))), false, "en cours mais morte depuis plus d'un quart d'heure : ne bloque pas");
  assert.equal(await avec(enCours("a", il(60_000), { payload: { architectId: "x" } })), false, "la recherche d'un seul bureau ne compte pas");
  assert.equal(await avec(enCours("a", il(60_000), { type: "followups" })), false, "une autre sorte de tâche ne compte pas");
});

test("deux débuts au même instant : exactement une continue (le plus petit identifiant)", async () => {
  const meme = il(20_000);
  const jobs = [enCours("a", meme), enCours("b", meme)];
  // Les dates de la base (« +00:00 ») et celle de la prise (« Z ») ne s'écrivent pas pareil : même instant quand même.
  const a = await uneAutreRechercheDesArchitectes(clientLot({ jobs }) as never, { id: "a", started_at: meme.replace("Z", "+00:00") }, M);
  const b = await uneAutreRechercheDesArchitectes(clientLot({ jobs }) as never, { id: "b", started_at: meme }, M);
  assert.deepEqual([a, b], [false, true]);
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
  assert.equal(await uneAutreRechercheDesArchitectes(enPanne as never, { id: "b", started_at: il(1_000) }, M), false);
});

async function executer(jobs: Record<string, unknown>[], id: string) {
  const c = clientLot({ jobs });
  const cle = process.env.ANTHROPIC_API_KEY;
  // Sans clé, la recherche qui part s'arrête avant le web (IA_PAS_BRANCHEE) : aucun appel réel.
  delete process.env.ANTHROPIC_API_KEY;
  try {
    await executeJob(id, { supabase: c as never });
  } finally {
    if (cle !== undefined) process.env.ANTHROPIC_API_KEY = cle;
  }
  return { c, ligne: c.tables.jobs.find((j) => j.id === id)! };
}

test("une recherche en cours : celle qui démarre ensuite s'arrête sans rien chercher, avec une phrase simple", async () => {
  const { c, ligne } = await executer([enCours("a", il(5 * 60_000), { payload: { matin: true } }), tache("b", il(10_000))], "b");
  assert.deepEqual([ligne.status, ligne.result], ["done", { skipped: ARCHITECTES_DEJA_EN_COURS }]);
  assert.equal(c.tables.offer_drafts, undefined, "aucune lettre lue");
  assert.equal(c.tables.architects, undefined, "aucun bureau lu ni relié");
});

test("O reste en file (06:30), N part ; puis O démarre et cède à N, qui tourne", async () => {
  const o = tache("o", il(4 * 60_000), { payload: { matin: true } });
  // N, appui sur le bouton : O en file ne l'arrête pas.
  const n1 = await executer([o, tache("n", il(60_000))], "n");
  assert.equal(n1.ligne.status, "done");
  assert.notEqual((n1.ligne.result as Record<string, unknown>).skipped, ARCHITECTES_DEJA_EN_COURS);
  // O démarre pendant que N tourne encore (commencée avant elle) : O cède.
  const o2 = await executer([{ ...o }, enCours("n", il(50_000))], "o");
  assert.deepEqual([o2.ligne.status, (o2.ligne.result as Record<string, unknown>).skipped], ["done", ARCHITECTES_DEJA_EN_COURS]);
});

test("la recherche d'un seul bureau n'est jamais retenue par une recherche en cours", async () => {
  // Le bureau n'existe pas dans le faux client : la recherche part, et s'arrête sur « Architecte introuvable. » (pas sur la garde).
  const { ligne } = await executer([enCours("a", il(5 * 60_000), { payload: { matin: true } }), tache("b", il(10_000), { payload: { architectId: "bureau-1" } })], "b");
  assert.deepEqual([ligne.status, ligne.error], ["error", "Architecte introuvable."]);
});
