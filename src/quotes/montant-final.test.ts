import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { montantApresEnvoi, montantSaisiALaMain } from "./montant-final";

// Le montant final du suivi : il suit le total de la version envoyée, sauf une saisie à la main. Aucune base.

test("montant final : posé au premier envoi, il suit le total à chaque renvoi corrigé (2'643.50 → 2'652.00)", () => {
  assert.equal(montantApresEnvoi(null, undefined, 2643.5), 2643.5);
  // Corrigé puis renvoyé : le montant valait le total du dernier envoi, il suit le nouveau total.
  assert.equal(montantApresEnvoi(2643.5, 2643.5, 2652), 2652);
  assert.equal(montantApresEnvoi("2643.50", "2643.5", 2652), 2652);
  // Le Suivi réenregistré tel quel (même montant) : toujours suivi.
  assert.equal(montantSaisiALaMain(2643.5, 2643.5), false);
});

test("montant final saisi à la main (différent du dernier envoi) : gardé au renvoi ; total d'envoi inconnu : gardé", () => {
  assert.equal(montantSaisiALaMain(2500, 2643.5), true);
  assert.equal(montantApresEnvoi(2500, 2643.5, 2652), 2500);
  assert.equal(montantApresEnvoi(2500, null, 2652), 2500);
  assert.equal(montantApresEnvoi(null, 2643.5, 2652), 2652);
  // L'envoi le lit dans le journal, avant d'écrire le nouvel envoi.
  const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
  const ecrit = send.slice(send.indexOf("async function recordSent("));
  assert.ok(ecrit.indexOf('.from("quote_envois")') < ecrit.indexOf('admin.from("quotes").update(update)'));
  assert.match(ecrit, /montantApresEnvoi\(quote\.outcome_amount, dernier \? dernier\.total : quote\.sent_at \? null : undefined, amount\)/);
});
