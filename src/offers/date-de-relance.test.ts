import assert from "node:assert/strict";
import { test } from "node:test";
import { RELANCE_ECARTEE, RELANCE_SIGNEE } from "@/followups/send";
import { noterAppel, noterAppelDeRelance } from "./appel";
import { clientLot } from "./client-lot-essai";
import { preparerDeuxiemeLettre, relancePostee } from "./relance-postale-serveur";
import { noterLeSuivi } from "./suivi-serveur";

// Une date de relance ou de rappel sur un chantier où il n'y a plus de relance à prévoir (gagné, perdu, écarté pour
// l'entreprise) : refusée avec la phrase de la base, sur tous les chemins qui en posent une. Faux client, aucune base.

type Ligne = Record<string, unknown>;
const lettre = (plus: Ligne = {}): Ligne => ({
  id: "d1",
  project_id: "p1",
  company_id: "c1",
  kind: "prise_de_contact",
  status: "envoye",
  channel: "email",
  sent_via: "app",
  sent_at: "2026-11-01T09:00:00.000Z",
  send_error: null,
  group_member: false,
  outcome: "en_attente",
  outcome_note: null,
  next_action_on: null,
  replied_at: null,
  quoted_at: null,
  contact_id: null,
  updated_at: "t1",
  content: { cover_letter: "Madame, Monsieur,\n\n(Essai)" },
  projects: { commune: "Cully" },
  ...plus,
});
const monde = (l: Ligne, ecarte: boolean) =>
  clientLot(
    { offer_drafts: [l], follow_ups: [], relances_postales: [] },
    {
      rpc: (nom) =>
        nom === "tri_decision_de"
          ? { data: ecarte ? [{ decision: "ecarter" }] : [], error: null }
          : nom === "draft_readiness"
            ? { data: [{ sendable: true }], error: null }
            : { data: null, error: null },
    },
  );

test("updateOutcome (noterLeSuivi) : « Relancer le ven. 20 nov. » sur un chantier écarté — refusé, rien n'est écrit ; sans date, permis", async () => {
  const c = monde(lettre(), true);
  assert.deepEqual(await noterLeSuivi(c as never, "d1", { outcome: "en_attente", outcome_amount: null, outcome_note: null, next_action_on: "2026-11-20" }), { error: RELANCE_ECARTEE });
  assert.equal(c.tables.offer_drafts[0].next_action_on, null);
  assert.equal(c.ecritures.length, 0);
  // Sans date (« pas intéressé », une note) : le suivi se note.
  assert.ok("avant" in (await noterLeSuivi(c as never, "d1", { outcome: "perdu", outcome_amount: null, outcome_note: "(Essai)", next_action_on: null })));
  // Pas écarté : la date se pose.
  const ok = monde(lettre(), false);
  assert.ok("avant" in (await noterLeSuivi(ok as never, "d1", { outcome: "en_attente", outcome_amount: null, outcome_note: null, next_action_on: "2026-11-20" })));
  assert.equal(ok.tables.offer_drafts[0].next_action_on, "2026-11-20");
  // Une date avec « Gagné » : il n'y a plus de relance à prévoir.
  assert.deepEqual(await noterLeSuivi(monde(lettre(), false) as never, "d1", { outcome: "gagne", outcome_amount: null, outcome_note: null, next_action_on: "2026-11-20" }), { error: RELANCE_SIGNEE });
});

test("« Personne n'a répondu » et sa date de rappel, l'appel de relance : refusés sur un chantier écarté", async () => {
  const appel = lettre({ channel: "telephone", status: "pret", sent_at: null, sent_via: null });
  const c = monde(appel, true);
  assert.deepEqual(await noterAppel(c as never, "d1", { resultat: "pas_joint" }, "2026-11-17"), { error: RELANCE_ECARTEE });
  assert.deepEqual(await noterAppel(c as never, "d1", { resultat: "rappeler", date: "2026-11-25" }, "2026-11-17"), { error: RELANCE_ECARTEE });
  assert.equal(c.tables.offer_drafts[0].outcome, "en_attente");
  // Pas écarté : « Personne n'a répondu » se note, avec son rappel.
  const ok = monde({ ...appel }, false);
  assert.match((await noterAppel(ok as never, "d1", { resultat: "pas_joint" }, "2026-11-17")).message ?? "", /pas joint/);
  // L'appel de relance d'une lettre partie : le rappel refusé sur un chantier écarté.
  const partie = monde(lettre(), true);
  assert.deepEqual(await noterAppelDeRelance(partie as never, "d1", { resultat: "pas_joint" }, "2026-11-17"), { error: RELANCE_ECARTEE });
  assert.equal(partie.tables.offer_drafts[0].next_action_on, null);
});

test("la deuxième lettre par la poste (elle pose une date de relance) : ni préparée ni dite postée sur un chantier écarté", async () => {
  const postee = lettre({ channel: "courrier", sent_via: "courrier" });
  const c = monde(postee, true);
  assert.deepEqual(await preparerDeuxiemeLettre(c as never, "d1", new Date("2026-11-17T10:00:00Z")), { error: RELANCE_ECARTEE });
  assert.equal(c.rpcs.filter((r) => r.nom === "relance_postale_preparer").length, 0);
  c.tables.relances_postales.push({ id: "r1", draft_id: "d1", statut: "preparation", objet: null, texte: "(Essai)", recipient_name: null, recipient_address: null, offer_drafts: { outcome: "en_attente", project_id: "p1", company_id: "c1", companies: {} } });
  assert.deepEqual(await relancePostee(c as never, "r1", null), { error: RELANCE_ECARTEE });
  assert.equal(c.rpcs.filter((r) => r.nom === "relance_postale_postee").length, 0);
});
