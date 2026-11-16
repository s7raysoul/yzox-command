import assert from "node:assert/strict";
import { test } from "node:test";
import { joindrePlans } from "./plans-joints";

// Plans joints à un devis existant : fausse base et faux stockage ; la lecture (l'IA) n'est jamais lancée, un faux lanceur
// note seulement l'appel.

const C = "11111111-1111-4111-8111-111111111111";
const Q = "44444444-4444-4444-8444-444444444444";
const DOSSIER = `plans/${C}/22222222-2222-4222-8222-222222222222`;
type Ligne = Record<string, unknown>;

function fausseBase(devis: Ligne, plans: { name: string }[] = [{ name: "01-plan.pdf" }]) {
  return {
    storage: { from: () => ({ list: async () => ({ data: plans.map((p) => ({ ...p, id: p.name, metadata: { size: 1000 } })), error: null }) }) },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const vises = () => (table === "quotes" ? [devis] : []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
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
