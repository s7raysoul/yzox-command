import assert from "node:assert/strict";
import { test } from "node:test";
import { joindrePlans } from "./plans-joints";

// Plans joints à un devis existant : fausse base et faux stockage ; la lecture (l'IA) n'est jamais lancée, un faux lanceur
// note seulement l'appel.

const C = "11111111-1111-4111-8111-111111111111";
const Q = "44444444-4444-4444-8444-444444444444";
const DOSSIER = `plans/${C}/22222222-2222-4222-8222-222222222222`;
type Ligne = Record<string, unknown>;

function fausseBase(devis: Ligne, plans: { name: string }[] = [{ name: "01-plan.pdf" }], autres: Ligne[] = []) {
  return {
    storage: { from: () => ({ list: async () => ({ data: plans.map((p) => ({ ...p, id: p.name, metadata: { size: 1000 } })), error: null }) }) },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const vises = () => (table === "quotes" ? [devis, ...autres] : []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => l[k] !== v), b),
        limit: () => b,
        is: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        maybeSingle: async () => ({ data: vises()[0] ? { ...vises()[0] } : null, error: null }),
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

const devis = (plus: Ligne = {}): Ligne => ({ id: Q, company_id: C, status: "done", version: 3, description: "", accepted_at: null, sent_at: null, sent_version: null, sent_channel: null, ...plus });

test("joindre des plans : le devis passe « lecture en cours », la lecture est lancée une fois (sans IA ici)", async () => {
  const d = devis();
  const base = fausseBase(d);
  const lances: string[] = [];
  const r = await joindrePlans(base, base, Q, { version: 3, folder: DOSSIER, description: "Pose de faïence (Essai)" }, async (id) => (lances.push(id), {}));
  assert.deepEqual(r, { companyId: C });
  assert.deepEqual(lances, [Q]);
  assert.deepEqual([d.status, d.plans_folder, d.description], ["processing", DOSSIER, "Pose de faïence (Essai)"]);
});

test("joindre des plans : refus en clair, rien n'est lancé", async () => {
  const lancer = async () => assert.fail("rien ne doit être lancé");
  const essai = async (plus: Ligne, input: Ligne = {}) => {
    const base = fausseBase(devis(plus));
    const r = await joindrePlans(base, base, Q, { version: 3, folder: DOSSIER, description: "Travaux (Essai)", ...input }, lancer);
    return "error" in r ? r.error : "";
  };
  assert.match(await essai({ accepted_at: "2026-11-12T10:00:00Z" }), /signé/);
  assert.match(await essai({}, { version: 2 }), /modifié entre-temps/);
  assert.match(await essai({}, { folder: "plans/autre/x" }), /Plans invalides/);
  assert.match(await essai({}, { description: "" }), /Décrivez les travaux/);
  assert.match(await essai({ sent_at: "2026-11-10T10:00:00Z", sent_version: 3, sent_channel: "email" }), /^Ce devis est chez le client/);
  assert.match(await essai({ status: "processing" }), /déjà en cours/);
});

test("joindre des plans : un lancement refusé rend le devis prêt, comme avant", async () => {
  const d = devis();
  const base = fausseBase(d);
  assert.deepEqual(await joindrePlans(base, base, Q, { version: 3, folder: DOSSIER, description: "X (Essai)" }, async () => ({ error: "Clé API Anthropic manquante." })), { error: "Clé API Anthropic manquante." });
  assert.deepEqual([d.status, d.plans_folder], ["done", null]);
});

test("jamais deux lectures pour les mêmes plans : un dossier déjà pris par un autre devis est refusé, rien n'est lancé", async () => {
  const { PLANS_DEJA_LUS } = await import("./plans-joints");
  const d = devis();
  const base = fausseBase(d, undefined, [{ id: "55555555-5555-4555-8555-555555555555", company_id: C, plans_folder: DOSSIER, status: "processing" }]);
  const r = await joindrePlans(base, base, Q, { version: 3, folder: DOSSIER, description: "Travaux (Essai)" }, async () => assert.fail("rien ne doit être lancé"));
  assert.deepEqual(r, { error: PLANS_DEJA_LUS });
  assert.equal(d.status, "done");
});

test("le dossier pris par un autre devis entre la vérification et l'écriture : la base refuse (23505), « déjà en cours de lecture », rien n'est lancé", async () => {
  const { dossierDejaPris, PLANS_DEJA_LUS } = await import("./plans-joints");
  const d = devis();
  const base = fausseBase(d) as unknown as { from: (t: string) => Record<string, unknown>; storage: unknown };
  // L'écriture qui pose plans_folder rencontre l'index unique (comme deux appuis sur deux serveurs) : rien n'est écrit.
  const refus = { code: "23505", message: 'duplicate key value violates unique constraint "quotes_plans_folder_key"' };
  const avecIndex = {
    storage: base.storage,
    from(table: string) {
      const b = base.from(table);
      const update = b.update as (v: Record<string, unknown>) => Record<string, unknown>;
      b.update = (v: Record<string, unknown>) => {
        if (!("plans_folder" in v) || v.plans_folder === null) return update(v);
        const c = { eq: () => c, is: () => c, select: () => c, then: (r: (x: unknown) => unknown) => Promise.resolve({ data: null, error: refus }).then(r) };
        return c;
      };
      return b;
    },
  } as never;
  const r = await joindrePlans(avecIndex, avecIndex, Q, { version: 3, folder: DOSSIER, description: "Travaux (Essai)" }, async () => assert.fail("rien ne doit être lancé"));
  assert.deepEqual(r, { error: PLANS_DEJA_LUS });
  assert.deepEqual([d.status, d.plans_folder], ["done", undefined]);
  // Seulement cet index : une autre violation d'unicité garde la phrase générale.
  assert.equal(dossierDejaPris(refus), true);
  assert.equal(dossierDejaPris({ code: "23505", message: 'duplicate key value violates unique constraint "quotes_number_key"' }), false);
  assert.equal(dossierDejaPris({ code: "23514", message: "quotes_plans_folder_key" }), false);
  assert.equal(dossierDejaPris(null), false);
});

test("devis né en préparation : lancé une seule fois ; jamais après « Arrêter la lecture » ; une préparation ratée passe en échec", async () => {
  const { echouerLaPreparation, enPreparation, lancerLaLectureDuDevisNe, PREPARATION_ARRETEE } = await import("./plans-joints");
  const ne = (plus: Ligne = {}): Ligne => devis({ status: "processing", version: 0, description: "", plans_folder: DOSSIER, ...plus });
  // Lancé : la description posée (la marque tombe), la tâche une fois.
  const d = ne();
  const base = fausseBase(d);
  const lances: string[] = [];
  assert.deepEqual(await lancerLaLectureDuDevisNe(base, Q, DOSSIER, "Faïence (Essai)", async (id) => (lances.push(id), {})), {});
  assert.deepEqual([d.status, d.description, lances], ["processing", "Faïence (Essai)", [Q]]);
  assert.equal(enPreparation(d as { status: string; description: string }), false);
  // Un second lancement : refusé, rien ne part.
  assert.deepEqual(await lancerLaLectureDuDevisNe(base, Q, DOSSIER, "Faïence (Essai)", async (id) => (lances.push(id), {})), { error: PREPARATION_ARRETEE, arretee: true });
  assert.deepEqual(lances, [Q]);
  // Arrêté pendant la préparation (arreterLecture : prêt, dossier libéré) : rien ne part.
  const arrete = ne({ status: "done", plans_folder: null });
  assert.deepEqual(await lancerLaLectureDuDevisNe(fausseBase(arrete), Q, DOSSIER, "X (Essai)", async () => assert.fail("rien ne doit partir")), { error: PREPARATION_ARRETEE, arretee: true });
  assert.equal(arrete.description, "");
  // La tâche refusée : le devis passe en échec de préparation (aucune lecture), le dossier libéré.
  const refuse = ne();
  assert.deepEqual(await lancerLaLectureDuDevisNe(fausseBase(refuse), Q, DOSSIER, "X (Essai)", async () => ({ error: "Clé API Anthropic manquante." })), { error: "Clé API Anthropic manquante." });
  assert.deepEqual([refuse.status, refuse.error, refuse.plans_folder, refuse.description], ["error", "Clé API Anthropic manquante.", null, ""]);
  // Plus de plans à lire : échec de préparation, rien ne part.
  const vide = ne();
  assert.deepEqual(await lancerLaLectureDuDevisNe(fausseBase(vide, []), Q, DOSSIER, "X (Essai)", async () => assert.fail("rien ne doit partir")), { error: "Ajoutez au moins un plan." });
  assert.equal(vide.status, "error");
  // L'échec ne touche qu'un devis encore en préparation pour ce dossier : arrêté, ou déjà lancé, il reste tel quel.
  const lance = ne({ description: "Déjà lancé (Essai)" });
  await echouerLaPreparation(fausseBase(lance), Q, DOSSIER, "x");
  assert.equal(lance.status, "processing");
  const stoppe = ne({ status: "done", plans_folder: null });
  await echouerLaPreparation(fausseBase(stoppe), Q, DOSSIER, "x");
  assert.equal(stoppe.status, "done");
});

test("joindre des plans à un devis en préparation est refusé (« déjà en cours ») : jamais deux lectures pour lui", async () => {
  const d = devis({ status: "processing", version: 0, description: "", plans_folder: DOSSIER });
  const base = fausseBase(d);
  const r = await joindrePlans(base, base, Q, { version: 0, folder: `plans/${C}/33333333-3333-4333-8333-333333333333`, description: "Autre (Essai)" }, async () => assert.fail("rien ne doit être lancé"));
  assert.ok("error" in r);
  assert.match(r.error, /déjà en cours/);
});

test("encore en préparation, et l'arrêt d'un devis né du même dépôt : seulement s'il se prépare encore pour ce dossier", async () => {
  const { arreterLaPreparation, encoreEnPreparation } = await import("./plans-joints");
  const ne = devis({ status: "processing", version: 0, description: "", plans_folder: DOSSIER });
  assert.equal(await encoreEnPreparation(fausseBase(ne), Q, DOSSIER), true);
  assert.equal(await encoreEnPreparation(fausseBase(ne), Q, `plans/${C}/33333333-3333-4333-8333-333333333333`), false);
  assert.equal(await encoreEnPreparation(fausseBase(devis({ status: "processing", description: "Lancé (Essai)", plans_folder: DOSSIER })), Q, DOSSIER), false);
  assert.equal(await encoreEnPreparation(fausseBase(devis({ status: "done", description: "", plans_folder: null })), Q, DOSSIER), false);
  await arreterLaPreparation(fausseBase(ne), Q, DOSSIER);
  assert.deepEqual([ne.status, ne.plans_folder], ["done", null]);
  // Déjà lancé : l'arrêt ne touche rien (sa lecture tourne, « Arrêter la lecture » reste au patron).
  const lance = devis({ status: "processing", description: "Lancé (Essai)", plans_folder: DOSSIER });
  await arreterLaPreparation(fausseBase(lance), Q, DOSSIER);
  assert.equal(lance.status, "processing");
});
