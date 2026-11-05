import assert from "node:assert/strict";
import { test } from "node:test";
import { compareTriage, phraseFenetre, triagePriority, whyText, type Ranked, type TriageSignals } from "@/triage/priority";

// Dimanche 1er novembre 2026, 9 h à Zurich (heure d'hiver, UTC+1).
const NOW = new Date("2026-11-01T08:00:00Z");

/** Projet neutre : aucun signal, repéré il y a une semaine. */
function signals(overrides: Partial<TriageSignals> = {}): TriageSignals {
  return {
    kind: "enquete",
    source: "fr_fo",
    createdAt: "2026-10-25T06:00:00Z",
    publishedOn: "2026-10-24",
    windowEnd: null,
    bestScore: 2,
    companiesCount: 1,
    size: null,
    hasEmail: false,
    hasPhone: false,
    hasArchitectAddress: false,
    hasApplicantAddress: false,
    hasArchitectName: false,
    architectRelevant90d: 0,
    architectReplies: 0,
    architectLastSentAt: null,
    ...overrides,
  };
}

function ranked(projectId: string, s: TriageSignals, now = NOW): Ranked {
  return { projectId, points: triagePriority(s, now).points, windowEnd: s.windowEnd, createdAt: s.createdAt };
}

test("fenêtre à 2 jours et e-mail : 55 points au moins, la fenêtre en premier", () => {
  const result = triagePriority(signals({ windowEnd: "2026-11-03", hasEmail: true }), NOW);
  assert.ok(result.points >= 55, `points : ${result.points}`);
  assert.equal(result.reasons[0], "Fin d'enquête dans 2 jours");
  assert.equal(result.reasons[1], "Architecte joignable par e-mail");
  assert.equal(result.contacted, null);
});

test("projet genevois sans fin, repéré il y a 5 h : aucune phrase de fenêtre", () => {
  const result = triagePriority(
    signals({ source: "ge_sitg", windowEnd: null, publishedOn: "2026-10-31", createdAt: "2026-11-01T03:00:00Z" }),
    NOW,
  );
  assert.equal(result.reasons[0], "Repéré il y a 5 h");
  assert.ok(!result.reasons.some((r) => r.startsWith("Fin d'enquête")), result.reasons.join(", "));
});

test("à points égaux, la fenêtre la plus proche passe devant", () => {
  const near = ranked("b", signals({ windowEnd: "2026-11-02", hasEmail: true }));
  const far = ranked("a", signals({ windowEnd: "2026-11-03", hasEmail: true }));
  assert.equal(near.points, far.points);
  assert.deepEqual([far, near].sort(compareTriage).map((r) => r.projectId), ["b", "a"]);
  // Sans fin connue : après ; puis le plus récent ; puis l'identifiant.
  const open = { projectId: "c", points: near.points, windowEnd: null, createdAt: "2026-11-01T07:00:00Z" };
  const older = { ...far, windowEnd: "2026-11-02", createdAt: "2026-10-20T07:00:00Z" };
  assert.deepEqual([open, older, near].sort(compareTriage).map((r) => r.projectId), ["b", "a", "c"]);
  assert.deepEqual([{ ...near, projectId: "z" }, near].sort(compareTriage).map((r) => r.projectId), ["b", "z"]);
});

test("bureau contacté il y a 10 jours : 10 points de moins et date du contact", () => {
  const base = signals({ windowEnd: "2026-11-05", hasArchitectAddress: true, hasArchitectName: true });
  const before = triagePriority(base, NOW);
  const after = triagePriority({ ...base, architectLastSentAt: "2026-10-22T09:30:00Z" }, NOW);
  assert.equal(after.points, before.points - 10);
  assert.equal(after.contacted, "Bureau contacté le 22 oct.");
  assert.deepEqual(after.reasons, before.reasons);
  // Il y a 30 jours ou plus : plus de malus.
  const old = triagePriority({ ...base, architectLastSentAt: "2026-10-02T09:30:00Z" }, NOW);
  assert.equal(old.points, before.points);
  assert.equal(old.contacted, null);
});

test("le jour suisse est respecté à 23 h 30 UTC (déjà le lendemain à Zurich)", () => {
  const lateEvening = new Date("2026-11-01T23:30:00Z");
  const result = triagePriority(signals({ windowEnd: "2026-11-02" }), lateEvening);
  assert.equal(result.reasons[0], "Fin d'enquête aujourd'hui");
  assert.equal(triagePriority(signals({ windowEnd: "2026-11-02" }), NOW).reasons[0], "Fin d'enquête demain");
});

test("appel d'offres : « Délai d'offre demain » et pas de phrase de joignabilité d'architecte", () => {
  const result = triagePriority(signals({ kind: "appel_offres", source: "simap", windowEnd: "2026-11-02", hasEmail: true }), NOW);
  assert.equal(result.reasons[0], "Délai d'offre demain");
  assert.equal(result.reasons[1], "Appel d'offres public");
  assert.equal(result.points, 55);
});

test("barème : paliers de fenêtre, fraîcheur, entreprises, ampleur et bureau", () => {
  assert.equal(triagePriority(signals({ windowEnd: "2026-11-01" }), NOW).reasons[0], "Fin d'enquête aujourd'hui");
  assert.deepEqual(triagePriority(signals({ windowEnd: "2026-11-06" }), NOW), { points: 20, reasons: ["Fin d'enquête dans 5 jours"], contacted: null });
  assert.deepEqual(triagePriority(signals({ windowEnd: "2026-11-14" }), NOW), { points: 10, reasons: ["Fin d'enquête le 14 nov."], contacted: null });
  assert.equal(triagePriority(signals({ windowEnd: "2026-11-16" }), NOW).points, 0);
  assert.equal(triagePriority(signals({ createdAt: "2026-11-01T07:40:00Z" }), NOW).reasons[0], "Repéré il y a moins d'une heure");
  assert.deepEqual(triagePriority(signals({ createdAt: "2026-10-30T07:00:00Z" }), NOW).reasons, ["Repéré il y a 2 jours"]);
  assert.deepEqual(triagePriority(signals({ companiesCount: 7 }), NOW), { points: 24, reasons: ["7 de vos entreprises"], contacted: null });
  const full = triagePriority(
    signals({
      source: "ne_sitn",
      windowEnd: "2026-11-20",
      size: "grand",
      bestScore: 3,
      hasApplicantAddress: true,
      architectReplies: 1,
      architectRelevant90d: 4,
    }),
    NOW,
  );
  // 12 (requérant) + 15 (grand) + 10 (très pertinent) + 10 (plan publié) + 10 (réponse) + 5 (bureau actif)
  assert.equal(full.points, 62);
  assert.deepEqual(full.reasons, ["Grand chantier", "Maître d'ouvrage joignable par courrier"]);
});

test("lexique de la fenêtre : enquête et appel d'offres, avant, le jour et après", () => {
  const today = "2026-11-02";
  assert.equal(phraseFenetre("enquete", "2026-11-02", today), "Fin d'enquête aujourd'hui");
  assert.equal(phraseFenetre("enquete", "2026-11-03", today), "Fin d'enquête demain");
  assert.equal(phraseFenetre("enquete", "2026-11-05", today), "Fin d'enquête dans 3 jours");
  assert.equal(phraseFenetre("enquete", "2026-11-26", today), "Fin d'enquête le 26 nov.");
  assert.equal(phraseFenetre("enquete", "2026-10-30", today), "Enquête close le 30 oct.");
  assert.equal(phraseFenetre("appel_offres", "2026-11-02", today), "Délai d'offre aujourd'hui");
  assert.equal(phraseFenetre("appel_offres", "2026-11-12", today), "Délai d'offre le 12 nov.");
  assert.equal(phraseFenetre("appel_offres", "2026-10-30", today), "Délai d'offre passé le 30 oct.");
  assert.equal(phraseFenetre("enquete", null, today), null);
});

test("pourquoi en tête : sans la raison de fenêtre sur la carte, toutes dans « À suivre »", () => {
  const reasons = triagePriority(signals({ windowEnd: "2026-11-03", hasEmail: true }), NOW).reasons;
  assert.equal(whyText(reasons), "Fin d'enquête dans 2 jours, architecte joignable par e-mail");
  assert.equal(whyText(reasons, { sansFenetre: true }), "Architecte joignable par e-mail");
  // Appel d'offres : la raison de fenêtre sort aussi ; une fenêtre seule ne laisse aucune raison.
  const tender = triagePriority(signals({ kind: "appel_offres", source: "simap", windowEnd: "2026-11-02" }), NOW).reasons;
  assert.equal(whyText(tender, { sansFenetre: true }), "Appel d'offres public");
  assert.equal(whyText(["Fin d'enquête aujourd'hui"], { sansFenetre: true }), "");
  for (const reason of [...reasons, ...tender]) assert.ok(!/Ferme|Offres à rendre/.test(reason), reason);
});
