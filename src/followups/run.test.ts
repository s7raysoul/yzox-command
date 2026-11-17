import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { candidateIds, runFollowUps } from "./run";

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

test("A1 : une relance jetée par la base (écartée entre la lecture et l'écriture) n'est pas comptée", async () => {
  const c = monde([lettre("ok")], [], (table) => table !== "follow_ups");
  const m = fauxMatin();
  const r = await avecCle(() => runFollowUps(c as never, m.deps));
  assert.deepEqual([m.redigees.length, "created" in r ? r.created : null, c.tables.follow_ups.length], [1, 0, 0]);
});
