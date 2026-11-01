import assert from "node:assert/strict";
import { test } from "node:test";
import { MAIL_EXTRA_DAYS, nextActionAfterSend } from "@/contacts/next-action";
import { addDays } from "@/documents/status";
import { FOLLOWUP_DAYS } from "@/followups/config";

const TODAY = "2026-11-02";

test("e-mail, appel : délai de relance habituel après l'envoi", () => {
  const expected = addDays(TODAY, FOLLOWUP_DAYS);
  assert.equal(nextActionAfterSend({ via: "app", sentDay: TODAY, windowEnd: null, today: TODAY }), expected);
  assert.equal(nextActionAfterSend({ via: "messagerie", sentDay: TODAY, windowEnd: "2026-12-31", today: TODAY }), expected);
  assert.equal(nextActionAfterSend({ via: "telephone", sentDay: TODAY, windowEnd: null, today: TODAY }), expected);
});

test("courrier : 3 jours de plus, soit 13 jours par défaut", () => {
  assert.equal(
    nextActionAfterSend({ via: "courrier", sentDay: TODAY, windowEnd: null, today: TODAY }),
    addDays(TODAY, FOLLOWUP_DAYS + MAIL_EXTRA_DAYS),
  );
});

test("la veille de la fin d'enquête quand elle tombe avant", () => {
  assert.equal(nextActionAfterSend({ via: "courrier", sentDay: TODAY, windowEnd: "2026-11-09", today: TODAY }), "2026-11-08");
  // Veille au-delà de la date habituelle : la date habituelle reste.
  const usual = addDays(TODAY, FOLLOWUP_DAYS);
  assert.equal(nextActionAfterSend({ via: "app", sentDay: TODAY, windowEnd: addDays(usual, 2), today: TODAY }), usual);
});

test("jamais avant demain", () => {
  // Fin d'enquête demain : la veille, c'est aujourd'hui, donc on garde la date habituelle.
  assert.equal(nextActionAfterSend({ via: "app", sentDay: TODAY, windowEnd: "2026-11-03", today: TODAY }), addDays(TODAY, FOLLOWUP_DAYS));
  // Envoi noté longtemps après coup : demain au plus tôt.
  assert.equal(nextActionAfterSend({ via: "app", sentDay: "2026-09-01", windowEnd: null, today: TODAY }), "2026-11-03");
  // Fin d'enquête dans deux jours : demain.
  assert.equal(nextActionAfterSend({ via: "courrier", sentDay: TODAY, windowEnd: "2026-11-04", today: TODAY }), "2026-11-03");
});
