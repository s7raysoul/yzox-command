import assert from "node:assert/strict";
import { test } from "node:test";
import { sendSavedDraft, type Transport } from "./send";

// sendSavedDraft avec un faux client (base en mémoire) et un faux transport : aucun e-mail ne part jamais d'un test. Le brouillon
// est réservé (« envoyé », daté) avant l'e-mail ; l'e-mail ne part que si la réservation a pris ; un échec la relâche.

type Ligne = Record<string, unknown>;

function fauxClient(brouillons: Ligne[]) {
  const client = {
    rpc() {
      // draft_readiness : le brouillon peut partir.
      return Promise.resolve({ data: [{ sendable: true, holes: 0 }], error: null });
    },
    from() {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const b = {
        select: () => b,
        eq: (c: string, v: unknown) => (filtres.push((l) => l[c] === v), b),
        in: (c: string, v: unknown[]) => (filtres.push((l) => v.includes(l[c])), b),
        is: (c: string, v: unknown) => (filtres.push((l) => (l[c] ?? null) === v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        maybeSingle: () => {
          const l = brouillons.find((x) => filtres.every((f) => f(x)));
          return Promise.resolve({ data: l ? { ...l } : null, error: null });
        },
        then(resoudre: (r: { data: Ligne[]; error: null }) => unknown) {
          const vises = brouillons.filter((l) => filtres.every((f) => f(l)));
          if (valeurs) for (const l of vises) Object.assign(l, valeurs);
          return Promise.resolve({ data: vises, error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return client as never;
}

const PROJET = { id: "p1", kind: "enquete", title: "[Essai] Villa", description: null };
const ENTREPRISE = { id: "c1", name: "[Essai] Entreprise", signature: null, signatory_name: null };

function brouillon(): Ligne {
  return {
    id: "d1",
    kind: "prise_de_contact",
    status: "pret",
    sent_at: null,
    content: { email_subject: "[Essai] Objet", email_body: "[Essai] Texte" },
    recipient_email: "essai@example.invalid",
    project_id: "p1",
    company_id: "c1",
    outcome: null,
    next_action_on: null,
    projects: PROJET,
    companies: ENTREPRISE,
  };
}

/** Faux transport : enregistre ce qui « partirait », et joue un scénario pendant l'envoi. */
function transport(pendant?: () => void, echec?: string): { envoyer: Transport; envois: string[] } {
  const envois: string[] = [];
  return {
    envois,
    envoyer: async (_c, email) => {
      pendant?.();
      if (echec) throw new Error(echec);
      envois.push(email.to);
    },
  };
}

test("envoi d'une offre : réservée avant l'e-mail, puis notée partie", async () => {
  const lignes = [brouillon()];
  const vu: string[] = [];
  const t = transport(() => vu.push(String(lignes[0].status)));
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { message: "Envoyé à essai@example.invalid." });
  assert.deepEqual(vu, ["envoye"], "pendant l'envoi, le brouillon est déjà réservé");
  assert.deepEqual(t.envois, ["essai@example.invalid"]);
  assert.equal(lignes[0].outcome, "en_attente");
});

test("envoi d'une offre : retirée avant la réservation (remise à trier ailleurs), rien ne part", async () => {
  const lignes = [brouillon()];
  const client = fauxClient(lignes);
  const t = transport();
  // La lecture a eu lieu ; la ligne disparaît juste avant la réservation.
  const original = (client as { rpc: () => Promise<unknown> }).rpc;
  (client as { rpc: () => Promise<unknown> }).rpc = () => {
    lignes.splice(0, 1);
    return original();
  };
  const r = await sendSavedDraft(client, "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { error: "Ce brouillon a été retiré entre-temps : rien n'est parti." });
  assert.deepEqual(t.envois, [], "aucun e-mail");
});

test("envoi d'une offre : une remise à trier pendant l'envoi ne la supprime pas (réservée, datée)", async () => {
  const lignes = [brouillon()];
  // Pendant l'envoi : « Remettre à trier » ne supprime que les brouillons non datés et dans un statut supprimable.
  const t = transport(() => {
    const i = lignes.findIndex((l) => l.sent_at === null && ["brouillon", "pret", "ignore"].includes(String(l.status)));
    if (i >= 0) lignes.splice(i, 1);
  });
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { message: "Envoyé à essai@example.invalid." });
  assert.equal(lignes.length, 1, "l'offre est toujours là, notée partie");
  assert.equal(lignes[0].status, "envoye");
});

test("envoi d'une offre : un échec relâche la réservation, l'erreur reste sur le brouillon", async () => {
  const lignes = [brouillon()];
  const t = transport(undefined, "serveur d'envoi injoignable");
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.deepEqual(r, { error: "Envoi impossible : serveur d'envoi injoignable" });
  assert.deepEqual([lignes[0].status, lignes[0].sent_at, lignes[0].send_error], ["pret", null, "serveur d'envoi injoignable"]);
});

test("envoi d'une offre : si l'envoi ne peut pas être noté après l'e-mail, l'écran le dit", async () => {
  const lignes = [brouillon()];
  // Pendant l'envoi, la ligne disparaît malgré la réservation (cas extrême : suppression hors de l'application).
  const t = transport(() => lignes.splice(0, 1));
  const r = await sendSavedDraft(fauxClient(lignes), "d1", { envoyer: t.envoyer });
  assert.match(r.error ?? "", /^L'e-mail est parti à essai@example\.invalid, mais l'envoi n'a pas pu être noté/);
});

test("envoi d'une offre : déjà réservée ailleurs (deux appareils), le second n'envoie rien", async () => {
  const lignes = [brouillon()];
  const client = fauxClient(lignes);
  const original = (client as { rpc: () => Promise<unknown> }).rpc;
  (client as { rpc: () => Promise<unknown> }).rpc = () => {
    Object.assign(lignes[0], { status: "envoye", sent_at: "2026-11-15T09:00:00.000Z" });
    return original();
  };
  const t = transport();
  assert.deepEqual(await sendSavedDraft(client, "d1", { envoyer: t.envoyer }), { error: "Ce brouillon est déjà parti." });
  assert.deepEqual(t.envois, []);
});
