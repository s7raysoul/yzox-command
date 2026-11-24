import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { candidateIds, LIGNES_PAR_PAGE, lireParPages, PAGES_MAX, quoteCandidates, RELANCES_DUREE_MS, runFollowUps } from "./run";

// La tâche du matin des relances (relecture du lot 8, A1) : aucune rédaction demandée pour une lettre dont le suivi est
// terminé (gagnée, perdue) ou dont le chantier est écarté pour l'entreprise ; seule une relance vraiment écrite est comptée.
// Faux client, fausse rédaction, fausses décisions vaudoises : aucune base, aucun appel à l'IA.

type Ligne = Record<string, unknown>;
const ilYa = (jours: number) => new Date(Date.now() - jours * 86_400_000).toISOString();
const lettre = (id: string, plus: Ligne = {}): Ligne => ({
  id,
  kind: "prise_de_contact",
  status: "envoye",
  group_member: false,
  recipient_email: "bureau@example.invalid",
  channel: "email",
  sent_via: "app",
  sent_at: ilYa(30),
  send_error: null,
  outcome: "en_attente",
  project_id: `p-${id}`,
  company_id: "c1",
  content: {},
  projects: { id: `p-${id}`, source: "vd_camac", decision: null },
  companies: { id: "c1", name: "(Essai) Entreprise" },
  ...plus,
});

function monde(lettres: Ligne[], ecartes: string[], avantInsertion?: (table: string, l: Ligne) => boolean) {
  return clientLot(
    { offer_drafts: lettres, follow_ups: [], quotes: [] },
    {
      // tri_decision_de : « ecarter » pour les chantiers donnés.
      rpc: (nom, args) => (assert.equal(nom, "tri_decision_de"), { data: ecartes.includes(String(args.p_project_id)) ? [{ decision: "ecarter" }] : [], error: null }),
      avantInsertion,
    },
  );
}

const fauxMatin = () => {
  const redigees: string[] = [];
  return {
    redigees,
    deps: {
      relireDecisions: (async () => ({ checked: 0, granted: 0, unknown: 0 })) as never,
      rediger: (async ({ draft }: { draft: { id: string } }) => (redigees.push(draft.id), { subject: "(Essai) Relance", body: "(Essai) Texte", model: "essai" })) as never,
      redigerDevis: (async () => assert.fail("aucun devis ici")) as never,
    },
  };
};

async function avecCle<T>(f: () => Promise<T>): Promise<T> {
  const avant = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "essai-jamais-appelee";
  try {
    return await f();
  } finally {
    if (avant === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = avant;
  }
}

test("A1 : aucune rédaction demandée pour une lettre écartée, signée ou perdue ; la lettre ordinaire, oui", async () => {
  const c = monde([lettre("ok"), lettre("ecartee"), lettre("signee", { outcome: "gagne" }), lettre("perdue", { outcome: "perdu" })], ["p-ecartee"]);
  assert.deepEqual((await candidateIds(c as never, "sans_reponse")).map((x) => ("draftId" in x ? x.draftId : null)), ["ok"]);
  const m = fauxMatin();
  const r = await avecCle(() => runFollowUps(c as never, m.deps));
  assert.deepEqual(m.redigees, ["ok"], "l'IA n'est appelée que pour la lettre ordinaire");
  assert.ok("created" in r && r.created === 1);
  assert.deepEqual(c.tables.follow_ups.map((f) => f.draft_id), ["ok"]);
});

test("le temps des relances se compte depuis le début de la tâche : un filet du matin long ne les fait pas dépasser 15 minutes", async () => {
  // La tâche a commencé il y a 11 minutes (filet et alerte longs) : plus aucune relance ne commence.
  const c = monde([lettre("ok")], []);
  const m = fauxMatin();
  let echeance = 0;
  const debut = Date.now() - RELANCES_DUREE_MS;
  const r = await avecCle(() =>
    runFollowUps(c as never, { ...m.deps, debut, relireDecisions: (async (_a: unknown, d: number) => ((echeance = d), { checked: 0, granted: 0, unknown: 0 })) as never }),
  );
  assert.equal(echeance, debut + RELANCES_DUREE_MS, "les décisions vaudoises ont la même heure de fin");
  assert.deepEqual(m.redigees, []);
  assert.ok("remaining" in r && r.remaining === 1, "la relance attend le lendemain");
  // 11 minutes en tout, filet compris, laissent 4 minutes de marge avant la coupure de l'hébergeur.
  assert.equal(RELANCES_DUREE_MS, 11 * 60_000);
});

test("A1 : une relance jetée par la base (écartée entre la lecture et l'écriture) n'est pas comptée", async () => {
  const c = monde([lettre("ok")], [], (table) => table !== "follow_ups");
  const m = fauxMatin();
  const r = await avecCle(() => runFollowUps(c as never, m.deps));
  assert.deepEqual([m.redigees.length, "created" in r ? r.created : null, c.tables.follow_ups.length], [1, 0, 0]);
});

/** « Ne pas relancer » par la base (relance_ecarter, imité) sur ce faux client, les autres fonctions de la base inchangées. */
async function ecarterEnBase(c: ReturnType<typeof clientLot>, id: string) {
  const { ecarterLaRelance } = await import("./ecarter");
  const { imiterRelanceEcarter } = await import("./relance-ecarter-essai");
  const avecEcart = { ...c, rpc: async (nom: string, a: Record<string, unknown> = {}) => (nom === "relance_ecarter" ? imiterRelanceEcarter(c.tables)(nom, a) : c.rpc(nom, a)) };
  const r = await ecarterLaRelance(avecEcart as never, id);
  assert.ok(!r.error, r.error);
}

// Une relance écartée, puis une date de relance posée par le patron : à cette date, la tâche du matin reprend la relance
// (la même ligne, de nouveau à valider, avec un nouveau texte), pour une lettre comme pour un devis.

const jour = (decalage: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(new Date(Date.now() + decalage * 86_400_000));
const ecartee = (plus: Ligne = {}): Ligne => ({ id: "f1", draft_id: "d1", quote_id: null, reason: "sans_reponse", status: "ignore", send_error: null, sent_at: null, subject: "(Essai) Ancienne", body: "(Essai) Ancien texte", updated_at: ilYa(5), ...plus });

test("lettre : relance écartée, puis une date de relance posée par le patron et arrivée → la relance est reprise ce matin-là, une seule", async () => {
  const c = monde([lettre("d1", { next_action_on: jour(0) })], []);
  c.tables.follow_ups.push(ecartee());
  assert.deepEqual(await candidateIds(c as never, "sans_reponse"), [{ reason: "sans_reponse", draftId: "d1", repriseDe: "f1" }]);
  const m = fauxMatin();
  const r = await avecCle(() => runFollowUps(c as never, m.deps));
  assert.equal("created" in r ? r.created : null, 1);
  assert.equal(c.tables.follow_ups.length, 1, "la même ligne, pas une deuxième");
  assert.deepEqual([c.tables.follow_ups[0].status, c.tables.follow_ups[0].subject, c.tables.follow_ups[0].sent_at], ["a_valider", "(Essai) Relance", null]);
  // Le lendemain : elle attend dans À valider, rien de plus.
  assert.deepEqual(await candidateIds(c as never, "sans_reponse"), []);
});

test("lettre : la relance écartée ne revient pas sans date arrivée (pas de date, date à venir), ni quand une autre relance attend", async () => {
  for (const [plus, relances] of [
    [{ next_action_on: null }, [ecartee()]],
    [{ next_action_on: jour(3) }, [ecartee()]],
    [{ next_action_on: jour(0) }, [ecartee(), { id: "f2", draft_id: "d1", reason: "permis_delivre", status: "a_valider", send_error: null }]],
  ] as const) {
    const c = monde([lettre("d1", plus)], []);
    c.tables.follow_ups.push(...relances.map((f) => ({ ...f })));
    assert.deepEqual(await candidateIds(c as never, "sans_reponse"), [], JSON.stringify(plus));
  }
  // Une relance partie (pas écartée) ne se reprend jamais d'elle-même, même date arrivée (le suivi d'après-envoi) : inchangé.
  const partie = monde([lettre("d1", { next_action_on: jour(0) })], []);
  partie.tables.follow_ups.push(ecartee({ status: "envoye", sent_at: ilYa(7) }));
  assert.deepEqual(await candidateIds(partie as never, "sans_reponse"), []);
});

test("devis : relance écartée (à la demande ou du matin), puis une date posée par le patron et arrivée → reprise ; devis signé ou date à venir : rien", async () => {
  const devis = (plus: Ligne = {}): Ligne => ({
    id: "q1", outcome: "devis", status: "done", sent_at: ilYa(3), sent_to: "client@example.invalid", replied_at: null, last_viewed_at: null, version: 1, sent_version: 1,
    accepted_at: null, accepted_version: null, signed_on_paper_on: null, next_action_on: jour(0), title: "(Essai) Balcons", client_name: null, sent_channel: "email", sent_subject: null,
    companies: { id: "c1", name: "(Essai) Entreprise" }, ...plus,
  });
  const relanceDevis = ecartee({ draft_id: null, quote_id: "q1", reason: "a_la_demande" });
  const c = clientLot({ offer_drafts: [], quotes: [devis()], follow_ups: [{ ...relanceDevis }], quote_accept_tokens: [] });
  const redigees: string[] = [];
  const deps = {
    relireDecisions: (async () => ({ checked: 0, granted: 0, unknown: 0 })) as never,
    rediger: (async () => assert.fail("aucune lettre ici")) as never,
    redigerDevis: (async ({ quote }: { quote: { id: string } }) => (redigees.push(quote.id), { subject: "(Essai) Relance du devis", body: "(Essai) Texte", model: "essai" })) as never,
  };
  const r = await avecCle(() => runFollowUps(c as never, deps));
  assert.deepEqual(["created" in r ? r.created : null, redigees], [1, ["q1"]]);
  assert.equal(c.tables.follow_ups.length, 1);
  assert.deepEqual([c.tables.follow_ups[0].status, c.tables.follow_ups[0].reason, c.tables.follow_ups[0].subject], ["a_valider", "a_la_demande", "(Essai) Relance du devis"]);

  for (const plus of [{ next_action_on: jour(3) }, { next_action_on: null }, { signed_on_paper_on: jour(-1) }, { accepted_at: ilYa(1), accepted_version: 1 }, { outcome: "perdu" }, { replied_at: ilYa(1) }]) {
    const rien = clientLot({ offer_drafts: [], quotes: [devis(plus)], follow_ups: [{ ...relanceDevis }], quote_accept_tokens: [] });
    const vu: string[] = [];
    await avecCle(() => runFollowUps(rien as never, { ...deps, redigerDevis: (async ({ quote }: { quote: { id: string } }) => (vu.push(quote.id), { subject: "x", body: "x", model: "x" })) as never }));
    assert.deepEqual([vu, rien.tables.follow_ups[0].status], [[], "ignore"], JSON.stringify(plus));
  }
});

test("pas de boucle : la relance reprise, écartée de nouveau le jour même, efface la date ; le matin suivant ne la repropose pas", async () => {
  const c = monde([lettre("d1", { next_action_on: jour(0) })], []);
  c.tables.follow_ups.push(ecartee());
  await avecCle(() => runFollowUps(c as never, fauxMatin().deps));
  assert.equal(c.tables.follow_ups[0].status, "a_valider");
  await ecarterEnBase(c, "f1");
  assert.deepEqual([c.tables.follow_ups[0].status, c.tables.offer_drafts[0].next_action_on], ["ignore", null]);
  assert.deepEqual(await candidateIds(c as never, "sans_reponse"), []);
});

test("relecture du 18.11 : la date posée par l'application à l'envoi ne fait plus revenir une relance écartée (devis et lettre)", async () => {
  // Devis envoyé il y a 7 jours, valable 30 jours : l'application a posé la relance deux jours avant la fin de validité.
  const devis: Ligne = {
    id: "q1", outcome: "devis", status: "done", sent_at: ilYa(7), sent_to: "client@example.invalid", replied_at: null, last_viewed_at: null, version: 1, sent_version: 1,
    accepted_at: null, accepted_version: null, signed_on_paper_on: null, next_action_on: jour(21), company_id: "c1", title: "(Essai) Balcons", client_name: null, sent_channel: "email", sent_subject: null,
    companies: { id: "c1", name: "(Essai) Entreprise" },
  };
  const c = clientLot({ offer_drafts: [], quotes: [devis], follow_ups: [{ id: "f1", draft_id: null, quote_id: "q1", reason: "sans_reponse", status: "a_valider", send_error: null, updated_at: ilYa(1) }], quote_accept_tokens: [] });
  // Le patron : « Ne pas relancer ». La date de l'envoi part avec.
  await ecarterEnBase(c, "f1");
  assert.deepEqual([c.tables.follow_ups[0].status, c.tables.quotes[0].next_action_on], ["ignore", null]);
  // Le jour où cette date serait arrivée, la tâche du matin ne reprend rien, ne paie rien.
  const vu: string[] = [];
  const deps = {
    relireDecisions: (async () => ({ checked: 0, granted: 0, unknown: 0 })) as never,
    rediger: (async () => assert.fail("aucune lettre")) as never,
    redigerDevis: (async ({ quote }: { quote: { id: string } }) => (vu.push(quote.id), { subject: "x", body: "x", model: "x" })) as never,
  };
  await avecCle(() => runFollowUps(c as never, deps));
  assert.deepEqual([vu, c.tables.follow_ups[0].status], [[], "ignore"]);
  // Le patron pose lui-même une date, arrivée : alors seulement la relance revient (une seule, la même ligne).
  c.tables.quotes[0].next_action_on = jour(0);
  await avecCle(() => runFollowUps(c as never, deps));
  assert.deepEqual([vu, c.tables.follow_ups.length, c.tables.follow_ups[0].status], [["q1"], 1, "a_valider"]);

  // Une lettre : même règle, la date posée à l'envoi (dans dix jours) part avec l'écart.
  const l = monde([lettre("d1", { next_action_on: jour(10) })], []);
  l.tables.follow_ups.push({ ...ecartee(), status: "a_valider" });
  await ecarterEnBase(l, "f1");
  assert.deepEqual([l.tables.follow_ups[0].status, l.tables.offer_drafts[0].next_action_on], ["ignore", null]);
  assert.deepEqual(await candidateIds(l as never, "sans_reponse"), []);
});

test("reprise : la base garde (follow_ups_reprise_garde) ; date retirée avant l'IA, rien n'est rédigé ni payé ; refus à l'écriture, la tâche continue", async () => {
  const { repriseEncorePossible } = await import("./run");
  // Juste avant l'IA : relance toujours écartée et date toujours là.
  const ok = monde([lettre("d1", { next_action_on: jour(0) })], []);
  ok.tables.follow_ups.push(ecartee());
  assert.equal(await repriseEncorePossible(ok as never, { reason: "sans_reponse", draftId: "d1", repriseDe: "f1" }), true);
  ok.tables.offer_drafts[0].next_action_on = null;
  assert.equal(await repriseEncorePossible(ok as never, { reason: "sans_reponse", draftId: "d1", repriseDe: "f1" }), false, "date retirée");
  ok.tables.offer_drafts[0].next_action_on = jour(0);
  ok.tables.follow_ups[0].status = "a_valider";
  assert.equal(await repriseEncorePossible(ok as never, { reason: "sans_reponse", draftId: "d1", repriseDe: "f1" }), false, "plus écartée");
  assert.equal(await repriseEncorePossible(ok as never, { reason: "sans_reponse", draftId: "d1" }), true, "une relance neuve : rien à vérifier");

  // Date retirée entre le choix des candidats et la rédaction : aucune rédaction.
  const c = monde([lettre("d1", { next_action_on: jour(0) }), lettre("d2")], []);
  c.tables.follow_ups.push(ecartee());
  const m = fauxMatin();
  const lire = c.from.bind(c);
  const entreDeux = {
    ...c,
    from: (t: string) => {
      const b = lire(t as never) as Record<string, unknown>;
      if (t !== "follow_ups") return b;
      const select = b.select as (...a: unknown[]) => unknown;
      // La relecture juste avant l'IA (la seule colonne status) : à cet instant, le patron vient de retirer la date.
      return { ...b, select: (...a: unknown[]) => (a[0] === "status" && (c.tables.offer_drafts[0].next_action_on = null), select(...a)) };
    },
  };
  // Les candidats sont choisis avec la date (la reprise de d1 et la relance neuve de d2).
  assert.deepEqual((await candidateIds(c as never, "sans_reponse")).map((x) => ("draftId" in x ? x.draftId : "")).sort(), ["d1", "d2"]);
  const r = await avecCle(() => runFollowUps(entreDeux as never, m.deps));
  assert.deepEqual(m.redigees, ["d2"], "la reprise n'est ni rédigée ni payée ; la relance neuve, si");
  assert.equal(c.tables.follow_ups.find((f) => f.id === "f1")?.status, "ignore");
  assert.ok("errors" in r && r.errors.length === 0, JSON.stringify(r));

  // Le garde refuse à l'écriture (55000) : pas une erreur, la tâche continue avec les autres.
  const g = monde([lettre("d1", { next_action_on: jour(0) }), lettre("d2")], []);
  g.tables.follow_ups.push(ecartee());
  const lireG = g.from.bind(g);
  const garde = {
    ...g,
    from: (t: string) => {
      const b = lireG(t as never) as Record<string, unknown>;
      if (t !== "follow_ups") return b;
      const update = b.update as (v: Record<string, unknown>) => unknown;
      return { ...b, update: (v: Record<string, unknown>) => (v.status === "a_valider" ? refusChaine() : update(v)) };
    },
  };
  const mg = fauxMatin();
  const rg = await avecCle(() => runFollowUps(garde as never, mg.deps));
  assert.ok("errors" in rg && rg.errors.length === 0, JSON.stringify(rg));
  assert.deepEqual(mg.redigees.sort(), ["d1", "d2"], "la seconde lettre est bien préparée");
});

/** Une écriture que la base refuse (follow_ups_reprise_garde) : 55000, « Cette relance a été écartée : rechargez la page. ». */
function refusChaine(): unknown {
  const fin = { data: null, error: { code: "55000", message: "Cette relance a été écartée : rechargez la page." } };
  const c: Record<string, unknown> = new Proxy({}, { get: (_t, nom) => (nom === "then" ? (r: (x: unknown) => unknown) => Promise.resolve(fin).then(r) : () => c) });
  return c;
}

test("lecture par pages : au plus dix pages par motif ; la limite atteinte, un mot au journal, et la tâche continue avec ce qu'elle a lu", async () => {
  // Une base sans fin : chaque page est pleine. Les relances déjà faites pour tous (aucune rédaction, aucun autre appel).
  const pages: Record<string, number> = {};
  const sansFin = (table: string) => {
    const appel: { in?: string[]; range?: [number, number] } = {};
    const ligne = (i: number): Ligne =>
      table === "quotes"
        ? { id: `q${i}`, sent_at: ilYa(30), last_viewed_at: null, next_action_on: null, version: 1, sent_version: 1, accepted_at: null, accepted_version: null, signed_on_paper_on: null }
        : { id: `d${i}`, send_error: null, outcome: "en_attente", project_id: `p${i}`, company_id: "c1", next_action_on: null, sent_at: ilYa(30), projects: { source: "vd_camac", decision: null } };
    const resultat = () => {
      if (appel.range) {
        pages[table] = (pages[table] ?? 0) + 1;
        const [de, a] = appel.range;
        return { data: Array.from({ length: a - de + 1 }, (_, k) => ligne(de + k)), error: null };
      }
      if (table === "follow_ups") return { data: (appel.in ?? []).map((id, k) => ({ id: `f${k}`, draft_id: id, quote_id: id, reason: "sans_reponse", status: "envoye", send_error: null, updated_at: null })), error: null };
      return { data: [], error: null };
    };
    const chaine: Record<string, unknown> = new Proxy(
      {},
      {
        get: (_c, nom: string) => {
          if (nom === "then") return (ok: (x: unknown) => unknown) => Promise.resolve(resultat()).then(ok);
          if (nom === "range") return (de: number, a: number) => ((appel.range = [de, a]), chaine);
          if (nom === "in") return (_k: string, v: string[]) => ((appel.in = v), chaine);
          return () => chaine;
        },
      },
    );
    return chaine;
  };
  const admin = { from: sansFin, rpc: async () => ({ data: [], error: null }) };
  const journal: unknown[][] = [];
  const avant = console.warn;
  console.warn = (...x: unknown[]) => void journal.push(x);
  try {
    assert.deepEqual(await candidateIds(admin as never, "sans_reponse"), []);
    assert.equal(pages.offer_drafts, PAGES_MAX, "dix pages, pas une de plus");
    assert.deepEqual(journal.map((x) => (x[1] as { motif: string }).motif), ["lettres, sans_reponse"]);
    assert.match(String(journal[0][0]), /limite de lecture atteinte/);
    assert.deepEqual(await quoteCandidates(admin as never), []);
    assert.equal(pages.quotes, PAGES_MAX);
    assert.deepEqual(journal.map((x) => (x[1] as { lignes: number }).lignes), [PAGES_MAX * LIGNES_PAR_PAGE, PAGES_MAX * LIGNES_PAR_PAGE]);
  } finally {
    console.warn = avant;
  }
});

test("lecture par pages : une page incomplète arrête la lecture, sans mot au journal", async () => {
  const lues: number[] = [];
  const journal: unknown[] = [];
  const avant = console.warn;
  console.warn = (...x: unknown[]) => void journal.push(x);
  try {
    await lireParPages(
      "essai",
      async (de) => ({ data: de === 0 ? Array.from({ length: 1000 }, (_, i) => i) : [1000, 1001], error: null }),
      (l) => lues.push(...l),
    );
  } finally {
    console.warn = avant;
  }
  assert.equal(lues.length, 1002);
  assert.deepEqual(journal, []);
  await assert.rejects(lireParPages("essai", async () => ({ data: null, error: { message: "panne" } }), () => {}), /panne/);
});
