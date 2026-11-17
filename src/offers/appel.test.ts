import assert from "node:assert/strict";
import { test } from "node:test";
import { LIBELLES_RESULTAT, noterAppel } from "./appel";

// « J'ai appelé » (lot 4), avec un faux client : aucune base, aucun envoi.

type Ligne = Record<string, unknown>;

function fauxClient(lettre: Ligne, readiness: Ligne = {}, messages: Ligne[] = []) {
  const ecrits: Ligne[] = [];
  const client = {
    rpc: async () => ({ data: [{ missing_recipient: false, placeholders: 0, empty_text: false, window_closed_on: null, common_message: false, sendable: false, ...readiness }], error: null }),
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const lignes = () => (table === "offer_drafts" ? [lettre] : messages);
      const b = {
        select: () => b,
        limit: () => b,
        contains: (k: string, v: unknown[]) => (filtres.push((l) => v.every((x) => (l[k] as unknown[]).includes(x))), b),
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        maybeSingle: async () => ({ data: lignes().find((l) => filtres.every((f) => f(l))) ?? null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => {
          const vises = lignes().filter((l) => filtres.every((f) => f(l)));
          if (valeurs) {
            ecrits.push(valeurs);
            for (const l of vises) Object.assign(l, valeurs);
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  } as never;
  return { client, ecrits };
}

const lettre = (extra: Ligne = {}): Ligne => ({ id: "d1", kind: "prise_de_contact", channel: "telephone", status: "brouillon", sent_at: null, send_error: null, project_id: "p1", company_id: "c1", ...extra });
const AUJOURDHUI = "2026-11-16";

test("j'ai appelé : la lettre sort de « à faire », par téléphone, avec le suivi de l'ancien message commun", async () => {
  const cas: [string, string | null, Ligne][] = [
    ["repondu", null, { outcome: "reponse", next_action_on: "2026-11-19" }],
    ["messagerie", null, { outcome: "en_attente", next_action_on: "2026-11-18", outcome_note: "Pas joignable le 16 nov." }],
    ["rappeler", "2026-11-25", { outcome: "en_attente", next_action_on: "2026-11-25" }],
    ["pas_interesse", null, { outcome: "perdu", next_action_on: null }],
  ];
  for (const [resultat, date, attendu] of cas) {
    const l = lettre();
    const { client, ecrits } = fauxClient(l);
    // « Messagerie » : l'ancienne règle (base sans pas_joint) ; avec la migration, voir le test « pas joint ».
    const r = await noterAppel(client, "d1", { resultat, date }, AUJOURDHUI, { pasJoint: resultat !== "messagerie" });
    assert.equal(r.error, undefined, resultat);
    assert.equal(ecrits.length, 1, "une seule écriture");
    assert.deepEqual([l.status, l.sent_via, typeof l.sent_at], ["envoye", "telephone", "string"]);
    for (const [k, v] of Object.entries(attendu)) assert.equal(l[k], v, `${resultat} : ${k}`);
  }
});

test("j'ai appelé refusé : pas une lettre par téléphone, déjà notée, date manquante, enquête close, message commun", async () => {
  const essai = async (l: Ligne, args: { resultat: unknown; date?: unknown }, readiness: Ligne = {}, messages: Ligne[] = []) => {
    const { client, ecrits } = fauxClient(l, readiness, messages);
    const r = await noterAppel(client, "d1", args, AUJOURDHUI);
    assert.equal(ecrits.length, 0);
    return r.error;
  };
  assert.equal(await essai(lettre({ channel: "courrier" }), { resultat: "repondu" }), "Cette lettre ne part pas par téléphone.");
  assert.equal(await essai(lettre({ status: "envoye", sent_at: "x" }), { resultat: "repondu" }), "L'appel de cette lettre est déjà noté.");
  // « Rappeler le » : les bornes de la relance, de demain à six mois.
  const RAPPEL = "Choisissez la date du rappel, entre demain et dans 180 jours.";
  assert.equal(await essai(lettre(), { resultat: "rappeler" }), RAPPEL);
  assert.equal(await essai(lettre(), { resultat: "rappeler", date: AUJOURDHUI }), RAPPEL);
  assert.equal(await essai(lettre(), { resultat: "rappeler", date: "2027-06-01" }), RAPPEL);
  assert.equal(await essai(lettre(), { resultat: "rappeler", date: "pas une date" }), RAPPEL);
  assert.equal(await essai(lettre(), { resultat: "autre" }), "Choisissez comment s'est passé l'appel.");
  assert.equal(await essai(lettre(), { resultat: "repondu" }, { window_closed_on: "2026-11-10" }), "L'enquête est close : l'appel n'est plus à faire.");
  assert.match((await essai(lettre(), { resultat: "repondu" }, {}, [{ id: "m1", project_id: "p1", status: "pret", company_ids: ["c1"] }])) ?? "", /message commun/);
});

test("j'ai appelé : la lettre est passée à la poste entre la lecture et l'écriture, rien n'est noté", async () => {
  const l = lettre();
  const { client, ecrits } = fauxClient(l);
  // Une correction du destinataire change la façon de partir pendant la vérification (draft_readiness).
  const c = client as unknown as { rpc: () => Promise<unknown> };
  const rpc = c.rpc;
  c.rpc = () => {
    l.channel = "courrier";
    return rpc();
  };
  assert.deepEqual(await noterAppel(client, "d1", { resultat: "repondu" }, AUJOURDHUI), { error: "La lettre a changé entre-temps : rechargez la page." });
  assert.deepEqual([l.status, l.sent_at, l.channel], ["brouillon", null, "courrier"]);
  assert.equal(ecrits.length, 1, "l'écriture tentée n'a touché aucune ligne");
});

test("pas joint (migration 20261116140000) : « Messagerie » et « Personne n'a répondu » ne notent pas la lettre partie ; le rappel seulement", async () => {
  assert.equal(LIBELLES_RESULTAT.pas_joint, "Personne n'a répondu");
  for (const resultat of ["messagerie", "pas_joint"]) {
    const l = lettre({ status: "pret" });
    const { client, ecrits } = fauxClient(l);
    const r = await noterAppel(client, "d1", { resultat }, AUJOURDHUI);
    assert.equal(r.error, undefined, resultat);
    assert.deepEqual(ecrits.length, 1);
    assert.deepEqual([l.status, l.sent_at, l.sent_via ?? null], ["pret", null, null], `${resultat} : la lettre reste à faire`);
    assert.deepEqual([l.outcome, l.next_action_on, l.outcome_note], ["pas_joint", "2026-11-18", "Pas joignable le 16 nov."]);
    assert.match(r.message ?? "", /^Appel noté : pas joint\. Rappel le /);
  }
  // Une lettre passée à la poste pendant l'appel : rien n'est noté.
  const poste = lettre({ channel: "courrier" });
  assert.equal((await noterAppel(fauxClient(poste).client, "d1", { resultat: "pas_joint" }, AUJOURDHUI)).error, "Cette lettre ne part pas par téléphone.");
  // Une base sans la migration refuse la valeur (23514) : rien n'est écrit par l'essai, l'ancienne règle vaut (noté parti).
  const avant = lettre();
  const { client: base, ecrits } = fauxClient(avant);
  const refuse = base as unknown as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> };
  const from = refuse.from.bind(refuse);
  refuse.from = (t: string) => {
    const b = from(t);
    const update = b.update;
    b.update = (v: unknown) => {
      if ((v as { outcome?: string }).outcome === "pas_joint") {
        const rate = { eq: () => rate, in: () => rate, is: () => rate, select: async () => ({ data: null, error: { code: "23514", message: 'new row for relation "offer_drafts" violates check constraint "offer_drafts_outcome_check"' } }) };
        return rate;
      }
      return update(v);
    };
    return b;
  };
  const r = await noterAppel(base, "d1", { resultat: "pas_joint" }, AUJOURDHUI);
  assert.equal(r.error, undefined);
  assert.deepEqual([avant.status, avant.outcome, avant.next_action_on], ["envoye", "en_attente", "2026-11-18"]);
  assert.equal(ecrits.length, 1, "une seule écriture, celle de l'ancienne règle");
  // Un refus 23514 d'une autre contrainte : rien n'est noté, pas de repli.
  const autre = lettre();
  const q = fauxClient(autre).client as unknown as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> };
  const fromQ = q.from.bind(q);
  q.from = (t: string) => {
    const b = fromQ(t);
    b.update = () => {
      const rate = { eq: () => rate, in: () => rate, is: () => rate, select: async () => ({ data: null, error: { code: "23514", message: 'new row violates check constraint "offer_drafts_status_check"' } }) };
      return rate;
    };
    return b;
  };
  assert.match((await noterAppel(q as never, "d1", { resultat: "messagerie" }, AUJOURDHUI)).error ?? "", /^Enregistrement impossible/);
  assert.deepEqual([autre.status, autre.sent_at], ["brouillon", null]);
  // Une autre erreur de la base : rien n'est noté, pas de repli.
  const panne = lettre();
  const p = fauxClient(panne).client as unknown as { from: (t: string) => Record<string, (...a: unknown[]) => unknown> };
  const fromP = p.from.bind(p);
  p.from = (t: string) => {
    const b = fromP(t);
    b.update = () => {
      const rate = { eq: () => rate, in: () => rate, is: () => rate, select: async () => ({ data: null, error: { code: "XX000", message: "panne" } }) };
      return rate;
    };
    return b;
  };
  assert.match((await noterAppel(p as never, "d1", { resultat: "messagerie" }, AUJOURDHUI)).error ?? "", /^Enregistrement impossible/);
  assert.deepEqual([panne.status, panne.sent_at], ["brouillon", null]);
});

test("j'ai appelé : une date proposée qui tombe un samedi ou un dimanche avance au lundi ; une date choisie reste", async () => {
  // Jeudi 19 : « Il a répondu » (trois jours) → dimanche 22 → lundi 23 ; « Messagerie » (deux jours) → samedi 21 → lundi 23.
  for (const [resultat, attendu] of [["repondu", "2026-11-23"], ["messagerie", "2026-11-23"]] as const) {
    const l = lettre();
    await noterAppel(fauxClient(l).client, "d1", { resultat }, "2026-11-19");
    assert.equal(l.next_action_on, attendu, resultat);
  }
  const l = lettre();
  await noterAppel(fauxClient(l).client, "d1", { resultat: "rappeler", date: "2026-11-21" }, "2026-11-19");
  assert.equal(l.next_action_on, "2026-11-21", "le samedi choisi à la main");
});

test("tour 13, 6 : l'appel de relance d'une lettre postée — l'aide-mémoire et le numéro pour appeler ; le résultat noté, la lettre ne change pas", async () => {
  const { lireAppelDeRelance, noterAppelDeRelance } = await import("./appel");
  const postee = () =>
    lettre({
      channel: "courrier",
      status: "envoye",
      sent_at: "2026-11-05T09:00:00.000Z",
      sent_via: "courrier",
      group_member: false,
      outcome: "en_attente",
      outcome_note: null,
      updated_at: "t1",
      recipient_name: "[Essai] Bureau Martin",
      recipient_phone: null,
      content: { cover_letter: "[Essai] Lettre", aide_memoire: { points: ["Nous sommes [Essai].", "Votre villa à Bulle.", "Une visite."], question: "Pouvons-nous passer ?" } },
      projects: { architects: { phone: "026 000 11 22" } },
    });
  // Pour appeler : l'aide-mémoire de la lettre et le numéro de l'architecte (le destinataire n'en a pas).
  const l = postee();
  assert.deepEqual(await lireAppelDeRelance(fauxClient(l).client, "d1"), {
    aideMemoire: { points: ["Nous sommes [Essai].", "Votre villa à Bulle.", "Une visite."], question: "Pouvons-nous passer ?" },
    telephone: "026 000 11 22",
    nom: "[Essai] Bureau Martin",
  });
  // Le résultat de l'appel : le suivi seulement, la lettre (statut, date d'envoi, texte) ne change pas.
  for (const [resultat, date, attendu] of [
    ["repondu", null, { outcome: "reponse", next_action_on: "2026-11-19" }],
    ["pas_joint", null, { outcome: "en_attente", next_action_on: "2026-11-18", outcome_note: "Pas joignable le 16 nov." }],
    ["rappeler", "2026-11-25", { outcome: "en_attente", next_action_on: "2026-11-25" }],
    ["pas_interesse", null, { outcome: "perdu", next_action_on: null }],
  ] as const) {
    const x = postee();
    const { client, ecrits } = fauxClient(x);
    const r = await noterAppelDeRelance(client, "d1", { resultat, date }, AUJOURDHUI);
    assert.equal(r.error, undefined, resultat);
    assert.equal(ecrits.length, 1);
    assert.deepEqual([x.status, x.sent_at, x.sent_via], ["envoye", "2026-11-05T09:00:00.000Z", "courrier"], "la lettre ne change pas");
    for (const [k, v] of Object.entries(attendu)) assert.equal(x[k], v, `${resultat} : ${k}`);
  }
  // Une lettre pas encore partie : refusée (c'est « J'ai appelé » ou l'envoi qu'il faut d'abord).
  assert.match((await noterAppelDeRelance(fauxClient(lettre()).client, "d1", { resultat: "repondu" }, AUJOURDHUI)).error ?? "", /pas encore partie/);
});
