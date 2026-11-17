import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLANS_NON_RETIRES, retirerPlansRates } from "./plans-rates";

// Les plans d'un envoi raté retirés du dépôt par le serveur ; faux dépôt en mémoire, rien n'est supprimé nulle part.

const C = "11111111-1111-4111-8111-111111111111";
const DOSSIER = `plans/${C}/22222222-2222-4222-8222-222222222222`;

function bases({ utilise = false, retires = null as string[] | null } = {}) {
  const demandes: string[][] = [];
  const supabase = { from: () => { const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: { id: C }, error: null }) }; return b; } } as never;
  const admin = {
    from: () => {
      const b = { select: () => b, eq: () => b, limit: async () => ({ data: utilise ? [{ id: "q1" }] : [], error: null }) };
      return b;
    },
    storage: {
      from: () => ({
        list: async () => ({ data: [{ id: "f1", name: "01-plan.pdf" }, { id: "f2", name: "02-plan.pdf" }, { id: null, name: "sous-dossier" }], error: null }),
        remove: async (chemins: string[]) => (demandes.push(chemins), { data: (retires ?? chemins).map((name) => ({ name })), error: null }),
      }),
    },
  } as never;
  return { supabase, admin, demandes };
}

test("envoi de plans raté : le dossier de l'essai est retiré, et le résultat de la suppression est lu", async () => {
  const b = bases();
  assert.deepEqual(await retirerPlansRates(b.supabase, b.admin, C, DOSSIER), { supprimes: 2 });
  assert.deepEqual(b.demandes, [[`${DOSSIER}/01-plan.pdf`, `${DOSSIER}/02-plan.pdf`]]);
  // Une liste vide en retour : rien n'a été supprimé, c'est dit.
  const vide = bases({ retires: [] });
  const avant = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await retirerPlansRates(vide.supabase, vide.admin, C, DOSSIER), { error: PLANS_NON_RETIRES });
  } finally {
    console.error = avant;
  }
});

test("envoi de plans raté : jamais un dossier dont un devis se sert, ni un chemin qui n'est pas un dossier de plans de l'entreprise", async () => {
  const utilise = bases({ utilise: true });
  assert.deepEqual(await retirerPlansRates(utilise.supabase, utilise.admin, C, DOSSIER), { supprimes: 0 });
  assert.deepEqual(utilise.demandes, []);
  const b = bases();
  for (const chemin of [`plans/${C}`, `plans/autre/22222222-2222-4222-8222-222222222222`, `${DOSSIER}/..`, "prix/x"]) {
    assert.deepEqual(await retirerPlansRates(b.supabase, b.admin, C, chemin), { error: "Dossier de plans illisible." }, chemin);
  }
  assert.deepEqual(b.demandes, []);
  // L'écran ancien l'appelle après un fichier raté ; « Joindre des plans » refusé retire aussi son dossier, sauf l'avertissement.
  const formulaire = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/[id]/devis/quote-form.tsx"), "utf8");
  assert.match(formulaire, /if \(uploadError\) \{[\s\S]{0,200}retirerLesPlansRates\(selected\[0\], folder\)/);
  const jobs = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/jobs-actions.ts"), "utf8");
  assert.match(jobs, /if \(!r\.aConfirmer\) await retirerPlansRates\(supabase, admin, folder\.split\("\/"\)\[1\] \?\? "", folder\);/);
});
