import assert from "node:assert/strict";
import test from "node:test";
import { abonnementCompte, blocAccueil, estIOS, keyBytes, lireMemoireAccueil, memoireApres, placeDuBloc, statutAppareil } from "./etat";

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
  assert.equal(blocAccueil({ statut: "denied", iOS: true, installee: true, range: false }), "bloquees-ios");
  assert.equal(blocAccueil({ statut: "denied", iOS: true, installee: false, range: false }), "bloquees");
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

test("mémoire : seules les valeurs connues sont lues, le reste ne vaut rien (la place de la carte « Activer » est gardée)", () => {
  for (const m of ["actives", "impossible", "range", "activer", "installer", "bloquees", "bloquees-ios"]) assert.equal(lireMemoireAccueil(m), m);
  assert.equal(lireMemoireAccueil(undefined), null);
  assert.equal(lireMemoireAccueil(null), null);
  assert.equal(lireMemoireAccueil("oui"), null);
  assert.equal(lireMemoireAccueil("attente"), null);
});

test("place, avant la lecture : la forme retenue (même hauteur), « Activer » sans mémoire, rien pour actives, impossible, rangé", () => {
  assert.equal(placeDuBloc(null, null), "activer");
  assert.equal(placeDuBloc("attente", null), "activer");
  assert.equal(placeDuBloc(null, "installer"), "installer");
  assert.equal(placeDuBloc(null, "bloquees-ios"), "bloquees-ios");
  assert.equal(placeDuBloc(null, "actives"), null);
  assert.equal(placeDuBloc(null, "impossible"), null);
  assert.equal(placeDuBloc(null, "range"), null);
});

test("place, après la lecture : la forme lue si la place était gardée ; sinon rien sur cette visite", () => {
  assert.equal(placeDuBloc("activer", null), "activer");
  assert.equal(placeDuBloc("bloquees", "activer"), "bloquees");
  assert.equal(placeDuBloc("installer", "installer"), "installer");
  assert.equal(placeDuBloc("actives", null), null);
  assert.equal(placeDuBloc("rien", "activer"), null);
  // Rien n'apparaît sous les yeux : un état changé depuis « actives » ne se montre qu'à la visite suivante.
  assert.equal(placeDuBloc("activer", "actives"), null);
  assert.equal(placeDuBloc("activer", "range"), null);
});

test("place : la mémoire du premier rendu fait foi, pas celle d'une relecture après l'activation", () => {
  // Premier rendu sans mémoire, premier état « activer » : la place reste, la confirmation se montre.
  assert.equal(placeDuBloc("activer", null), "activer");
  // Si la relecture (mémoire « actives ») décidait, la confirmation disparaîtrait sous les yeux.
  assert.equal(placeDuBloc("activer", "actives"), null);
  // Et la mémoire d'après se calcule sur la mémoire du premier rendu : déjà écrite, rien à réécrire, rien à effacer.
  assert.equal(memoireApres("activer", "activer"), undefined);
});

test("mémoire après lecture : la forme montrée, actives et impossible retenues ; rangé ne bouge jamais", () => {
  assert.equal(memoireApres("actives", null), "actives");
  assert.equal(memoireApres("rien", null), "impossible");
  assert.equal(memoireApres("activer", null), "activer");
  assert.equal(memoireApres("installer", "activer"), "installer");
  assert.equal(memoireApres("bloquees-ios", "actives"), "bloquees-ios");
  assert.equal(memoireApres("actives", "actives"), undefined);
  assert.equal(memoireApres("attente", null), undefined);
  assert.equal(memoireApres(null, null), undefined);
  assert.equal(memoireApres("activer", "range"), undefined);
});

test("clé de l'abonnement : une autre clé ne compte pas ; une clé que le navigateur ne dit pas compte", () => {
  const cle = keyBytes("AQIDBA");
  assert.equal(abonnementCompte(new Uint8Array([1, 2, 3, 4]).buffer, cle), true);
  assert.equal(abonnementCompte(new Uint8Array([1, 2, 3, 5]).buffer, cle), false);
  assert.equal(abonnementCompte(new Uint8Array([1, 2, 3]).buffer, cle), false);
  assert.equal(abonnementCompte(null, cle), true);
});

test("iPhone, iPad (même quand il se dit Macintosh), et pas un Mac ni un Android", () => {
  assert.equal(estIOS("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5), true);
  assert.equal(estIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5), true);
  assert.equal(estIOS("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0), false);
  assert.equal(estIOS("Mozilla/5.0 (Linux; Android 15)", 5), false);
});
