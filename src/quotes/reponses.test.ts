import assert from "node:assert/strict";
import { test } from "node:test";
import { ENVOI_EN_COURS } from "@/offers/texte-envoi";
import { emailDeReponse, envoyerReponse, marquerTraitee, preparerReponse, REPONSES_ETEINTES, reponsesOuvertes } from "./reponses";

// Réponse à la question d'un client : fausse base, faux transport ; aucun e-mail réel. L'envoi est éteint par défaut.

const M = "55555555-5555-4555-8555-555555555555";
const R = "66666666-6666-4666-8666-666666666666";
type Ligne = Record<string, unknown>;
const ENTREPRISE = { id: "c1", name: "(Essai) Carrelage", legal_name: null, signature: "FS Carrelage (Essai)", signatory_name: null, signatory_role: null, phone: null, website: null };

/** Fausse base ; `session` : la session de l'équipe, qui ne peut écrire ni l'état, ni la date, ni l'erreur d'envoi (42501). */
function fausseBase(tables: Record<string, Ligne[]>, { session = false } = {}) {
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
        update: (v: Ligne) => {
          if (session && table === "quote_message_replies" && ["status", "sent_at", "send_error"].some((k) => k in v)) {
            throw new Error("42501 : la session de l'équipe n'écrit pas l'envoi d'une réponse");
          }
          return (valeurs = v), b;
        },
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

const tables = (): Record<string, Ligne[]> => ({
  quote_messages: [
    { id: M, quote_id: "q1", kind: "question", body: "Le délai de pose est-il de deux semaines ? (Essai)", created_at: "2026-11-16T09:00:00Z", handled_at: null, quotes: { company_id: "c1", number: "2026-001", sent_to: "client@example.invalid", client_email: null, companies: ENTREPRISE } },
  ],
  quote_message_replies: [],
});

test("ce que le client reçoit, mot pour mot", () => {
  assert.deepEqual(
    emailDeReponse({ number: "2026-001", question: "Le délai est-il de deux semaines ?", poseeLe: "2026-11-16T09:00:00Z", reponse: "Bonjour,\n\nOui, deux semaines dès la commande.", signature: "FS Carrelage" }),
    {
      subject: "Re : votre question sur le devis n° 2026-001",
      text: "Bonjour,\n\nOui, deux semaines dès la commande.\n\nVotre question du 16 novembre 2026 :\n« Le délai est-il de deux semaines ? »\n\nFS Carrelage",
    },
  );
});

test("réponse : préparée et gardée ; l'envoi est éteint tant que REPONSES_AUX_CLIENTS ne vaut pas 1", async () => {
  assert.equal(reponsesOuvertes({}), false);
  assert.equal(reponsesOuvertes({ REPONSES_AUX_CLIENTS: "1" }), true);
  const t = tables();
  const p = await preparerReponse(fausseBase(t, { session: true }), "u1", M, "Bonjour,\n\nOui. (Essai)");
  assert.deepEqual(p, { replyId: R, companyId: "c1", quoteId: "q1" });
  let envois = 0;
  const transport = async () => void envois++;
  assert.deepEqual(await envoyerReponse(fausseBase(t), "u1", R, { envoyer: transport, ouvert: false }), { error: REPONSES_ETEINTES });
  assert.equal(envois, 0);
  assert.equal(t.quote_message_replies[0].status, "a_valider");
});

test("réponse, envoi ouvert (essai) : un seul e-mail pour deux appuis, puis la question est traitée ; un crochet est refusé", async () => {
  const t = tables();
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour,\n\nOui. (Essai)");
  let envois = 0;
  const transport = async () => {
    envois++;
    if (envois === 1) assert.match((await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: transport, ouvert: true, admin: fausseBase(t) })).error ?? "", /déjà en cours/);
  };
  // La session de l'équipe lit et marque la question traitée ; l'état d'envoi passe par la clé de service.
  assert.deepEqual(await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: transport, ouvert: true, admin: fausseBase(t) }), {
    message: "Réponse envoyée à client@example.invalid.",
  });
  assert.equal(envois, 1);
  assert.deepEqual([t.quote_message_replies[0].status, t.quote_message_replies[0].send_error], ["envoye", null]);
  assert.equal(typeof t.quote_messages[0].handled_at, "string");

  const c = tables();
  await preparerReponse(fausseBase(c), "u1", M, "Bonjour [prénom],");
  assert.match((await envoyerReponse(fausseBase(c, { session: true }), "u1", R, { envoyer: transport, ouvert: true, admin: fausseBase(c) })).error ?? "", /Il reste « \[prénom\] »/);
});

test("réponse : une erreur incertaine garde la marque, aucun second e-mail ; « question traitée » sans réponse", async () => {
  const t = tables();
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour. (Essai)");
  const coupe = async () => {
    throw Object.assign(new Error("Connection closed"), { moment: "incertain" });
  };
  assert.match((await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: coupe, ouvert: true, admin: fausseBase(t) })).error ?? "", /peut-être reçu la réponse/);
  assert.deepEqual([t.quote_message_replies[0].status, t.quote_message_replies[0].send_error], ["envoye", ENVOI_EN_COURS]);
  const u = tables();
  assert.deepEqual(await marquerTraitee(fausseBase(u), "u1", M), { quoteId: "q1" });
  assert.equal(u.quote_messages[0].handled_by, "u1");
});
