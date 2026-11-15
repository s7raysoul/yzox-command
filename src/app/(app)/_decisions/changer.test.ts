import assert from "node:assert/strict";
import { test } from "node:test";
import { annulerPile, etatApresEchec, lettresANettoyer, pileApresChangement, planChangement, type Pas } from "./changer";

// Annulations factices : chaque « undo » est un nom ; defaire les note dans l'ordre et peut échouer sur l'un d'eux.
function serveur(echoue: string | null = null) {
  const appels: string[] = [];
  const defaire = async (u: string) => {
    appels.push(u);
    return u === echoue ? { error: "Ce chantier a été retrié entre-temps : rien n'a été annulé." } : {};
  };
  return { appels, defaire };
}

const garder: Pas<string> = { undo: "garder", entreprises: ["A", "B"] };

test("changer : toujours défaire puis garder, appel d'offres compris (une entreprise décochée ne reste jamais gardée)", () => {
  assert.equal(planChangement([garder], "appel_offres"), "deux_temps");
  assert.equal(planChangement([garder], "enquete"), "deux_temps");
});

test("une pile de plusieurs pas, puis annuler : retour à trier, dans l'ordre", async () => {
  const pile = pileApresChangement([garder], "un_temps", "changement 1", ["A"]);
  assert.deepEqual(pile.map((p) => p.undo), ["garder", "changement 1"]);
  const s = serveur();
  assert.deepEqual(await annulerPile(pile, s.defaire), { etat: "a_trier" });
  assert.deepEqual(s.appels, ["changement 1", "garder"]);
});

test("changer deux fois puis annuler : les trois pas sont défaits, jusqu'à « à trier » (pas seulement le dernier)", async () => {
  let pile = pileApresChangement([garder], "un_temps", "changement 1", ["A"]);
  pile = pileApresChangement(pile, "un_temps", "changement 2", ["B"]);
  const s = serveur();
  assert.deepEqual(await annulerPile(pile, s.defaire), { etat: "a_trier" });
  assert.deepEqual(s.appels, ["changement 2", "changement 1", "garder"]);
});

test("annuler qui échoue à la seconde écriture : le changement est défait, le chantier reste gardé pour les entreprises d'avant", async () => {
  const pile = pileApresChangement([garder], "un_temps", "changement 1", ["A"]);
  const s = serveur("garder");
  const r = await annulerPile(pile, s.defaire);
  assert.equal(r.etat, "garde");
  if (r.etat === "garde") {
    assert.deepEqual(r.reste, [garder]);
    assert.deepEqual(r.reste.at(-1)!.entreprises, ["A", "B"]);
  }
});

test("annuler qui échoue dès la première écriture : rien n'est défait (« intact »), jamais « à moitié »", async () => {
  const s = serveur("changement 1");
  const r = await annulerPile(pileApresChangement([garder], "un_temps", "changement 1", ["A"]), s.defaire);
  assert.equal(r.etat, "intact");
  assert.deepEqual(s.appels, ["changement 1"]);
  // Une erreur levée (réseau) compte comme un échec.
  const leve = await annulerPile([garder], async () => {
    throw new Error("réseau");
  });
  assert.equal(leve.etat, "intact");
});

test("changer après la fin du message : sans décision figée, rien d'approchant (« déjà rangé »)", () => {
  assert.equal(planChangement([], "enquete"), "deja_range");
  assert.equal(planChangement(null, "appel_offres"), "deja_range");
});

test("mise à l'enquête : défaire puis garder ; la pile repart du nouveau « Garder »", () => {
  assert.equal(planChangement([garder], "enquete"), "deux_temps");
  assert.deepEqual(pileApresChangement([garder], "deux_temps", "garder 2", ["C"]), [{ undo: "garder 2", entreprises: ["C"] }]);
});

test("changer qui échoue : la décision d'avant tient, sauf si elle a déjà été défaite (deux temps)", () => {
  assert.equal(etatApresEchec("un_temps", false), "avant");
  assert.equal(etatApresEchec("deux_temps", false), "avant");
  assert.equal(etatApresEchec("deux_temps", true), "a_trier");
});

test("« Changer » qui échoue à moitié : les lettres gardées pour le nouveau « Garder » sont défaites ; sinon rien", () => {
  // La décision d'avant a été défaite en gardant la lettre de A, puis le nouveau « Garder » (A + B) a échoué.
  assert.deepEqual(lettresANettoyer("deux_temps", true, ["A", "B"]), ["A", "B"]);
  // La décision d'avant tient encore (son annulation a échoué) : ses lettres restent avec elle.
  assert.deepEqual(lettresANettoyer("deux_temps", false, ["A", "B"]), []);
  assert.deepEqual(lettresANettoyer("un_temps", true, ["A"]), []);
});
