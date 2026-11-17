import assert from "node:assert/strict";
import { test } from "node:test";
import { emailDebutDesTravaux } from "@/quotes/prevenir-client";
import { debutVuDeLEnvoi, OFFRES_DEPOSEES_PORTENT_LE_DEBUT, porteLeDebut, prevenuDeLEnvoi, type EnvoiPourLeDebut } from "./debut-envoi";

const AUJ = "2026-11-17";
const envoi = (extra: Partial<EnvoiPourLeDebut> = {}): EnvoiPourLeDebut => ({
  kind: "prise_de_contact",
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

test("celui qu'on prévient : l'adjudicateur d'une offre ; l'architecte d'une lettre (ou son bureau), sinon le destinataire", () => {
  assert.equal(debutVuDeLEnvoi(envoi({ kind: "offre" }), AUJ)!.qui, "adjudicateur");
  assert.equal(prevenuDeLEnvoi(envoi({ kind: "offre", recipient_kind: "architecte" })), "adjudicateur");
  assert.equal(debutVuDeLEnvoi(envoi({ recipient_kind: "architecte" }), AUJ)!.qui, "architecte");
  // Rien de dit sur le destinataire, un architecte (un bureau) sur le chantier : comme la page de la lettre.
  assert.equal(prevenuDeLEnvoi(envoi({ recipient_kind: null, projects: { architect: "Bureau Atelier 3 SA" } })), "architecte");
  assert.equal(prevenuDeLEnvoi(envoi({ recipient_kind: null, projects: { title: "Villa" } })), "destinataire");
  assert.equal(prevenuDeLEnvoi(envoi({ recipient_kind: "requerant", projects: { architect: "Bureau Atelier 3 SA" } })), "destinataire");
  assert.equal(prevenuDeLEnvoi(envoi({ recipient_kind: "proprietaire" })), "destinataire");
  // Le message commun donne l'adresse : c'est son destinataire qui compte.
  assert.equal(prevenuDeLEnvoi(envoi({ recipient_kind: "requerant", project_contacts: { recipient_email: "a@exemple.ch", recipient_kind: "architecte" } })), "architecte");
  assert.equal(prevenuDeLEnvoi(envoi({ recipient_kind: "architecte", project_contacts: { recipient_email: "r@exemple.ch", recipient_kind: "requerant" } })), "destinataire");
  // Le texte du message ne change pas : il ne dit ni « client » ni « architecte ».
  const corps = new URL(debutVuDeLEnvoi(envoi({ recipient_kind: "architecte" }), AUJ)!.prevenir!).searchParams.get("body")!;
  assert.doesNotMatch(corps, /client|architecte/i);
});

test("une offre déposée et gagnée, jamais partie par l'application : la place est prête, ouverte quand le serveur l'accepte", () => {
  const deposee = envoi({ kind: "offre", status: "pret", depose_le: "2026-11-10T09:00:00.000Z" });
  // Aujourd'hui : l'écriture et les Délais ne lisent qu'un envoi parti ; la carte n'est pas proposée (elle serait refusée).
  assert.equal(OFFRES_DEPOSEES_PORTENT_LE_DEBUT, false);
  assert.equal(porteLeDebut(deposee), false);
  assert.equal(debutVuDeLEnvoi(deposee, AUJ), null);
  // Le réglage ouvert : la carte s'affiche pour l'offre déposée et gagnée, avec l'adjudicateur.
  assert.equal(porteLeDebut(deposee, true), true);
  assert.equal(debutVuDeLEnvoi(deposee, AUJ, true)!.qui, "adjudicateur");
  // Jamais : une lettre « déposée » (le dépôt n'existe que pour une offre), une offre perdue, un membre d'une lettre commune.
  assert.equal(porteLeDebut(envoi({ status: "pret", depose_le: "2026-11-10T09:00:00.000Z" }), true), false);
  assert.equal(porteLeDebut({ ...deposee, outcome: "perdu" }, true), false);
  assert.equal(porteLeDebut({ ...deposee, group_member: true }, true), false);
  assert.equal(porteLeDebut(envoi({ kind: "offre", status: "pret", depose_le: null }), true), false);
  // Partie par l'application : toujours.
  assert.equal(porteLeDebut(envoi({ kind: "offre" })), true);
});
