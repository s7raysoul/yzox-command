import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { SaReponse } from "@/app/(app)/(plein-ecran)/chantiers/[id]/sa-reponse";
import { aUnDevisSurCeChantier, lireAvantSigne, lireMontantSigne, phraseSigne } from "./signe";

// « C'est signé » sans devis (lot 8, point 7). Aucune écriture : les actions ne sont pas appelées.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (props: Partial<Parameters<typeof SaReponse>[0]>) =>
  renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: routeur as never },
      createElement(
        PathParamsContext.Provider,
        { value: { id: "p1" } },
        createElement(MessagesProvider, null, createElement(SaReponse, { draftId: "d1", nom: "Charpente", jour: "2026-11-17", relance: null, outcome: "en_attente", note: null, montant: null, ...props })),
      ),
    ),
  ).replace(/&#x27;/g, "'");

test("c'est signé : le montant est facultatif, lu à la suisse ; illisible, refusé", () => {
  assert.deepEqual(lireMontantSigne(""), { montant: null });
  assert.deepEqual(lireMontantSigne("24'500"), { montant: 24500 });
  assert.ok("error" in lireMontantSigne("beaucoup"));
  assert.equal(phraseSigne(24500), "Signé, CHF 24'500.00 HT");
  assert.equal(phraseSigne(null), "Signé");
});

test("c'est signé : « Annuler » ne remet qu'un état d'avant lisible, jamais « gagné »", () => {
  const avant = { outcome: "reponse", outcome_amount: null, next_action_on: "2026-11-20", outcome_updated_at: "2026-11-16T08:00:00.000Z" };
  assert.deepEqual(lireAvantSigne(avant), { ...avant, relancesEcartees: [], relancesProposees: 0, deuxiemeAnnulee: false });
  assert.deepEqual(lireAvantSigne({ ...avant, outcome: null, next_action_on: null, outcome_updated_at: null }), { outcome: null, outcome_amount: null, next_action_on: null, outcome_updated_at: null, relancesEcartees: [], relancesProposees: 0, deuxiemeAnnulee: false });
  // Les jalons d'avant (relecture du lot) : lus quand ils sont là, illisibles, rien n'est remis.
  assert.deepEqual(lireAvantSigne({ ...avant, replied_at: null, quoted_at: "2026-11-10T08:00:00.000Z" }), { ...avant, replied_at: null, quoted_at: "2026-11-10T08:00:00.000Z", relancesEcartees: [], relancesProposees: 0, deuxiemeAnnulee: false });
  assert.equal(lireAvantSigne({ ...avant, replied_at: "hier" }), null);
  assert.equal(lireAvantSigne({ ...avant, relancesEcartees: ["pas-un-id"] }), null);
  assert.equal(lireAvantSigne({ ...avant, outcome: "gagne" }), null);
  assert.equal(lireAvantSigne({ ...avant, next_action_on: "demain" }), null);
  assert.equal(lireAvantSigne("x"), null);
});

test("sa réponse : « C'est signé » proposé sans réponse, et après « Il a répondu » ; signée, la phrase et « Corriger le montant »", () => {
  assert.ok(rendre({}).includes("data-cest-signe"));
  assert.ok(rendre({ outcome: "reponse" }).includes("data-cest-signe"));
  assert.ok(!rendre({ outcome: "perdu" }).includes("data-cest-signe"));
  const signee = rendre({ outcome: "gagne", montant: 24500 });
  assert.ok(signee.includes("Signé, CHF 24'500.00 HT"));
  assert.ok(signee.includes("Corriger le montant"));
  assert.ok(!signee.includes("data-cest-signe"));
});

test("c'est signé : l'action ne mène jamais à l'ancien écran ; son comportement est testé sur un faux client (signe-serveur.test.ts)", () => {
  const action = readFileSync("src/app/(app)/_lettres/signe-actions.ts", "utf8");
  assert.ok(!/redirect\(/.test(action));
  assert.ok(!action.includes("/gagne/"));
  assert.match(action, /noterSigneSur\(supabase, draftId,/);
  assert.match(action, /annulerSigneSur\(supabase, draftId, avantBrut\)/);
});

test("sa réponse : avec un devis de l'entreprise sur ce chantier, pas de « C'est signé » mais la ligne qui mène au devis", () => {
  const page = rendre({ devisHref: "/chantiers/devis/q1" });
  assert.ok(!page.includes("data-cest-signe"));
  assert.ok(page.includes("Un devis existe pour ce chantier : c'est sur le devis qu'on note « Signé »."));
  assert.match(page, /href="\/chantiers\/devis\/q1"/);
  // La règle de l'écran est celle du serveur : un devis de cette entreprise, et d'elle seule.
  assert.equal(aUnDevisSurCeChantier([{ company_id: "c1" }], "c1"), true);
  assert.equal(aUnDevisSurCeChantier([{ company_id: "c2" }], "c1"), false);
});
