import assert from "node:assert/strict";
import { test } from "node:test";
import { CONFLIT, doitRelire, Enregistreur, PAS_DE_RESEAU, type Charge, type Contenu, type EtatEnregistrement, type Reponse } from "./enregistreur";
import { depuisServeur, photoInitiale, posteVide, type Poste } from "./postes";

// L'enregistrement tout seul de la page d'un devis, rejoué sans navigateur : une horloge et un serveur simulés.

const CLIENT = { nom: "[Essai] Marie Exemple", adresse: "", email: "", telephone: "" };
const SERVEUR = [{ cfc: null, designation: "Plinthe", quantity: 8, unit: "m", unitPrice: 17.1, option: false, ia: false, confiance: null, source: null, note: null, modifie: false, lie: false, prixBibliotheque: null, question: null }];

function banc() {
  const ecran: Contenu = { postes: depuisServeur(SERVEUR), client: CLIENT, titre: "Balcons" };
  const minuteurs: (() => void)[] = [];
  const envois: { version: number; charge: Charge; confirme: boolean; empreinte: string; repondre: (r: Reponse) => void; casser: () => void }[] = [];
  const etats: EtatEnregistrement[] = [];
  const ecrits: { version: number; cles: string[] }[] = [];
  const e = new Enregistreur({
    version: 3,
    empreinte: "e3",
    photo: photoInitiale(ecran.postes, ecran.client, ecran.titre),
    lire: () => ecran,
    envoyer: (version, charge, confirme, empreinte) =>
      new Promise<Reponse>((repondre, casser) => envois.push({ version, charge, confirme, empreinte, repondre, casser: () => casser(new Error("réseau")) })),
    surEtat: (x) => etats.push(x),
    surEcrit: (r) => ecrits.push(r),
    horloge: {
      setTimeout: (f) => {
        minuteurs.push(f);
        return minuteurs.length - 1;
      },
      clearTimeout: (t) => {
        minuteurs[t as number] = () => {};
      },
    },
  });
  const taper = (patch: Partial<Poste>) => {
    ecran.postes = ecran.postes.map((p, i) => (i === 0 ? { ...p, ...patch } : p));
    e.changer();
  };
  const tic = () => minuteurs.splice(0).forEach((f) => f());
  const attendre = () => new Promise((r) => setImmediate(r));
  return { e, ecran, envois, etats, ecrits, taper, tic, attendre };
}

test("une frappe programme un seul enregistrement, avec la version lue", async () => {
  const b = banc();
  b.taper({ prix: "18" });
  b.taper({ prix: "18.50" });
  b.tic();
  await b.attendre();
  assert.equal(b.envois.length, 1);
  assert.equal(b.envois[0].version, 3);
  assert.equal(b.envois[0].charge.positions[0].unit_price, "18.50");
  b.envois[0].repondre({ version: 4 });
  await b.attendre();
  assert.equal(b.e.version, 4);
  assert.equal(b.e.etat.sorte, "enregistre");
  assert.ok(b.e.toutEnregistre());
});

test("une frappe pendant un enregistrement repart à son retour, avec la nouvelle version, sans rien perdre", async () => {
  const b = banc();
  b.taper({ prix: "20" });
  const premier = b.e.maintenant();
  await b.attendre();
  b.taper({ prix: "21" });
  b.envois[0].repondre({ version: 4 });
  await b.attendre();
  assert.equal(b.envois.length, 2, "la frappe pendant l'envoi part aussitôt");
  assert.equal(b.envois[1].version, 4);
  assert.equal(b.envois[1].charge.positions[0].unit_price, "21");
  b.envois[1].repondre({ version: 5 });
  assert.equal(await premier, true);
  assert.equal(b.e.version, 5);
});

test("un poste neuf écrit garde son rang : la frappe suivante ne le recrée pas", async () => {
  const b = banc();
  const neuf = { ...posteVide(), designation: "Chape", quantite: "12", prix: "40" };
  b.ecran.postes = [...b.ecran.postes, neuf];
  const fini = b.e.maintenant();
  await b.attendre();
  assert.equal(b.envois[0].charge.positions[1].origin, null);
  // L'écran n'a pas encore remis les rangs : la frappe suivante doit partir avec le rang écrit (1), jamais « neuf » (null).
  b.ecran.postes = b.ecran.postes.map((p) => (p.cle === neuf.cle ? { ...p, prix: "42" } : p));
  b.envois[0].repondre({ version: 4 });
  await b.attendre();
  assert.equal(b.envois[1].charge.positions[1].origin, 1);
  b.envois[1].repondre({ version: 5 });
  assert.equal(await fini, true);
});

test("en quittant la page : « maintenant » envoie tout de suite, sans attendre le délai", async () => {
  const b = banc();
  b.taper({ quantite: "9" });
  const fini = b.e.maintenant();
  await b.attendre();
  assert.equal(b.envois.length, 1, "parti sans le délai");
  b.envois[0].repondre({ version: 4 });
  assert.equal(await fini, true);
  b.tic();
  await b.attendre();
  assert.equal(b.envois.length, 1, "le délai annulé ne renvoie rien");
});

test("conflit (autre onglet) : arrêt, « Recharger », jamais un renvoi de la même version", async () => {
  const b = banc();
  b.taper({ prix: "30" });
  const fini = b.e.maintenant();
  await b.attendre();
  b.envois[0].repondre({ error: "Le devis a été modifié entre-temps.", conflit: true });
  assert.equal(await fini, false);
  assert.deepEqual(b.e.etat, { sorte: "conflit", texte: CONFLIT });
  b.taper({ prix: "31" });
  b.tic();
  assert.equal(await b.e.maintenant(), false);
  assert.equal(b.envois.length, 1, "rien ne repart après un conflit");
});

test("coupure du réseau : le dire, puis « Réessayer » renvoie", async () => {
  const b = banc();
  b.taper({ prix: "30" });
  const fini = b.e.maintenant();
  await b.attendre();
  b.envois[0].casser();
  assert.equal(await fini, false);
  assert.deepEqual(b.e.etat, { sorte: "erreur", texte: PAS_DE_RESEAU });
  const encore = b.e.maintenant();
  await b.attendre();
  assert.equal(b.envois.length, 2);
  b.envois[1].repondre({ version: 4 });
  assert.equal(await encore, true);
});

test("devis chez le client : on attend la réponse, puis l'enregistrement part confirmé", async () => {
  const b = banc();
  b.taper({ prix: "30" });
  const fini = b.e.maintenant();
  await b.attendre();
  b.envois[0].repondre({ error: "Ce devis est chez le client. Si vous le corrigez…", aConfirmer: true });
  assert.equal(await fini, false);
  assert.equal(b.e.etat.sorte, "a_confirmer");
  b.e.confirmer();
  await b.attendre();
  assert.equal(b.envois[1].confirme, true);
});

test("un poste déjà enregistré devenu incomplet bloque, sans rien envoyer (l'envoyer sans lui le supprimerait)", async () => {
  const b = banc();
  b.taper({ quantite: "" });
  assert.equal(await b.e.maintenant(), false);
  assert.equal(b.envois.length, 0);
  assert.equal(b.e.etat.sorte, "a_corriger");
});

test("relire : la fin de la lecture des plans fait repartir l'écran même si la version n'a pas changé ; jamais pendant un envoi", () => {
  const base = { versionLue: 0, versionEcran: 0, statutLu: "done", statutEcran: "processing", forcer: false, enVol: false };
  assert.equal(doitRelire(base), true, "lecture finie : les postes de l'IA arrivent");
  assert.equal(doitRelire({ ...base, statutEcran: "done" }), false, "notre propre enregistrement ne fait rien repartir");
  assert.equal(doitRelire({ ...base, statutEcran: "done", versionLue: 2, versionEcran: 1 }), true, "un autre geste a écrit");
  assert.equal(doitRelire({ ...base, enVol: true }), false);
});

test("l'empreinte des postes : envoyée avec chaque enregistrement, gardée de la réponse et des écritures faites ailleurs sur la page", async () => {
  const b = banc();
  b.taper({ prix: "18" });
  const premier = b.e.maintenant();
  await b.attendre();
  assert.equal(b.envois[0].empreinte, "e3", "celle lue au chargement");
  b.envois[0].repondre({ version: 4, empreinte: "e4" });
  assert.equal(await premier, true);
  // Une question écartée sur un devis chez le client garde la version, change l'empreinte : la suivante part avec elle.
  b.e.ecritAilleurs({ version: 4, empreinte: "e4b" });
  b.taper({ prix: "19" });
  const second = b.e.maintenant();
  await b.attendre();
  assert.deepEqual([b.envois[1].version, b.envois[1].empreinte], [4, "e4b"]);
  b.envois[1].repondre({ version: 5, empreinte: "e5" });
  assert.equal(await second, true);
  // La page relue reprend l'empreinte lue ; une version plus ancienne ne fait jamais reculer.
  b.e.reprendre(2, b.e.photo, "e6");
  assert.deepEqual([b.e.version, b.e.empreinte], [5, "e6"]);
});
