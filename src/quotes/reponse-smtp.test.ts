import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import nodemailer from "nodemailer";
import { adresseRefusee, contenuEnvoi } from "@/mail/send";
import { ouvrirFauxSmtp, type FauxSmtp } from "@/test/faux-smtp";
import { ADRESSE_DU_CLIENT_REFUSEE, emailDeReponse, envoyerReponse, preparerReponse, type Transport } from "./reponses";

// La réponse à la question d'un client, envoyée pour de bon par nodemailer, mais à un faux serveur d'envoi local : on lit
// l'e-mail tel que le client le recevrait (expéditeur, réponse, objet, texte, HTML). Jamais un vrai serveur ni une vraie adresse.

const BOITE = { smtp_user: "devis@entreprise-essai.invalid", from_name: "FS Carrelage (Essai)" };
let smtp: FauxSmtp;
before(async () => {
  smtp = await ouvrirFauxSmtp({ refuser: ["refuse@example.invalid"] });
});
after(() => smtp.fermer());

/** Le transport de production (contenuEnvoi, adresse refusée), pointé sur le faux serveur local. */
function transportLocal(): Transport {
  const transport = nodemailer.createTransport({ host: "127.0.0.1", port: smtp.port, secure: false, ignoreTLS: true });
  return async (_companyId, message) => {
    const info = await transport.sendMail(contenuEnvoi(BOITE, message));
    if (adresseRefusee(info.rejected, message.to)) throw Object.assign(new Error("L'e-mail n'est pas parti : l'adresse a été refusée."), { moment: "avant", adresseRefusee: true });
    return info.messageId;
  };
}

/** Décodage « quoted-printable » (le texte et le HTML tels que nodemailer les écrit). */
function qp(texte: string) {
  const t = texte.replace(/=\r\n/g, "");
  const octets: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "=" && /^[0-9A-F]{2}$/.test(t.slice(i + 1, i + 3))) {
      octets.push(parseInt(t.slice(i + 1, i + 3), 16));
      i += 2;
    } else octets.push(t.charCodeAt(i));
  }
  return Buffer.from(octets).toString("utf8");
}

const M = "55555555-5555-4555-8555-555555555555";
const R = "66666666-6666-4666-8666-666666666666";
type Ligne = Record<string, unknown>;
function fausseBase(tables: Record<string, Ligne[]>) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      let insere: Ligne | null = null;
      const vises = () => (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        is: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        insert: (v: Ligne) => ((insere = { id: R, status: "a_valider", sent_at: null, send_error: null, ...v }), (tables[table] ??= []).push(insere), b),
        maybeSingle: async () => ({ data: vises()[0] ? { ...vises()[0] } : null, error: null }),
        single: async () => ({ data: insere, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
          if (valeurs) for (const l of v) Object.assign(l, valeurs);
          return Promise.resolve({ data: v.map((l) => ({ ...l })), error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
}
const ENTREPRISE = { id: "c1", name: "FS Carrelage (Essai)", legal_name: null, signature: "FS Carrelage (Essai)\nRue de l'Essai 1, 2000 Neuchâtel\n032 000 00 00", signatory_name: null, signatory_role: null, phone: null, website: null };
const tables = (to: string): Record<string, Ligne[]> => ({
  quote_messages: [
    { id: M, quote_id: "q1", kind: "question", body: "Le délai de pose est-il de deux semaines ?", created_at: "2026-11-16T09:00:00Z", handled_at: null, quotes: { company_id: "c1", number: "2026-001", sent_to: to, client_email: null, companies: ENTREPRISE } },
  ],
  quote_message_replies: [],
});

test("réponse envoyée au faux serveur : expéditeur et réponse = la boîte de l'entreprise, copie cachée à elle, texte et HTML mot pour mot", async () => {
  const t = tables("client@example.invalid");
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour,\n\nOui : deux semaines dès la commande, pose comprise.");
  const r = await envoyerReponse(fausseBase(t), "u1", R, { envoyer: transportLocal(), ouvert: true, admin: fausseBase(t), boite: async () => BOITE });
  assert.deepEqual(r, { message: "Réponse envoyée à client@example.invalid." });
  assert.equal(smtp.recus.length, 1);
  const recu = smtp.recus[0];
  assert.equal(recu.from, "devis@entreprise-essai.invalid");
  assert.deepEqual(recu.to.sort(), ["client@example.invalid", "devis@entreprise-essai.invalid"]);
  const brut = recu.brut;
  assert.match(brut, /^From: "FS Carrelage \(Essai\)" <devis@entreprise-essai\.invalid>$/m);
  assert.match(brut, /^To: client@example\.invalid$/m);
  // Ni « Reply-To » ni copie visible : on répond à l'expéditeur, la boîte de l'entreprise ; la copie cachée ne se voit pas.
  assert.doesNotMatch(brut, /^Reply-To:/im);
  assert.doesNotMatch(brut, /^Bcc:/im);
  // L'objet, encodé par nodemailer sur deux lignes (mots encodés) : « Re : votre question sur le devis n° 2026-001 ».
  const objet = /^Subject: ([^\r\n]*(?:\r\n [^\r\n]*)*)/m.exec(brut)![1];
  const motsEncodes = [...objet.matchAll(/=\?UTF-8\?Q\?([^?]*)\?=/g)].map((m) => qp(m[1].replace(/_/g, " "))).join("");
  assert.equal(motsEncodes, "Re : votre question sur le devis n° 2026-001");
  assert.match(brut, /Content-Type: multipart\/alternative/);
  assert.doesNotMatch(brut, /erigo|yzox/i);
  assert.doesNotMatch(brut.replace(/^[A-Za-z-]+:.*$/gm, ""), /https?:\/\//);
  const attendu = emailDeReponse({ number: "2026-001", question: "Le délai de pose est-il de deux semaines ?", poseeLe: "2026-11-16T09:00:00Z", reponse: "Bonjour,\n\nOui : deux semaines dès la commande, pose comprise.", signature: ENTREPRISE.signature });
  const parties = brut.split(/\r\n--[^\r\n]+\r\n/).slice(1);
  const texte = parties.find((p) => p.startsWith("Content-Type: text/plain"))!;
  const html = parties.find((p) => p.startsWith("Content-Type: text/html"))!;
  // Le corps d'une partie, sans la frontière de fin (« ----_NmP-…-Part_1-- »).
  const corps = (p: string) => p.slice(p.indexOf("\r\n\r\n") + 4).replace(/\r\n-+_NmP-[^\r\n]*--\s*$/, "");
  assert.equal(qp(corps(texte)).replace(/\r\n/g, "\n").trim(), attendu.text);
  assert.equal(qp(corps(html)).replace(/\r\n/g, "\n").trim(), attendu.html);
  assert.deepEqual([t.quote_message_replies[0].status, t.quote_message_replies[0].send_error], ["envoye", null]);
});

test("réponse à une adresse que le faux serveur refuse : « pas partie », la réponse reste à valider, la question à traiter", async () => {
  const t = tables("refuse@example.invalid");
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour. (Essai)");
  const avant = smtp.recus.length;
  const r = await envoyerReponse(fausseBase(t), "u1", R, { envoyer: transportLocal(), ouvert: true, admin: fausseBase(t), boite: async () => BOITE });
  assert.deepEqual(r, { error: ADRESSE_DU_CLIENT_REFUSEE });
  // Le faux serveur a reçu la copie cachée seulement (l'adresse du client refusée) : rien n'est noté parti.
  assert.deepEqual(smtp.recus.slice(avant).map((m) => m.to), [["devis@entreprise-essai.invalid"]]);
  assert.deepEqual([t.quote_message_replies[0].status, t.quote_message_replies[0].sent_at, t.quote_messages[0].handled_at], ["a_valider", null, null]);
});

test("éteint (REPONSES_AUX_CLIENTS absente) : rien n'arrive au faux serveur", async () => {
  const t = tables("client@example.invalid");
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour. (Essai)");
  const avant = smtp.recus.length;
  const r = await envoyerReponse(fausseBase(t), "u1", R, { envoyer: transportLocal(), ouvert: false, admin: fausseBase(t), boite: async () => BOITE });
  assert.match(r.error ?? "", /pas encore ouverte/);
  assert.equal(smtp.recus.length, avant);
});
