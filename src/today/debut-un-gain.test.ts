import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAgendaEvents } from "@/agenda/events";
import { clientLot } from "@/offers/client-lot-essai";
import { debutVuDeLEnvoi, lireDebutDeLEnvoi } from "@/offers/debut-envoi";
import { DEBUT_SUR_LE_DEVIS, porteLeDebutDesTravaux } from "@/offers/envoi-gagne";
import { ecrireDebut } from "./debut-travaux";

// Un gain par chantier et par entreprise : quand l'entreprise a un devis gagné sur le chantier, c'est lui qui porte le début
// des travaux. La lettre (ou l'offre) gagnée de la même entreprise n'a plus de carte, son écriture est refusée et, dès que le
// devis a sa date, la sienne sort des Délais. Faux client, aucune base.

type Ligne = Record<string, unknown>;
const AUJOURDHUI = "2026-11-17";
const ID = "a1a2b3c4-0000-4000-8000-0000000000e1";
const lettre = (plus: Ligne = {}): Ligne => ({
  id: ID,
  kind: "prise_de_contact",
  project_id: "p1",
  company_id: "c1",
  status: "envoye",
  depose_le: null,
  group_member: false,
  outcome: "gagne",
  works_start_on: null,
  recipient_email: "bureau@exemple.invalid",
  recipient_kind: "architecte",
  projects: { title: "(Essai) Villa" },
  companies: { name: "(Essai) Charpente SA", signatory_name: null },
  project_contacts: null,
  ...plus,
});
const devis = (plus: Ligne = {}): Ligne => ({
  id: "d1d2d3d4-0000-4000-8000-0000000000d1",
  project_id: "p1",
  company_id: "c1",
  number: "2026-001",
  title: "(Essai) Charpente",
  accepted_title: null,
  client_name: "(Essai) M. Martin",
  outcome: "gagne",
  works_start_on: null,
  companies: { name: "(Essai) Charpente SA" },
  ...plus,
});

test("devis gagné de l'entreprise sur le chantier : la lettre ne porte plus le début des travaux (ni carte, ni écriture)", async () => {
  assert.equal(porteLeDebutDesTravaux(lettre() as never, { devisGagne: true }), false);
  assert.equal(debutVuDeLEnvoi(lettre() as never, AUJOURDHUI, { devisGagne: true }), null);
  const c = clientLot({ offer_drafts: [lettre({ works_start_on: "2026-12-01" })], quotes: [devis()] });
  assert.equal(await lireDebutDeLEnvoi(c as never, ID, AUJOURDHUI), null, "la carte disparaît de la page du chantier");
  // Fixer, changer, effacer, « Annuler » : tous refusés, avec la phrase qui dit où aller ; la date de la lettre reste.
  for (const [day, remise] of [["2027-01-04", false], [null, false], ["2026-12-01", true]] as const) {
    assert.deepEqual(await ecrireDebut(c as never, "envoi", ID, day, AUJOURDHUI, { remise }), { error: DEBUT_SUR_LE_DEVIS });
  }
  assert.equal(c.tables.offer_drafts[0].works_start_on, "2026-12-01");
  assert.match(DEBUT_SUR_LE_DEVIS, /devis signé/);
  // Le devis, lui, se règle toujours.
  assert.deepEqual(await ecrireDebut(c as never, "devis", String(devis().id), "2027-01-04", AUJOURDHUI), { ok: true });
  assert.equal(c.tables.quotes[0].works_start_on, "2027-01-04");
});

test("une offre déposée gagnée suit la même règle ; un devis perdu, d'une autre entreprise ou d'un autre chantier ne bloque rien", async () => {
  const offre = lettre({ kind: "offre", status: "pret", depose_le: "2026-11-10T09:00:00.000Z" });
  const bloque = clientLot({ offer_drafts: [{ ...offre }], quotes: [devis()] });
  assert.deepEqual(await ecrireDebut(bloque as never, "envoi", ID, "2026-12-01", AUJOURDHUI), { error: DEBUT_SUR_LE_DEVIS });
  assert.equal(await lireDebutDeLEnvoi(bloque as never, ID, AUJOURDHUI), null);
  for (const autre of [{ outcome: "perdu" }, { outcome: "en_attente" }, { company_id: "c2" }, { project_id: "p2" }]) {
    const c = clientLot({ offer_drafts: [lettre()], quotes: [devis(autre)] });
    assert.deepEqual(await ecrireDebut(c as never, "envoi", ID, "2026-12-01", AUJOURDHUI), { ok: true }, JSON.stringify(autre));
    assert.equal(c.tables.offer_drafts[0].works_start_on, "2026-12-01");
    assert.ok(await lireDebutDeLEnvoi(c as never, ID, AUJOURDHUI), `la carte reste : ${JSON.stringify(autre)}`);
  }
});

test("les Délais : jamais deux débuts pour un même gain ; la date de la lettre reste tant que le devis gagné n'a pas la sienne", async () => {
  const debuts = async (quotes: Ligne[]) => {
    const c = clientLot({ offer_drafts: [lettre({ works_start_on: "2026-12-01" })], quotes });
    const evenements = await buildAgendaEvents(c as never, { from: AUJOURDHUI, to: "2027-01-31" }, { companies: Promise.resolve([]) });
    return evenements.filter((e) => e.type === "chantier").map((e) => e.uid.split("@")[0]);
  };
  // Devis gagné sans date : la date de la lettre n'est pas perdue, elle reste seule dans les Délais.
  assert.deepEqual(await debuts([devis()]), [`chantier-envoi-${ID}`]);
  // Le devis gagné a sa date : seule la sienne compte.
  assert.deepEqual(await debuts([devis({ works_start_on: "2027-01-04" })]), [`chantier-devis-${devis().id}`]);
  // Même une date du devis hors de la période lue : la lettre sort quand même (c'est le devis qui porte le début).
  assert.deepEqual(await debuts([devis({ works_start_on: "2027-06-01" })]), []);
  // Un devis perdu, ou d'une autre entreprise : la lettre garde son événement.
  assert.deepEqual(await debuts([devis({ outcome: "perdu", works_start_on: "2027-01-04" })]), [`chantier-envoi-${ID}`]);
  assert.deepEqual((await debuts([devis({ company_id: "c2", works_start_on: "2027-01-04" })])).sort(), [`chantier-devis-${devis().id}`, `chantier-envoi-${ID}`].sort());
});

test("la lecture des devis manque : rien n'est écrit, pas de carte, et le refus ne renvoie pas au devis à tort", async () => {
  const c = clientLot({ offer_drafts: [lettre()] });
  const enChaine: Record<string, unknown> = new Proxy({}, { get: (_t, nom) => (nom === "then" ? (r: (x: unknown) => unknown) => Promise.resolve({ count: null, error: { message: "coupé" } }).then(r) : () => enChaine) });
  const panne = { ...c, from: (t: string) => (t === "quotes" ? enChaine : c.from(t as never)) };
  assert.deepEqual(await ecrireDebut(panne as never, "envoi", ID, "2026-12-01", AUJOURDHUI), { error: "Enregistrement impossible." });
  assert.equal(c.tables.offer_drafts[0].works_start_on, null);
  assert.equal(await lireDebutDeLEnvoi(panne as never, ID, AUJOURDHUI), null);
});
