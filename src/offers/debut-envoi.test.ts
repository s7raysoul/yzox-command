import assert from "node:assert/strict";
import { test } from "node:test";
import { emailDebutDesTravaux } from "@/quotes/prevenir-client";
import { debutVuDeLEnvoi, type EnvoiPourLeDebut } from "./debut-envoi";

const AUJ = "2026-11-17";
const envoi = (extra: Partial<EnvoiPourLeDebut> = {}): EnvoiPourLeDebut => ({
  status: "envoye",
  group_member: false,
  outcome: "gagne",
  works_start_on: "2026-11-30",
  recipient_email: "architecte@exemple.ch",
  projects: { title: "Transformation d'une villa" },
  companies: { name: "MS Charpente SA", signatory_name: "Marc Sousa" },
  project_contacts: null,
  ...extra,
});

test("lettre signée ou offre gagnée : la date, les trois lundis, et « Prévenir » au destinataire de l'envoi, le texte de toujours", () => {
  const vu = debutVuDeLEnvoi(envoi(), AUJ)!;
  assert.equal(vu.debut, "2026-11-30");
  assert.equal(vu.choix.length, 3);
  const u = new URL(vu.prevenir!);
  assert.equal(u.protocol, "mailto:");
  assert.equal(u.pathname, "architecte@exemple.ch");
  const attendu = emailDebutDesTravaux({ titre: "Transformation d'une villa", debut: "2026-11-30", aujourdhui: AUJ, entreprise: { name: "MS Charpente SA", signatory_name: "Marc Sousa" } });
  assert.equal(u.searchParams.get("subject"), attendu.objet);
  assert.equal(u.searchParams.get("body"), attendu.message);
});

test("le destinataire, comme l'ancienne page : celui du message commun d'abord, sinon celui de la lettre ; sans adresse sûre, aucun", () => {
  assert.ok(debutVuDeLEnvoi(envoi({ project_contacts: { recipient_email: "commun@exemple.ch" } }), AUJ)!.prevenir!.startsWith("mailto:commun@exemple.ch?"));
  assert.ok(debutVuDeLEnvoi(envoi({ project_contacts: { recipient_email: " " } }), AUJ)!.prevenir!.startsWith("mailto:architecte@exemple.ch?"));
  assert.ok(debutVuDeLEnvoi(envoi({ recipient_email: null }), AUJ)!.prevenir!.startsWith("mailto:?"));
});

test("sans chantier titré : « Projet » (comme l'ancienne page) ; sans signataire : le nom de l'entreprise", () => {
  const u = new URL(debutVuDeLEnvoi(envoi({ projects: null, companies: { name: "MS Charpente SA", signatory_name: null } }), AUJ)!.prevenir!);
  assert.equal(u.searchParams.get("subject"), "Début des travaux : Projet");
  assert.match(u.searchParams.get("body")!, /\nMS Charpente SA$/);
});

test("pas encore fixé : la carte sans lien ; pas gagné, pas parti, membre d'une lettre commune : rien", () => {
  assert.deepEqual(debutVuDeLEnvoi(envoi({ works_start_on: null }), AUJ)!.prevenir, null);
  assert.equal(debutVuDeLEnvoi(envoi({ outcome: "perdu" }), AUJ), null);
  assert.equal(debutVuDeLEnvoi(envoi({ outcome: "reponse" }), AUJ), null);
  assert.equal(debutVuDeLEnvoi(envoi({ status: "pret" }), AUJ), null);
  assert.equal(debutVuDeLEnvoi(envoi({ group_member: true }), AUJ), null);
  assert.equal(debutVuDeLEnvoi(envoi({ companies: null }), AUJ), null);
  assert.equal(debutVuDeLEnvoi(null, AUJ), null);
});
