import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { avecTrace, colonneAbsente, montantApresEnvoi, montantChange, montantSaisiALaMain, motOrigine, traceDeSaisie } from "./montant-final";

// Le montant final du suivi et la trace de son origine (formes-base.md, u). Aucune base.

test("avec la trace : un montant saisi AVANT le premier envoi n'est plus écrasé par le total (cas a)", () => {
  // Le journal est vide (jamais parti) : seule la trace dit qu'il a été tapé.
  assert.deepEqual(montantApresEnvoi(2500, "saisi", undefined, 2643.5), { montant: 2500, origine: "saisi" });
  // Sans saisie : le premier envoi pose le total, et l'origine « envoi ».
  assert.deepEqual(montantApresEnvoi(null, null, undefined, 2643.5), { montant: 2643.5, origine: "envoi" });
});

test("avec la trace : un montant qui suit l'envoi suit le total du renvoi corrigé, même si le journal n'a pas de total (cas b)", () => {
  // Envoyé puis corrigé avant la migration : ligne de journal sans total (null). La trace dit « envoi » : il suit.
  assert.deepEqual(montantApresEnvoi(2643.5, "envoi", null, 2652), { montant: 2652, origine: "envoi" });
  // Un montant d'avant la migration qu'on n'a pas su classer : il reste, on ne devine pas.
  assert.deepEqual(montantApresEnvoi(2643.5, "avant", null, 2652), { montant: 2643.5, origine: "avant" });
});

test("sans la colonne (migration pas appliquée) : l'ancienne règle du journal, rien d'écrit pour l'origine", () => {
  assert.deepEqual(montantApresEnvoi(null, undefined, undefined, 2643.5), { montant: 2643.5 });
  assert.deepEqual(montantApresEnvoi(2643.5, undefined, 2643.5, 2652), { montant: 2652 });
  assert.deepEqual(montantApresEnvoi(2500, undefined, 2643.5, 2652), { montant: 2500 });
  assert.equal(montantSaisiALaMain(2500, null), true);
  assert.equal(colonneAbsente({ code: "42703" }), true);
  assert.equal(colonneAbsente({ code: "PGRST204" }), true);
  assert.equal(colonneAbsente({ code: "23514" }), false);
});

test("une saisie est datée ; le même montant réenregistré tel quel n'est pas une nouvelle saisie ; une écriture sans la colonne repart sans elle", async () => {
  const maintenant = new Date("2026-11-17T10:00:00Z");
  assert.deepEqual(traceDeSaisie(2500, maintenant), { outcome_amount_origine: "saisi", outcome_amount_saisi_le: "2026-11-17T10:00:00.000Z" });
  assert.deepEqual(traceDeSaisie(null), { outcome_amount_origine: null, outcome_amount_saisi_le: null });
  assert.equal(montantChange("2643.50", 2643.5), false);
  assert.equal(montantChange(2643.5, 2652), true);
  assert.equal(montantChange(null, 10), true);
  assert.equal(montantChange(10, null), true);
  const essais: boolean[] = [];
  const r = await avecTrace(async (garder) => (essais.push(garder), garder ? { error: { code: "PGRST204" } } : { error: null }));
  assert.deepEqual([essais, r.error], [[true, false], null]);
  assert.equal(motOrigine("saisi", "2026-11-17T10:00:00Z", () => "17 novembre 2026"), "saisi le 17 novembre 2026");
  assert.equal(motOrigine("envoi", null, String), "repris du total envoyé");
  assert.equal(motOrigine("avant", null, String), "repris d'avant la mise à jour : vérifiez-le");
});

test("l'envoi lit l'origine à part et n'écrit l'origine que si la base a la colonne ; les saisies posent la trace", () => {
  const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
  const ecrit = send.slice(send.indexOf("async function recordSent("));
  assert.ok(ecrit.indexOf('.from("quote_envois")') < ecrit.indexOf('admin.from("quotes").update(update)'));
  assert.match(ecrit, /const origine = colonneAbsente\(traceIllisible\) \? undefined : origineLue\(trace\?\.outcome_amount_origine\);/);
  const papier = readFileSync(join(process.cwd(), "src/quotes/papier.ts"), "utf8");
  assert.match(papier, /trace = traceSiChange\(actuel\.outcome_amount, m\.valeur\);/);
  const suivi = readFileSync(join(process.cwd(), "src/app/(app)/_lettres/suivi-actions.ts"), "utf8");
  assert.match(suivi, /traceSiChange\(quote\.outcome_amount, fields\.outcome_amount \?\? null\)/);
});

test("un montant d'avant la migration (« avant ») ou sans origine reste à l'envoi ; seul « saisi » se dit « saisi le … »", () => {
  // La base marque « avant » tout montant d'avant, même égal au total envoyé : il reste, on ne devine pas.
  assert.deepEqual(montantApresEnvoi(2643.5, "avant", 2643.5, 2652), { montant: 2643.5, origine: "avant" });
  // Sans origine (code d'avant pendant la bascule) : il reste aussi, rien n'est écrit pour l'origine.
  assert.deepEqual(montantApresEnvoi(2643.5, null, 2643.5, 2652), { montant: 2643.5 });
  assert.equal(motOrigine("avant", null, String), "repris d'avant la mise à jour : vérifiez-le");
  assert.match(motOrigine("saisi", "2026-11-17T10:00:00Z", () => "17 novembre 2026") ?? "", /^saisi le /);
  assert.doesNotMatch(motOrigine("envoi", null, String) ?? "", /saisi/);
});

test("une seule règle pour la saisie (Suivi et note de suivi) : « saisi » seulement si le montant change au centime", async () => {
  const { traceSiChange } = await import("./montant-final");
  const t = new Date("2026-11-17T10:00:00Z");
  assert.deepEqual(traceSiChange("2098.35", 2098.35, t), {});
  assert.deepEqual(traceSiChange(2098.35, 2098.35, t), {});
  assert.deepEqual(traceSiChange(2098.35, 2100, t), { outcome_amount_origine: "saisi", outcome_amount_saisi_le: "2026-11-17T10:00:00.000Z" });
  assert.deepEqual(traceSiChange(2098.35, null, t), { outcome_amount_origine: null, outcome_amount_saisi_le: null });
});
