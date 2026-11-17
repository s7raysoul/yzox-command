import assert from "node:assert/strict";
import { test } from "node:test";
import {
  abandonnerEnvoi,
  confirmerEnvoi,
  DEVIS_CHANGE_ENVOI,
  ENVOI_DEVIS_EN_COURS,
  ENVOI_DEVIS_INCERTAIN,
  ENVOI_DEVIS_NON_CONFIRME,
  envoyerReserve,
  renvoyerEnvoi,
  type Depot,
  type Preparation,
  type Reservation,
} from "./envoi-reserve";

// Envoi d'un devis réservé avant de partir : fausse base en mémoire, faux transport ; aucun e-mail réel, rien en base.

const REFUS = { signe: "signé", perdu: "perdu", prix: "prix" };
const preparation: Preparation = {
  version: 3,
  datedAt: "2026-11-16T09:00:00.000Z",
  recipient: "client@example.invalid",
  subject: "Devis n° 2026-001 – Balcons (Essai)",
  text: "Bonjour (Essai)",
  html: "<p>Bonjour (Essai)</p>",
  acceptTokenHash: "a".repeat(64),
  tokenEncrypted: "chiffre",
  acceptUntil: "2026-12-17",
  pdf: Buffer.from("%PDF-essai"),
  fileName: "Devis 2026-001.pdf",
  presign: null,
};

/** Fausse base : la réservation (une au plus), les échecs notés, les envois enregistrés. */
function fausseBase({ refus, echecEnregistrement }: { refus?: { code: string; message: string }; echecEnregistrement?: boolean } = {}) {
  const etat = { reservation: null as Reservation | null, echecs: [] as string[], enregistres: [] as { reservedAt: string; datedAt: string; messageId: string | null }[] };
  const depot: Depot = {
    lire: async () => (etat.reservation ? { ...etat.reservation } : null),
    reserver: async (_q, p) => {
      if (refus) return { error: refus };
      if (etat.reservation) return { error: { code: "YZ013", message: "déjà" } };
      etat.reservation = { ...p, reservedAt: new Date().toISOString() };
      return { reservedAt: etat.reservation.reservedAt };
    },
    liberer: async (_q, d) => (etat.reservation?.reservedAt === d ? ((etat.reservation = null), true) : false),
    renouveler: async (_q, a, n) => (etat.reservation?.reservedAt === a ? ((etat.reservation = { ...etat.reservation, reservedAt: n }), true) : false),
    noterEchec: async (_q, m) => void etat.echecs.push(m),
    enregistrer: async (_q, r, messageId) => {
      if (echecEnregistrement) return "panne";
      etat.enregistres.push({ reservedAt: r.reservedAt, datedAt: r.datedAt, messageId });
      if (etat.reservation?.reservedAt === r.reservedAt) etat.reservation = null;
      return null;
    },
  };
  return { depot, etat };
}

const vieillir = (etat: { reservation: Reservation | null }, minutes: number) => {
  etat.reservation = { ...etat.reservation!, reservedAt: new Date(Date.now() - minutes * 60_000).toISOString() };
};

test("devis : deux appuis en même temps, un seul e-mail ; l'envoi est enregistré et la réservation retirée", async () => {
  const { depot, etat } = fausseBase();
  let envois = 0;
  const transport = async () => {
    envois++;
    if (envois === 1) assert.deepEqual(await envoyerReserve(depot, transport, "q1", "c1", preparation, REFUS), { error: ENVOI_DEVIS_EN_COURS });
    return "id-1";
  };
  assert.deepEqual(await envoyerReserve(depot, transport, "q1", "c1", preparation, REFUS), { message: "Devis envoyé à client@example.invalid.", written: true });
  assert.equal(envois, 1);
  assert.equal(etat.reservation, null);
  assert.equal(etat.enregistres[0].messageId, "id-1");
});

test("devis : les refus de la base sous son verrou (version, signé, prix) ; rien ne part", async () => {
  let envois = 0;
  const transport = async () => (envois++, "id");
  for (const [code, attendu] of [["YZ014", DEVIS_CHANGE_ENVOI], ["YZ010", "signé"], ["YZ012", "prix"], ["YZ015", "perdu"]] as const) {
    const { depot } = fausseBase({ refus: { code, message: "x" } });
    assert.deepEqual(await envoyerReserve(depot, transport, "q1", "c1", preparation, REFUS), { error: attendu });
  }
  assert.equal(envois, 0);
});

test("devis : erreur « avant » (adresse refusée) : rien n'est parti, réservation relâchée, erreur notée", async () => {
  const { depot, etat } = fausseBase();
  const refuse = async () => {
    throw Object.assign(new Error("L'e-mail n'est pas parti : l'adresse a été refusée."), { code: "EENVELOPE", moment: "avant", adresseRefusee: true });
  };
  assert.deepEqual(await envoyerReserve(depot, refuse, "q1", "c1", preparation, REFUS), {
    error: "L'e-mail n'est pas parti : l'adresse a été refusée. Corrigez l'adresse du destinataire.",
    written: true,
  });
  assert.equal(etat.reservation, null);
  assert.deepEqual(etat.echecs, ["L'e-mail n'est pas parti : l'adresse a été refusée."]);
  const panne = async () => {
    throw Object.assign(new Error("Invalid login"), { code: "EAUTH", moment: "avant" });
  };
  assert.deepEqual(await envoyerReserve(depot, panne, "q1", "c1", preparation, REFUS), { error: "Le devis n'est pas parti : Invalid login", written: true });
});

test("devis : erreur « incertaine » : la réservation reste ; « Envoi non confirmé », puis « Oui, il est parti » daté de la réservation", async () => {
  const { depot, etat } = fausseBase();
  const coupe = async () => {
    throw Object.assign(new Error("Connection closed"), { code: "ECONNECTION", moment: "incertain" });
  };
  assert.deepEqual(await envoyerReserve(depot, coupe, "q1", "c1", preparation, REFUS), { error: ENVOI_DEVIS_INCERTAIN });
  assert.ok(etat.reservation);
  // Moins de cinq minutes : ni confirmation, ni nouvel envoi.
  assert.match((await confirmerEnvoi(depot, "q1")).error ?? "", /encore en cours/);
  assert.deepEqual(await envoyerReserve(depot, async () => "id", "q1", "c1", preparation, REFUS), { error: ENVOI_DEVIS_EN_COURS });
  vieillir(etat, 6);
  assert.deepEqual(await envoyerReserve(depot, async () => "id", "q1", "c1", preparation, REFUS), { error: ENVOI_DEVIS_NON_CONFIRME });
  const reserveLe = etat.reservation!.reservedAt;
  assert.deepEqual(await confirmerEnvoi(depot, "q1"), { message: "Devis noté comme envoyé à client@example.invalid.", written: true });
  assert.deepEqual(etat.enregistres, [{ reservedAt: reserveLe, datedAt: preparation.datedAt, messageId: null }]);
  assert.equal(etat.reservation, null);
});

test("devis : « Renvoyer » renvoie le même e-mail (même lien, même PDF), une seule fois ; « Non, il n'est pas parti » retire la réservation", async () => {
  const { depot, etat } = fausseBase();
  const coupe = async () => {
    throw Object.assign(new Error("Timeout"), { code: "ETIMEDOUT", moment: "incertain" });
  };
  await envoyerReserve(depot, coupe, "q1", "c1", preparation, REFUS);
  vieillir(etat, 6);
  const envoyes: unknown[] = [];
  const transport = async (_c: string, email: unknown) => {
    envoyes.push(email);
    // Un second « Renvoyer » pendant le premier : refusé (la réservation a une nouvelle date, encore en cours).
    assert.match((await renvoyerEnvoi(depot, transport, "q1", "c1")).error ?? "", /en cours/);
    return "id-2";
  };
  assert.deepEqual(await renvoyerEnvoi(depot, transport, "q1", "c1"), { message: "Devis renvoyé à client@example.invalid.", written: true });
  assert.equal(envoyes.length, 1);
  assert.deepEqual(envoyes[0], {
    to: preparation.recipient,
    subject: preparation.subject,
    text: preparation.text,
    html: preparation.html,
    attachments: [{ filename: preparation.fileName, content: preparation.pdf, contentType: "application/pdf" }],
  });

  const autre = fausseBase();
  await envoyerReserve(autre.depot, coupe, "q1", "c1", preparation, REFUS);
  assert.match((await abandonnerEnvoi(autre.depot, "q1")).error ?? "", /encore en cours/);
  vieillir(autre.etat, 6);
  assert.equal((await abandonnerEnvoi(autre.depot, "q1")).written, true);
  assert.equal(autre.etat.reservation, null);
  assert.equal(autre.etat.enregistres.length, 0);
});

test("devis : parti mais enregistrement en panne : la réservation reste, le patron confirme", async () => {
  const { depot, etat } = fausseBase({ echecEnregistrement: true });
  const r = await envoyerReserve(depot, async () => "id", "q1", "c1", preparation, REFUS);
  assert.match(r.error ?? "", /est parti à client@example.invalid, mais l'envoi n'a pas pu être enregistré/);
  assert.ok(etat.reservation);
});

test("signé pendant un envoi réservé : « Oui, il est parti » ne bute plus, la réservation est libérée avec un message clair", async () => {
  const { MESSAGE_SIGNE_PENDANT_L_ENVOI, SIGNE_PENDANT_L_ENVOI } = await import("./envoi-reserve");
  const { depot, etat } = fausseBase();
  const coupe = async () => {
    throw Object.assign(new Error("Timeout"), { code: "ETIMEDOUT", moment: "incertain" });
  };
  await envoyerReserve(depot, coupe, "q1", "c1", preparation, REFUS);
  vieillir(etat, 6);
  // Comme depotDuDevis : le devis est signé, la réservation est libérée, rien n'est noté.
  const signe: Depot = { ...depot, enregistrer: async (q, r) => (await depot.liberer(q, r.reservedAt), SIGNE_PENDANT_L_ENVOI) };
  assert.deepEqual(await confirmerEnvoi(signe, "q1"), { message: MESSAGE_SIGNE_PENDANT_L_ENVOI, written: true });
  assert.equal(etat.reservation, null);
  assert.deepEqual(etat.enregistres, []);
});

test("renvoyer un autre jour : l'envoi est noté au jour que portent le PDF et l'e-mail, pas au jour du renvoi", async () => {
  const { depot, etat } = fausseBase();
  const coupe = async () => {
    throw Object.assign(new Error("Timeout"), { code: "ETIMEDOUT", moment: "incertain" });
  };
  // Le PDF et l'e-mail datés de trois jours avant le renvoi (quel que soit le jour où le test tourne).
  const datee = { ...preparation, datedAt: new Date(Date.now() - 3 * 86_400_000).toISOString() };
  await envoyerReserve(depot, coupe, "q1", "c1", datee, REFUS);
  vieillir(etat, 60 * 24 * 2);
  assert.deepEqual(await renvoyerEnvoi(depot, async () => "id-2", "q1", "c1"), { message: "Devis renvoyé à client@example.invalid.", written: true });
  assert.equal(etat.enregistres[0].datedAt, datee.datedAt);
  assert.notEqual(etat.enregistres[0].reservedAt.slice(0, 10), datee.datedAt.slice(0, 10));
});

test("verrou d'un lien à partager ou d'une remise en main propre : il bloque l'e-mail ; il ne se confirme ni ne se renvoie comme un e-mail", async () => {
  const { PAS_UN_EMAIL } = await import("./envoi-reserve");
  const { depot, etat } = fausseBase();
  etat.reservation = { ...preparation, canal: "lien", reservedAt: new Date().toISOString() };
  let envois = 0;
  assert.deepEqual(await envoyerReserve(depot, async () => (envois++, "id"), "q1", "c1", preparation, REFUS), { error: ENVOI_DEVIS_EN_COURS });
  assert.equal(envois, 0);
  vieillir(etat, 6);
  assert.deepEqual(await confirmerEnvoi(depot, "q1"), { error: PAS_UN_EMAIL });
  assert.deepEqual(await renvoyerEnvoi(depot, async () => (envois++, "id"), "q1", "c1"), { error: PAS_UN_EMAIL });
  assert.equal(envois, 0);
  assert.equal((await abandonnerEnvoi(depot, "q1")).written, true);
});

test("le lien à partager et « main propre » prennent le verrou de l'e-mail avant d'écrire l'envoi, et le rendent", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
  for (const [debut, canal] of [["export async function shareQuote", "lien"], ["export async function markQuoteSent", "main_propre"]] as const) {
    const corps = send.slice(send.indexOf(debut), send.indexOf("\n}\n", send.indexOf(debut)));
    const verrou = corps.indexOf(`prendreLeVerrou(createAdminClient(), quote.id, quote.version, "${canal}")`);
    assert.ok(verrou > 0 && verrou < corps.indexOf("await recordSent("), canal);
    assert.match(corps, /rendreLeVerrou\(/);
  }
});

test("renvoyer : un message gardé dont le lien du client n'a pas pu être remis ne part jamais", async () => {
  const { LIEN_A_REFAIRE } = await import("./lien-reserve");
  const { ACCEPT_LINK_MARKER } = await import("./email");
  const { depot, etat } = fausseBase();
  etat.reservation = { ...preparation, text: `Voici le devis : ${ACCEPT_LINK_MARKER}`, reservedAt: new Date().toISOString() };
  vieillir(etat, 6);
  let envois = 0;
  assert.deepEqual(await renvoyerEnvoi(depot, async () => (envois++, "id"), "q1", "c1"), { error: LIEN_A_REFAIRE });
  assert.equal(envois, 0);
  assert.notEqual(etat.reservation, null);
});

test("« Oui, il est parti » après un premier e-mail reste noté « email » : l'envoi est écrit avant que la réservation soit retirée", async () => {
  // La base (20261117230000, quotes_sent_channel) garde « email » pour l'envoi qui porte le jeton de la réservation d'un
  // e-mail : la réservation doit donc encore être là quand l'envoi est écrit, et le code dit lui-même « email ».
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
  const enregistrer = send.slice(send.indexOf("async enregistrer(quoteId, r, messageId)"));
  const ecrit = enregistrer.indexOf("await recordSent(");
  const retire = enregistrer.indexOf('admin.from("quote_send_reservations").delete().eq("quote_id", quoteId).eq("reserved_at", r.reservedAt),');
  assert.ok(ecrit > 0 && retire > ecrit);
  assert.match(enregistrer.slice(ecrit, retire), /channel: "email", to: r\.recipient, subject: r\.subject, messageId, accept: \{ tokenHash: r\.acceptTokenHash/);
  // Et « Oui, il est parti » passe par le même enregistrement, sans identifiant de message.
  const { depot, etat } = fausseBase();
  const coupe = async () => {
    throw Object.assign(new Error("Timeout"), { code: "ETIMEDOUT", moment: "incertain" });
  };
  await envoyerReserve(depot, coupe, "q1", "c1", preparation, REFUS);
  vieillir(etat, 6);
  await confirmerEnvoi(depot, "q1");
  assert.deepEqual(etat.enregistres.map((r) => r.messageId), [null]);
});
