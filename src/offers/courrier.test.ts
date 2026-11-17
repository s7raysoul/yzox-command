import assert from "node:assert/strict";
import { test } from "node:test";
import { mettreAuCourrier, noterPostee, retirerDuCourrier } from "./courrier";

// Les lettres par entreprise par la poste dans « Courrier à poster », avec un faux client : aucune base, aucun envoi.
// Noms et adresses inventés, marqués « (Essai) ».

type Ligne = Record<string, unknown>;
type Tables = Record<string, Ligne[]>;

let ecritures: Ligne[] = [];

function fauxClient(tables: Tables, readiness: Partial<Ligne> = {}, { echecEcriture = false } = {}) {
  ecritures = [];
  const client = {
    rpc: (nom: string) => {
      assert.equal(nom, "draft_readiness");
      const ligne = {
        draft_id: "d1",
        kind: "prise_de_contact",
        // Une lettre par la poste n'a pas d'e-mail : draft_readiness la dit « sans destinataire », ce qui ne compte pas ici.
        missing_recipient: true,
        placeholders: 0,
        empty_text: false,
        window_closed_on: null,
        common_message: false,
        sendable: false,
        ...readiness,
      };
      return Promise.resolve({ data: [ligne], error: null });
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const lignes = () => (tables[table] ??= []);
      const b = {
        select: () => b,
        limit: () => b,
        eq: (c: string, v: unknown) => (filtres.push((l) => l[c] === v), b),
        is: (c: string, v: unknown) => (filtres.push((l) => (l[c] ?? null) === v), b),
        in: (c: string, v: unknown[]) => (filtres.push((l) => v.includes(l[c])), b),
        contains: (c: string, v: unknown[]) => (filtres.push((l) => v.every((x) => (l[c] as unknown[] | undefined)?.includes(x))), b),
        update: (v: Ligne) => ((valeurs = v), b),
        maybeSingle: () => {
          const l = lignes().find((x) => filtres.every((f) => f(x)));
          return Promise.resolve({ data: l ? { ...l } : null, error: null });
        },
        then(resoudre: (r: { data: Ligne[] | null; error: { message: string } | null }) => unknown) {
          if (valeurs) ecritures.push(valeurs);
          if (valeurs && echecEcriture) return Promise.resolve({ data: null, error: { message: "panne" } }).then(resoudre);
          const vises = lignes().filter((l) => filtres.every((f) => f(l)));
          if (valeurs) for (const l of vises) Object.assign(l, valeurs);
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return client as never;
}

const lettre = (autre: Ligne = {}): Tables => ({
  offer_drafts: [
    {
      id: "d1",
      project_id: "p1",
      company_id: "c1",
      kind: "prise_de_contact",
      status: "brouillon",
      channel: "courrier",
      recipient_name: "(Essai) Requérant",
      recipient_address: "(Essai) Route 1\n1700 Fribourg",
      recipient_email: null,
      sent_at: null,
      send_error: null,
      sent_via: null,
      outcome: null,
      next_action_on: null,
      content: { cover_letter: "Madame, Monsieur,\n\nNous vous proposons nos services." },
      ...autre,
    },
  ],
  project_contacts: [],
  // La carte de l'entreprise : l'en-tête et la signature de la lettre viennent d'elle (S3).
  companies: [{ id: "c1", name: "(Essai) Entreprise", address: "(Essai) Rue de l'Essai 1\n1700 Fribourg", phone: "026 000 00 00", email: "essai@example.invalid", signatory_name: "(Essai) Jean", signatory_role: "Directeur (Essai)" }],
});

test("S3 : carte sans adresse ni signataire : la lettre ne va pas au courrier, le refus dit ce qui manque et renvoie à la carte", async () => {
  for (const [carte, erreur] of [
    [{ address: null }, "Il manque l'adresse de (Essai) Entreprise pour l'en-tête de la lettre : remplissez la carte de l'entreprise."],
    [{ address: "(Essai) Rue de l'Essai 1" }, "Il manque le numéro postal et la localité de (Essai) Entreprise pour l'en-tête de la lettre : remplissez la carte de l'entreprise."],
    [{ signatory_name: null, signatory_role: null }, "Il manque le signataire et la fonction du signataire de (Essai) Entreprise pour la signature de la lettre : remplissez la carte de l'entreprise."],
    [{ phone: null, email: null, signatory_role: null }, "Il manque un téléphone ou un e-mail et la fonction du signataire de (Essai) Entreprise pour l'en-tête et la signature de la lettre : remplissez la carte de l'entreprise."],
  ] as [Ligne, string][]) {
    const tables = lettre();
    Object.assign(tables.companies[0], carte);
    assert.deepEqual(await mettreAuCourrier(fauxClient(tables), "d1"), { error: erreur });
    assert.equal(tables.offer_drafts[0].status, "brouillon");
  }
  // Un téléphone seul suffit pour joindre l'entreprise.
  const tel = lettre();
  Object.assign(tel.companies[0], { email: null });
  assert.equal((await mettreAuCourrier(fauxClient(tel), "d1")).message, "Ajoutée au courrier à poster.");
});

test("« Mettre au courrier à poster » : la lettre complète devient prête ; deux fois : déjà dedans", async () => {
  const tables = lettre();
  assert.deepEqual(await mettreAuCourrier(fauxClient(tables), "d1"), { message: "Ajoutée au courrier à poster.", projectId: "p1" });
  assert.equal(tables.offer_drafts[0].status, "pret");
  assert.deepEqual(await mettreAuCourrier(fauxClient(tables), "d1"), { message: "Déjà dans le courrier à poster.", projectId: "p1" });
});

test("« Mettre au courrier à poster » refusé : lettre par e-mail, adresse incomplète, déjà partie ; rien ne change", async () => {
  for (const [autre, erreur] of [
    [{ channel: "email", recipient_email: "essai@example.invalid" }, "Cette lettre ne part pas par la poste."],
    [{ recipient_address: "(Essai) Route 1" }, "Adresse incomplète : complétez-la."],
    [{ status: "envoye", sent_at: "2026-11-16T08:00:00.000Z" }, "Cette lettre est déjà partie."],
    [{ content: { cover_letter: "[à compléter]" } }, "Remplacez d'abord les « [à compléter] » de la lettre."],
    // Tout crochet est un passage à compléter (comme la base, 20261116160000) : refusé avec le même message.
    [{ content: { cover_letter: "Madame, Monsieur,\n\nNous vous proposons nos services.\n\n[Nom du signataire], [Fonction]" } }, "Remplacez d'abord les « [à compléter] » de la lettre."],
    // « [Essai] » n'est pas un passage pour la base, mais rien ne part avec un crochet : le refus de dernier recours.
    [{ content: { cover_letter: "Madame, Monsieur,\n\n[Essai] Nous vous proposons nos services." } }, "Ce texte porte la marque [Essai] : une lettre d'essai ne part pas."],
  ] as [Ligne, string][]) {
    const tables = lettre(autre);
    const avant = structuredClone(tables);
    assert.deepEqual(await mettreAuCourrier(fauxClient(tables), "d1"), { error: erreur });
    assert.deepEqual(tables, avant);
  }
});

test("« Retirer du courrier » : la lettre redevient un brouillon ; hors du courrier, refusé", async () => {
  const tables = lettre({ status: "pret" });
  assert.deepEqual(await retirerDuCourrier(fauxClient(tables), "d1"), { message: "Retirée du courrier.", projectId: "p1" });
  assert.equal(tables.offer_drafts[0].status, "brouillon");
  assert.deepEqual(await retirerDuCourrier(fauxClient(tables), "d1"), { error: "Cette lettre n'est plus dans le courrier à poster." });
});

test("« Oui, postée » : envoyée, suivi en attente, relance datée, partie par courrier", async () => {
  const tables = lettre({ status: "pret" });
  const r = await noterPostee(fauxClient(tables), "d1");
  assert.match(r.message ?? "", /^Postée\. Prochaine action le /);
  const d = tables.offer_drafts[0];
  assert.equal(d.status, "envoye");
  assert.equal(typeof d.sent_at, "string");
  assert.equal(d.outcome, "en_attente");
  assert.equal(typeof d.next_action_on, "string");
  assert.equal(d.sent_via, "courrier");
});

test("« Oui, postée » refusé : pas au courrier, enquête close, message commun ; rien ne change", async () => {
  const pasDedans = lettre();
  assert.deepEqual(await noterPostee(fauxClient(pasDedans), "d1"), { error: "Cette lettre n'est pas dans le courrier à poster." });
  assert.equal(pasDedans.offer_drafts[0].status, "brouillon");

  const close = lettre({ status: "pret" });
  assert.deepEqual(await noterPostee(fauxClient(close, { window_closed_on: "2026-11-10" }), "d1"), { error: "L'enquête est close : cette lettre ne part plus." });
  assert.equal(close.offer_drafts[0].status, "pret");

  const commun = lettre({ status: "pret" });
  commun.project_contacts.push({ id: "m1", project_id: "p1", status: "preparation", company_ids: ["c1"] });
  assert.deepEqual(await noterPostee(fauxClient(commun), "d1"), {
    error: "Un message commun est prévu pour ce chantier : envoyez-le depuis le Tri ou À valider.",
  });
  assert.equal(commun.offer_drafts[0].status, "pret");
});

test("« Oui, postée » : l'envoi et « par courrier » en une seule écriture ; une erreur est dite, rien n'est noté à moitié", async () => {
  const tables = lettre({ status: "pret" });
  await noterPostee(fauxClient(tables), "d1");
  assert.equal(ecritures.length, 1, "une seule écriture");
  assert.deepEqual([ecritures[0].status, ecritures[0].sent_via], ["envoye", "courrier"]);
  const panne = lettre({ status: "pret" });
  assert.deepEqual(await noterPostee(fauxClient(panne, {}, { echecEcriture: true }), "d1"), {
    error: "Enregistrement impossible : la lettre n'est pas notée postée. Réessayez.",
  });
  assert.deepEqual([panne.offer_drafts[0].status, panne.offer_drafts[0].sent_via], ["pret", null]);
});

test("« Mettre au courrier à poster » refusé aussi pour une enquête close ou un message commun ouvert de la même entreprise (point 2)", async () => {
  const close = lettre();
  assert.deepEqual(await mettreAuCourrier(fauxClient(close, { window_closed_on: "2026-11-10" }), "d1"), { error: "L'enquête est close : cette lettre ne part plus." });
  assert.equal(close.offer_drafts[0].status, "brouillon");
  for (const status of ["preparation", "a_imprimer"]) {
    const commun = lettre();
    commun.project_contacts.push({ id: "m1", project_id: "p1", status, company_ids: ["c1"] });
    assert.match((await mettreAuCourrier(fauxClient(commun), "d1")).error ?? "", /message commun/);
    assert.equal(commun.offer_drafts[0].status, "brouillon");
  }
  // Un message commun d'une autre entreprise ne la retient pas.
  const autre = lettre();
  autre.project_contacts.push({ id: "m2", project_id: "p1", status: "a_imprimer", company_ids: ["c2"] });
  assert.equal((await mettreAuCourrier(fauxClient(autre), "d1")).message, "Ajoutée au courrier à poster.");
});

test("relecture finale, point 1 : « Oui, postée » garde la formule d'appel et la politesse imprimées, dans la même écriture", async () => {
  const lettreCivile = "Madame, Monsieur,\n\nNous vous proposons nos services.\n\nVeuillez agréer, Madame, Monsieur, nos salutations distinguées.";
  const tables = lettre({ status: "pret", recipient_name: "Claire Dupont", recipient_civilite: "madame", content: { cover_letter: lettreCivile } });
  await noterPostee(fauxClient(tables), "d1");
  assert.equal(ecritures.length, 1, "une seule écriture : le départ et ses formules ensemble");
  assert.deepEqual([ecritures[0].status, ecritures[0].depart_appel, ecritures[0].depart_politesse], ["envoye", "Madame Dupont,", "Veuillez agréer, Madame, nos salutations distinguées."]);
  // Une base sans les colonnes (PGRST204, rien d'écrit) : la même écriture sans elles, la lettre est quand même notée postée.
  const sans = lettre({ status: "pret", recipient_name: "Claire Dupont", recipient_civilite: "madame", content: { cover_letter: lettreCivile } });
  const client = fauxClient(sans) as unknown as { from: (t: string) => { update: (v: Record<string, unknown>) => unknown } };
  const from = client.from.bind(client);
  client.from = (t: string) => {
    const b = from(t) as { update: (v: Record<string, unknown>) => unknown; then: unknown };
    const update = b.update.bind(b);
    b.update = (v: Record<string, unknown>) => ("depart_appel" in v ? { eq: () => ({ eq: () => ({ is: () => ({ select: async () => ({ data: null, error: { code: "PGRST204" } }) }) }) }) } : update(v));
    return b;
  };
  const r = await noterPostee(client as never, "d1");
  assert.match(r.message ?? "", /^Postée\./);
  assert.equal(sans.offer_drafts[0].status, "envoye");
  assert.equal("depart_appel" in sans.offer_drafts[0], false);
});
