import assert from "node:assert/strict";
import test from "node:test";
import { blocAccueil, keyBytes, type Permission } from "./etat";
import { activerAppareil, desactiverAppareil, lireAppareil, testerAppareil, type Abonnement, type Navigateur, type Retour } from "./gestes";

// Un faux navigateur : un service worker et ses abonnements en mémoire, rien d'envoyé nulle part.
const CLE = "AQIDBA";
const AUTRE_CLE = "BQYHCA";

function fauxNavigateur({ permission = "default" as Permission, accorde = "granted" as Permission, existant = null as string | null, cleExistant = CLE } = {}) {
  const etat = { permission, abonnement: null as Abonnement | null, desabonnements: 0, inscrit: existant !== null };
  const creer = (endpoint: string, cle: string): Abonnement => {
    const ab: Abonnement = {
      endpoint,
      options: { applicationServerKey: keyBytes(cle).buffer },
      unsubscribe: async () => {
        if (etat.abonnement === ab) etat.abonnement = null;
        etat.desabonnements++;
        return true;
      },
      toJSON: () => ({ endpoint, keys: { p256dh: "[Essai]", auth: "[Essai]" } }),
    };
    return ab;
  };
  if (existant) etat.abonnement = creer(existant, cleExistant);
  let n = 0;
  const abonnements = {
    getSubscription: async () => etat.abonnement,
    subscribe: async () => (etat.abonnement = creer(`https://fcm.googleapis.com/[Essai]-${++n}`, CLE)),
  };
  const nav: Navigateur = {
    pushPossible: true,
    permission: () => etat.permission,
    demanderPermission: async () => (etat.permission = accorde),
    inscrits: async () => (etat.inscrit ? abonnements : null),
    inscrire: async () => {
      etat.inscrit = true;
      return abonnements;
    },
  };
  return { nav, etat };
}

const accueil = async (nav: Navigateur) => {
  const { statut } = await lireAppareil(nav, CLE);
  return blocAccueil({ statut, iOS: true, installee: true, range: false });
};

test("activer : réussi, alertes actives et mémoire « actives »", async () => {
  const { nav } = fauxNavigateur();
  const r = await activerAppareil(nav, CLE, async () => ({ message: "Alertes activées sur cet appareil." }));
  assert.equal(r.statut, "on");
  assert.equal(r.memoire, "actives");
  assert.equal(await accueil(nav), "actives");
});

test("activer : enregistrement refusé, l'abonnement créé est défait ; à la visite suivante, la carte « Activer » revient", async () => {
  const { nav, etat } = fauxNavigateur();
  const r = await activerAppareil(nav, CLE, async () => ({ error: "Enregistrement impossible. Réessayez." }));
  assert.equal(r.retour?.error, "Enregistrement impossible. Réessayez.");
  assert.equal(r.statut, undefined);
  assert.equal(r.memoire, undefined);
  assert.equal(etat.abonnement, null);
  assert.equal(etat.desabonnements, 1);
  assert.equal(await accueil(nav), "activer");
});

test("activer : le serveur ne répond pas, même chose", async () => {
  const { nav, etat } = fauxNavigateur();
  const r = await activerAppareil(nav, CLE, async () => {
    throw new TypeError("réseau");
  });
  assert.equal(r.retour?.error, "Activation impossible sur ce navigateur. Réessayez.");
  assert.equal(etat.abonnement, null);
  assert.equal(await accueil(nav), "activer");
});

test("activer : un abonnement qui existait avant le geste n'est pas défait par un échec (les Réglages n'y perdent rien)", async () => {
  const { nav, etat } = fauxNavigateur({ permission: "granted", existant: "https://fcm.googleapis.com/[Essai]-avant" });
  await activerAppareil(nav, CLE, async () => ({ error: "Enregistrement impossible. Réessayez." }));
  assert.equal(etat.abonnement?.endpoint, "https://fcm.googleapis.com/[Essai]-avant");
  assert.equal(etat.desabonnements, 0);
});

test("activer : autorisation refusée, bloquées ; pas accordée, un mot ; aucune mémoire écrite", async () => {
  const refus = await activerAppareil(fauxNavigateur({ accorde: "denied" }).nav, CLE, async () => ({}));
  assert.deepEqual(refus, { statut: "denied", retour: null });
  const pasAccordee = await activerAppareil(fauxNavigateur({ accorde: "default" }).nav, CLE, async () => ({}));
  assert.equal(pasAccordee.statut, "off");
  assert.equal(pasAccordee.retour?.error, "Les alertes n'ont pas été autorisées.");
  assert.equal(pasAccordee.memoire, undefined);
});

test("lire : un abonnement fait avec une ancienne clé compte comme « pas activées » ; l'activation le refait", async () => {
  const { nav, etat } = fauxNavigateur({ permission: "granted", existant: "https://fcm.googleapis.com/[Essai]-vieux", cleExistant: AUTRE_CLE });
  assert.deepEqual(await lireAppareil(nav, CLE), { statut: "off", endpoint: null });
  assert.equal(await accueil(nav), "activer");
  const r = await activerAppareil(nav, CLE, async () => ({}));
  assert.equal(r.statut, "on");
  assert.notEqual(etat.abonnement?.endpoint, "https://fcm.googleapis.com/[Essai]-vieux");
});

test("lire : Réglages, le serveur fait foi ; accueil, le navigateur seul", async () => {
  const { nav } = fauxNavigateur({ permission: "granted", existant: "https://fcm.googleapis.com/[Essai]-a" });
  assert.equal((await lireAppareil(nav, CLE, [])).statut, "off");
  assert.equal((await lireAppareil(nav, CLE, ["https://fcm.googleapis.com/[Essai]-a"])).statut, "on");
  assert.equal((await lireAppareil(nav, CLE)).statut, "on");
});

test("désactiver : mémoire effacée (la carte revient tant que les alertes sont coupées), abonnement retiré", async () => {
  const { nav, etat } = fauxNavigateur({ permission: "granted", existant: "https://fcm.googleapis.com/[Essai]-a" });
  const supprimes: string[] = [];
  const r = await desactiverAppareil(nav, null, async (e) => {
    supprimes.push(e);
    return { message: "Alertes désactivées sur cet appareil." };
  });
  assert.equal(r.statut, "off");
  assert.equal(r.memoire, null);
  assert.deepEqual(supprimes, ["https://fcm.googleapis.com/[Essai]-a"]);
  assert.equal(etat.abonnement, null);
  assert.equal(await accueil(nav), "activer");
});

test("tester : abonnement expiré, il est défait dans le navigateur et la carte « Activer » revient ; envoyé, rien ne change", async () => {
  const EXPIRE = "https://web.push.apple.com/[Essai]-expire";
  const { nav, etat } = fauxNavigateur({ permission: "granted", existant: EXPIRE });
  assert.equal(await accueil(nav), "actives");
  const expire = await testerAppareil(nav, EXPIRE, async (): Promise<Retour> => ({ error: "Cet abonnement a expiré : activez de nouveau les alertes." }));
  assert.equal(expire.statut, "off");
  assert.equal(expire.endpoint, null);
  assert.equal(expire.memoire, null);
  // Le navigateur ne garde pas l'abonnement mort : à la visite suivante, l'accueil propose de nouveau d'activer.
  assert.equal(etat.abonnement, null);
  assert.equal(await accueil(nav), "activer");
  // Activer de nouveau crée un abonnement neuf, pas le même abonnement mort.
  const r = await activerAppareil(nav, CLE, async () => ({ message: "Alertes activées sur cet appareil." }));
  assert.equal(r.statut, "on");
  assert.notEqual(r.endpoint, EXPIRE);

  // Envoyé : rien ne change, l'abonnement reste.
  const autre = fauxNavigateur({ permission: "granted", existant: "https://web.push.apple.com/[Essai]-bon" });
  const envoye = await testerAppareil(autre.nav, "https://web.push.apple.com/[Essai]-bon", async () => ({ message: "Alerte de test envoyée : elle arrive dans quelques secondes." }));
  assert.equal(envoye.statut, undefined);
  assert.equal(envoye.memoire, undefined);
  assert.equal(autre.etat.desabonnements, 0);
});

test("tester : expiré pour un autre abonnement que celui du navigateur, celui du navigateur n'est pas touché", async () => {
  const { nav, etat } = fauxNavigateur({ permission: "granted", existant: "https://web.push.apple.com/[Essai]-actuel" });
  const r = await testerAppareil(nav, "https://web.push.apple.com/[Essai]-ancien", async (): Promise<Retour> => ({ error: "Cet appareil n'est plus abonné." }));
  assert.equal(r.statut, "off");
  assert.equal(etat.desabonnements, 0);
  assert.notEqual(etat.abonnement, null);
});

test("lire : une clé publique illisible ne bloque pas l'état, l'abonnement compte", async () => {
  const { nav } = fauxNavigateur({ permission: "granted", existant: "https://web.push.apple.com/[Essai]-bon" });
  const lu = await lireAppareil(nav, "%%% pas une clé %%%");
  assert.equal(lu.statut, "on");
});
