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
});

test("relecture : sur /suivi, « Gagné » ou « Perdu » avec la relance déjà prévue (la feuille la renvoie toujours) — le geste passe et efface la date", async () => {
  for (const [outcome, ecarte] of [["gagne", false], ["perdu", false], ["gagne", true], ["perdu", true]] as const) {
    const c = monde(lettre({ next_action_on: "2026-11-20" }), ecarte);
    const r = await noterLeSuivi(c as never, "d1", { outcome, outcome_amount: null, outcome_note: null, next_action_on: "2026-11-20" });
    assert.ok("avant" in r, `${outcome} ${ecarte} : ${JSON.stringify(r)}`);
    assert.deepEqual([c.tables.offer_drafts[0].outcome, c.tables.offer_drafts[0].next_action_on], [outcome, null]);
  }
  // Même une date nouvelle avec « Gagné » (changement de résultat) : la date est effacée, le gain se note.
  const nouveau = monde(lettre(), false);
  assert.ok("avant" in (await noterLeSuivi(nouveau as never, "d1", { outcome: "gagne", outcome_amount: null, outcome_note: null, next_action_on: "2026-11-25" })));
  assert.equal(nouveau.tables.offer_drafts[0].next_action_on, null);
  // Une lettre déjà signée : poser une date nouvelle sans changer le résultat est refusé ; renvoyer « Gagné » sans date passe.
  const signee = monde(lettre({ outcome: "gagne" }), false);
  assert.deepEqual(await noterLeSuivi(signee as never, "d1", { outcome: "gagne", outcome_amount: null, outcome_note: null, next_action_on: "2026-11-25" }), { error: RELANCE_SIGNEE });
  assert.ok("avant" in (await noterLeSuivi(signee as never, "d1", { outcome: "gagne", outcome_amount: 1000, outcome_note: null, next_action_on: null })));
  // Chantier écarté, résultat encore ouvert : la date déjà là (renvoyée telle quelle) est effacée, une date nouvelle refusée.
  const ecarte = monde(lettre({ next_action_on: "2026-11-20" }), true);
  assert.ok("avant" in (await noterLeSuivi(ecarte as never, "d1", { outcome: "reponse", outcome_amount: null, outcome_note: null, next_action_on: "2026-11-20" })));
  assert.deepEqual([ecarte.tables.offer_drafts[0].outcome, ecarte.tables.offer_drafts[0].next_action_on], ["reponse", null]);
  assert.deepEqual(await noterLeSuivi(ecarte as never, "d1", { outcome: "reponse", outcome_amount: null, outcome_note: null, next_action_on: "2026-11-27" }), { error: RELANCE_ECARTEE });
});

test("relecture : la nouvelle interface — « C'est signé », « Gagnée », « Perdue » avec une relance prévue passent et effacent la date", async () => {
  const { noterSigneSur } = await import("./signe-serveur");
  const { noterResultatSur } = await import("./resultat-serveur");
  const signe = monde(lettre({ next_action_on: "2026-11-20", companies: { name: "(Essai)", short_name: null } }), false);
  (signe.tables as Record<string, Ligne[]>).quotes = [];
  assert.ok((await noterSigneSur(signe as never, "d1", "")).message);
  assert.deepEqual([signe.tables.offer_drafts[0].outcome, signe.tables.offer_drafts[0].next_action_on], ["gagne", null]);
  for (const outcome of ["gagne", "perdu"] as const) {
    const o = monde(lettre({ kind: "offre", depose_le: "2026-11-10T09:00:00.000Z", next_action_on: "2026-11-20", companies: { name: "(Essai)", short_name: null } }), false);
    assert.ok(!("error" in (await noterResultatSur(o as never, "d1", { outcome, outcome_amount: null, outcome_note: null }))));
    assert.deepEqual([o.tables.offer_drafts[0].outcome, o.tables.offer_drafts[0].next_action_on], [outcome, null]);
  }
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

test("la deuxième lettre par la poste : pas préparée sur un chantier écarté ; postée après l'écart, notée postée sans prochaine relance", async () => {
  const postee = lettre({ channel: "courrier", sent_via: "courrier" });
  const c = monde(postee, true);
  assert.deepEqual(await preparerDeuxiemeLettre(c as never, "d1", new Date("2026-11-17T10:00:00Z")), { error: RELANCE_ECARTEE });
  assert.equal(c.rpcs.filter((r) => r.nom === "relance_postale_preparer").length, 0);
  // Imprimée et postée, puis le chantier écarté avant « Oui, postée » : elle se note postée (elle est partie), sans prochaine
  // relance (la base en pose une, elle est effacée sur la lettre).
  const c2 = clientLot(
    { offer_drafts: [{ ...postee, next_action_on: null }], relances_postales: [{ id: "r1", draft_id: "d1", statut: "preparation", objet: null, texte: "(Essai)", recipient_name: null, recipient_address: null, offer_drafts: { id: "d1", outcome: "en_attente", project_id: "p1", company_id: "c1", companies: {} } }] },
    {
      rpc: (nom) => {
        if (nom === "tri_decision_de") return { data: [{ decision: "ecarter" }], error: null };
        if (nom === "relance_postale_postee") {
          c2.tables.offer_drafts[0].next_action_on = "2026-11-27";
          return { data: { postee_le: "2026-11-17T10:00:00.000Z", prochaine_relance_le: "2026-11-27" }, error: null };
        }
        return { data: null, error: null };
      },
    },
  );
  assert.deepEqual(await relancePostee(c2 as never, "r1", null), { posteeLe: "2026-11-17T10:00:00.000Z", prochaineRelanceLe: null });
  assert.equal(c2.tables.offer_drafts[0].next_action_on, null);
  // Signée entre-temps : refusée (la base l'a annulée).
  const signee = clientLot({ relances_postales: [{ id: "r1", offer_drafts: { id: "d1", outcome: "gagne", project_id: "p1", company_id: "c1" } }] }, { rpc: () => ({ data: [], error: null }) });
  assert.deepEqual(await relancePostee(signee as never, "r1", null), { error: RELANCE_SIGNEE });
});
