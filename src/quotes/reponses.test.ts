import assert from "node:assert/strict";
import { test } from "node:test";
import { ENVOI_EN_COURS } from "@/offers/texte-envoi";
import {
  abandonnerReponse,
  ADRESSE_DU_CLIENT_REFUSEE,
  boiteNonReglee,
  confirmerReponse,
  emailDeReponse,
  envoyerReponse,
  marquerTraitee,
  preparerReponse,
  renvoyerReponse,
  REPONSES_ETEINTES,
  reponsesOuvertes,
} from "./reponses";

/** La boîte d'envoi de l'entreprise, réglée (essai) : jamais lue dans une vraie base. */
const BOITE = async () => ({ smtp_user: "devis@entreprise-essai.invalid", from_name: "FS Carrelage (Essai)" });

// Réponse à la question d'un client : fausse base, faux transport ; aucun e-mail réel. L'envoi est éteint par défaut.

const M = "55555555-5555-4555-8555-555555555555";
const R = "66666666-6666-4666-8666-666666666666";
type Ligne = Record<string, unknown>;
const ENTREPRISE = { id: "c1", name: "(Essai) Carrelage", legal_name: null, signature: "FS Carrelage (Essai)", signatory_name: null, signatory_role: null, phone: null, website: null };

/** Fausse base ; `session` : la session de l'équipe, qui ne peut écrire ni l'état, ni la date, ni l'erreur d'envoi (42501). */
/** rouvrir_question telle que la base la fait (20261117450000) : une seule écriture, refus par public.refuser. */
function rouvrirCommeLaBase(tables: Record<string, Ligne[]>, { p_message, p_marque }: { p_message: string; p_marque: string | null }) {
  const refus = (code: string, message: string) => ({ data: null, error: { code, message } });
  const m = tables.quote_messages.find((l) => l.id === p_message);
  if (!m) return refus("P0002", "Question introuvable.");
  if (tables.quote_message_replies.some((r) => r.message_id === p_message && r.status === "envoye")) return refus("55000", "Une réponse à cette question est déjà partie : elle reste traitée.");
  if (m.handled_at === null) return refus("55000", "La question attend déjà sa réponse : rechargez la page.");
  if (p_marque === null || m.handled_at !== p_marque) return refus("55000", "La question a changé depuis : rechargez la page.");
  Object.assign(m, { handled_at: null, handled_by: null });
  return { data: m.quote_id, error: null };
}

function fausseBase(tables: Record<string, Ligne[]>, { session = false } = {}) {
  return {
    rpc: async (nom: string, args: { p_message: string; p_marque: string | null }) =>
      nom === "rouvrir_question" ? rouvrirCommeLaBase(tables, args) : { data: null, error: { code: "PGRST202", message: `fonction ${nom} absente` } },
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
      html: [
        '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
        "<title>Re : votre question sur le devis n° 2026-001</title></head>",
        '<body style="margin:0;padding:24px 16px;background:#ffffff;color:#1f2937;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55">',
        '<div style="max-width:600px">',
        '<p style="margin:0 0 16px">Bonjour,</p>\n<p style="margin:0 0 16px">Oui, deux semaines dès la commande.</p>',
        '<p style="margin:0 0 4px;color:#5b6474">Votre question du 16 novembre 2026 :</p>',
        '<p style="margin:0 0 16px;padding:0 0 0 12px;border-left:3px solid #dfe3ec;color:#5b6474">« Le délai est-il de deux semaines ? »</p>',
        '<p style="margin:0">FS Carrelage</p>',
        "</div>",
        "</body></html>",
      ].join("\n"),
    },
  );
  // Rien de l'application, aucun lien : seulement ce que le patron a écrit, la question et sa signature.
  const e = emailDeReponse({ number: "2026-001", question: "Q ? <b>", poseeLe: "2026-11-16T09:00:00Z", reponse: "Oui.", signature: "FS Carrelage" });
  for (const t of [e.subject, e.text, e.html]) assert.doesNotMatch(t, /erigo|yzox|https?:\/\//i);
  assert.match(e.html, /« Q \? &lt;b&gt; »/);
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
    if (envois === 1) assert.match((await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: transport, ouvert: true, admin: fausseBase(t), boite: BOITE })).error ?? "", /déjà en cours/);
  };
  // La session de l'équipe lit et marque la question traitée ; l'état d'envoi passe par la clé de service.
  assert.deepEqual(await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: transport, ouvert: true, admin: fausseBase(t), boite: BOITE }), {
    message: "Réponse envoyée à client@example.invalid.",
  });
  assert.equal(envois, 1);
  assert.deepEqual([t.quote_message_replies[0].status, t.quote_message_replies[0].send_error], ["envoye", null]);
  assert.equal(typeof t.quote_messages[0].handled_at, "string");

  const c = tables();
  await preparerReponse(fausseBase(c), "u1", M, "Bonjour [prénom],");
  assert.match((await envoyerReponse(fausseBase(c, { session: true }), "u1", R, { envoyer: transport, ouvert: true, admin: fausseBase(c), boite: BOITE })).error ?? "", /Il reste « \[prénom\] »/);
});

test("réponse : une erreur incertaine garde la marque, aucun second e-mail ; « question traitée » sans réponse", async () => {
  const t = tables();
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour. (Essai)");
  const coupe = async () => {
    throw Object.assign(new Error("Connection closed"), { moment: "incertain" });
  };
  assert.match((await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: coupe, ouvert: true, admin: fausseBase(t), boite: BOITE })).error ?? "", /peut-être reçu la réponse/);
  assert.deepEqual([t.quote_message_replies[0].status, t.quote_message_replies[0].send_error], ["envoye", ENVOI_EN_COURS]);
  const u = tables();
  assert.deepEqual(await marquerTraitee(fausseBase(u), "u1", M), { quoteId: "q1" });
  assert.equal(u.quote_messages[0].handled_by, "u1");
});

const vieillir = (t: Record<string, Ligne[]>) => (t.quote_message_replies[0].sent_at = new Date(Date.now() - 6 * 60_000).toISOString());

test("réponse : sans boîte d'envoi réglée, refus clair avant toute réservation ; l'écran garde « Répondre par ma messagerie »", async () => {
  const t = tables();
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour. (Essai)");
  let envois = 0;
  const r = await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: async () => void envois++, ouvert: true, admin: fausseBase(t), boite: async () => null });
  assert.deepEqual(r, { error: boiteNonReglee("(Essai) Carrelage") });
  assert.match(r.error!, /^Réglez la boîte d'envoi de \(Essai\) Carrelage/);
  assert.deepEqual([envois, t.quote_message_replies[0].status, t.quote_message_replies[0].sent_at], [0, "a_valider", null]);
});

test("réponse : l'adresse refusée est dite « pas partie », la réponse reste à valider ; une erreur sûre aussi", async () => {
  const t = tables();
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour. (Essai)");
  const refuse = async () => {
    throw Object.assign(new Error("L'e-mail n'est pas parti : l'adresse a été refusée."), { moment: "avant", adresseRefusee: true });
  };
  assert.deepEqual(await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: refuse, ouvert: true, admin: fausseBase(t), boite: BOITE }), { error: ADRESSE_DU_CLIENT_REFUSEE });
  assert.deepEqual([t.quote_message_replies[0].status, t.quote_message_replies[0].sent_at], ["a_valider", null]);
  assert.equal(t.quote_messages[0].handled_at, null);
});

test("réponse non confirmée : « Renvoyer » (une fois, la même réponse), « Oui, elle est partie », « Non, elle n'est pas partie »", async () => {
  const coupe = async () => {
    throw Object.assign(new Error("Connection closed"), { moment: "incertain" });
  };
  const t = tables();
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour,\n\nOui. (Essai)");
  await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: coupe, ouvert: true, admin: fausseBase(t), boite: BOITE });
  // Pendant les cinq premières minutes : ni renvoi, ni confirmation, ni abandon.
  assert.match((await renvoyerReponse(fausseBase(t), "u1", R, { envoyer: coupe, ouvert: true, admin: fausseBase(t), boite: BOITE })).error ?? "", /en cours/);
  assert.match((await abandonnerReponse(fausseBase(t), R, fausseBase(t))).error ?? "", /encore en cours/);
  vieillir(t);
  // Un second appui sur « Envoyer » ne repart pas : la réponse attend sa confirmation.
  assert.match((await envoyerReponse(fausseBase(t), "u1", R, { envoyer: coupe, ouvert: true, admin: fausseBase(t), boite: BOITE })).error ?? "", /Envoi non confirmé/);
  const recus: { to: string; subject: string; text: string; html?: string }[] = [];
  const renvoi = await renvoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: async (_c, e) => void recus.push(e), ouvert: true, admin: fausseBase(t), boite: BOITE });
  assert.deepEqual(renvoi, { message: "Réponse renvoyée à client@example.invalid." });
  assert.equal(recus.length, 1);
  assert.equal(recus[0].subject, "Re : votre question sur le devis n° 2026-001");
  assert.match(recus[0].text, /^Bonjour,\n\nOui\. \(Essai\)\n\nVotre question du 16 novembre 2026 :/);
  assert.equal(typeof t.quote_messages[0].handled_at, "string");
  // Renvoi éteint comme l'envoi.
  assert.deepEqual(await renvoyerReponse(fausseBase(t), "u1", R, { ouvert: false }), { error: REPONSES_ETEINTES });

  // « Oui, elle est partie ».
  const u = tables();
  await preparerReponse(fausseBase(u), "u1", M, "Bonjour. (Essai)");
  await envoyerReponse(fausseBase(u, { session: true }), "u1", R, { envoyer: coupe, ouvert: true, admin: fausseBase(u), boite: BOITE });
  vieillir(u);
  assert.deepEqual(await confirmerReponse(fausseBase(u), "u1", R, fausseBase(u)), { message: "Réponse notée comme partie." });
  assert.deepEqual([u.quote_message_replies[0].status, u.quote_message_replies[0].send_error], ["envoye", null]);

  // « Non, elle n'est pas partie » : de nouveau à valider, modifiable ; la question reste à traiter.
  const v = tables();
  await preparerReponse(fausseBase(v), "u1", M, "Bonjour. (Essai)");
  await envoyerReponse(fausseBase(v, { session: true }), "u1", R, { envoyer: coupe, ouvert: true, admin: fausseBase(v), boite: BOITE });
  vieillir(v);
  assert.deepEqual(await abandonnerReponse(fausseBase(v), R, fausseBase(v)), { message: "Noté : la réponse n'est pas partie. Vous pouvez la corriger ou l'envoyer à nouveau." });
  assert.deepEqual([v.quote_message_replies[0].status, v.quote_message_replies[0].sent_at, v.quote_messages[0].handled_at], ["a_valider", null, null]);
  assert.deepEqual(await preparerReponse(fausseBase(v), "u1", M, "Bonjour, corrigée. (Essai)"), { replyId: R, companyId: "c1", quoteId: "q1" });
  assert.equal(v.quote_message_replies.length, 1);
});

test("réponse partie : elle ne se modifie plus, une seule réponse par question", async () => {
  const t = tables();
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour. (Essai)");
  await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: async () => undefined, ouvert: true, admin: fausseBase(t), boite: BOITE });
  assert.deepEqual(await preparerReponse(fausseBase(t), "u1", M, "Autre chose. (Essai)"), { error: "La réponse à cette question est déjà partie." });
  assert.equal(t.quote_message_replies.length, 1);
  assert.equal(t.quote_message_replies[0].body, "Bonjour. (Essai)");
  const { phraseDuRefus } = await import("./refus-de-la-base");
  assert.match(phraseDuRefus({ code: "YZ017" }) ?? "", /ne se modifie plus/);
});

test("l'adresse d'une réponse est relue sur le devis au moment d'envoyer : un e-mail du client corrigé depuis est repris, et dit", async () => {
  const { adresseDeLaReponse, adresseDuClient } = await import("./reponses");
  const t = tables();
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour. (Essai)");
  assert.equal(t.quote_message_replies[0].recipient_email, "client@example.invalid");
  // L'e-mail du client est corrigé sur le devis après la préparation.
  (t.quote_messages[0].quotes as Ligne).client_email = "nouvelle@example.invalid";
  assert.deepEqual(await adresseDeLaReponse(fausseBase(t), R), { destinataire: "nouvelle@example.invalid", preparee: "client@example.invalid", changee: true });
  const recus: string[] = [];
  const r = await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: async (_c, e) => void recus.push(e.to), ouvert: true, admin: fausseBase(t), boite: BOITE });
  assert.deepEqual(recus, ["nouvelle@example.invalid"]);
  assert.match(r.message ?? "", /^Réponse envoyée à nouvelle@example\.invalid\. L'e-mail du client avait changé depuis la préparation/);
  assert.equal(t.quote_message_replies[0].recipient_email, "nouvelle@example.invalid");
  // Partie, elle garde l'adresse à laquelle elle est partie.
  (t.quote_messages[0].quotes as Ligne).client_email = "encore@example.invalid";
  assert.deepEqual(await adresseDeLaReponse(fausseBase(t), R), { destinataire: "nouvelle@example.invalid", preparee: "nouvelle@example.invalid", changee: false });
  // L'adresse vient toujours du devis : l'e-mail du client d'abord, sinon l'adresse d'envoi du devis.
  assert.equal(adresseDuClient({ client_email: null, sent_to: "envoi@example.invalid" }), "envoi@example.invalid");
  assert.equal(adresseDuClient({ client_email: "pas-un-email", sent_to: null }), null);
});

test("l'interrupteur REPONSES_AUX_CLIENTS : seulement « 1 » allume ; il est décrit dans .env.example, éteint", async () => {
  for (const v of [undefined, "", "0", "true", "oui", " 1"]) assert.equal(reponsesOuvertes({ REPONSES_AUX_CLIENTS: v }), false, String(v));
  assert.equal(reponsesOuvertes({ REPONSES_AUX_CLIENTS: "1" }), true);
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const exemple = readFileSync(join(process.cwd(), ".env.example"), "utf8");
  assert.match(exemple, /^# REPONSES_AUX_CLIENTS=1$/m);
  assert.doesNotMatch(exemple, /^REPONSES_AUX_CLIENTS=/m);
});

test("« Annuler » après « Question traitée » : la question redevient en attente ; refusé si une réponse est partie entre-temps", async () => {
  const { REPONSE_DEJA_PARTIE, rouvrirQuestion } = await import("./reponses");
  const t = tables();
  await marquerTraitee(fausseBase(t), "u1", M);
  assert.equal(typeof t.quote_messages[0].handled_at, "string");
  assert.deepEqual(await rouvrirQuestion(fausseBase(t), M), { quoteId: "q1" });
  assert.deepEqual([t.quote_messages[0].handled_at, t.quote_messages[0].handled_by], [null, null]);
  // Déjà en attente : rien à défaire, c'est dit.
  assert.match((await rouvrirQuestion(fausseBase(t), M)).error ?? "", /attend déjà sa réponse/);
  // Une réponse est partie (ou part) : la question reste traitée.
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour. (Essai)");
  await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: async () => undefined, ouvert: true, admin: fausseBase(t), boite: BOITE });
  assert.equal(typeof t.quote_messages[0].handled_at, "string");
  assert.deepEqual(await rouvrirQuestion(fausseBase(t), M), { error: REPONSE_DEJA_PARTIE });
  assert.equal(typeof t.quote_messages[0].handled_at, "string");
});

test("« Annuler » de « Question traitée » passe par rouvrir_question (une seule écriture) ; ses refus se lisent derrière « Annulation impossible : »", async () => {
  const { REOUVERTURE_PAS_ENCORE, REPONSE_DEJA_PARTIE, rouvrirQuestion } = await import("./reponses");
  const { refusDAnnulation } = await import("./refus-annulation");
  const t = tables();
  await marquerTraitee(fausseBase(t), "u1", M);
  const marque = t.quote_messages[0].handled_at;
  // La base reçoit la marque lue : changée depuis (traitée de nouveau ailleurs), elle refuse.
  const appels: unknown[] = [];
  const base = fausseBase(t) as unknown as { rpc: (n: string, a: { p_message: string; p_marque: string | null }) => Promise<unknown>; from: unknown };
  const espion = { from: base.from, rpc: (n: string, a: { p_message: string; p_marque: string | null }) => (appels.push([n, a]), base.rpc(n, a)) } as never;
  assert.deepEqual(await rouvrirQuestion(espion, M), { quoteId: "q1" });
  assert.deepEqual(appels, [["rouvrir_question", { p_message: M, p_marque: marque }]]);
  // Les refus de la base, tels qu'elle les écrit, lus derrière « Annulation impossible : ».
  const refus = (code: string, message: string) => ({ from: base.from, rpc: async () => ({ data: null, error: { code, message } }) }) as never;
  await marquerTraitee(fausseBase(t), "u1", M);
  assert.deepEqual(await rouvrirQuestion(refus("55000", "Une réponse à cette question est déjà partie : elle reste traitée."), M), { error: REPONSE_DEJA_PARTIE });
  assert.deepEqual(await rouvrirQuestion(refus("55000", "La question a changé depuis : rechargez la page."), M), { error: "la question a changé depuis. Rechargez la page." });
  assert.deepEqual(await rouvrirQuestion(refus("P0002", "Question introuvable."), M), { error: "question introuvable." });
  assert.deepEqual(await rouvrirQuestion(refus("42501", "rouvrir_question : réservé à l'équipe"), M), { error: "seule l'équipe peut rouvrir une question." });
  assert.equal(refusDAnnulation("Une réponse à cette question est déjà partie : elle reste traitée."), REPONSE_DEJA_PARTIE);
  // La fonction n'existe pas encore (entre deux étapes d'une mise en ligne) : une phrase claire, rien n'est rouvert.
  for (const code of ["PGRST202", "42883"]) {
    const avant = t.quote_messages[0].handled_at;
    assert.deepEqual(await rouvrirQuestion(refus(code, "fonction absente"), M), { error: REOUVERTURE_PAS_ENCORE });
    assert.equal(t.quote_messages[0].handled_at, avant);
  }
  // Plus aucune écriture de la question dans le code : seule la base rouvre.
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const source = readFileSync(join(process.cwd(), "src/quotes/reponses.ts"), "utf8");
  const corps = source.slice(source.indexOf("export async function rouvrirQuestion("), source.indexOf("export async function marquerRepondue("));
  assert.doesNotMatch(corps, /\.update\(/);
  assert.match(corps, /supabase\.rpc\("rouvrir_question", \{ p_message: messageId, p_marque: m\.handled_at \}\)/);

  // L'envoi d'une réponse réécrit toujours la marque : un « Annuler » qui se croise avec lui voit la marque changer.
  const t2 = tables();
  await marquerTraitee(fausseBase(t2), "u1", M);
  const lue = String(t2.quote_messages[0].handled_at);
  await new Promise((r) => setTimeout(r, 5));
  await preparerReponse(fausseBase(t2), "u1", M, "Bonjour. (Essai)");
  await envoyerReponse(fausseBase(t2, { session: true }), "u2", R, { envoyer: async () => undefined, ouvert: true, admin: fausseBase(t2), boite: BOITE });
  assert.notEqual(t2.quote_messages[0].handled_at, lue);
  assert.equal(t2.quote_messages[0].handled_by, "u2");
});

test("réponse à la question du client d'un devis d'essai : elle ne part pas, avec la phrase de l'envoi du devis", async () => {
  const { DEVIS_D_ESSAI } = await import("./garde-envoi");
  const t = tables();
  (t.quote_messages[0].quotes as Ligne).title = "[Essai] Carrelage";
  await preparerReponse(fausseBase(t), "u1", M, "Bonjour,\n\nOui.");
  let envois = 0;
  const transport = async () => void envois++;
  assert.deepEqual(await envoyerReponse(fausseBase(t, { session: true }), "u1", R, { envoyer: transport, ouvert: true, admin: fausseBase(t), boite: BOITE }), { error: DEVIS_D_ESSAI });
  assert.equal(envois, 0);
  assert.equal(t.quote_message_replies[0].status, "a_valider");
});
