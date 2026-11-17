import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// « Remis en main propre » reste ouvert à toute entreprise, e-mail réglé ou non (maquette validée par le patron : trois
// manières, e-mail, lien, main propre). markQuoteSent ne peut pas être importé ici (il tire le PDF) : sa source est lue.

const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
const marquer = send.slice(send.indexOf("export async function markQuoteSent("), send.indexOf("/**", send.indexOf("export async function markQuoteSent(")));
const partager = send.slice(send.indexOf("export async function shareQuote("), send.indexOf("export async function markQuoteSent("));

test("remis en main propre : plus refusé quand l'e-mail de l'entreprise est réglé, ni après un envoi par e-mail d'une autre version", () => {
  assert.doesNotMatch(marquer, /mailSettingsSummary/);
  assert.doesNotMatch(marquer, /sent_channel === "email"/);
  // Restent : une version déjà notée envoyée, un devis signé, perdu, sans poste ou au prix manquant, un envoi en suspens.
  assert.match(marquer, /quote\.sent_at && quote\.sent_version === quote\.version\) return \{ error: "Ce devis est déjà enregistré comme envoyé\." \}/);
  assert.match(marquer, /refusAuDepart\(quote\)/);
  assert.match(marquer, /ENVOI_EN_SUSPENS/);
  // Le lien à partager non plus ne dépend pas des réglages d'e-mail.
  assert.doesNotMatch(partager, /mailSettingsSummary/);
  const ecran = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/[id]/devis/[quoteId]/quote-editor.tsx"), "utf8");
  assert.match(ecran, /const canHand = !\(send\.sent && send\.sentVersion === version\);/);
});
