import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { arreterLecture, etatDeLaLecture, lireLaLecture, phraseDeLaLecture, reprendreApresEchec } from "./lecture-plans";

// La lecture des plans d'un devis dans la nouvelle interface : où elle en est, l'arrêter, reprendre après un échec. Fausse
// base, faux stockage ; aucun appel à l'IA (rien n'est lancé ici).

const C = "11111111-1111-4111-8111-111111111111";
const Q = "44444444-4444-4444-8444-444444444444";
const DOSSIER = `plans/${C}/22222222-2222-4222-8222-222222222222`;
type Ligne = Record<string, unknown>;

function fausseBase(devis: Ligne) {
  const retires: string[] = [];
  return {
    retires,
    storage: {
      from: () => ({
        list: async () => ({ data: [{ id: "f1", name: "01-plan.pdf" }], error: null }),
        remove: async (chemins: string[]) => (retires.push(...chemins), { data: chemins.map((name) => ({ name })), error: null }),
      }),
    },
    from() {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const vises = () => [devis].filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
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
  };
}
const MAINTENANT = Date.parse("2026-11-17T10:00:00Z");
const devis = (plus: Ligne = {}): Ligne & { status: string; updated_at: string; error: string | null } => ({ id: Q, company_id: C, status: "processing", updated_at: "2026-11-17T09:55:00Z", error: null, plans_folder: DOSSIER, version: 2, ...plus }) as Ligne & { status: string; updated_at: string; error: string | null };

test("où en est la lecture : en cours, interrompue (délai dépassé), échouée, échec de plans joints, aucune", async () => {
  assert.deepEqual(etatDeLaLecture(devis(), MAINTENANT), { etat: "en_cours", depuis: "2026-11-17T09:55:00Z", preparation: false });
  assert.equal(etatDeLaLecture(devis({ updated_at: "2026-11-17T09:00:00Z" }), MAINTENANT).etat, "interrompue");
  assert.deepEqual(etatDeLaLecture(devis({ status: "error", error: "Plans illisibles." }), MAINTENANT), { etat: "echouee", erreur: "Plans illisibles.", preparation: false });
  assert.deepEqual(etatDeLaLecture(devis({ status: "done", error: "Délai dépassé." }), MAINTENANT), { etat: "echec_plans_joints", erreur: "Délai dépassé." });
  assert.deepEqual(etatDeLaLecture(devis({ status: "done" }), MAINTENANT), { etat: "aucune" });
  assert.match(phraseDeLaLecture({ etat: "en_cours", depuis: "x", preparation: false }) ?? "", /^L'IA lit les plans\. Comptez quelques minutes/);
  assert.equal(phraseDeLaLecture({ etat: "echouee", erreur: "Plans illisibles.", preparation: false }), "La lecture des plans a échoué : Plans illisibles. Reprenez le devis pour joindre les plans à nouveau ou taper vos postes.");
  assert.equal(phraseDeLaLecture({ etat: "aucune" }), null);
  const d = devis({ status: "done" });
  assert.deepEqual(await lireLaLecture(fausseBase(d) as never, Q), { etat: "aucune", version: 2 });
});

test("« Arrêter la lecture » : le devis redevient prêt, les plans sont effacés ; rien à arrêter, c'est dit", async () => {
  const d = devis();
  const base = fausseBase(d);
  assert.deepEqual(await arreterLecture(base as never, base as never, Q), { companyId: C });
  assert.deepEqual([d.status, d.plans_folder, d.error], ["done", null, null]);
  assert.deepEqual(base.retires, [`${DOSSIER}/01-plan.pdf`]);
  assert.deepEqual(await arreterLecture(base as never, base as never, Q), { error: "Aucune lecture de plans en cours pour ce devis." });
});

test("reprendre après un échec ou une interruption : prêt de nouveau, rien n'est relu tout seul ; pas pendant une lecture en cours", async () => {
  const echouee = devis({ status: "error", error: "Plans illisibles.", plans_folder: null });
  assert.deepEqual(await reprendreApresEchec(fausseBase(echouee) as never, fausseBase(echouee) as never, Q, MAINTENANT), { companyId: C });
  assert.deepEqual([echouee.status, echouee.error], ["done", null]);
  const interrompue = devis({ updated_at: "2026-11-17T09:00:00Z" });
  const base = fausseBase(interrompue);
  assert.deepEqual(await reprendreApresEchec(base as never, base as never, Q, MAINTENANT), { companyId: C });
  assert.deepEqual([interrompue.status, interrompue.plans_folder], ["done", null]);
  assert.deepEqual(base.retires, [`${DOSSIER}/01-plan.pdf`]);
  assert.match((await reprendreApresEchec(fausseBase(devis()) as never, fausseBase(devis()) as never, Q, MAINTENANT) as { error: string }).error, /en cours/);
  assert.match((await reprendreApresEchec(fausseBase(devis({ status: "done" })) as never, fausseBase(devis({ status: "done" })) as never, Q, MAINTENANT) as { error: string }).error, /pas de lecture à reprendre/);
});

test("« Partir des plans » en un geste : tout est contrôlé avant de créer un devis, puis la même lecture que « Joindre des plans »", () => {
  const actions = readFileSync(join(process.cwd(), "src/app/(app)/_devis/actions.ts"), "utf8");
  const a = actions.slice(actions.indexOf("export async function creerUnDevisSurPlans("), actions.indexOf("export async function suivreLaLecture("));
  const premiereCreation = a.indexOf("creerDevisVide(");
  for (const garde of ["refusHorsEquipe(", "isPlanFolder(ids[0], folder)", "Décrivez les travaux", "ANTHROPIC_API_KEY", "refusBibliothequeVide(", "storePublishedPlan(", "copyDossierPlans(", "listPlans(admin, folder)"]) {
    assert.ok(a.indexOf(garde) > 0 && a.indexOf(garde) < premiereCreation, garde);
  }
  // La bibliothèque est vérifiée avant d'aller chercher le plan du SITN (rien à effacer après un refus).
  assert.ok(a.indexOf("refusBibliothequeVide(") < a.indexOf("storePublishedPlan("));
  // La lecture : lancerLaLectureDuDevisNe (une seule fois, jamais après un arrêt), une copie des plans par entreprise.
  // (L'ordre, toutes les copies avant la première lecture, est testé dans sur-plans.test.ts.)
  assert.match(a, /lancerLaLectureDuDevisNe\(admin, quoteId, dossier, description, /);
  assert.match(a, /copier: \(companyId\) => copierLesPlans\(admin, folder, companyId\)/);
  // La bibliothèque n'est que comptée (jamais écrite), hors des actions.
  assert.doesNotMatch(a, /price_items/);
  const lecture = readFileSync(join(process.cwd(), "src/quotes/lecture-plans.ts"), "utf8");
  assert.doesNotMatch(lecture, /price_items"\)\s*\.(insert|update|upsert|delete)/);
});

test("les entreprises sans prix, à griser d'avance : un compte par entreprise, jamais une écriture ; la même règle que le refus au lancement", async () => {
  const { BIBLIOTHEQUE_VIDE, entreprisesSansPrix, refusBibliothequeVide } = await import("./lecture-plans");
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";
  const C = "33333333-3333-4333-8333-333333333333";
  const gestes: string[] = [];
  const base = {
    from: (table: string) => {
      let id = "";
      const b = {
        select: (_c: string, o: { head?: boolean }) => (gestes.push(`${table} select head=${o?.head}`), b),
        eq: (_k: string, v: string) => ((id = v), b),
        insert: () => assert.fail("jamais d'écriture"),
        update: () => assert.fail("jamais d'écriture"),
        delete: () => assert.fail("jamais d'écriture"),
        then: (r: (x: unknown) => unknown) =>
          Promise.resolve(id === A ? { count: 12, error: null } : id === B ? { count: 0, error: null } : { count: null, error: { message: "base injoignable" } }).then(r),
      };
      return b;
    },
  } as never;
  assert.deepEqual(await entreprisesSansPrix(base, [A, B, C, B, "pas-un-id"]), { vides: [B], illisibles: [C] });
  assert.ok(gestes.every((g) => g === "price_items select head=true"));
  assert.equal(await refusBibliothequeVide(base, [A]), null);
  assert.equal(await refusBibliothequeVide(base, [A, B]), BIBLIOTHEQUE_VIDE);
  // Illisible : l'écran ne grise pas, mais le lancement refuse (on ne lance pas une lecture qui ne chiffrerait peut-être rien).
  assert.equal(await refusBibliothequeVide(base, [C]), BIBLIOTHEQUE_VIDE);
});
