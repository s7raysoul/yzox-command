import assert from "node:assert/strict";
import { test } from "node:test";
import { ARCHITECTE_NE_PLUS_CONTACTER, resolveRecipient } from "@/contacts/resolve";
import { recipientFor } from "@/offers/create";
import { fauxClient } from "@/test/faux-client-architectes";
import { ENVOI_NE_PLUS_CONTACTER, NE_PLUS_CONTACTER_BASE, refusEnvoiNePlusContacter, refusNePlusContacter } from "./ne-plus-contacter";

// « Ne plus contacter », côté application : aucun envoi, aucune adresse proposée vers une fiche marquée. Faux client, adresses
// inventées.

const base = () =>
  fauxClient({
    architects: [
      { id: "m", email: "marque@bureau.invalid", ne_plus_contacter: true },
      { id: "l", email: "libre@bureau.invalid", ne_plus_contacter: false },
    ],
    projects: [
      { id: "pm", architects: { ne_plus_contacter: true } },
      { id: "pl", architects: { ne_plus_contacter: false } },
    ],
  });

test("YZ020 : le message de la base tel quel ; une autre erreur n'est pas la sienne", () => {
  assert.equal(refusNePlusContacter({ code: "YZ020", message: "Message de la base." }), "Message de la base.");
  assert.equal(refusNePlusContacter({ code: "YZ020", message: "" }), NE_PLUS_CONTACTER_BASE);
  assert.equal(refusNePlusContacter({ code: "23505", message: "doublon" }), null);
  assert.equal(refusNePlusContacter(null), null);
});

test("un envoi vers une fiche marquée est refusé : par son adresse (n'importe quel chantier), ou à l'architecte marqué du chantier", async () => {
  const { client } = base();
  // Adresse marquée (majuscules et espaces comme la base).
  assert.equal(await refusEnvoiNePlusContacter(client, { projectId: "pl", kind: "prise_de_contact", recipientKind: "architecte", email: " Marque@Bureau.invalid " }), ENVOI_NE_PLUS_CONTACTER);
  // Architecte du chantier marqué, lettre à l'architecte (ou d'avant, sans sorte) : refusée, même sans adresse (courrier, téléphone).
  assert.equal(await refusEnvoiNePlusContacter(client, { projectId: "pm", kind: "prise_de_contact", recipientKind: "architecte", email: null }), ENVOI_NE_PLUS_CONTACTER);
  assert.equal(await refusEnvoiNePlusContacter(client, { projectId: "pm", kind: "prise_de_contact", recipientKind: null, email: null }), ENVOI_NE_PLUS_CONTACTER);
  // La lettre au requérant du même chantier, ou l'offre à l'adjudicateur : elles partent.
  assert.equal(await refusEnvoiNePlusContacter(client, { projectId: "pm", kind: "prise_de_contact", recipientKind: "requerant", email: null }), null);
  assert.equal(await refusEnvoiNePlusContacter(client, { projectId: "pm", kind: "offre", recipientKind: null, email: "adjudicateur@commune.invalid" }), null);
  // Rien de marqué.
  assert.equal(await refusEnvoiNePlusContacter(client, { projectId: "pl", kind: "prise_de_contact", recipientKind: "architecte", email: "libre@bureau.invalid" }), null);
});

test("création d'une lettre : ni e-mail, ni téléphone, ni courrier proposés vers un architecte marqué ; le requérant reste possible", () => {
  const marque = { email: "marque@bureau.invalid", phone: "026 000 12 34", address: "Rue de l'Essai 1, 1700 Fribourg", ne_plus_contacter: true };
  assert.equal(recipientFor("prise_de_contact", { contact_email: null, architects: marque }), null);
  assert.equal(recipientFor("prise_de_contact", { contact_email: null, architects: { ...marque, ne_plus_contacter: false } }), "marque@bureau.invalid");
  assert.equal(recipientFor("offre", { contact_email: "adjudicateur@commune.invalid", architects: marque }), "adjudicateur@commune.invalid");

  const entree = { source: "fr_fo", architect: "Atelier Essai SA", architectContact: "Rue de l'Essai 1, 1700 Fribourg", applicant: "Jean Essai, Route du Test 2, 1700 Fribourg", owner: null };
  const r = resolveRecipient({ ...entree, architectRecord: marque });
  assert.equal(r.kind, "requerant");
  assert.equal(r.channel, "courrier");
  assert.equal(r.email, null);
  assert.equal(r.phone, null);
  // Sans requérant publié : personne, et la raison.
  const vd = resolveRecipient({ ...entree, source: "vd_camac", applicant: null, architectRecord: marque });
  assert.equal(vd.channel, null);
  assert.equal(vd.name, null);
  assert.equal(vd.missing, ARCHITECTE_NE_PLUS_CONTACTER);
  // Pas marqué : l'e-mail du bureau, comme avant.
  assert.equal(resolveRecipient({ ...entree, architectRecord: { ...marque, ne_plus_contacter: false } }).email, "marque@bureau.invalid");
});

test("page d'un chantier : un architecte marqué n'a plus d'e-mail, de téléphone ni d'adresse affichés ; une phrase le dit", async () => {
  const { coordonneesAMontrer, ARCHITECTE_NE_PLUS_CONTACTER_ECRAN } = await import("@/app/(app)/(plein-ecran)/chantiers/[id]/destinataires");
  const vers = { email: "marque@bureau.invalid", tel: "026 000 12 34", adresse: "Rue de l'Essai 1\n1700 Fribourg" };
  assert.deepEqual(coordonneesAMontrer({ marque: true, message: null, ...vers }), { email: null, tel: null, adresse: null, nePlusContacter: true });
  // Un message commun adressé à l'architecte marqué : masqué aussi.
  const versArchitecte = { recipient_kind: "architecte", recipient_email: "marque@bureau.invalid", recipient_phone: null, recipient_address: null };
  assert.equal(coordonneesAMontrer({ marque: true, message: versArchitecte, ...vers }).email, null);
  // Adressé au requérant : ses coordonnées restent, sans la phrase.
  const versRequerant = { recipient_kind: "requerant", recipient_email: null, recipient_phone: null, recipient_address: "Route du Test 2\n1700 Fribourg" };
  assert.deepEqual(coordonneesAMontrer({ marque: true, message: versRequerant, ...vers }), { email: null, tel: null, adresse: "Route du Test 2\n1700 Fribourg", nePlusContacter: false });
  // Pas marqué : tout, comme avant.
  assert.deepEqual(coordonneesAMontrer({ marque: false, message: null, ...vers }), { ...vers, nePlusContacter: false });
  assert.match(ARCHITECTE_NE_PLUS_CONTACTER_ECRAN, /ne plus être contacté/);
});

test("début des travaux : pas de lien « Prévenir l'architecte » vers un architecte marqué", async () => {
  const { debutVuDeLEnvoi } = await import("@/offers/debut-envoi");
  const envoi = (marque: boolean) => ({
    kind: "prise_de_contact",
    status: "envoye",
    group_member: false,
    outcome: "gagne",
    works_start_on: "2026-12-20",
    recipient_email: "marque@bureau.invalid",
    recipient_kind: "architecte",
    projects: { architect: "Atelier Essai SA", title: "Villa", architects: { ne_plus_contacter: marque } },
    companies: { name: "Entreprise Essai SA", signatory_name: null },
    project_contacts: null,
  });
  assert.equal(debutVuDeLEnvoi(envoi(true), "2026-12-04")?.prevenir, null);
  assert.ok(debutVuDeLEnvoi(envoi(false), "2026-12-04")?.prevenir);
});

test("liens d'appel et de messagerie : masqués pour une lettre à l'architecte marqué, gardés pour le requérant", async () => {
  const { versArchitecteMarque } = await import("@/app/(app)/(plein-ecran)/chantiers/[id]/destinataires");
  assert.equal(versArchitecteMarque(true, "architecte"), true);
  assert.equal(versArchitecteMarque(true, null), true, "une lettre d'avant la v4.0, sans sorte");
  assert.equal(versArchitecteMarque(true, "requerant"), false);
  assert.equal(versArchitecteMarque(false, "architecte"), false);
  assert.equal(versArchitecteMarque(null, "architecte"), false);
});

test("« Qui contacter » : une lettre ou un appel vers l'architecte marqué ne montre plus son numéro ni son adresse", async () => {
  const { commentPart, LETTRE_ARCHITECTE_MARQUE } = await import("@/app/(app)/(plein-ecran)/chantiers/[id]/destinataires");
  const appel = { company_id: "c1", status: "envoye", channel: "telephone", recipient_kind: "architecte", recipient_name: "Atelier Essai SA", recipient_address: null, recipient_phone: "026 000 12 34", recipient_email: null };
  const r = commentPart(appel, { architecteMarque: true });
  assert.equal(r?.texte, LETTRE_ARCHITECTE_MARQUE);
  assert.equal(r?.detail, null);
  assert.doesNotMatch(JSON.stringify(r), /026|essai\.invalid/);
  const mail = { ...appel, channel: "email", recipient_phone: null, recipient_email: "info@essai.invalid" };
  assert.equal(commentPart(mail, { architecteMarque: true })?.texte, LETTRE_ARCHITECTE_MARQUE);
  // Pas marqué : comme avant ; au requérant : comme avant.
  assert.equal(commentPart(appel)?.texte, "Par téléphone : 026 000 12 34");
  assert.equal(commentPart({ ...appel, recipient_kind: "requerant" }, { architecteMarque: true })?.texte, "Par téléphone : 026 000 12 34");
});

test("recherche générale : l'adresse d'une fiche marquée ne s'écrit pas dans le détail d'un résultat", async () => {
  const { sansAdressesMarquees, masquerLesAdresses, ADRESSE_MASQUEE } = await import("./ne-plus-contacter");
  const marquees = new Set(["marque@bureau.invalid"]);
  assert.equal(masquerLesAdresses("Rue A 1, 1700 Fribourg · Marque@Bureau.invalid", marquees), `Rue A 1, 1700 Fribourg · ${ADRESSE_MASQUEE}`);
  assert.equal(masquerLesAdresses("Fribourg · libre@bureau.invalid", marquees), "Fribourg · libre@bureau.invalid");
  const { client } = base();
  const lignes = await sansAdressesMarquees(client, [{ detail: "Marly · marque@bureau.invalid" }, { detail: "Marly · libre@bureau.invalid" }, { detail: null }]);
  assert.deepEqual(lignes.map((l) => l.detail), [`Marly · ${ADRESSE_MASQUEE}`, "Marly · libre@bureau.invalid", null]);
});
