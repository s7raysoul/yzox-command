import assert from "node:assert/strict";
import { test } from "node:test";
import { LIBELLES_RESULTAT, PAS_JOINT_DANS_LA_BASE, noterAppel } from "./appel";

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
    const r = await noterAppel(client, "d1", { resultat, date }, AUJOURDHUI);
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
  assert.equal(PAS_JOINT_DANS_LA_BASE, false, "la base refuse encore la valeur : l'ancienne règle vaut");
  assert.equal(LIBELLES_RESULTAT.pas_joint, "Personne n'a répondu");
  for (const resultat of ["messagerie", "pas_joint"]) {
    const l = lettre({ status: "pret" });
    const { client, ecrits } = fauxClient(l);
    const r = await noterAppel(client, "d1", { resultat }, AUJOURDHUI, { pasJoint: true });
    assert.equal(r.error, undefined, resultat);
    assert.deepEqual(ecrits.length, 1);
    assert.deepEqual([l.status, l.sent_at, l.sent_via ?? null], ["pret", null, null], `${resultat} : la lettre reste à faire`);
    assert.deepEqual([l.outcome, l.next_action_on, l.outcome_note], ["pas_joint", "2026-11-18", "Pas joignable le 16 nov."]);
    assert.match(r.message ?? "", /^Appel noté : pas joint\. Rappel le /);
  }
  // Une lettre passée à la poste pendant l'appel : rien n'est noté.
  const poste = lettre({ channel: "courrier" });
  assert.equal((await noterAppel(fauxClient(poste).client, "d1", { resultat: "pas_joint" }, AUJOURDHUI, { pasJoint: true })).error, "Cette lettre ne part pas par téléphone.");
  // Tant que la base n'a pas la valeur : « Personne n'a répondu » suit l'ancienne règle de « Messagerie » (noté parti, en attente).
  const avant = lettre();
  await noterAppel(fauxClient(avant).client, "d1", { resultat: "pas_joint" }, AUJOURDHUI);
  assert.deepEqual([avant.status, avant.outcome, avant.next_action_on], ["envoye", "en_attente", "2026-11-18"]);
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
