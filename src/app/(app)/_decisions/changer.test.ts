import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTRE_DECISION_RESTE, annulerPile, etatApresEchec, lettresANettoyer, messageApresAnnulation, pileApresChangement, planChangement, type Pas } from "./changer";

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
/** À trier, sans entreprise décidée autrement ni lettre restée. */
const A_TRIER = { etat: "a_trier", autreDecision: false, lettresRestees: { corrigees: [], parties: [] } };

test("changer : toujours défaire puis garder, appel d'offres compris (une entreprise décochée ne reste jamais gardée)", () => {
  assert.equal(planChangement([garder], "appel_offres"), "deux_temps");
  assert.equal(planChangement([garder], "enquete"), "deux_temps");
});

test("une pile de plusieurs pas, puis annuler : retour à trier, dans l'ordre", async () => {
  const pile = pileApresChangement([garder], "un_temps", "changement 1", ["A"]);
  assert.deepEqual(pile.map((p) => p.undo), ["garder", "changement 1"]);
  const s = serveur();
  assert.deepEqual(await annulerPile(pile, s.defaire), A_TRIER);
  assert.deepEqual(s.appels, ["changement 1", "garder"]);
});

test("changer deux fois puis annuler : les trois pas sont défaits, jusqu'à « à trier » (pas seulement le dernier)", async () => {
  let pile = pileApresChangement([garder], "un_temps", "changement 1", ["A"]);
  pile = pileApresChangement(pile, "un_temps", "changement 2", ["B"]);
  const s = serveur();
  assert.deepEqual(await annulerPile(pile, s.defaire), A_TRIER);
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

// Relecture du designer (18.11.2026) : après « Annuler » d'un « Garder » ou d'un « Changer » (la pile rejouée), le message dit
// ce que le serveur a gardé : une lettre relue, corrigée, réservée ou partie reste ; une entreprise décidée autrement depuis
// garde sa décision (la phrase du serveur, relayée).
test("annuler : le message dit les lettres qui restent et la décision d'une autre entreprise, pas seulement « à trier »", async () => {
  assert.equal(messageApresAnnulation("Borex", {}), "Borex est de nouveau à trier.");
  assert.equal(messageApresAnnulation("Borex", { lettresRestees: { corrigees: [], parties: [] } }), "Borex est de nouveau à trier.");
  assert.equal(messageApresAnnulation("Borex", { lettresRestees: { corrigees: ["l1"], parties: [] } }), "Borex est de nouveau à trier ; la lettre que vous avez corrigée reste sur sa page.");
  assert.equal(messageApresAnnulation("Borex", { lettresRestees: { corrigees: [], parties: ["l1"] } }), "Borex est de nouveau à trier ; la lettre déjà partie reste.");
  assert.equal(
    messageApresAnnulation("Borex", { lettresRestees: { corrigees: ["l1", "l2"], parties: ["l3", "l4"] } }),
    "Borex est de nouveau à trier ; les lettres que vous avez corrigées restent sur leur page ; les lettres déjà parties restent.",
  );
  assert.equal(messageApresAnnulation("Borex", { autreDecision: true }), AUTRE_DECISION_RESTE);
  assert.equal(
    messageApresAnnulation("Borex", { autreDecision: true, lettresRestees: { corrigees: ["l1"], parties: [] } }),
    "Décision annulée ; une entreprise avait décidé autrement depuis : sa décision reste ; la lettre que vous avez corrigée reste sur sa page.",
  );
});

test("annuler un « Changer » (pile rejouée) : ce que chaque pas rend est réuni, chaque lettre dite une fois", async () => {
  const pile = pileApresChangement([garder], "un_temps", "changement 1", ["A"]);
  const rendus: Record<string, unknown> = {
    "changement 1": { message: AUTRE_DECISION_RESTE, autreDecision: true, lettresRestees: { corrigees: ["l1"], parties: [] } },
    // La même lettre, partie depuis : dite partie, une seule fois.
    garder: { message: "Décision annulée.", autreDecision: false, lettresRestees: { corrigees: ["l2"], parties: ["l1"] } },
  };
  const r = await annulerPile(pile, async (u: string) => rendus[u] as never);
  assert.deepEqual(r, { etat: "a_trier", autreDecision: true, lettresRestees: { corrigees: ["l2"], parties: ["l1"] } });
  assert.equal(messageApresAnnulation("Borex", r as never), "Décision annulée ; une entreprise avait décidé autrement depuis : sa décision reste ; la lettre que vous avez corrigée reste sur sa page ; la lettre déjà partie reste.");
  // Un pas qui échoue : comme avant, rien de ce qui précède n'est dit à la place de l'erreur.
  const echec = await annulerPile(pile, async (u: string) => (u === "garder" ? { error: "Refus." } : (rendus[u] as never)));
  assert.equal(echec.etat, "garde");
});

test("le serveur rend ce qu'il a gardé : la décision d'une autre entreprise, les lettres restées (même celle retouchée au moment d'effacer)", async () => {
  const { readFileSync } = await import("node:fs");
  const actions = readFileSync("src/app/(app)/_decisions/gestes-actions.ts", "utf8");
  const undo = actions.slice(actions.indexOf("export async function undoDecision("), actions.indexOf("export async function defaireLettresGardees("));
  assert.match(undo, /const lettresRestees = await defaireAutour\(/);
  assert.match(undo, /return \{ message: r\.deja > 0 \? AUTRE_DECISION_RESTE : "Décision annulée\.", autreDecision: r\.deja > 0, lettresRestees \};/);
  // L'effacement relit ce qu'il a effacé : une lettre retouchée entre la lecture et l'effacement reste, et se dit corrigée.
  assert.match(actions, /\.in\("status", \["brouillon", "pret"\]\)\n\s*\.select\("id"\);\n\s*\/\/[^\n]*\n\s*if \(supprimee && supprimee\.length === 0\) corrigees\.push\(d\.id\);/);
  // L'écran relaie la phrase du serveur et se relit quand une entreprise a décidé autrement.
  const ecran = readFileSync("src/app/(app)/_decisions/decisions.tsx", "utf8");
  assert.match(ecran, /montrer\(messageApresAnnulation\(nomDe\(place\.ligne\), r\)\);\n\s*if \(r\.autreDecision\) router\.refresh\(\);/);
});
