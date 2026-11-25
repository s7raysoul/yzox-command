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
  PROPOSITION_ANNULEE,
  PROPOSITION_DEJA_APPLIQUEE,
  PROPOSITION_REMPLACEE,
  QUESTION_INTROUVABLE,
  REPONSE_CHANGEE,
} from "./consigne-serveur";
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
function fausseBase(tables: Tables) {
  const ecritures: { table: string; sorte: string }[] = [];
  const client = {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let maj: Ligne | null = null;
      let ordre: { cle: string; montant: boolean } | null = null;
      let limite: number | null = null;
      let plage: [number, number] | null = null;
      const lignes = () => (tables[table] ??= []);
      const executer = () => {
        let vises = lignes().filter((l) => filtres.every((f) => f(l)));
        if (maj) {
          ecritures.push({ table, sorte: "update" });
          for (const l of vises) Object.assign(l, structuredClone(maj));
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
        delete: () => {
          throw new Error(`suppression inattendue dans ${table}`);
        },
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
          return { data: r.data[0] ?? null, error: null };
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
  const base = fausseBase(tables);
  let n = 0;
  // Le lancement : la tâche « quote » de la consigne, en file (startJob crée la même ligne ; jamais déclenchée ici).
  const lancer = async (charge: Ligne) => {
    const id = randomUUID();
    tables.jobs.push({ id, type: "quote", status: "queued", payload: structuredClone(charge), result: null, error: null, created_by: U, created_at: new Date(Date.now() - 60_000 + n++ * 1000).toISOString(), started_at: null });
    return id;
  };
  return { Q, tables, base, lancer, devis: () => tables.quotes[0] };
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
  const r = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "  Du zinc, pas d'inox.  " }, m.lancer);
  assert.ok("jobId" in r);
  const charge = (m.tables.jobs[0].payload as { quoteId: string; consigne: { texte: string; version: number; empreinte: string } });
  assert.deepEqual([charge.quoteId, charge.consigne.texte, charge.consigne.version, charge.consigne.empreinte.length], [m.Q, "Du zinc, pas d'inox.", 3, 32]);
  assert.equal(m.base.ecritures.length, 0);
  assert.deepEqual(await lireLaConsigneDuDevis(m.base.client, m.Q), { etat: "en_cours", jobId: r.jobId, consigne: "Du zinc, pas d'inox.", portee: { sorte: "devis" }, posteVise: null, depuis: m.tables.jobs[0].created_at });
  // Une seule consigne à la fois.
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Autre" }, m.lancer), { error: CONSIGNE_EN_COURS });
});

test("demander : refusé pour un devis signé, en lecture de plans, vide, changé depuis l'écran, en envoi, ou hors de l'équipe", async () => {
  const essai = async (plus: Ligne, input = { version: 3, consigne: "Du zinc." }, autre?: (m: ReturnType<typeof monde>) => void) => {
    const m = monde(plus);
    autre?.(m);
    const r = await demanderUneProposition(m.base.client, U, m.Q, input, m.lancer);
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
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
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
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: PROPOSITION_DEJA_APPLIQUEE });
  const apres = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in apres) && apres.etat === "appliquee" && apres.defaisable && apres.version === 4);

  const defait = await defaireUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId });
  assert.deepEqual(defait, { message: "Le devis est revenu comme avant la consigne.", version: 5 });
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
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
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
    const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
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
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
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
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
  assert.ok("jobId" in d);
  await preparer(m);
  const sans = await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId });
  assert.ok("error" in sans && sans.aConfirmer === true);
  assert.match(sans.error, /^Ce devis est chez le client/);
  assert.equal(m.devis().version, 3);
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId, confirmeCorrection: true }), { message: "Changements appliqués au devis.", version: 4 });

  const s = monde();
  const ds = await demanderUneProposition(s.base.client, U, s.Q, { version: 3, consigne: "Du zinc." }, s.lancer);
  assert.ok("jobId" in ds);
  await preparer(s);
  s.devis().accepted_at = "2026-11-25T11:00:00Z";
  assert.deepEqual(await appliquerUneProposition(s.base.client, s.base.client, s.Q, { jobId: ds.jobId }), { error: DEVIS_SIGNE });
});

test("prix de la bibliothèque changé depuis la proposition : refusé, rien d'écrit", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
  assert.ok("jobId" in d);
  await preparer(m);
  m.tables.price_items[1].unit_price = 60;
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: PRIX_CHANGES });
  assert.equal(m.devis().version, 3);
});

test("annuler : la proposition est jetée, le devis ne change pas ; pendant la préparation aussi", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
  assert.ok("jobId" in d);
  await preparer(m);
  assert.deepEqual(await annulerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { message: "Proposition annulée : le devis n'a pas changé." });
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "annulee");
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: PROPOSITION_ANNULEE });
  assert.equal(m.devis().version, 3);

  const e = monde();
  const de = await demanderUneProposition(e.base.client, U, e.Q, { version: 3, consigne: "Du zinc." }, e.lancer);
  assert.ok("jobId" in de);
  assert.deepEqual(await annulerUneProposition(e.base.client, e.base.client, e.Q, { jobId: de.jobId }), { message: "Proposition annulée : le devis n'a pas changé." });
  // La tâche finit quand même : sa proposition n'est jamais montrée ni applicable.
  await preparer(e);
  const fin = await lireLaConsigneDuDevis(e.base.client, e.Q);
  assert.ok(!("error" in fin) && fin.etat === "annulee");
  assert.deepEqual(await appliquerUneProposition(e.base.client, e.base.client, e.Q, { jobId: de.jobId }), { error: PROPOSITION_ANNULEE });
});

test("question de l'IA, puis réponse qui vaut consigne ; une consigne plus récente remplace l'ancienne proposition", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
  assert.ok("jobId" in d);
  await preparer(m, { resume: "", question: "Le chéneau aussi ?", non_fait: [], changements: [] });
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "question" && lu.question === "Le chéneau aussi ?");
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Oui.", suiteDe: randomUUID() }, m.lancer), { error: QUESTION_INTROUVABLE });
  const suite = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Oui, le chéneau aussi.", suiteDe: d.jobId }, m.lancer);
  assert.ok("jobId" in suite);
  assert.deepEqual((m.tables.jobs[1].payload as { consigne: { suite: unknown } }).consigne.suite, { consigne: "Du zinc.", question: "Le chéneau aussi ?" });
  await preparer(m);
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: PROPOSITION_REMPLACEE });
  assert.deepEqual(await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: suite.jobId }), { message: "Changements appliqués au devis.", version: 4 });
});

test("consigne sans effet, réponse qui triche, refus de l'IA : rien à appliquer", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du cuivre." }, m.lancer);
  assert.ok("jobId" in d);
  await preparer(m, { resume: "Aucun poste en cuivre.", question: "", non_fait: [], changements: [] });
  const lu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in lu) && lu.etat === "sans_effet" && lu.resume === "Aucun poste en cuivre.");

  // Une réponse mal formée : la tâche échoue, rien n'est proposé.
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
  await preparer(m, { changements: "tout" });
  const illisible = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in illisible) && illisible.etat === "echec" && illisible.erreur === "Réponse illisible de l'IA : réessayez.");

  // Un refus de l'IA (consigne-ia.ts lève sa phrase) : échec, dit tel quel.
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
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
  assert.deepEqual(await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "En zinc.", portee: { sorte: "poste", rang: 5 } }, m.lancer), {
    error: "Poste introuvable : rechargez la page.",
  });
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "En zinc.", portee: { sorte: "poste", rang: 0 } }, m.lancer);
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
  assert.ok(lu.proposition.nonFait.includes("La consigne portait sur le poste 1 : un ajout ou un retrait de poste a été écarté."));
  // Le patron refuse le poste lié : seule la descente change.
  await appliquerUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId, gardes: [0] });
  assert.deepEqual(readPositions(m.devis().positions).map((p) => p.designation), ["Descente en zinc", "Chéneau en inox"]);

  // La réponse à une question garde la portée de la consigne qui l'a posée.
  const q = monde();
  const dq = await demanderUneProposition(q.base.client, U, q.Q, { version: 3, consigne: "Ajoute ce qui manque.", portee: { sorte: "ajout" } }, q.lancer);
  assert.ok("jobId" in dq);
  await preparer(q, { resume: "", question: "Quoi donc ?", non_fait: [], changements: [] });
  await demanderUneProposition(q.base.client, U, q.Q, { version: 3, consigne: "Les crochets.", suiteDe: dq.jobId }, q.lancer);
  assert.deepEqual((q.tables.jobs[1].payload as { consigne: { portee: unknown } }).consigne.portee, { sorte: "ajout" });
});

test("« Appliquer » avec les changements gardés, la quantité et le prix donnés par le patron ; « Revenir en arrière » rend tout", async () => {
  const m = monde();
  const avant = structuredClone(m.devis().positions);
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc, et ajoute l'échafaudage." }, m.lancer);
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
  assert.deepEqual(await defaireUneProposition(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { message: "Le devis est revenu comme avant la consigne.", version: 5 });
  assert.deepEqual(m.devis().positions, readPositions(avant));
  assert.ok(m.base.ecritures.every((e) => e.table !== "price_items"));
});

test("la portée et le poste visé dans chaque état, même relus par un autre appareil : en cours, question (avec ses choix), échec", async () => {
  const m = monde();
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "En zinc.", portee: { sorte: "poste", rang: 1 } }, m.lancer);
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
  const suite = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Zinc naturel", suiteDe: d.jobId }, m.lancer);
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
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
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
  await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du cuivre." }, m.lancer);
  await preparer(m, { resume: "Aucun poste en cuivre.", question: "", non_fait: [], changements: [] });
  const rien = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in rien) && rien.etat === "sans_effet");
  assert.deepEqual(await ecarterUneReponse(m.base.client, m.base.client, m.Q, { jobId: rien.jobId }), { message: "Réponse fermée." });
  const rienRelu = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in rienRelu) && rienRelu.etat === "annulee");

  // Une proposition prête ne se ferme pas ainsi (seul « Annuler » la jette) ; une ancienne tâche non plus.
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
  assert.ok("jobId" in d);
  await preparer(m);
  assert.deepEqual(await ecarterUneReponse(m.base.client, m.base.client, m.Q, { jobId: d.jobId }), { error: REPONSE_CHANGEE });
  assert.deepEqual(await ecarterUneReponse(m.base.client, m.base.client, m.Q, { jobId: rien.jobId }), { error: PROPOSITION_REMPLACEE });
  const prete = await lireLaConsigneDuDevis(m.base.client, m.Q);
  assert.ok(!("error" in prete) && prete.etat === "prete");

  // Une préparation crue interrompue (plus de 16 minutes), fermée, dont la proposition arrive quand même : elle reste montrée.
  const t = monde();
  const dt = await demanderUneProposition(t.base.client, U, t.Q, { version: 3, consigne: "Du zinc." }, t.lancer);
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
  const d = await demanderUneProposition(m.base.client, U, m.Q, { version: 3, consigne: "Du zinc." }, m.lancer);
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
