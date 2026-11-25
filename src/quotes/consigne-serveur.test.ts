import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { executeJob } from "@/jobs/run";
import { HORS_EQUIPE } from "@/lib/equipe";
import type { ReponseDeLIA } from "./consigne-ia";
import {
  annulerUneProposition,
  appliquerUneProposition,
  CONSIGNE_EN_COURS,
  defaireUneProposition,
  DEFAIRE_IMPOSSIBLE,
  demanderUneProposition,
  DEVIS_CHANGE_DEPUIS,
  DEVIS_VIDE,
  ecarterUneReponse,
  lireLaConsigneDuDevis,
  PRIX_CHANGES,
  DEMANDE_ABANDONNEE,
  DEJA_APPLIQUEE_A_DEFAIRE,
  ECRITURE_EN_COURS_MS,
  IA_ARRETEE,
  LANCEMENT_IMPOSSIBLE,
  PAS_ECRITE,
  PROPOSITION_ANNULEE,
  PROPOSITION_REMPLACEE,
  QUESTION_INTROUVABLE,
  REPONSE_CHANGEE,
} from "./consigne-serveur";
import { CHANGEMENTS_DEJA_APPLIQUES, OPTION_SANS_PRIX, POSTE_CHANGE } from "./consigne";
import { DEVIS_CHANGE_PENDANT, LECTURE_EN_COURS, runConsigne } from "./consigne-tache";
import { DEVIS_SIGNE } from "./garde-envoi";
import { readPositions, type QuotePosition } from "./positions";
import { DEVIS_CHANGE, ENVOI_A_CONFIRMER } from "./postes";

// Le chemin entier d'une consigne, contre une base en mémoire (aucune base réelle) et une IA doublée (réponse enregistrée,
// aucun appel réel). La bibliothèque de prix (price_items) n'est jamais écrite : la fausse base le vérifie.

type Ligne = Record<string, unknown>;
type Tables = Record<string, Ligne[]>;

function valeur(ligne: Ligne, cle: string): unknown {
  const texte = /^(\w+)->>(\w+)$/.exec(cle);
  if (texte) {
    const v = (ligne[texte[1]] as Ligne | null | undefined)?.[texte[2]];
    return v === undefined || v === null ? null : String(v);
  }
  const json = /^(\w+)->(\w+)$/.exec(cle);
  if (json) return (ligne[json[1]] as Ligne | null | undefined)?.[json[2]] ?? null;
  return ligne[cle];
}

/** Une fausse base : les tables en mémoire, les filtres et les écritures dont se sert le code de la consigne. */
function fausseBase(tables: Tables, panne?: (table: string, sorte: "select" | "update" | "delete", maj: Ligne | null) => boolean) {
  const ecritures: { table: string; sorte: string }[] = [];
  const client = {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let maj: Ligne | null = null;
      let retrait = false;
      let ordre: { cle: string; montant: boolean } | null = null;
      let limite: number | null = null;
      let plage: [number, number] | null = null;
      const lignes = () => (tables[table] ??= []);
      const executer = () => {
        if (panne?.(table, maj ? "update" : retrait ? "delete" : "select", maj)) return { data: null, error: { message: "fetch failed" } };
        let vises = lignes().filter((l) => filtres.every((f) => f(l)));
        if (maj) {
          ecritures.push({ table, sorte: "update" });
          for (const l of vises) Object.assign(l, structuredClone(maj));
        }
        if (retrait) {
          if (table !== "jobs") throw new Error(`suppression inattendue dans ${table}`);
          ecritures.push({ table, sorte: "delete" });
          tables[table] = lignes().filter((l) => !vises.includes(l));
        }
        if (ordre) {
          const { cle, montant } = ordre;
          vises = [...vises].sort((a, b) => (String(a[cle]) < String(b[cle]) ? -1 : 1) * (montant ? 1 : -1));
        }
        if (plage) vises = vises.slice(plage[0], plage[1] + 1);
        if (limite !== null) vises = vises.slice(0, limite);
        return { data: structuredClone(vises), error: null };
      };
      const b = {
        select: () => b,
        update: (v: Ligne) => ((maj = v), b),
        insert: () => {
          throw new Error(`insertion inattendue dans ${table}`);
        },
        delete: () => ((retrait = true), b),
        is: (k: string, v: null) => (filtres.push((l) => (valeur(l, k) ?? null) === v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => valeur(l, k) === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => valeur(l, k) !== v), b),
        in: (k: string, vs: unknown[]) => (filtres.push((l) => vs.includes(valeur(l, k))), b),
        // Seule forme servie : not(cle, "is", null).
        not: (k: string) => (filtres.push((l) => valeur(l, k) !== null), b),
        order: (cle: string, o?: { ascending?: boolean }) => ((ordre ??= { cle, montant: o?.ascending !== false }), b),
        limit: (n: number) => ((limite = n), b),
        range: (a: number, z: number) => ((plage = [a, z]), b),
        maybeSingle: async () => {
          const r = executer();
          return r.error ? r : { data: r.data![0] ?? null, error: null };
        },
        then: (ok: (x: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(executer()).then(ok, ko),
      };
      return b;
    },
  };
  return { client: client as never, ecritures };
}

const C = randomUUID();
const U = randomUUID();
const BIBLIOTHEQUE = [
  { id: "a1", company_id: C, cfc: "222", designation: "Descente EP inox", unit: "m", unit_price: 80 },
  { id: "a2", company_id: C, cfc: "222", designation: "Descente EP zinc", unit: "m", unit_price: 55 },
];
const poste = (designation: string, quantity: number, a: (typeof BIBLIOTHEQUE)[number] | null): QuotePosition => ({
  cfc: "222",
  designation,
  quantity,
  unit: "m",
  matched_item_id: a?.id ?? null,
  item_label: a?.designation ?? null,
  unit_price: a?.unit_price ?? null,
  total: a ? quantity * a.unit_price : null,
  confidence: "haute",
  source: null,
  note: null,
});

function monde(plus: Ligne = {}) {
  const Q = randomUUID();
  const tables: Tables = {
    profiles: [{ id: U }],
    quotes: [
      {
        id: Q,
        company_id: C,
        status: "done",
        version: 3,
        positions: [poste("Descente en inox", 10, BIBLIOTHEQUE[0]), poste("Chéneau en inox", 5, null)],
        total: 800,
        accepted_at: null,
        signed_on_paper_on: null,
        sent_at: null,
        sent_version: null,
        sent_channel: null,
        discount_kind: null,
        discount_value: null,
        cash_discount_percent: null,
        cash_discount_days: null,
        companies: { name: "MS Charpente", cfc_codes: ["222"], activity_description: null },
        ...plus,
      },
    ],
    jobs: [],
    price_items: structuredClone(BIBLIOTHEQUE),
    quote_send_reservations: [],
  };
  // Une panne à poser par un essai (réseau coupé pour une lecture ou une écriture précise).
  const pannes: { f: ((table: string, sorte: "select" | "update" | "delete", maj: Ligne | null) => boolean) | null } = { f: null };
  const base = fausseBase(tables, (t, s, m) => pannes.f?.(t, s, m) ?? false);
  let n = 0;
  // Le lancement : la tâche « quote » de la consigne, en file (startJob crée la même ligne ; jamais déclenchée ici).
  const lancer = async (charge: Ligne, id: string) => {
    tables.jobs.push({ id, type: "quote", status: "queued", payload: structuredClone(charge), result: null, error: null, created_by: U, created_at: new Date(Date.now() - 60_000 + n++ * 1000).toISOString(), started_at: null });
    return id;
  };
  return { Q, tables, base, lancer, pannes, devis: () => tables.quotes[0] };
}

const reponseIA = (brut: unknown): (() => Promise<ReponseDeLIA>) => async () => ({ brut, model: "claude-opus-5-5", usage: { input: 1, output: 1, cacheLu: 0, cacheEcrit: 0 } });
const ZINC = {
  resume: "La descente passe en zinc.",
  question: "",
  non_fait: ["Pas de chéneau en zinc dans votre bibliothèque : son prix est à donner."],
  changements: [
    { action: "modifier", poste: 1, designation: "Descente en zinc", quantite: 0, unite: "", cfc: "", article: "P2", option: "inchange", raison: "Zinc au lieu d'inox." },
    { action: "modifier", poste: 2, designation: "Chéneau en zinc", quantite: 0, unite: "", cfc: "", article: "aucun", option: "inchange", raison: "Zinc au lieu d'inox." },
  ],
};

/** La tâche de la consigne passe, avec la vraie exécution des tâches (executeJob) et l'IA doublée. */
async function preparer(m: ReturnType<typeof monde>, brut: unknown = ZINC) {
  const job = m.tables.jobs.at(-1)!;
  await executeJob(job.id as string, { supabase: m.base.client, proposerConsigne: reponseIA(brut) });
  return job;
}

test("demander : la tâche porte la consigne, la version et l'empreinte ; rien n'est écrit dans le devis", async () => {
  const m = monde();
  const r = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "  Du zinc, pas d'inox.  " }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in r);
  const charge = (m.tables.jobs[0].payload as { quoteId: string; consigne: { texte: string; version: number; empreinte: string } });
  assert.deepEqual([charge.quoteId, charge.consigne.texte, charge.consigne.version, charge.consigne.empreinte.length], [m.Q, "Du zinc, pas d'inox.", 3, 32]);
  assert.equal(m.base.ecritures.length, 0);
  assert.deepEqual(await lireLaConsigneDuDevis(m.base.client, m.Q), { etat: "en_cours", jobId: r.jobId, consigne: "Du zinc, pas d'inox.", portee: { sorte: "devis" }, posteVise: null, depart: null, intention: null, depuis: m.tables.jobs[0].created_at });
  // Une seule consigne à la fois.
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Autre" }, m.lancer, { admin: m.base.client }), { error: CONSIGNE_EN_COURS });
});

test("demander : refusé pour un devis signé, en lecture de plans, vide, changé depuis l'écran, en envoi, ou hors de l'équipe", async () => {
  const essai = async (plus: Ligne, input = { version: 3, consigne: "Du zinc." }, autre?: (m: ReturnType<typeof monde>) => void) => {
    const m = monde(plus);
    autre?.(m);
    const r = await demanderUneProposition(m.base.client, U, m.Q, input, m.lancer, { admin: m.base.client });
    assert.equal(m.tables.jobs.length, 0);
    return r;
  };
  assert.deepEqual(await essai({ accepted_at: "2026-11-20T10:00:00Z" }), { error: DEVIS_SIGNE });
  assert.deepEqual(await essai({ status: "processing" }), { error: LECTURE_EN_COURS });
  assert.deepEqual(await essai({ positions: [] }), { error: DEVIS_VIDE });
  assert.deepEqual(await essai({}, { version: 2, consigne: "Du zinc." }), { error: DEVIS_CHANGE });
  assert.deepEqual(await essai({}, { version: 3, consigne: " " }), { error: "Écrivez ce que l'IA doit changer dans le devis." });
  assert.deepEqual(await essai({}, undefined, (m) => m.tables.quote_send_reservations.push({ quote_id: m.Q })), { error: ENVOI_A_CONFIRMER });
  assert.deepEqual(await essai({}, undefined, (m) => (m.tables.profiles = [])), { error: HORS_EQUIPE });
});

test("proposer, appliquer, puis revenir en arrière : le devis change seulement à « Appliquer », et revient tel qu'il était", async () => {
  const m = monde();
  const avant = structuredClone(m.devis().positions);
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m);
  assert.deepEqual(m.devis().positions, avant);
  assert.equal(m.devis().version, 3);
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "prete");
  assert.equal(lu.devisChange, false);
  assert.deepEqual(lu.proposition.totaux.avant.net, 800);
  assert.deepEqual([lu.proposition.totaux.apres.net, lu.proposition.totaux.apres.missing], [550, 1]);

  const applique = await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId });
  assert.deepEqual(applique, { message: "Changements appliqués au devis.", version: 4 });
  const ecrits = readPositions(m.devis().positions);
  assert.deepEqual(ecrits.map((p) => [p.designation, p.unit_price, p.matched_item_id]), [["Descente en zinc", 55, "a2"], ["Chéneau en zinc", null, null]]);
  assert.equal(m.devis().total, 550);
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: CHANGEMENTS_DEJA_APPLIQUES });
  const apres = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in apres) && apres.etat === "appliquee" && apres.defaisable && apres.version === 4);

  const defait = await defaireUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId });
  assert.deepEqual(defait, { message: "Le devis est revenu comme avant votre demande.", version: 5 });
  assert.deepEqual(m.devis().positions, readPositions(avant));
  assert.equal(m.devis().total, 800);
  const fin = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in fin) && fin.etat === "defaite");
  // La bibliothèque de prix n'a jamais été écrite.
  assert.ok(m.base.ecritures.every((e) => e.table !== "price_items"));
  assert.deepEqual(m.tables.price_items, BIBLIOTHEQUE);
});

test("revenir en arrière : refusé quand le devis a changé depuis « Appliquer »", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m);
  await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId });
  // Un prix donné à la main après la consigne.
  const positions = m.devis().positions as QuotePosition[];
  positions[1] = { ...positions[1], unit_price: 30, total: 150 };
  m.devis().version = 5;
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "appliquee" && !lu.defaisable);
  assert.deepEqual(await defaireUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: DEFAIRE_IMPOSSIBLE });
  assert.equal(m.devis().version, 5);
});

test("devis changé entre la proposition et « Appliquer » (version, ou postes sans nouvelle version) : refusé, rien d'écrit", async () => {
  for (const changer of [
    (q: Ligne) => (q.version = 4),
    // Une question écartée sur un devis chez le client garde la version : l'empreinte des postes le voit.
    (q: Ligne) => ((q.positions as QuotePosition[])[0].note = "Changé à la main"),
  ]) {
    const m = monde();
    const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
    assert.ok("jobId" in d);
    await preparer(m);
    changer(m.devis());
    const avant = structuredClone(m.devis());
    const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
    assert.ok(!("error" in lu) && lu.etat === "prete" && lu.devisChange);
    assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: DEVIS_CHANGE_DEPUIS });
    assert.deepEqual(m.devis(), avant);
  }
});

test("devis changé pendant la préparation : la tâche échoue avec une phrase simple ; lecture de plans lancée : refusée", async () => {
  const m = monde();
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  m.devis().version = 4;
  await preparer(m);
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "echec");
  assert.equal(lu.erreur, DEVIS_CHANGE_PENDANT);
  const m2 = monde({ status: "processing" });
  await assert.rejects(runConsigne(m2.base.client, { quoteId: m2.Q, consigne: { texte: "x", version: 3, empreinte: "e" } }, { demander: reponseIA(ZINC) }), { message: LECTURE_EN_COURS });
});

test("devis chez le client : « Appliquer » demande la confirmation, puis écrit ; devis signé entre-temps : refusé", async () => {
  const m = monde({ sent_at: "2026-11-24T10:00:00Z", sent_version: 3, sent_channel: "email" });
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m);
  const sans = await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId });
  assert.ok("error" in sans && sans.aConfirmer === true);
  assert.match(sans.error, /^Ce devis est chez le client/);
  assert.equal(m.devis().version, 3);
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId, confirmeCorrection: true }), { message: "Changements appliqués au devis.", version: 4 });

  const s = monde();
  const ds = await demanderUneProposition(s.base.client, U, s.Q, { version: 3, consigne: "Du zinc." }, s.lancer, { admin: s.base.client });
  assert.ok("jobId" in ds);
  await preparer(s);
  s.devis().accepted_at = "2026-11-25T11:00:00Z";
  assert.deepEqual(await appliquerUneProposition(s.base.client, s.base.client, s.Q, { jobId: ds.jobId }), { error: DEVIS_SIGNE });
});

test("prix de la bibliothèque changé depuis la proposition : refusé, rien d'écrit", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m);
  m.tables.price_items[1].unit_price = 60;
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: PRIX_CHANGES });
  assert.equal(m.devis().version, 3);
});

test("annuler : la proposition est jetée, le devis ne change pas ; pendant la préparation aussi", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m);
  assert.deepEqual(await annulerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { message: "Proposition annulée : le devis n'a pas changé." });
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "annulee");
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: PROPOSITION_ANNULEE });
  assert.equal(m.devis().version, 3);

  const e = monde();
  const de = await demanderUneProposition(e.base.client, U, e.Q, { version: 3, consigne: "Du zinc." }, e.lancer, { admin: e.base.client });
  assert.ok("jobId" in de);
  // Arrêtée en file (pas encore commencée) : l'IA ne sera jamais appelée, et le message le dit.
  assert.deepEqual(await annulerUneProposition(e.base.client, e.base.client, e.Q, { jobId: de.jobId }), { message: IA_ARRETEE });
  // La tâche passe quand même : elle voit la marque, n'appelle pas l'IA, et sa fin n'est jamais montrée ni applicable.
  let appels = 0;
  const job = e.tables.jobs.at(-1)!;
  await executeJob(job.id as string, { supabase: e.base.client, proposerConsigne: async () => (appels++, reponseIA(ZINC)()) });
  assert.equal(appels, 0);
  assert.equal((job.result as { etat: string }).etat, "annulee");
  const fin = await lireLaConsigneDuDevis(e.base.client, e.Q);
  assert.ok(!("error" in fin) && fin.etat === "annulee");
  assert.deepEqual(await appliquerUneProposition(e.base.client, e.base.client, e.Q, { jobId: de.jobId }), { error: PROPOSITION_ANNULEE });
});

test("question de l'IA, puis réponse qui vaut consigne ; une consigne plus récente remplace l'ancienne proposition", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m, { resume: "", question: "Le chéneau aussi ?", non_fait: [], changements: [] });
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "question" && lu.question === "Le chéneau aussi ?");
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Oui.", suiteDe: randomUUID() }, m.lancer, { admin: m.base.client }), { error: QUESTION_INTROUVABLE });
  const suite = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Oui, le chéneau aussi.", suiteDe: d.jobId }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in suite);
  assert.deepEqual((m.tables.jobs[1].payload as { consigne: { suite: unknown } }).consigne.suite, { consigne: "Du zinc.", question: "Le chéneau aussi ?" });
  await preparer(m);
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: PROPOSITION_REMPLACEE });
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: suite.jobId }), { message: "Changements appliqués au devis.", version: 4 });
});

test("consigne sans effet, réponse qui triche, refus de l'IA : rien à appliquer", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du cuivre." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m, { resume: "Aucun poste en cuivre.", question: "", non_fait: [], changements: [] });
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "sans_effet" && lu.resume === "Aucun poste en cuivre.");

  // Une réponse mal formée : la tâche échoue, rien n'est proposé.
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  await preparer(m, { changements: "tout" });
  const illisible = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in illisible) && illisible.etat === "echec" && illisible.erreur === "Réponse illisible de l'IA : réessayez.");

  // Un refus de l'IA (consigne-ia.ts lève sa phrase) : échec, dit tel quel.
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  const job = m.tables.jobs.at(-1)!;
  await executeJob(job.id as string, {
    supabase: m.base.client,
    proposerConsigne: async () => {
      throw new Error("L'IA a refusé cette consigne : reformulez-la, puis réessayez.");
    },
  });
  const refus = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in refus) && refus.etat === "echec" && refus.erreur.startsWith("L'IA a refusé"));
  assert.equal(m.devis().version, 3);
  assert.ok(m.base.ecritures.every((e) => e.table !== "quotes" && e.table !== "price_items"));
});

test("portée : un poste qui existe, gardée par la tâche et par la réponse à une question ; un changement hors portée n'est jamais écrit", async () => {
  const m = monde();
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "En zinc.", portee: { sorte: "poste", rang: 5 } }, m.lancer, { admin: m.base.client }), {
    error: "Poste introuvable : rechargez la page.",
  });
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "En zinc.", portee: { sorte: "poste", rang: 0 } }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  assert.deepEqual((m.tables.jobs[0].payload as { consigne: { portee: unknown } }).consigne.portee, { sorte: "poste", rang: 0 });
  // L'IA change aussi le chéneau, avec sa raison : un poste lié, proposé après la descente ; un ajout est écarté.
  await preparer(m, {
    ...ZINC,
    changements: [
      ...ZINC.changements,
      { action: "ajouter", poste: 2, designation: "Crochets", quantite: 4, quantite_vient_de: "consigne", unite: "pce", cfc: "", article: "aucun", option: "inchange", raison: "Manquent." },
    ],
  });
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "prete");
  assert.deepEqual(lu.proposition.changements.map((c) => (c.sorte === "modifie" ? [c.rang, c.lie ?? false] : c.sorte)), [[0, false], [1, true]]);
  assert.ok(lu.proposition.nonFait.includes("La demande portait sur le poste 1 : un ajout ou un retrait de poste a été écarté."));
  // Le patron refuse le poste lié : seule la descente change.
  await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId, gardes: [0] });
  assert.deepEqual(readPositions(m.devis().positions).map((p) => p.designation), ["Descente en zinc", "Chéneau en inox"]);

  // La réponse à une question garde la portée de la consigne qui l'a posée ; une portée « ajout seulement » (tâche d'avant, le
  // contrat la lit toujours) : la réponse part sur tout le devis avec l'intention « ajout », sans l'ancienne limite.
  const q = monde();
  const dq = await demanderUneProposition(q.base.client, U, q.Q, { version: 3, consigne: "Ajoute ce qui manque.", portee: { sorte: "ajout" } }, q.lancer, { admin: q.base.client });
  assert.ok("jobId" in dq);
  await preparer(q, { resume: "", question: "Quoi donc ?", non_fait: [], changements: [] });
  await demanderUneProposition(q.base.client, U, q.Q, { version: 3, consigne: "Les crochets.", suiteDe: dq.jobId }, q.lancer, { admin: q.base.client });
  const suite = (q.tables.jobs[1].payload as { consigne: { portee: unknown; intention?: unknown } }).consigne;
  assert.deepEqual([suite.portee, suite.intention], [{ sorte: "devis" }, "ajout"]);
});

test("« Appliquer » avec les changements gardés, la quantité et le prix donnés par le patron ; « Revenir en arrière » rend tout", async () => {
  const m = monde();
  const avant = structuredClone(m.devis().positions);
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc, et ajoute l'échafaudage." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m, {
    ...ZINC,
    changements: [
      ...ZINC.changements,
      { action: "ajouter", poste: 2, designation: "Échafaudage de façade", quantite: 0, quantite_vient_de: "aucune", unite: "m2", cfc: "", article: "aucun", option: "inchange", raison: "Demandé." },
    ],
  });
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "prete");
  assert.equal(lu.proposition.quantitesADonner, 1);
  // Sans la quantité de l'échafaudage : refusé, rien d'écrit.
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), {
    error: "Donnez la quantité de « Échafaudage de façade » avant d'appliquer, ou écartez ce poste.",
  });
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId, gardes: [0, 2], quantites: { "2": "beaucoup" } }), {
    error: "Quantité invalide : indiquez un nombre, par exemple 12.5.",
  });
  assert.equal(m.devis().version, 3);
  // La descente en zinc et l'échafaudage (120 m2 à 14,50 tapés), le chéneau écarté.
  const r = await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId, gardes: [0, 2], quantites: { "2": "120" }, prix: { "2": "14,50" } });
  assert.deepEqual(r, { message: "Changements gardés appliqués au devis.", version: 4 });
  assert.deepEqual(
    readPositions(m.devis().positions).map((p) => [p.designation, p.quantity, p.unit_price]),
    [
      ["Descente en zinc", 10, 55],
      ["Chéneau en inox", 5, null],
      ["Échafaudage de façade", 120, 14.5],
    ],
  );
  assert.equal(m.devis().total, 550 + 1740);
  assert.deepEqual((m.tables.jobs[0].result as { selection: unknown }).selection, { gardes: [0, 2], quantites: { "2": 120 }, prix: { "2": 14.5 } });
  assert.deepEqual(await defaireUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { message: "Le devis est revenu comme avant votre demande.", version: 5 });
  assert.deepEqual(m.devis().positions, readPositions(avant));
  assert.ok(m.base.ecritures.every((e) => e.table !== "price_items"));
});

test("la portée et le poste visé dans chaque état, même relus par un autre appareil : en cours, question (avec ses choix), échec", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "En zinc.", portee: { sorte: "poste", rang: 1 } }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  assert.equal((m.tables.jobs[0].payload as { consigne: { posteVise: string } }).consigne.posteVise, "Chéneau en inox");
  const pourLePoste = { portee: { sorte: "poste", rang: 1 }, posteVise: "Chéneau en inox" };
  const enCours = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in enCours) && enCours.etat === "en_cours");
  assert.deepEqual({ portee: enCours.portee, posteVise: enCours.posteVise }, pourLePoste);
  await preparer(m, { resume: "", question: "Zinc naturel ou prépatiné ?", choix: ["Zinc naturel", "Zinc prépatiné", "zinc naturel", "Zinc à 62.00 le m"], non_fait: [], changements: [] });
  const question = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in question) && question.etat === "question");
  // Les choix contrôlés : sans le doublon, sans le prix.
  assert.deepEqual([question.choix, question.portee, question.posteVise], [["Zinc naturel", "Zinc prépatiné"], pourLePoste.portee, pourLePoste.posteVise]);
  // La réponse touchée garde la portée et le poste de la question.
  const suite = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Zinc naturel", suiteDe: d.jobId }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in suite);
  const charge = (m.tables.jobs[1].payload as { consigne: { portee: unknown; posteVise: unknown } }).consigne;
  assert.deepEqual({ portee: charge.portee, posteVise: charge.posteVise }, pourLePoste);
  const job = m.tables.jobs.at(-1)!;
  await executeJob(job.id as string, {
    supabase: m.base.client,
    proposerConsigne: async () => {
      throw new Error("Erreur du service d'IA (500) : réessayez.");
    },
  });
  const echec = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in echec) && echec.etat === "echec");
  assert.deepEqual({ portee: echec.portee, posteVise: echec.posteVise }, pourLePoste);
  // Une tâche d'avant (sans portée ni poste visé) : tout le devis.
  delete (m.tables.jobs[1].payload as { consigne: Record<string, unknown> }).consigne.portee;
  const ancienne = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in ancienne) && ancienne.etat === "echec");
  assert.deepEqual([ancienne.portee, ancienne.posteVise], [{ sorte: "devis" }, null]);
});

test("« Fermer » un échec ou « rien à changer » : écrit chez le serveur, aucun appareil ne le revoit ; jamais une proposition prête", async () => {
  const m = monde();
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  await preparer(m, { changements: "tout" });
  const echec = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in echec) && echec.etat === "echec");
  assert.deepEqual(await ecarterUneReponse(m.base.client, m.base.client, m.Q, { jobId: echec.jobId }), { message: "Réponse fermée." });
  // Relu par un autre appareil (une autre lecture de la base) : plus d'échec à montrer.
  const relu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in relu) && relu.etat === "annulee" && relu.jobId === echec.jobId);
  assert.equal(typeof (m.tables.jobs[0].payload as { consigne: { ecarteeLe?: string } }).consigne.ecarteeLe, "string");
  // Deux fois : rien de plus à faire.
  assert.deepEqual(await ecarterUneReponse(m.base.client, m.base.client, m.Q, { jobId: echec.jobId }), { message: "Réponse fermée." });

  // « Rien à changer » : pareil.
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du cuivre." }, m.lancer, { admin: m.base.client });
  await preparer(m, { resume: "Aucun poste en cuivre.", question: "", non_fait: [], changements: [] });
  const rien = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in rien) && rien.etat === "sans_effet");
  assert.deepEqual(await ecarterUneReponse(m.base.client, m.base.client, m.Q, { jobId: rien.jobId }), { message: "Réponse fermée." });
  const rienRelu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in rienRelu) && rienRelu.etat === "annulee");

  // Une proposition prête ne se ferme pas ainsi (seul « Annuler » la jette) ; une ancienne tâche non plus.
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m);
  assert.deepEqual(await ecarterUneReponse(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: REPONSE_CHANGEE });
  assert.deepEqual(await ecarterUneReponse(m.base.client, m.base.client, m.Q, { jobId: rien.jobId }), { error: PROPOSITION_REMPLACEE });
  const prete = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in prete) && prete.etat === "prete");

  // Une préparation crue interrompue (plus de 16 minutes), fermée, dont la proposition arrive quand même : elle reste montrée.
  const t = monde();
  const dt = await demanderUneProposition(t.base.client, U, t.Q, { version: 3, consigne: "Du zinc." }, t.lancer, { admin: t.base.client });
  assert.ok("jobId" in dt);
  const plusTard = Date.now() + 20 * 60_000;
  assert.equal(((await lireLaConsigneDuDevis(t.base.client, t.Q, plusTard)) as { etat: string }).etat, "echec");
  assert.deepEqual(await ecarterUneReponse(t.base.client, t.base.client, t.Q, { jobId: dt.jobId }, plusTard), { message: "Réponse fermée." });
  await preparer(t);
  assert.equal(((await lireLaConsigneDuDevis(t.base.client, t.Q)) as { etat: string }).etat, "prete");
  assert.ok(t.base.ecritures.every((e) => e.table !== "quotes" && e.table !== "price_items"));
});

test("après « Appliquer » : l'instant et le nombre des changements appliqués (ceux gardés)", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m);
  const avant = Date.now();
  await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId, gardes: [0] });
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "appliquee");
  assert.equal(lu.nombre, 1);
  assert.ok(lu.appliqueeLe !== null && Date.parse(lu.appliqueeLe) >= avant - 1000 && Date.parse(lu.appliqueeLe) <= Date.now());
  // Une tâche appliquée d'avant (sans l'instant ni la sélection) : tous les changements, sans heure.
  const r = m.tables.jobs[0].result as Record<string, unknown>;
  delete r.appliqueeLe;
  delete r.selection;
  const ancienne = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in ancienne) && ancienne.etat === "appliquee");
  assert.deepEqual([ancienne.nombre, ancienne.appliqueeLe], [2, null]);
});

/** Une consigne demandée puis préparée (IA doublée) ; rend sa tâche. */
async function demanderEtPreparer(m: ReturnType<typeof monde>, brut: unknown = ZINC, input: { consigne?: string; portee?: unknown } = {}) {
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: m.devis().version as number, consigne: input.consigne ?? "Du zinc.", portee: input.portee as never }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d, JSON.stringify(d));
  await preparer(m, brut);
  return d.jobId;
}

test("une option chiffrée qui perd son prix : « Appliquer » refusé sans son prix, rien d'écrit ; avec le prix donné, l'option a son prix", async () => {
  // Le chéneau est une option chiffrée (article de la bibliothèque) ; « en zinc » : pas de chéneau en zinc, l'IA rend « aucun ».
  const m = monde({ positions: [poste("Descente en inox", 10, BIBLIOTHEQUE[0]), { ...poste("Chéneau en inox", 5, BIBLIOTHEQUE[0]), option: true }] });
  const jobId = await demanderEtPreparer(m, {
    resume: "Le chéneau passe en zinc.",
    question: "",
    non_fait: [],
    changements: [{ action: "modifier", poste: 2, designation: "Chéneau en zinc", quantite: 0, unite: "", cfc: "", article: "aucun", option: "inchange", raison: "Zinc." }],
  });
  const avant = structuredClone(m.devis());
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId }), { error: OPTION_SANS_PRIX });
  assert.deepEqual(m.devis(), avant);
  assert.equal((m.tables.jobs[0].result as { etat: string }).etat, "prete");
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId, prix: { "0": "62" } }), { message: "Changements appliqués au devis.", version: 4 });
  const chenal = readPositions(m.devis().positions)[1];
  assert.deepEqual([chenal.designation, chenal.option, chenal.unit_price, chenal.total], ["Chéneau en zinc", true, 62, 310]);
  // Revenir en arrière rend l'option avec son prix de la bibliothèque.
  await defaireUneProposition(m.base.client, m.base.client, m.Q, { jobId });
  assert.deepEqual(readPositions(m.devis().positions)[1].unit_price, 80);
});

test("répondre à une question sur un poste qui a bougé : refusé (« Le poste a changé ») ; au même rang avec le même texte : la réponse part", async () => {
  const QUESTION = { resume: "", question: "Zinc naturel ou prépatiné ?", non_fait: [], changements: [] };
  // La question porte sur le chéneau (poste 2) ; le patron retire la descente (poste 1) et enregistre : le rang 1 n'existe plus.
  const m = monde();
  const jobId = await demanderEtPreparer(m, QUESTION, { consigne: "En zinc.", portee: { sorte: "poste", rang: 1 } });
  m.devis().positions = [poste("Chéneau en inox", 5, null)];
  m.devis().version = 4;
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 4, consigne: "Oui", suiteDe: jobId }, m.lancer, { admin: m.base.client }), { error: POSTE_CHANGE });
  // Un autre poste au même rang (le chéneau retiré, un poste ajouté) : refusé aussi.
  m.devis().positions = [poste("Descente en inox", 10, BIBLIOTHEQUE[0]), poste("Crochets de chéneau", 12, null)];
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 4, consigne: "Oui", suiteDe: jobId }, m.lancer, { admin: m.base.client }), { error: POSTE_CHANGE });
  // Une tâche d'avant, sans le texte du poste : rien ne prouve que c'est le même poste, refusé.
  m.devis().positions = [poste("Descente en inox", 10, BIBLIOTHEQUE[0]), poste("Chéneau en inox", 5, null)];
  const charge = (m.tables.jobs[0].payload as { consigne: Record<string, unknown> }).consigne;
  const vise = charge.posteVise;
  delete charge.posteVise;
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 4, consigne: "Oui", suiteDe: jobId }, m.lancer, { admin: m.base.client }), { error: POSTE_CHANGE });
  assert.equal(m.tables.jobs.length, 1);
  // Le chéneau de nouveau au rang 2 : la réponse part, sur ce poste.
  charge.posteVise = vise;
  const suite = await demanderUneProposition(m.base.client, U, m.Q, { version: 4, consigne: "Naturel", suiteDe: jobId }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in suite);
  assert.deepEqual((m.tables.jobs[1].payload as { consigne: { portee: unknown; posteVise: unknown } }).consigne.posteVise, "Chéneau en inox");
});

test("« Arrêter l'IA » : relue juste avant l'appel, l'IA n'est pas appelée ; appel déjà parti : réponse ignorée, et le message le dit", async () => {
  // La tâche a commencé (elle lit le devis et la bibliothèque) quand le patron arrête : le message ne promet rien sur l'appel.
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  const job = m.tables.jobs[0];
  const chargeLue = structuredClone((job.payload as { consigne: Record<string, unknown> }).consigne);
  job.status = "running";
  assert.deepEqual(await annulerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { message: DEMANDE_ABANDONNEE });
  // La tâche avait lu sa charge avant la marque : elle la relit avant l'appel, et ne l'appelle pas.
  let appels = 0;
  const compter = async () => (appels++, reponseIA(ZINC)());
  const r = await runConsigne(m.base.client, { quoteId: m.Q, consigne: chargeLue as never, jobId: d.jobId }, { demander: compter });
  assert.deepEqual([appels, r.etat], [0, "annulee"]);

  // L'appel est déjà parti quand le patron arrête : la proposition arrive, elle n'est jamais montrée ni applicable.
  const a = monde();
  const da = await demanderUneProposition(a.base.client, U, a.Q, { version: 3, consigne: "Du zinc." }, a.lancer, { admin: a.base.client });
  assert.ok("jobId" in da);
  let message: unknown = null;
  await executeJob(da.jobId, {
    supabase: a.base.client,
    proposerConsigne: async () => {
      appels++;
      message = await annulerUneProposition(a.base.client, a.base.client, a.Q, { jobId: da.jobId });
      return reponseIA(ZINC)();
    },
  });
  assert.equal(appels, 1);
  assert.deepEqual(message, { message: DEMANDE_ABANDONNEE });
  const lu = await lireLaConsigneDuDevis(a.base.client, a.Q);
  assert.ok(!("error" in lu) && lu.etat === "annulee");
  assert.deepEqual(await appliquerUneProposition(a.base.client, a.base.client, a.Q, { jobId: da.jobId }), { error: PROPOSITION_ANNULEE });

  // La marque n'a pas pu être relue (réseau) : dans le doute, l'IA n'est pas appelée ; la tâche échoue avec une phrase simple.
  const p = monde();
  const dp = await demanderUneProposition(p.base.client, U, p.Q, { version: 3, consigne: "Du zinc." }, p.lancer, { admin: p.base.client });
  assert.ok("jobId" in dp);
  const charge = structuredClone((p.tables.jobs[0].payload as { consigne: Record<string, unknown> }).consigne);
  p.pannes.f = (table, sorte) => table === "jobs" && sorte === "select";
  await assert.rejects(runConsigne(p.base.client, { quoteId: p.Q, consigne: charge as never, jobId: dp.jobId }, { demander: compter }), { message: "La proposition n'a pas pu être préparée : réessayez." });
  assert.equal(appels, 1);

  // La tâche venait de rendre sa proposition quand « Arrêter » est parti (lu « en cours ») : la proposition est annulée.
  const f = monde();
  const jf = await demanderEtPreparer(f);
  f.tables.jobs[0].status = "running";
  assert.deepEqual(await annulerUneProposition(f.base.client, f.base.client, f.Q, { jobId: jf }), { message: "Proposition annulée : le devis n'a pas changé." });
  assert.equal((f.tables.jobs[0].result as { etat: string }).etat, "annulee");
});

test("lancement en échec : une phrase en français, la tâche retirée, une nouvelle demande part tout de suite ; une question reste à répondre", async () => {
  const m = monde();
  // startJob crée la tâche, puis la fonction de fond est injoignable.
  const injoignable = async (charge: Ligne, id: string) => {
    await m.lancer(charge, id);
    throw new Error("fetch failed");
  };
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, injoignable, { admin: m.base.client }), { error: LANCEMENT_IMPOSSIBLE });
  assert.equal(m.tables.jobs.length, 0);
  // Refusée par la fonction de fond (startJob a mis la tâche en erreur) : retirée aussi.
  const refusee = async (charge: Ligne, id: string) => {
    await m.lancer(charge, id);
    Object.assign(m.tables.jobs.at(-1)!, { status: "error", error: "Déclenchement impossible (HTTP 502)." });
    throw new Error("Déclenchement de la tâche impossible (502).");
  };
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, refusee, { admin: m.base.client }), { error: LANCEMENT_IMPOSSIBLE });
  assert.equal(m.tables.jobs.length, 0);
  // Pas créée du tout : la même phrase.
  const pasCreee = async () => {
    throw new Error("Impossible de créer la tâche.");
  };
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, pasCreee, { admin: m.base.client }), { error: LANCEMENT_IMPOSSIBLE });
  // Réessayer tout de suite : la demande part (pas de « L'IA prépare déjà… »).
  assert.ok("jobId" in (await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer, { admin: m.base.client })));

  // La réponse à une question dont le lancement échoue : la question redevient la dernière, la réponse peut repartir.
  const q = monde();
  const jq = await demanderEtPreparer(q, { resume: "", question: "Le chéneau aussi ?", non_fait: [], changements: [] });
  const injoignableQ = async (charge: Ligne, id: string) => {
    await q.lancer(charge, id);
    throw new Error("fetch failed");
  };
  assert.deepEqual(await demanderUneProposition(q.base.client, U, q.Q, { version: 3, consigne: "Oui", suiteDe: jq }, injoignableQ, { admin: q.base.client }), { error: LANCEMENT_IMPOSSIBLE });
  const toujours = await lireLaConsigneDuDevis(q.base.client, q.Q);
  assert.ok(!("error" in toujours) && toujours.etat === "question" && toujours.jobId === jq);
  assert.ok("jobId" in (await demanderUneProposition(q.base.client, U, q.Q, { version: 3, consigne: "Oui", suiteDe: jq }, q.lancer, { admin: q.base.client })));

  // La fonction de fond a pris la tâche malgré l'erreur de réseau : la demande est partie, l'écran la suit.
  const s = monde();
  const priseQuandMeme = async (charge: Ligne, id: string) => {
    await s.lancer(charge, id);
    Object.assign(s.tables.jobs.at(-1)!, { status: "running", started_at: new Date().toISOString() });
    throw new Error("fetch failed");
  };
  const r = await demanderUneProposition(s.base.client, U, s.Q, { version: 3, consigne: "Du zinc." }, priseQuandMeme, { admin: s.base.client });
  assert.ok("jobId" in r && r.jobId === s.tables.jobs[0].id);
});

test("« Appliquer » pose sa marque avant d'écrire le devis : une seule écriture de la tâche, avant celle du devis", async () => {
  const m = monde();
  const jobId = await demanderEtPreparer(m);
  const avant = m.base.ecritures.length;
  await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId });
  assert.deepEqual(m.base.ecritures.slice(avant), [{ table: "jobs", sorte: "update" }, { table: "quotes", sorte: "update" }]);
  const r = m.tables.jobs[0].result as { versionEcrite: number; etat: string };
  assert.deepEqual([r.etat, r.versionEcrite, m.devis().version], ["appliquee", 4, 4]);
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "appliquee" && lu.defaisable);
});

test("« Annuler » ici et « Appliquer » ailleurs en même temps : un seul gagne, l'autre le dit ; un second « Appliquer » : « déjà appliqués »", async () => {
  // L'annulation passe la première (écrite juste avant la marque de « Appliquer ») : rien n'est écrit dans le devis.
  const a = monde();
  const ja = await demanderEtPreparer(a);
  a.pannes.f = (table, sorte, maj) => {
    const r = a.tables.jobs[0].result as Ligne;
    if (table === "jobs" && sorte === "update" && (maj?.result as Ligne | undefined)?.etat === "appliquee" && r.etat === "prete") a.tables.jobs[0].result = { ...r, etat: "annulee", annuleeLe: new Date().toISOString() };
    return false;
  };
  assert.deepEqual(await appliquerUneProposition(a.base.client, a.base.client, a.Q, { jobId: ja }), { error: PROPOSITION_ANNULEE });
  assert.equal(a.devis().version, 3);
  assert.ok(a.base.ecritures.every((e) => e.table !== "quotes"));

  // « Appliquer » passe le premier (marque posée juste avant l'écriture de l'annulation) : l'annulation le dit, le devis est écrit
  // et le retour en arrière reste possible.
  const b = monde();
  const jb = await demanderEtPreparer(b);
  let fait = false;
  b.pannes.f = (table, sorte, maj) => {
    if (!fait && table === "jobs" && sorte === "update" && (maj?.result as Ligne | undefined)?.etat === "annulee") {
      fait = true;
      b.tables.jobs[0].result = { ...(b.tables.jobs[0].result as Ligne), etat: "appliquee" };
    }
    return false;
  };
  assert.deepEqual(await annulerUneProposition(b.base.client, b.base.client, b.Q, { jobId: jb }), { error: DEJA_APPLIQUEE_A_DEFAIRE });

  // Deux « Appliquer » en même temps (deux appareils) : un seul écrit, l'autre dit « Ces changements sont déjà appliqués. ».
  const c = monde();
  const jc = await demanderEtPreparer(c);
  const deux = await Promise.all([
    appliquerUneProposition(c.base.client, c.base.client, c.Q, { jobId: jc }),
    appliquerUneProposition(c.base.client, c.base.client, c.Q, { jobId: jc }),
  ]);
  assert.deepEqual(
    deux.map((r) => ("error" in r ? r.error : r.message)).sort(),
    ["Changements appliqués au devis.", CHANGEMENTS_DEJA_APPLIQUES].sort(),
  );
  assert.equal(c.devis().version, 4);
  const lu = await lireLaConsigneDuDevis(c.base.client, c.Q);
  assert.ok(!("error" in lu) && lu.etat === "appliquee" && lu.defaisable);
  // Le second appui, après : la même phrase, jamais « Le devis a été modifié depuis la proposition ».
  assert.deepEqual(await appliquerUneProposition(c.base.client, c.base.client, c.Q, { jobId: jc }), { error: CHANGEMENTS_DEJA_APPLIQUES });
});

test("l'écriture du devis échoue après la marque : la marque est retirée ; retrait coupé aussi : « pas écrits », sans blocage", async () => {
  const m = monde();
  const jobId = await demanderEtPreparer(m);
  m.pannes.f = (table, sorte) => table === "quotes" && sorte === "update";
  const r = await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId });
  assert.ok("error" in r);
  assert.equal(m.devis().version, 3);
  assert.equal((m.tables.jobs[0].result as { etat: string }).etat, "prete");
  // Le réseau revient : « Appliquer » de nouveau, et tout s'écrit.
  m.pannes.f = null;
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId }), { message: "Changements appliqués au devis.", version: 4 });

  // L'écriture du devis et le retrait de la marque coupés : la tâche dit « appliquée », le devis n'a pas bougé.
  const n = monde();
  const jn = await demanderEtPreparer(n);
  n.pannes.f = (table, sorte, maj) => (table === "quotes" && sorte === "update") || (table === "jobs" && sorte === "update" && (maj?.result as Ligne | undefined)?.etat === "prete");
  assert.ok("error" in (await appliquerUneProposition(n.base.client, n.base.client, n.Q, { jobId: jn })));
  n.pannes.f = null;
  assert.equal((n.tables.jobs[0].result as { etat: string }).etat, "appliquee");
  // Juste après : l'écriture se faisait peut-être (rien d'affirmé, pas de retour en arrière).
  const tot = await lireLaConsigneDuDevis(n.base.client, n.Q);
  assert.ok(!("error" in tot) && tot.etat === "appliquee" && !tot.defaisable);
  // Une minute plus tard : la vérité, et rien ne bloque (« Réessayer », « Fermer »).
  const plusTard = Date.now() + ECRITURE_EN_COURS_MS + 1000;
  const lu = await lireLaConsigneDuDevis(n.base.client, n.Q, plusTard);
  assert.ok(!("error" in lu) && lu.etat === "echec" && lu.erreur === PAS_ECRITE);
  assert.deepEqual(await ecarterUneReponse(n.base.client, n.base.client, n.Q, { jobId: jn }, plusTard), { message: "Réponse fermée." });
  assert.ok("jobId" in (await demanderUneProposition(n.base.client, U, n.Q, { version: 3, consigne: "Du zinc." }, n.lancer, { admin: n.base.client, maintenant: plusTard })));
});

test("après une question : la demande de départ gardée dans la tâche de suite ; « Réessayer » garde la question et la demande de départ", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Retirez les plinthes en option." }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in d);
  await preparer(m, { resume: "", question: "Lesquelles ?", non_fait: [], changements: [] });
  const suite = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Les plinthes", suiteDe: d.jobId }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in suite);
  assert.equal((m.tables.jobs[1].payload as { consigne: { depart: string } }).consigne.depart, "Retirez les plinthes en option.");
  // Lue par n'importe quel appareil : la demande de départ, puis la réponse.
  const enCours = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in enCours) && enCours.etat === "en_cours");
  assert.deepEqual([enCours.depart, enCours.consigne], ["Retirez les plinthes en option.", "Les plinthes"]);
  // Une seconde question puis une seconde réponse : la demande de départ reste la première.
  await preparer(m, { resume: "", question: "Toutes les pièces ?", non_fait: [], changements: [] });
  const encore = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Oui", suiteDe: suite.jobId }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in encore);
  const charge2 = (m.tables.jobs[2].payload as { consigne: { depart: string; suite: unknown } }).consigne;
  assert.deepEqual([charge2.depart, charge2.suite], ["Retirez les plinthes en option.", { consigne: "Les plinthes", question: "Toutes les pièces ?" }]);
  // L'IA tombe en panne (ancienne phrase avec son code) : l'écran lit la phrase sans code.
  await executeJob(m.tables.jobs.at(-1)!.id as string, {
    supabase: m.base.client,
    proposerConsigne: async () => {
      throw new Error("Erreur du service d'IA (500) : réessayez.");
    },
  });
  const echec = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in echec) && echec.etat === "echec");
  assert.equal(echec.erreur, "L'IA ne répond pas pour le moment. Votre demande est gardée.");
  assert.equal(echec.depart, "Retirez les plinthes en option.");
  // « Réessayer » (reprise) : la même question et la même demande de départ suivent ; l'IA ne reçoit jamais « Oui » seul.
  const refait = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Oui", reprise: encore.jobId }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in refait);
  const charge3 = (m.tables.jobs[3].payload as { consigne: { depart: string; suite: unknown } }).consigne;
  assert.deepEqual([charge3.depart, charge3.suite], [charge2.depart, charge2.suite]);
  // Une reprise avec un autre texte : une demande neuve, sans question ni demande de départ.
  await executeJob(m.tables.jobs.at(-1)!.id as string, { supabase: m.base.client, proposerConsigne: reponseIA({ resume: "Rien.", question: "", non_fait: [], changements: [] }) });
  const neuve = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Autre chose", reprise: refait.jobId }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in neuve);
  const charge4 = (m.tables.jobs[4].payload as { consigne: Record<string, unknown> }).consigne;
  assert.deepEqual([charge4.depart, charge4.suite], [undefined, undefined]);
  assert.equal(m.devis().version, 3);
});

// ——— Corrections du 25.11.2026 : les entrées font ce que demande le patron ———

test("« Ajouter avec l'IA » : la tâche part sur tout le devis avec l'intention « ajout » ; une modification y donne une proposition", async () => {
  const m = monde();
  const r = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "je veux tout en zinc et non en inox", portee: { sorte: "devis" }, intention: "ajout" }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in r);
  const charge = (m.tables.jobs[0].payload as { consigne: Record<string, unknown> }).consigne;
  assert.deepEqual([charge.portee, charge.intention], [{ sorte: "devis" }, "ajout"]);
  // L'IA reçoit tout le devis et l'indication (jamais une limite) ; sa modification est proposée.
  const vu: { portee?: unknown; intention?: unknown }[] = [];
  await executeJob(m.tables.jobs[0].id as string, {
    supabase: m.base.client,
    proposerConsigne: async (d) => {
      vu.push({ portee: d.portee, intention: d.intention });
      return { brut: ZINC, model: "claude-opus-5-5", usage: { input: 1, output: 1, cacheLu: 0, cacheEcrit: 0 } };
    },
  });
  assert.deepEqual(vu, [{ portee: { sorte: "devis" }, intention: "ajout" }]);
  const e = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in e) && e.etat === "prete");
  assert.deepEqual([e.portee, e.intention, e.proposition.changements.map((c) => c.sorte)], [{ sorte: "devis" }, "ajout", ["modifie", "modifie"]]);
  // Une intention sur un poste : rien n'est gardé.
  const m2 = monde();
  await demanderUneProposition(m2.base.client, U, m2.Q, { version: 3, consigne: "En zinc.", portee: { sorte: "poste", rang: 0 }, intention: "ajout" }, m2.lancer, { admin: m2.base.client });
  assert.equal((m2.tables.jobs[0].payload as { consigne: Record<string, unknown> }).consigne.intention, undefined);
});

test("une ancienne tâche « ajout seulement » restée sans effet : elle se lit toujours, ses phrases passées au filet des mots", async () => {
  const m = monde();
  m.tables.jobs.push({
    id: randomUUID(),
    type: "quote",
    status: "done",
    payload: { quoteId: m.Q, consigne: { texte: "je veux tout en zinc et non en inox", version: 3, empreinte: "e", portee: { sorte: "ajout" } } },
    result: {
      consigne: true,
      etat: "sans_effet",
      resume:
        "La consigne demande de passer en zinc les postes de ferblanterie actuellement en inox. La portée choisie ne permet que d'ajouter des postes, sans modifier ceux qui existent. Je ne propose donc aucun changement.",
      nonFait: [
        "Le passage de l'inox au zinc n'est pas fait, car il faut modifier des postes existants alors que la portée choisie ne permet que des ajouts. Relancez la consigne avec la portée « tout le devis » pour le faire.",
        "Quantité de « Panne de portée libre, sapin » inconnue : donnez-la avant d'appliquer.",
        "Quantité de « Consigne bennes de chantier » inconnue : donnez-la avant d'appliquer.",
      ],
    },
    error: null,
    created_by: U,
    created_at: new Date().toISOString(),
    started_at: null,
  });
  const e = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in e) && e.etat === "sans_effet");
  assert.deepEqual(e.portee, { sorte: "ajout" });
  assert.equal(
    e.resume,
    "Vous demandez de passer en zinc les postes de ferblanterie actuellement en inox. Cette demande était limitée aux ajouts, sans modifier ceux qui existent. Je ne propose donc aucun changement.",
  );
  // Aucune ligne ne disparaît ; les désignations citées entre guillemets restent telles quelles.
  assert.deepEqual(e.nonFait, [
    "Le passage de l'inox au zinc n'est pas fait, car il faut modifier des postes existants alors que cette demande était limitée aux ajouts. Touchez « Changer la demande » : elle partira sur tout le devis pour le faire.",
    "Quantité de « Panne de portée libre, sapin » inconnue : donnez-la avant d'appliquer.",
    "Quantité de « Consigne bennes de chantier » inconnue : donnez-la avant d'appliquer.",
  ]);
  assert.equal(e.depasseLaPortee, false);
  // « Changer la demande » repart sur tout le devis (l'écran l'envoie ainsi) : acceptée, sans la limite d'avant.
  const r = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "je veux tout en zinc et non en inox", portee: { sorte: "devis" } }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in r);
  assert.deepEqual((m.tables.jobs[1].payload as { consigne: { portee: unknown } }).consigne.portee, { sorte: "devis" });
});

test("une réponse neuve n'est jamais nettoyée à la lecture ; une question d'une tâche d'avant « ajout » : la réponse part sur tout le devis", async () => {
  const m = monde();
  const r = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Tout en zinc.", portee: { sorte: "devis" } }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in r);
  await preparer(m, { resume: "Ce changement sort de la portée du poste 4. Le reste est fait.", question: "", non_fait: [], changements: [], depasse_la_portee: false });
  const neuve = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in neuve) && neuve.etat === "sans_effet");
  assert.equal(neuve.resume, "Ce changement sort de la portée du poste 4. Le reste est fait.");
  // Une question laissée par une tâche d'avant, de portée « ajout seulement ».
  const m2 = monde();
  const q = randomUUID();
  m2.tables.jobs.push({
    id: q,
    type: "quote",
    status: "done",
    payload: { quoteId: m2.Q, consigne: { texte: "Il manque les crochets.", version: 3, empreinte: "e", portee: { sorte: "ajout" } } },
    result: { consigne: true, etat: "question", question: "Combien de crochets ?", choix: [], resume: "", nonFait: [] },
    error: null,
    created_by: U,
    created_at: new Date().toISOString(),
    started_at: null,
  });
  const rep = await demanderUneProposition(m2.base.client, U, m2.Q, { version: 3, consigne: "Douze.", suiteDe: q }, m2.lancer, { admin: m2.base.client });
  assert.ok("jobId" in rep);
  const charge = (m2.tables.jobs[1].payload as { consigne: Record<string, unknown> }).consigne;
  assert.deepEqual([charge.portee, charge.intention], [{ sorte: "devis" }, "ajout"]);
});

test("un poste : la demande va au-delà, « Le faire sur tout le devis » relance la même demande sur tout le devis", async () => {
  const m = monde();
  const r = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Tout en zinc.", portee: { sorte: "poste", rang: 0 } }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in r);
  // L'IA ne fait rien sur ce poste et le dit par le champ prévu.
  await preparer(m, { resume: "Votre demande vise tous les postes en inox.", question: "", non_fait: [], changements: [], depasse_la_portee: true });
  const e = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in e) && e.etat === "sans_effet");
  assert.equal(e.depasseLaPortee, true);
  // Le geste du patron : la même demande, sur tout le devis (une nouvelle tâche ; aucune ne part toute seule).
  assert.equal(m.tables.jobs.length, 1);
  const tout = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Tout en zinc.", portee: { sorte: "devis" }, reprise: r.jobId }, m.lancer, { admin: m.base.client });
  assert.ok("jobId" in tout);
  const charge = (m.tables.jobs[1].payload as { consigne: Record<string, unknown> }).consigne;
  assert.deepEqual([charge.texte, charge.portee, charge.posteVise, charge.intention], ["Tout en zinc.", { sorte: "devis" }, undefined, undefined]);
  await preparer(m);
  const apres = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in apres) && apres.etat === "prete");
  assert.equal(apres.proposition.changements.length, 2);
  assert.equal(m.devis().version, 3);
});
