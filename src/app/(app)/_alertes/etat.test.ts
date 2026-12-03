import assert from "node:assert/strict";
import test from "node:test";
import { blocAccueil, estIOS, lireMemoireAccueil, memoireApres, statutAppareil } from "./etat";

const ABO = "https://web.push.apple.com/[Essai]";

test("statut : sans alertes dans le navigateur, impossible ; autorisation refusée, bloquées, même avec un abonnement", () => {
  assert.equal(statutAppareil({ pushPossible: false, permission: null, abonnement: null }), "unsupported");
  assert.equal(statutAppareil({ pushPossible: true, permission: "denied", abonnement: ABO }), "denied");
  assert.equal(statutAppareil({ pushPossible: true, permission: "denied", abonnement: null, connus: [ABO] }), "denied");
});

test("statut : sans abonnement, pas activées, quelle que soit l'autorisation", () => {
  assert.equal(statutAppareil({ pushPossible: true, permission: "default", abonnement: null }), "off");
  assert.equal(statutAppareil({ pushPossible: true, permission: "granted", abonnement: null }), "off");
});

test("statut, Réglages : un abonnement que le serveur ne connaît plus compte comme désactivé", () => {
  assert.equal(statutAppareil({ pushPossible: true, permission: "granted", abonnement: ABO, connus: [ABO] }), "on");
  assert.equal(statutAppareil({ pushPossible: true, permission: "granted", abonnement: ABO, connus: [] }), "off");
  // Règle d'avant gardée telle quelle aux Réglages : le serveur fait foi.
  assert.equal(statutAppareil({ pushPossible: true, permission: "default", abonnement: ABO, connus: [ABO] }), "on");
});

test("statut, accueil (sans lecture du serveur) : l'abonnement du navigateur avec l'autorisation accordée", () => {
  assert.equal(statutAppareil({ pushPossible: true, permission: "granted", abonnement: ABO }), "on");
  assert.equal(statutAppareil({ pushPossible: true, permission: "default", abonnement: ABO }), "off");
});

test("accueil : pas encore lu, on attend ; actives, rien à montrer", () => {
  assert.equal(blocAccueil({ statut: "loading", iOS: false, installee: false, range: false }), "attente");
  assert.equal(blocAccueil({ statut: "on", iOS: true, installee: true, range: false }), "actives");
});

test("accueil : pas activées, le bouton ; bloquées, où les réautoriser", () => {
  assert.equal(blocAccueil({ statut: "off", iOS: true, installee: true, range: false }), "activer");
  assert.equal(blocAccueil({ statut: "off", iOS: false, installee: false, range: false }), "activer");
  assert.equal(blocAccueil({ statut: "denied", iOS: true, installee: true, range: false }), "bloquees");
  assert.equal(blocAccueil({ statut: "denied", iOS: false, installee: false, range: false }), "bloquees");
});

test("accueil : iPhone dans Safari, application pas installée, la marche à suivre ; ailleurs sans alertes, rien", () => {
  assert.equal(blocAccueil({ statut: "unsupported", iOS: true, installee: false, range: false }), "installer");
  // Installée mais iOS trop ancien : rien à expliquer ici, les Réglages le disent.
  assert.equal(blocAccueil({ statut: "unsupported", iOS: true, installee: true, range: false }), "rien");
  assert.equal(blocAccueil({ statut: "unsupported", iOS: false, installee: false, range: false }), "rien");
});

test("accueil : rangé (« Pas sur cet appareil »), plus rien, quel que soit l'état", () => {
  for (const statut of ["loading", "unsupported", "denied", "off", "on"] as const) {
    assert.equal(blocAccueil({ statut, iOS: true, installee: false, range: true }), "rien");
  }
});

test("mémoire : seules trois valeurs sont lues, le reste ne vaut rien (la place du bloc est gardée)", () => {
  assert.equal(lireMemoireAccueil("actives"), "actives");
  assert.equal(lireMemoireAccueil("impossible"), "impossible");
  assert.equal(lireMemoireAccueil("range"), "range");
  assert.equal(lireMemoireAccueil(undefined), null);
  assert.equal(lireMemoireAccueil("oui"), null);
});

test("mémoire après lecture : actives et impossible retenues, un bloc à montrer l'efface, rangé ne bouge jamais", () => {
  assert.equal(memoireApres("actives", null), "actives");
  assert.equal(memoireApres("rien", null), "impossible");
  assert.equal(memoireApres("activer", "actives"), null);
  assert.equal(memoireApres("bloquees", "impossible"), null);
  assert.equal(memoireApres("installer", null), undefined);
  assert.equal(memoireApres("actives", "actives"), undefined);
  assert.equal(memoireApres("attente", null), undefined);
  assert.equal(memoireApres("activer", "range"), undefined);
});

test("iPhone, iPad (même quand il se dit Macintosh), et pas un Mac ni un Android", () => {
  assert.equal(estIOS("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5), true);
  assert.equal(estIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), true);
  assert.equal(estIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), false);
  assert.equal(estIOS("Mozilla/5.0 (Linux; Android 15)", 5), false);
});
