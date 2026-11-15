import assert from "node:assert/strict";
import { test } from "node:test";
import { createDraft, REFUS_MARQUEE } from "./create";
import { ENVOI_EN_COURS } from "./texte-envoi";

// createDraft (« Régénérer avec l'IA ») avec un faux client et une fausse rédaction : aucun appel au service d'IA. Une offre
// marquée « Envoi en cours » ne se régénère pas, et un envoi parti pendant la rédaction n'est jamais écrasé (relecture 7, A1).

type Ligne = Record<string, unknown>;
type Tables = Record<string, Ligne[]>;

function fauxClient(tables: Tables) {
  const client = {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let mode: "lire" | "modifier" | "supprimer" | "inserer" = "lire";
      let valeurs: Ligne = {};
      const lignes = () => (tables[table] ??= []);
      const b = {
        select: () => b,
        order: () => b,
        limit: () => b,
        or: () => b,
        eq: (c: string, v: unknown) => (filtres.push((l) => l[c] === v), b),
        is: (c: string, v: unknown) => (filtres.push((l) => (l[c] ?? null) === v), b),
        update: (v: Ligne) => ((mode = "modifier"), (valeurs = v), b),
        delete: () => ((mode = "supprimer"), b),
        upsert: (v: Ligne) => ((mode = "inserer"), (valeurs = v), b),
        maybeSingle: () => {
          const l = lignes().find((x) => filtres.every((f) => f(x)));
          return Promise.resolve({ data: l ? { ...l } : null, error: null });
        },
        then(resoudre: (r: { data: Ligne[]; error: null }) => unknown) {
          const vises = lignes().filter((l) => filtres.every((f) => f(l)));
          if (mode === "modifier") for (const l of vises) Object.assign(l, valeurs);
          if (mode === "supprimer") tables[table] = lignes().filter((l) => !vises.includes(l));
          if (mode === "inserer") lignes().push({ id: "nouveau", ...valeurs });
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return client as never;
}

const P = "p1";
const C = "c1";
function base(offre: Ligne): Tables {
  return {
    offer_drafts: [{ id: "d1", project_id: P, company_id: C, status: "envoye", sent_at: "2026-11-01T09:00:00.000Z", send_error: null, content: { questions: ["[Essai] Ancienne"] }, ...offre }],
    projects: [{ id: P, kind: "appel_offres", title: "[Essai] Salle", contact_email: "essai@example.invalid", architects: null }],
    companies: [{ id: C, name: "[Essai] Entreprise" }],
    follow_ups: [{ id: "f1", draft_id: "d1" }],
  };
}
const redaction = (pendant?: () => void) => {
  let appels = 0;
  return {
    get appels() {
      return appels;
    },
    rediger: (async () => {
      appels += 1;
      pendant?.();
      return { content: { questions: ["[Essai] Nouvelle"] }, model: "essai", usage: { input: 0, output: 0 } };
    }) as never,
  };
};

test("régénérer une offre marquée (envoi en cours ou non confirmé) : refusé avant toute rédaction, rien ne change (A1)", async () => {
  const tables = base({ send_error: ENVOI_EN_COURS });
  const r = redaction();
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { replaceSent: true, rediger: r.rediger }), { error: REFUS_MARQUEE });
  assert.equal(r.appels, 0, "aucune rédaction");
  assert.deepEqual([tables.offer_drafts[0].status, tables.offer_drafts[0].send_error], ["envoye", ENVOI_EN_COURS]);
  assert.equal(tables.follow_ups.length, 1);
});

test("régénérer : un envoi parti pendant la rédaction (marque posée) n'est jamais écrasé (A1)", async () => {
  const tables = base({ status: "pret", sent_at: null });
  const r = redaction(() => Object.assign(tables.offer_drafts[0], { status: "envoye", sent_at: new Date().toISOString(), send_error: ENVOI_EN_COURS }));
  const res = await createDraft(fauxClient(tables), P, C, null, { replaceSent: true, rediger: r.rediger });
  assert.match(res.error ?? "", /a changé pendant la rédaction/);
  assert.deepEqual(tables.offer_drafts[0].content, { questions: ["[Essai] Ancienne"] }, "le texte parti reste");
  assert.equal(tables.offer_drafts[0].send_error, ENVOI_EN_COURS);
});

test("régénérer une offre ordinaire déjà partie : remplacée, ses relances supprimées", async () => {
  const tables = base({});
  const r = redaction();
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { replaceSent: true, rediger: r.rediger }), {});
  assert.deepEqual([tables.offer_drafts[0].status, tables.offer_drafts[0].sent_at, tables.offer_drafts[0].content], ["brouillon", null, { questions: ["[Essai] Nouvelle"] }]);
  assert.equal(tables.follow_ups.length, 0);
});
