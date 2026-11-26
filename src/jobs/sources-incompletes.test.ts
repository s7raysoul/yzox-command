import assert from "node:assert/strict";
import { test } from "node:test";
import { phraseSourcesIncompletes, sourcesEnTriAilleursDe, sourcesIncompletesDe, type CollecteDuLot } from "./sources-incompletes";

// Les sources d'un lot qui n'ont pas fini, et la phrase de l'alerte (module pur).

const collecte = (source: string, status: string, result: unknown = null): CollecteDuLot => ({ payload: { daily: "lot", sources: [source] }, status, result });
const finie = (source: string, plus: Record<string, unknown> = {}, resultat: Record<string, unknown> = {}) =>
  collecte(source, "done", { summaries: [{ source, status: "success", fetched: 3, created: 1, ...plus }], analysis: null, ...resultat });

test("un lot complet : aucune source nommée", () => {
  assert.deepEqual(sourcesIncompletesDe([finie("vd_camac"), finie("ge_sitg")]), []);
  assert.equal(phraseSourcesIncompletes([]), null);
});

test("une collecte en échec (source injoignable, ou tâche coupée puis marquée par le rattrapage) : sa source", () => {
  assert.deepEqual(sourcesIncompletesDe([finie("ge_sitg"), collecte("vd_camac", "error")]), ["vd_camac"]);
  assert.deepEqual(sourcesIncompletesDe([collecte("vd_camac", "done", { summaries: [{ source: "vd_camac", status: "error", error: "HTTP 503" }], partielle: true })]), ["vd_camac"]);
});

test("une collecte partielle (compléments coupés par l'heure) ou un tri arrêté à l'heure : sa source", () => {
  assert.deepEqual(sourcesIncompletesDe([finie("vd_camac", { partielle: { raison: "temps", communes: 18, detail: "…" } }, { partielle: true })]), ["vd_camac"]);
  assert.deepEqual(sourcesIncompletesDe([finie("vd_camac", {}, { partielle: true, analysis: { arrete: "temps", restants: 13 } })]), ["vd_camac"]);
  // La base occupée n'a pas pu réserver les avis suivants (analyse_reserver) : le tri n'a pas fini non plus.
  assert.deepEqual(sourcesIncompletesDe([finie("vd_camac", {}, { partielle: true, analysis: { arrete: "base", restants: 4 } })]), ["vd_camac"]);
});

test("seules des communes manquent (service lent, ou l'heure passée pendant leur recherche) : la source n'est pas nommée", () => {
  const communes = { partielle: { raison: "communes", communes: 12, detail: "Collecte partielle : le service des communes ne répondait plus (12 communes à retrouver) ; …" } };
  // Le résultat de la tâche porte partielle: true (collecteIncomplete), sans tri arrêté : rien à dire dans l'alerte.
  assert.deepEqual(sourcesIncompletesDe([finie("vd_camac", communes, { partielle: true, analysis: { arrete: null, restants: 0 } })]), []);
  assert.equal(phraseSourcesIncompletes(sourcesIncompletesDe([finie("vd_camac", communes, { partielle: true })])), null);
  // Les communes et le tri arrêté à l'heure : la source est nommée (des avis ne sont pas encore triés).
  assert.deepEqual(sourcesIncompletesDe([finie("vd_camac", communes, { partielle: true, analysis: { arrete: "temps", restants: 4 } })]), ["vd_camac"]);
  // Une autre source du lot en échec reste nommée.
  assert.deepEqual(sourcesIncompletesDe([finie("vd_camac", communes, { partielle: true }), collecte("ge_sitg", "error")]), ["ge_sitg"]);
});

test("une collecte encore en cours n'est pas nommée (l'alerte l'attend), et l'ordre suit celui des sources", () => {
  assert.deepEqual(sourcesIncompletesDe([collecte("fr_fo", "error"), collecte("simap", "running"), collecte("vd_camac", "error")]), ["vd_camac", "fr_fo"]);
});

test("la phrase de l'alerte, en mots simples", () => {
  assert.equal(phraseSourcesIncompletes(["vd_camac"]), "La collecte de Vaud n'a pas fini : la suite viendra à la prochaine collecte.");
  assert.equal(phraseSourcesIncompletes(["vd_camac", "ge_sitg"]), "Les collectes de Vaud et de Genève n'ont pas fini : la suite viendra à la prochaine collecte.");
  assert.equal(phraseSourcesIncompletes(["simap", "vd_camac", "fr_fo"]), "Les collectes de simap.ch, de Vaud et de Fribourg n'ont pas fini : la suite viendra à la prochaine collecte.");
});

test("des avis encore en cours de tri par une autre collecte : leur phrase à eux, pas « n'a pas fini »", () => {
  const ailleurs = (source: string) => finie(source, {}, { partielle: true, analysis: { arrete: "autre", restants: 10 } });
  assert.deepEqual(sourcesIncompletesDe([ailleurs("vd_camac")]), []);
  assert.deepEqual(sourcesEnTriAilleursDe([ailleurs("vd_camac")]), ["vd_camac"]);
  assert.equal(phraseSourcesIncompletes([], ["vd_camac"]), "Vaud : des avis sont encore en cours de tri par une autre collecte.");
  assert.equal(phraseSourcesIncompletes([], ["vd_camac", "ge_sitg"]), "Vaud et Genève : des avis sont encore en cours de tri par une autre collecte.");
  // Les deux à la fois : chaque source a sa phrase ; une source qui n'a pas fini pour une autre raison garde la sienne.
  const lot = [ailleurs("vd_camac"), collecte("ge_sitg", "error")];
  assert.equal(
    phraseSourcesIncompletes(sourcesIncompletesDe(lot), sourcesEnTriAilleursDe(lot)),
    "La collecte de Genève n'a pas fini : la suite viendra à la prochaine collecte. Vaud : des avis sont encore en cours de tri par une autre collecte.",
  );
  const memeSource = [ailleurs("vd_camac"), collecte("vd_camac", "error")];
  assert.deepEqual([sourcesIncompletesDe(memeSource), sourcesEnTriAilleursDe(memeSource)], [["vd_camac"], []]);
  // Les autres arrêts du tri gardent la phrase actuelle.
  for (const arrete of ["temps", "base", "ia"]) assert.deepEqual(sourcesIncompletesDe([finie("vd_camac", {}, { analysis: { arrete } })]), ["vd_camac"], arrete);
});
