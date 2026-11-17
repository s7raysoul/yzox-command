import assert from "node:assert/strict";
import { test } from "node:test";
import { uneAutreRedaction } from "@/jobs/run";
import { clientLot } from "./client-lot-essai";
import { createDraft } from "./create";
import { AU_COURRIER } from "./refaire";
import { refaireSur } from "./refaire-serveur";

// « Refaire avec l'IA » (relecture du lot « ce qui manque », point 2), sur un faux client et une fausse rédaction : aucune base,
// aucun appel à l'IA.

type Ligne = Record<string, unknown>;
const P = "p1";
const C = "c1";
const offre = (plus: Ligne = {}): Ligne => ({
  id: "d1",
  project_id: P,
  company_id: C,
  kind: "offre",
  status: "brouillon",
  channel: null,
  sent_at: null,
  send_error: null,
  depose_le: null,
  updated_at: "t1",
  destinataire_corrige_le: null,
  content: { questions: ["(Essai) Ancienne"] },
  outcome: null,
  next_action_on: null,
  ...plus,
});
const monde = (o: Ligne, projet: Ligne = { id: P, kind: "appel_offres", title: "(Essai) Salle", architects: null }) =>
  clientLot({ offer_drafts: [o], projects: [projet], companies: [{ id: C, name: "(Essai) Entreprise" }], follow_ups: [] });
const redaction = (pendant?: () => void) => {
  let appels = 0;
  return {
    get appels() {
      return appels;
    },
    rediger: (async () => {
      appels += 1;
      pendant?.();
      return { content: { questions: ["(Essai) Nouvelle"] }, model: "essai", usage: { input: 0, output: 0 } };
    }) as never,
  };
};

test("refaire : une offre déposée pendant la rédaction n'est jamais remplacée (l'offre reste celle du Word remis)", async () => {
  const c = monde(offre());
  const r = redaction(() => Object.assign(c.tables.offer_drafts[0], { depose_le: "2026-11-17T10:00:00.000Z", updated_at: "t2", outcome: "en_attente" }));
  const res = await createDraft(c as never, P, C, null, { refaire: true, rediger: r.rediger });
  assert.equal(res.error, "Cette offre est déposée : retirez d'abord le dépôt pour la refaire.");
  assert.equal(r.appels, 1);
  const o = c.tables.offer_drafts[0];
  assert.deepEqual([o.content, o.depose_le, o.outcome], [{ questions: ["(Essai) Ancienne"] }, "2026-11-17T10:00:00.000Z", "en_attente"], "ni le texte ni le résultat ne changent");
  // Même si la date d'enregistrement n'a pas bougé : l'écriture elle-même refuse une offre déposée.
  const c2 = monde(offre());
  const r2 = redaction(() => Object.assign(c2.tables.offer_drafts[0], { depose_le: "2026-11-17T10:00:00.000Z" }));
  assert.ok((await createDraft(c2 as never, P, C, null, { refaire: true, rediger: r2.rediger })).error);
  assert.deepEqual(c2.tables.offer_drafts[0].content, { questions: ["(Essai) Ancienne"] });
});

test("refaire : une lettre mise de côté (avant ou pendant) ne revient pas en brouillon ; une lettre au courrier à poster ne se refait pas", async () => {
  const lettre = { kind: "prise_de_contact" };
  const projet = { id: P, kind: "enquete", title: "(Essai) Villa", architects: null, source: "vd_camac" };
  // Mise de côté avant que la tâche ne commence : refusée avant toute rédaction.
  const avant = monde(offre({ ...lettre, status: "ignore" }), projet);
  const r = redaction();
  assert.equal((await createDraft(avant as never, P, C, null, { refaire: true, rediger: r.rediger })).error, "Cette lettre est mise de côté : elle ne se refait pas.");
  assert.equal(r.appels, 0);
  // Pendant la rédaction : rien n'est écrit, elle reste mise de côté.
  const pendant = monde(offre(lettre), projet);
  const r2 = redaction(() => Object.assign(pendant.tables.offer_drafts[0], { status: "ignore", updated_at: "t2" }));
  assert.ok((await createDraft(pendant as never, P, C, null, { refaire: true, rediger: r2.rediger })).error);
  assert.equal(pendant.tables.offer_drafts[0].status, "ignore");
  // Au courrier à poster (prête, par la poste) : comme « Corriger le texte », non.
  const courrier = monde(offre({ ...lettre, channel: "courrier", status: "pret" }), projet);
  assert.equal((await createDraft(courrier as never, P, C, null, { refaire: true, rediger: redaction().rediger })).error, AU_COURRIER);
});

test("refaire : « Personne n'a répondu » et sa date de rappel restent ; le texte est remplacé", async () => {
  const c = monde(offre({ kind: "prise_de_contact", channel: "telephone", outcome: "pas_joint", outcome_note: "Pas joignable le 17 nov.", next_action_on: "2026-11-20" }), { id: P, kind: "enquete", title: "(Essai) Villa", architects: null, source: "vd_camac" });
  assert.deepEqual(await createDraft(c as never, P, C, null, { refaire: true, rediger: redaction().rediger }), {});
  const d = c.tables.offer_drafts[0];
  assert.deepEqual([d.content, d.outcome, d.outcome_note, d.next_action_on], [{ questions: ["(Essai) Nouvelle"] }, "pas_joint", "Pas joignable le 17 nov.", "2026-11-20"]);
});

test("refaireAvecLIA (côté serveur) : refusé avant de lancer ; lancé une seule fois quand tout va", async () => {
  const lances: unknown[] = [];
  const lancer = async (p: unknown) => (lances.push(p), "job1");
  const ouverte = monde(offre());
  assert.deepEqual(await refaireSur(ouverte as never, { projectId: P, companyId: C, lancer }), { jobId: "job1" });
  assert.deepEqual(lances, [{ projectId: P, companyId: C, refaire: true }]);
  for (const [plus, phrase] of [
    [{ depose_le: "2026-11-10T09:00:00.000Z" }, /déposée/],
    [{ status: "envoye", sent_at: "2026-11-10T09:00:00.000Z" }, /partie/],
    [{ kind: "prise_de_contact", channel: "courrier", status: "pret" }, /au courrier à poster/],
  ] as [Ligne, RegExp][]) {
    assert.match((await refaireSur(monde(offre(plus)) as never, { projectId: P, companyId: C, lancer })).error ?? "", phrase);
  }
  // Une rédaction déjà en file : refusé.
  const enFile = clientLot({ offer_drafts: [offre()], jobs: [{ id: "j0", type: "draft", status: "queued", "payload->>projectId": P, "payload->>companyId": C, created_at: new Date().toISOString() }] });
  assert.match((await refaireSur(enFile as never, { projectId: P, companyId: C, lancer })).error ?? "", /déjà en cours/);
  assert.equal(lances.length, 1);
});

test("refaire, deux onglets : deux tâches lancées ensemble, une seule rédige (la plus ancienne), l'autre s'arrête", async () => {
  const job = (id: string, created_at: string) => ({ id, type: "draft", status: "queued", created_at, "payload->>projectId": P, "payload->>companyId": C });
  const c = clientLot({ jobs: [job("a", "2026-11-17T10:00:00.000Z"), job("b", "2026-11-17T10:00:00.500Z"), job("c", "2026-11-17T10:00:00.500Z")] });
  assert.equal(await uneAutreRedaction(c as never, { id: "a", created_at: "2026-11-17T10:00:00.000Z" }, P, C), false);
  assert.equal(await uneAutreRedaction(c as never, { id: "b", created_at: "2026-11-17T10:00:00.500Z" }, P, C), true);
  assert.equal(await uneAutreRedaction(c as never, { id: "c", created_at: "2026-11-17T10:00:00.500Z" }, P, C), true, "même instant : le plus petit identifiant rédige");
  // Une tâche finie ne retient rien.
  c.tables.jobs[0].status = "done";
  assert.equal(await uneAutreRedaction(c as never, { id: "b", created_at: "2026-11-17T10:00:00.500Z" }, P, C), false);
});
