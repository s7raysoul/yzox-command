import assert from "node:assert/strict";
import { test } from "node:test";
import { CHANGE, RETRIE, signature, type Annonce } from "./reprise";
import { remettreAvec } from "./reprise-serveur";

// remettreATrier (son cœur, remettreAvec) avec un faux client : une petite base en mémoire qui comprend les filtres utilisés
// (in, eq, is), la suppression qui rend les lignes supprimées (select), l'insertion sans écraser (upsert ignoreDuplicates), la
// clé étrangère des brouillons vers leur message (ON DELETE SET NULL), et un crochet « avant » pour simuler ce qui se passe
// entre la lecture et les suppressions (une lettre qui part, passe « à imprimer », est retouchée, apparaît).

type Ligne = Record<string, unknown>;
type Tables = Record<string, Ligne[]>;

function fauxClient(tables: Tables, avant?: (table: string, tables: Tables) => void) {
  const supprimes: Record<string, number> = {};
  let crochetFait = false;
  const client = {
    rpc() {
      // Relecture du chantier (lireChantier) : il n'est sur aucune liste dans cette base en mémoire.
      const r = { eq: () => r, limit: () => Promise.resolve({ data: [], error: null }) };
      return r;
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let mode: "lire" | "supprimer" | "inserer" | "modifier" = "lire";
      let aInserer: Ligne[] = [];
      let valeurs: Ligne = {};
      let cle = "id";
      const b = {
        select: () => b,
        order: () => b,
        limit: () => b,
        in: (col: string, vals: unknown[]) => (filtres.push((l) => vals.includes(l[col])), b),
        eq: (col: string, val: unknown) => (filtres.push((l) => l[col] === val), b),
        is: (col: string, val: unknown) => (filtres.push((l) => (l[col] ?? null) === val), b),
        neq: (col: string, val: unknown) => (filtres.push((l) => l[col] !== val), b),
        delete: () => ((mode = "supprimer"), b),
        update: (v: Ligne) => ((mode = "modifier"), (valeurs = v), b),
        upsert: (lignes: Ligne[] | Ligne, o: { onConflict: string }) => ((mode = "inserer"), (aInserer = Array.isArray(lignes) ? lignes : [lignes]), (cle = o.onConflict), b),
        then(resoudre: (r: { data: Ligne[]; error: null }) => unknown) {
          if (mode === "supprimer" && !crochetFait) {
            crochetFait = true;
            avant?.(table, tables);
          }
          const lignes = (tables[table] ??= []);
          const vises = lignes.filter((l) => filtres.every((f) => f(l)));
          if (mode === "supprimer") {
            tables[table] = lignes.filter((l) => !vises.includes(l));
            supprimes[table] = (supprimes[table] ?? 0) + vises.length;
            // Clé étrangère offer_drafts.contact_id → project_contacts.id, ON DELETE SET NULL.
            if (table === "project_contacts") for (const d of tables.offer_drafts ?? []) if (vises.some((m) => m.id === d.contact_id)) d.contact_id = null;
            return Promise.resolve({ data: vises, error: null }).then(resoudre);
          }
          if (mode === "modifier") {
            for (const l of vises) Object.assign(l, valeurs);
            return Promise.resolve({ data: vises, error: null }).then(resoudre);
          }
          if (mode === "inserer") {
            const nouvelles = aInserer.filter((n) => !lignes.some((l) => l[cle] === n[cle]));
            lignes.push(...nouvelles.map((n) => ({ ...n })));
            return Promise.resolve({ data: nouvelles, error: null }).then(resoudre);
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return { client: client as never, supprimes };
}

const P = "00000000-0000-4000-8000-0000000000a1";
const DECIDE = "2026-11-15T09:00:00.000Z";
const MODIF = "2026-11-15T08:00:00.000Z";

/** Un chantier gardé, avec un message commun prêt et deux brouillons qui y renvoient (contact_id). */
function base(): Tables {
  return {
    project_triage: [{ project_id: P, decision: "garder", decided_at: DECIDE, company_ids: ["c1"] }],
    offer_drafts: [
      { id: "d1", project_id: P, kind: "prise_de_contact", status: "brouillon", sent_at: null, updated_at: MODIF, contact_id: "m1" },
      { id: "d2", project_id: P, kind: "prise_de_contact", status: "pret", sent_at: null, updated_at: MODIF, contact_id: "m1" },
    ],
    project_contacts: [{ id: "m1", project_id: P, status: "pret", sent_at: null, updated_at: MODIF }],
    quotes: [],
    jobs: [],
    follow_ups: [],
  };
}
const ANNONCE: Annonce = {
  decidedAt: DECIDE,
  brouillons: ["d1", "d2"].map((id) => signature({ id, updated_at: MODIF })),
  messages: [signature({ id: "m1", updated_at: MODIF })],
};
const sansRevalider = () => {};

test("remettreATrier : supprime exactement ce qui était annoncé, et rend la liste relue", async () => {
  const tables = base();
  const { client } = fauxClient(tables);
  assert.deepEqual(await remettreAvec(client, P, ANNONCE, null, sansRevalider), { liste: null, relu: true });
  assert.deepEqual([tables.project_triage.length, tables.offer_drafts.length, tables.project_contacts.length], [0, 0, 0]);
});

test("remettreATrier : une offre apparue ou une décision prise après l'affichage fait refuser, sans rien toucher", async () => {
  const tables = base();
  tables.offer_drafts.push({ id: "d9", project_id: P, kind: "offre", status: "brouillon", sent_at: null, updated_at: MODIF });
  const { client, supprimes } = fauxClient(tables);
  assert.deepEqual(await remettreAvec(client, P, ANNONCE, null, sansRevalider), { error: CHANGE });
  assert.deepEqual(supprimes, {});
  assert.deepEqual(await remettreAvec(fauxClient(base()).client, P, { ...ANNONCE, decidedAt: "2026-11-15T10:00:00.000Z" }, null, sansRevalider), { error: RETRIE });
});

test("remettreATrier : un message passé « à imprimer » pendant l'opération n'est pas supprimé ; tout est remis, liens compris (S2)", async () => {
  const tables = base();
  // Juste avant la première suppression, le message passe « à imprimer » : il est relu « prêt », donc annoncé, puis protégé.
  const { client } = fauxClient(tables, (_t, t) => {
    t.project_contacts[0].status = "a_imprimer";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.equal(tables.project_contacts[0]?.status, "a_imprimer", "la lettre à imprimer est intacte");
  assert.equal(tables.project_triage.length, 1, "la décision est remise");
  // Les brouillons, supprimés avant les messages, sont remis tels qu'ils étaient : chacun renvoie encore à son message.
  assert.deepEqual(
    tables.offer_drafts.map((d) => [d.id, d.contact_id]).sort(),
    [
      ["d1", "m1"],
      ["d2", "m1"],
    ],
  );
});

test("remettreATrier : un brouillon réservé pour l'envoi pendant l'opération arrête tout avant les messages ; aucun lien coupé (S2, S3)", async () => {
  const tables = base();
  // L'envoi depuis un téléphone réserve d2 (« envoyé », daté) pendant la remise à trier.
  const { client } = fauxClient(tables, (_t, t) => Object.assign(t.offer_drafts[1], { status: "envoye", sent_at: "2026-11-15T09:30:00.000Z" }));
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.ok("error" in r);
  assert.equal(tables.project_contacts.length, 1, "le message n'a pas été supprimé");
  const d2 = tables.offer_drafts.find((d) => d.id === "d2")!;
  assert.deepEqual([d2.status, d2.contact_id], ["envoye", "m1"], "le brouillon réservé garde son état et son lien");
  assert.equal(tables.offer_drafts.find((d) => d.id === "d1")?.contact_id, "m1", "d1 est remis avec son lien");
  assert.equal(tables.project_triage.length, 1);
});

test("remettreATrier : une ligne datée d'un envoi n'est jamais supprimée, même dans un statut supprimable (filtre sent_at)", async () => {
  const tables = base();
  // Cas limite : une date d'envoi posée sans changer le statut. Sans le filtre sur sent_at, d1 serait supprimé.
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[0].sent_at = "2026-11-15T09:30:00.000Z";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.ok("error" in r);
  assert.equal(tables.offer_drafts.find((d) => d.id === "d1")?.sent_at, "2026-11-15T09:30:00.000Z");
});

test("remettreATrier : une lettre apparue pendant l'opération n'est pas emportée (filtre sur les identifiants)", async () => {
  const tables = base();
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts.push({ id: "d9", project_id: P, kind: "prise_de_contact", status: "brouillon", sent_at: null, updated_at: MODIF, contact_id: null });
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.ok(!("error" in r), "les lignes annoncées sont supprimées");
  assert.deepEqual(
    tables.offer_drafts.map((d) => d.id),
    ["d9"],
    "la lettre apparue reste",
  );
});

test("remettreATrier : une lettre retouchée pendant l'opération n'est pas supprimée, et tout est remis (M1)", async () => {
  const tables = base();
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[1].updated_at = "2026-11-15T09:40:00.000Z";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.equal(tables.offer_drafts.length, 2, "d1 remis, d2 jamais supprimé");
  assert.equal(tables.offer_drafts.find((d) => d.id === "d2")?.updated_at, "2026-11-15T09:40:00.000Z", "la retouche est gardée");
  assert.equal(tables.project_contacts.length, 1);
  assert.equal(tables.project_triage.length, 1);
});

test("remise en état : un brouillon resté en place qui a perdu son lien vers son message le retrouve", async () => {
  const tables = base();
  // d2 perd son lien (contact_id vidé, ce qui le date à nouveau) pendant l'opération : il n'est pas supprimé, le compte est
  // faux, tout est remis, et d2 retrouve le lien qu'il avait à la lecture.
  const { client } = fauxClient(tables, (_t, t) => Object.assign(t.offer_drafts[1], { contact_id: null, updated_at: "2026-11-15T09:41:00.000Z" }));
  await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.deepEqual(
    tables.offer_drafts.map((d) => [d.id, d.contact_id]).sort(),
    [
      ["d1", "m1"],
      ["d2", "m1"],
    ],
  );
});

test("remettreATrier : un brouillon passé « envoyé » sans date ni retouche n'est pas supprimé (filtre de statut seul)", async () => {
  const tables = base();
  // Cas limite : seul le statut change (ni date d'envoi, ni updated_at). Sans le filtre de statut, d2 serait supprimé.
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[1].status = "envoye";
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.equal(tables.offer_drafts.find((d) => d.id === "d2")?.status, "envoye", "le brouillon envoyé est intact");
  assert.equal(tables.project_contacts.length, 1, "le message n'a pas été supprimé");
  assert.equal(tables.project_triage.length, 1, "la décision est remise");
});

test("remettreATrier : un brouillon rattaché à un autre chantier n'est pas supprimé (filtre project_id)", async () => {
  const tables = base();
  const AUTRE = "00000000-0000-4000-8000-0000000000b2";
  // Cas limite : d1 change de chantier sans être retouché. Sans le filtre project_id, il serait supprimé avec ce chantier.
  const { client } = fauxClient(tables, (_t, t) => {
    t.offer_drafts[0].project_id = AUTRE;
  });
  const r = await remettreAvec(client, P, ANNONCE, null, sansRevalider);
  assert.match("error" in r ? r.error : "", /a changé pendant l'opération/);
  assert.equal(tables.offer_drafts.find((d) => d.id === "d1")?.project_id, AUTRE, "le brouillon de l'autre chantier est intact");
  assert.equal(tables.project_triage.length, 1);
});
