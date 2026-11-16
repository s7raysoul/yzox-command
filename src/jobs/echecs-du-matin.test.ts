import assert from "node:assert/strict";
import { test } from "node:test";
import { echecsDesTaches, texteEchecAlerte } from "./echecs-du-matin";

// Les échecs du matin, dits dans les Réglages : un récapitulatif en erreur, une alerte pas partie et pas encore reprise.

const t = (type: string, extra: Record<string, unknown> = {}) => ({
  type,
  status: "done",
  error: null,
  result: null,
  payload: {},
  alerted_at: null,
  created_at: "2026-11-16T06:45:00Z",
  ...extra,
});

test("récapitulatif en erreur : son message ; un récapitulatif de test ne compte pas ; un succès plus récent efface l'échec", () => {
  const erreur = t("digest", { status: "error", error: "Lecture des nombres du matin impossible : panne" });
  assert.deepEqual(echecsDesTaches([erreur]).recap, { le: "2026-11-16T06:45:00Z", message: "Lecture des nombres du matin impossible : panne" });
  assert.equal(echecsDesTaches([t("digest", { payload: { test: true }, status: "error" }), t("digest")]).recap, null);
  assert.equal(echecsDesTaches([t("digest"), erreur]).recap, null);
});

test("alerte pas partie : dite tant que le lot n'est pas marqué alerté ; reprise par le rattrapage, plus rien", () => {
  const lot = t("daily", { payload: { matin: true }, result: { alerte_en_echec: "Lecture des nombres du matin impossible : panne", alerte_en_echec_le: "2026-11-16T05:20:00Z" } });
  assert.deepEqual(echecsDesTaches([lot]).alerte, {
    le: "2026-11-16T05:20:00Z",
    message: "Lecture des nombres du matin impossible : panne",
    matin: true,
    debut: "2026-11-16T06:45:00Z",
  });
  assert.equal(echecsDesTaches([{ ...lot, alerted_at: "2026-11-16T06:15:00Z" }]).alerte, null);
});

test("alerte d'une collecte lancée à la main pas partie : dite aussi, « elle ne sera pas reprise »", () => {
  const main = t("daily", { payload: {}, created_at: "2026-11-15T14:00:00Z", result: { alerte_en_echec: "panne", alerte_en_echec_le: "2026-11-16T05:15:00Z" } });
  // Un lot plus récent, alerté, ne cache pas l'échec d'avant (il ne sera jamais repris).
  const e = echecsDesTaches([t("daily", { payload: { matin: true }, alerted_at: "2026-11-16T04:20:00Z" }), main]).alerte!;
  assert.deepEqual([e.matin, e.debut, e.message], [false, "2026-11-15T14:00:00Z", "panne"]);
  assert.equal(
    texteEchecAlerte(e, () => "hier à 15:00"),
    "L'alerte de la collecte lancée à la main hier à 15:00 n'est pas partie : elle ne sera pas reprise. Les nouveaux avis sont dans Nouveau.",
  );
  assert.equal(
    texteEchecAlerte({ ...e, matin: true }, () => "aujourd'hui à 06:15"),
    "L'alerte de aujourd'hui à 06:15 n'est pas partie : elle sera reprise à 6 h 15.",
  );
});

test("Réglages : jamais de texte technique de la base à l'écran ; les refus écrits pour le patron restent dits", async () => {
  const { texteEchecRecap } = await import("./echecs-du-matin");
  const quand = () => "aujourd'hui à 06:45";
  const technique = texteEchecRecap({ le: "x", message: "Lecture des nombres du matin impossible : relation \"chantiers\" does not exist" }, quand);
  assert.equal(technique, "Le récapitulatif de aujourd'hui à 06:45 n'est pas parti : une lecture ou l'envoi a échoué ; il repartira demain matin.");
  assert.doesNotMatch(technique, /relation|does not exist/);
  assert.equal(
    texteEchecRecap({ le: "x", message: "Aucun destinataire pour le récapitulatif : indiquez-les dans les Réglages." }, quand),
    "Le récapitulatif de aujourd'hui à 06:45 n'est pas parti : Aucun destinataire pour le récapitulatif : indiquez-les dans les Réglages.",
  );
  const alerte = texteEchecAlerte({ le: "x", debut: "x", matin: true, message: "Lecture des nombres du matin impossible : panne" }, quand);
  assert.doesNotMatch(alerte, /panne|Lecture/);
});
