import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAgendaEvents } from "@/agenda/events";
import { clientLot } from "@/offers/client-lot-essai";
import { debutVuDeLEnvoi } from "@/offers/debut-envoi";
import { porteLeDebutDesTravaux } from "@/offers/envoi-gagne";
import { ecrireDebut } from "./debut-travaux";

// Le début des travaux d'une offre gagnée qui n'est jamais partie par l'application (déposée sur simap : statut « prêt » ou
// « brouillon », depose_le posé) : la même règle « envoi gagné » (parti OU déposé) pour l'écriture, la carte et les Délais.
// Faux client, aucune base.

type Ligne = Record<string, unknown>;
const AUJOURDHUI = "2026-11-17";
const offre = (plus: Ligne = {}): Ligne => ({
  id: "a1a2b3c4-0000-4000-8000-0000000000f1",
  kind: "offre",
  project_id: "p1",
  company_id: "c1",
  status: "pret",
  depose_le: "2026-11-10T09:00:00.000Z",
  group_member: false,
  outcome: "gagne",
  works_start_on: null,
  recipient_email: null,
  projects: { title: "(Essai) Salle de gym" },
  companies: { name: "(Essai) Charpente SA", signatory_name: null },
  project_contacts: null,
  ...plus,
});
const ID = String(offre().id);

test("offre déposée gagnée (jamais partie) : fixer, changer, effacer, puis « Annuler » remet la date", async () => {
  const c = clientLot({ offer_drafts: [offre()] });
  const o = c.tables.offer_drafts[0];
  assert.deepEqual(await ecrireDebut(c as never, "envoi", ID, "2026-12-01", AUJOURDHUI), { ok: true });
  assert.equal(o.works_start_on, "2026-12-01");
  assert.deepEqual(await ecrireDebut(c as never, "envoi", ID, "2027-01-11", AUJOURDHUI), { ok: true });
  assert.equal(o.works_start_on, "2027-01-11");
  assert.deepEqual(await ecrireDebut(c as never, "envoi", ID, null, AUJOURDHUI), { ok: true });
  assert.equal(o.works_start_on, null);
  // « Annuler » après « Effacer » (la date du jeton, remise seulement si aucune autre n'a été posée).
  assert.deepEqual(await ecrireDebut(c as never, "envoi", ID, "2027-01-11", AUJOURDHUI, { remise: true }), { ok: true });
  assert.equal(o.works_start_on, "2027-01-11");
  // Le statut « brouillon » (déposée sans être passée par « Prêt ») aussi.
  const brouillon = clientLot({ offer_drafts: [offre({ status: "brouillon" })] });
  assert.deepEqual(await ecrireDebut(brouillon as never, "envoi", ID, "2026-12-01", AUJOURDHUI), { ok: true });
});

test("refusé : une offre déposée non gagnée ou perdue, une offre gagnée ni partie ni déposée, la ligne d'un membre d'une lettre commune", async () => {
  for (const plus of [{ outcome: "en_attente" }, { outcome: "perdu" }, { outcome: null }, { depose_le: null }, { group_member: true }]) {
    const c = clientLot({ offer_drafts: [offre(plus)] });
    assert.deepEqual(await ecrireDebut(c as never, "envoi", ID, "2026-12-01", AUJOURDHUI), { error: "Envoi gagné introuvable." }, JSON.stringify(plus));
    assert.equal(c.tables.offer_drafts[0].works_start_on, null);
    assert.equal(porteLeDebutDesTravaux(offre(plus) as never), false, JSON.stringify(plus));
    assert.equal(debutVuDeLEnvoi(offre(plus) as never, AUJOURDHUI), null, "pas de carte");
  }
  // Une lettre partie et signée : comme avant.
  const lettre = clientLot({ offer_drafts: [offre({ kind: "prise_de_contact", status: "envoye", depose_le: null })] });
  assert.deepEqual(await ecrireDebut(lettre as never, "envoi", ID, "2026-12-01", AUJOURDHUI), { ok: true });
});

test("la carte « Début des travaux » s'affiche pour une offre déposée gagnée (porteLeDebutDesTravaux, la règle de l'écriture)", () => {
  assert.equal(porteLeDebutDesTravaux(offre() as never), true);
  const vu = debutVuDeLEnvoi(offre({ works_start_on: "2026-12-01" }) as never, AUJOURDHUI);
  assert.ok(vu && vu.debut === "2026-12-01" && vu.choix.length > 0);
});

test("les Délais (et le calendrier abonné, même lecture) montrent le début des travaux d'une offre déposée gagnée, vers sa page", async () => {
  const c = clientLot({
    offer_drafts: [
      offre({ works_start_on: "2026-12-01" }),
      offre({ id: "o2", works_start_on: "2026-12-02", outcome: "perdu" }),
      offre({ id: "o3", works_start_on: "2026-12-03", depose_le: null }),
      offre({ id: "o4", kind: "prise_de_contact", status: "envoye", depose_le: null, works_start_on: "2026-12-04" }),
    ],
  });
  const evenements = await buildAgendaEvents(c as never, { from: AUJOURDHUI, to: "2027-01-31" }, { companies: Promise.resolve([]) });
  const debuts = evenements.filter((e) => e.type === "chantier").map((e) => [e.date, e.href]);
  assert.deepEqual(debuts, [
    ["2026-12-01", "/chantiers/p1/offre/c1"],
    ["2026-12-04", "/chantiers/p1/lettre/c1"],
  ]);
});
