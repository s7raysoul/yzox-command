import assert from "node:assert/strict";
import { test } from "node:test";
import { createDraft, REFUS_EN_COURS, REFUS_NON_CONFIRME } from "./create";
import { AU_COURRIER } from "./refaire";
import { ENVOI_EN_COURS } from "./texte-envoi";

// createDraft (« Régénérer avec l'IA ») avec un faux client et une fausse rédaction : aucun appel au service d'IA. Une offre
// marquée « Envoi en cours » ne se régénère pas, et un envoi parti pendant la rédaction n'est jamais écrasé (relecture 7, A1).

type Ligne = Record<string, unknown>;
type Tables = Record<string, Ligne[]>;

let avantInsertionGlobal: (() => void) | undefined;

function fauxClient(tables: Tables, avantInsertion?: () => void) {
  avantInsertionGlobal = avantInsertion;
  const client = {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let mode: "lire" | "modifier" | "supprimer" | "inserer" = "lire";
      let valeurs: Ligne = {};
      const lignes = () => (tables[table] ??= []);
      const b = {
        select: () => b,
        order: () => b,
        limit: () => b,
        or: () => b,
        eq: (c: string, v: unknown) => (filtres.push((l) => l[c] === v), b),
        is: (c: string, v: unknown) => (filtres.push((l) => (l[c] ?? null) === v), b),
        update: (v: Ligne) => ((mode = "modifier"), (valeurs = v), b),
        delete: () => ((mode = "supprimer"), b),
        upsert: (v: Ligne) => ((mode = "inserer"), (valeurs = v), b),
        maybeSingle: () => {
          const l = lignes().find((x) => filtres.every((f) => f(x)));
          return Promise.resolve({ data: l ? { ...l } : null, error: null });
        },
        then(resoudre: (r: { data: Ligne[]; error: null }) => unknown) {
          const vises = lignes().filter((l) => filtres.every((f) => f(l)));
          if (mode === "modifier") for (const l of vises) Object.assign(l, valeurs);
          if (mode === "supprimer") tables[table] = lignes().filter((l) => !vises.includes(l));
          if (mode === "inserer") {
            // upsert ignoreDuplicates sur (project_id, company_id) : rien n'est écrit si la ligne existe déjà.
            avantInsertionGlobal?.();
            if (lignes().some((l) => l.project_id === valeurs.project_id && l.company_id === valeurs.company_id)) return Promise.resolve({ data: [], error: null }).then(resoudre);
            const nouvelle = { id: "nouveau", ...valeurs };
            lignes().push(nouvelle);
            return Promise.resolve({ data: [{ ...nouvelle }], error: null }).then(resoudre);
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return client as never;
}

const P = "p1";
const C = "c1";
function base(offre: Ligne): Tables {
  return {
    offer_drafts: [{ id: "d1", project_id: P, company_id: C, status: "envoye", sent_at: "2026-11-01T09:00:00.000Z", send_error: null, content: { questions: ["[Essai] Ancienne"] }, ...offre }],
    projects: [{ id: P, kind: "appel_offres", title: "[Essai] Salle", contact_email: "essai@example.invalid", architects: null }],
    companies: [{ id: C, name: "[Essai] Entreprise" }],
    follow_ups: [{ id: "f1", draft_id: "d1" }],
  };
}
const redaction = (pendant?: () => void) => {
  let appels = 0;
  return {
    get appels() {
      return appels;
    },
    rediger: (async () => {
      appels += 1;
      pendant?.();
      return { content: { questions: ["[Essai] Nouvelle"] }, model: "essai", usage: { input: 0, output: 0 } };
    }) as never,
  };
};

test("régénérer une offre marquée (envoi en cours ou non confirmé) : refusé avant toute rédaction, rien ne change (A1)", async () => {
  const tables = base({ send_error: ENVOI_EN_COURS });
  const r = redaction();
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { replaceSent: true, rediger: r.rediger }), { error: REFUS_NON_CONFIRME });
  assert.equal(r.appels, 0, "aucune rédaction");
  assert.deepEqual([tables.offer_drafts[0].status, tables.offer_drafts[0].send_error], ["envoye", ENVOI_EN_COURS]);
  assert.equal(tables.follow_ups.length, 1);
});

test("régénérer : un envoi parti pendant la rédaction (marque posée) n'est jamais écrasé (A1)", async () => {
  const tables = base({ status: "pret", sent_at: null });
  const r = redaction(() => Object.assign(tables.offer_drafts[0], { status: "envoye", sent_at: new Date().toISOString(), send_error: ENVOI_EN_COURS }));
  const res = await createDraft(fauxClient(tables), P, C, null, { replaceSent: true, rediger: r.rediger });
  assert.match(res.error ?? "", /a changé pendant la rédaction/);
  assert.deepEqual(tables.offer_drafts[0].content, { questions: ["[Essai] Ancienne"] }, "le texte parti reste");
  assert.equal(tables.offer_drafts[0].send_error, ENVOI_EN_COURS);
});

test("régénérer une offre ordinaire déjà partie : remplacée, ses relances supprimées", async () => {
  const tables = base({});
  const r = redaction();
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { replaceSent: true, rediger: r.rediger }), {});
  assert.deepEqual([tables.offer_drafts[0].status, tables.offer_drafts[0].sent_at, tables.offer_drafts[0].content], ["brouillon", null, { questions: ["[Essai] Nouvelle"] }]);
  assert.equal(tables.follow_ups.length, 0);
});

// Tour 8.

test("régénérer pendant les cinq premières minutes d'un envoi : « attendez la fin de l'envoi », pas les gestes du bandeau (point 5)", async () => {
  const tables = base({ sent_at: new Date().toISOString(), send_error: ENVOI_EN_COURS });
  const r = redaction();
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { replaceSent: true, rediger: r.rediger }), { error: REFUS_EN_COURS });
  assert.equal(r.appels, 0);
});

test("aucune offre au départ, une autre créée pendant la rédaction : jamais écrasée, « un brouillon a été créé entre-temps » (point 7)", async () => {
  const tables = base({});
  tables.offer_drafts = [];
  const autre = { id: "d2", project_id: P, company_id: C, status: "envoye", sent_at: "2026-11-15T09:00:00.000Z", send_error: null, content: { questions: ["[Essai] Autre"] } };
  const r = redaction();
  const res = await createDraft(fauxClient(tables, () => tables.offer_drafts.push(autre)), P, C, null, { rediger: r.rediger });
  assert.match(res.error ?? "", /^Un brouillon a été créé entre-temps/);
  assert.deepEqual(tables.offer_drafts, [autre], "la sienne reste telle quelle");
  // Préparation automatique : la même course se dit « passée », sans erreur.
  tables.offer_drafts = [];
  assert.deepEqual(await createDraft(fauxClient(tables, () => tables.offer_drafts.push({ ...autre })), P, C, null, { onlyNew: true, rediger: r.rediger }), { skipped: true });
  // Sans course : créée.
  tables.offer_drafts = [];
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { rediger: r.rediger }), { id: "nouveau" });
  assert.equal(tables.offer_drafts.length, 1);
});

// Chaque filtre du remplacement (statut, date d'envoi, marque) protège seul : retirer l'un des trois casse l'un de ces tests.
for (const [quoi, change] of [
  ["seul le statut change (remise « Prêt » ailleurs)", { status: "pret" }],
  ["seule la date d'envoi change (envoi noté ailleurs, même statut)", { sent_at: "2026-11-15T09:30:00.000Z" }],
  ["seule l'erreur d'envoi change (envoi échoué ailleurs)", { send_error: "boîte pleine" }],
] as const) {
  test(`régénérer : ${quoi} pendant la rédaction, rien n'est remplacé (point 8)`, async () => {
    const tables = base({});
    const r = redaction(() => Object.assign(tables.offer_drafts[0], change));
    const res = await createDraft(fauxClient(tables), P, C, null, { replaceSent: true, rediger: r.rediger });
    assert.match(res.error ?? "", /a changé pendant la rédaction/);
    assert.deepEqual(tables.offer_drafts[0].content, { questions: ["[Essai] Ancienne"] });
    assert.equal(tables.follow_ups.length, 1, "les relances restent");
  });
}

// Lettre de « Garder » (siGarde) : écrite seulement si le chantier est encore gardé pour l'entreprise, vérifié avant la
// rédaction, avant l'écriture et juste après (un « Annuler » peut passer à chaque moment).
function enquete(garde: boolean): Tables {
  return {
    offer_drafts: [],
    projects: [{ id: P, kind: "enquete", title: "[Essai] Villa", contact_email: null, architects: { email: "essai@example.invalid" } }],
    companies: [{ id: C, name: "[Essai] Entreprise" }],
    project_company_triage: garde ? [{ project_id: P, company_id: C, decision: "garder", cochees: [] }] : [],
  };
}

test("lettre de « Garder » : plus gardé avant la rédaction, aucune rédaction ni lettre", async () => {
  const tables = enquete(false);
  const r = redaction();
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { onlyNew: true, siGarde: true, rediger: r.rediger }), { skipped: true });
  assert.equal(r.appels, 0);
  assert.equal(tables.offer_drafts.length, 0);
});

test("lettre de « Garder » : « Annuler » pendant la rédaction, rien n'est écrit", async () => {
  const tables = enquete(true);
  const r = redaction(() => (tables.project_company_triage = []));
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { onlyNew: true, siGarde: true, rediger: r.rediger }), { skipped: true });
  assert.equal(r.appels, 1);
  assert.equal(tables.offer_drafts.length, 0);
});

test("lettre de « Garder » : « Annuler » pendant l'écriture, la lettre écrite (elle seule) est retirée", async () => {
  const tables = enquete(true);
  // Une autre lettre, d'une autre entreprise, ne bouge pas.
  tables.offer_drafts.push({ id: "autre", project_id: P, company_id: "c2", status: "brouillon", sent_at: null });
  const r = redaction();
  const res = await createDraft(fauxClient(tables, () => (tables.project_company_triage = [])), P, C, null, { onlyNew: true, siGarde: true, rediger: r.rediger });
  assert.deepEqual(res, { skipped: true });
  assert.deepEqual(tables.offer_drafts.map((d) => d.id), ["autre"]);
});

test("lettre de « Garder » : toujours gardé, la lettre reste, à son nom", async () => {
  const tables = enquete(true);
  const r = redaction();
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { onlyNew: true, siGarde: true, rediger: r.rediger }), { id: "nouveau" });
  assert.deepEqual(tables.offer_drafts.map((d) => [d.company_id, d.kind, d.status]), [[C, "prise_de_contact", "brouillon"]]);
});

// Une nouvelle lettre (prise de contact) porte son destinataire, trouvé comme le faisait le message commun (accord du
// 16.11.2026 : lettres par la poste). Une lettre régénérée garde le sien.
test("nouvelle lettre : son destinataire est écrit (e-mail du bureau, sinon requérant par la poste)", async () => {
  const parEmail = enquete(false);
  await createDraft(fauxClient(parEmail), P, C, null, { rediger: redaction().rediger });
  const d = parEmail.offer_drafts[0];
  assert.deepEqual([d.channel, d.recipient_kind, d.recipient_email, d.recipient_address], ["email", "architecte", "essai@example.invalid", null]);

  const parPoste = enquete(false);
  parPoste.projects[0] = {
    ...parPoste.projects[0],
    source: "fr_fo",
    architect: null,
    architect_contact: null,
    applicant: "[Essai] Requérant, [Essai] Route 1, 1700 Fribourg",
    owner: null,
    architects: null,
  };
  await createDraft(fauxClient(parPoste), P, C, null, { rediger: redaction().rediger });
  const l = parPoste.offer_drafts[0];
  assert.deepEqual(
    [l.channel, l.recipient_kind, l.recipient_name, l.recipient_email, l.recipient_phone, l.recipient_address],
    ["courrier", "requerant", "[Essai] Requérant", null, null, "[Essai] Route 1\n1700 Fribourg"],
  );
});

test("lettre régénérée : canal et destinataire recalculés tant qu'elle n'est ni au courrier ni partie ; sent_via repart à zéro", async () => {
  const lettre = (autre: Record<string, unknown>) => ({
    id: "d1",
    project_id: P,
    company_id: C,
    kind: "prise_de_contact",
    status: "brouillon",
    sent_at: null,
    send_error: null,
    channel: "courrier",
    recipient_name: "[Essai] Requérant",
    recipient_address: "[Essai] Route 1\n1700 Fribourg",
    sent_via: "courrier",
    ...autre,
  });
  // Brouillon : l'architecte a maintenant un e-mail, la lettre part par e-mail.
  const brouillon = enquete(false);
  brouillon.offer_drafts.push(lettre({}));
  assert.deepEqual(await createDraft(fauxClient(brouillon), P, C, null, { rediger: redaction().rediger }), {});
  const d = brouillon.offer_drafts[0];
  assert.deepEqual([d.channel, d.recipient_email, d.recipient_name, d.sent_via], ["email", "essai@example.invalid", null, null]);
  // Au courrier à poster : elle ne se régénère plus (la règle de « Refaire avec l'IA ») ; tout reste, son destinataire compris.
  const auCourrier = enquete(false);
  auCourrier.offer_drafts.push(lettre({ status: "pret" }));
  assert.deepEqual(await createDraft(fauxClient(auCourrier), P, C, null, { rediger: redaction().rediger }), { error: AU_COURRIER });
  const c = auCourrier.offer_drafts[0];
  assert.deepEqual([c.status, c.channel, c.recipient_name, c.recipient_address], ["pret", "courrier", "[Essai] Requérant", "[Essai] Route 1\n1700 Fribourg"]);
  // Partie par e-mail (régénération confirmée) : elle garde son destinataire, et sent_via repart à zéro.
  const partie = enquete(false);
  partie.offer_drafts.push(lettre({ status: "envoye", sent_at: "2026-11-10T09:00:00.000Z", channel: "email", recipient_email: "ancien@example.invalid", sent_via: "email" }));
  partie.follow_ups = [];
  assert.deepEqual(await createDraft(fauxClient(partie), P, C, null, { replaceSent: true, rediger: redaction().rediger }), {});
  const e = partie.offer_drafts[0];
  assert.deepEqual([e.channel, e.recipient_name, e.sent_via], ["email", "[Essai] Requérant", null]);
});

test("lettre par la poste : postée, elle ne se régénère pas ; au courrier, elle ne reçoit pas l'e-mail brut de l'architecte", async () => {
  const lettre = (autre: Record<string, unknown>) => ({
    id: "d1",
    project_id: P,
    company_id: C,
    kind: "prise_de_contact",
    sent_at: null,
    send_error: null,
    channel: "courrier",
    recipient_email: null,
    recipient_name: "[Essai] Requérant",
    recipient_address: "[Essai] Route 1\\n1700 Fribourg",
    ...autre,
  });
  const postee = enquete(false);
  postee.offer_drafts.push(lettre({ status: "envoye", sent_at: "2026-11-12T08:00:00.000Z", sent_via: "courrier" }));
  const r = redaction();
  assert.deepEqual(await createDraft(fauxClient(postee), P, C, null, { replaceSent: true, rediger: r.rediger }), { error: "Cette lettre est postée : elle ne se régénère pas." });
  assert.equal(r.appels, 0);
  // Au courrier à poster (« Régénérer » de l'ancien éditeur) : refusé avant toute rédaction, comme « Refaire avec l'IA » ;
  // elle garde son destinataire et son e-mail vide (l'architecte a un e-mail dans enquete()).
  const auCourrier = enquete(false);
  auCourrier.offer_drafts.push(lettre({ status: "pret" }));
  const r2 = redaction();
  assert.deepEqual(await createDraft(fauxClient(auCourrier), P, C, null, { replaceSent: true, rediger: r2.rediger }), { error: AU_COURRIER });
  assert.equal(r2.appels, 0);
  assert.deepEqual([auCourrier.offer_drafts[0].status, auCourrier.offer_drafts[0].channel, auCourrier.offer_drafts[0].recipient_email], ["pret", "courrier", null]);
});

test("régénérer : le nouveau texte n'est ni « ouvert dans la messagerie », ni complété par la carte (trace vidée)", async () => {
  const tables = base({ status: "pret", sent_at: null, ouverte_messagerie_le: "2026-11-15T08:00:00.000Z", repris_de_la_carte: [{ champ: "email", libelle: "e-mail", valeur: "a@example.invalid", le: "t" }] });
  const r = redaction();
  assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { rediger: r.rediger }), {});
  assert.deepEqual([tables.offer_drafts[0].ouverte_messagerie_le, tables.offer_drafts[0].repris_de_la_carte], [null, []]);
});

// D3 (décision du patron du 16.11.2026) : au « Garder », une lettre jamais relue de l'ancienne version est réécrite une fois,
// par le même chemin ; une lettre touchée ne l'est jamais. Fausse rédaction : aucun appel réel.
const LE = "2026-11-10T06:00:00.123456+00:00";
const ancienne = (plus: Ligne = {}): Ligne => ({
  id: "d1",
  project_id: P,
  company_id: C,
  kind: "prise_de_contact",
  status: "brouillon",
  sent_at: null,
  send_error: null,
  created_at: LE,
  updated_at: LE,
  content: { email_body: "[Essai] Ancienne lettre d'un seul bloc" },
  repris_de_la_carte: [],
  ...plus,
});

test("D3 : lettre jamais touchée de l'ancienne version, gardée → réécrite une fois avec la consigne actuelle", async () => {
  const tables = enquete(true);
  tables.offer_drafts.push(ancienne());
  const r = redaction();
  const res = await createDraft(fauxClient(tables), P, C, null, { siGarde: true, reecrire: { updatedAt: LE }, rediger: r.rediger });
  assert.deepEqual(res, { id: "d1", reecrite: true });
  assert.equal(r.appels, 1);
  assert.deepEqual(tables.offer_drafts[0].content, { questions: ["[Essai] Nouvelle"] });
});

test("D3 : une lettre touchée n'est jamais réécrite (texte, statut, destinataire, carte, envoi, dépôt…), et rien n'est rédigé", async () => {
  for (const plus of [
    { updated_at: "2026-11-10T07:00:00.000000+00:00" },
    { status: "pret" },
    { status: "ignore" },
    { sent_at: "2026-11-10T08:00:00.000Z", status: "envoye" },
    { send_error: ENVOI_EN_COURS },
    { depose_le: "2026-11-10T08:00:00.000Z" },
    { assigned_to: "u1" },
    { ouverte_messagerie_le: "2026-11-10T08:00:00.000Z" },
    { repris_de_la_carte: [{ champ: "telephone" }] },
    { outcome: "pas_joint" },
    { content: { email_body: "Nouvelle", aide_memoire: { points: [], question: "" } } },
  ] as Ligne[]) {
    const tables = enquete(true);
    tables.offer_drafts.push(ancienne(plus));
    const avant = structuredClone(tables.offer_drafts);
    const r = redaction();
    assert.deepEqual(await createDraft(fauxClient(tables), P, C, null, { siGarde: true, reecrire: { updatedAt: LE }, rediger: r.rediger }), { skipped: true }, JSON.stringify(plus));
    assert.equal(r.appels, 0);
    assert.deepEqual(tables.offer_drafts, avant);
  }
});

test("D3 : touchée pendant la rédaction (date changée), ou plus gardée : rien n'est réécrit ; aucune lettre : rien n'est créé", async () => {
  const touchee = enquete(true);
  touchee.offer_drafts.push(ancienne());
  const r = redaction(() => (touchee.offer_drafts[0].updated_at = "2026-11-16T09:00:00.000000+00:00"));
  assert.deepEqual(await createDraft(fauxClient(touchee), P, C, null, { siGarde: true, reecrire: { updatedAt: LE }, rediger: r.rediger }), { skipped: true });
  assert.deepEqual(touchee.offer_drafts[0].content, { email_body: "[Essai] Ancienne lettre d'un seul bloc" });

  // Exportée en Word pendant la rédaction (la note d'export ne change pas la date d'enregistrement) : rien n'est réécrit.
  const exportee = enquete(true);
  exportee.offer_drafts.push(ancienne());
  const rx = redaction(() => (exportee.offer_drafts[0].exportee_le = "2026-11-16T09:00:00.000Z"));
  assert.deepEqual(await createDraft(fauxClient(exportee), P, C, null, { siGarde: true, reecrire: { updatedAt: LE }, rediger: rx.rediger }), { skipped: true });
  assert.deepEqual(exportee.offer_drafts[0].content, { email_body: "[Essai] Ancienne lettre d'un seul bloc" });

  const annule = enquete(true);
  annule.offer_drafts.push(ancienne());
  const r2 = redaction(() => (annule.project_company_triage = []));
  assert.deepEqual(await createDraft(fauxClient(annule), P, C, null, { siGarde: true, reecrire: { updatedAt: LE }, rediger: r2.rediger }), { skipped: true });
  assert.deepEqual(annule.offer_drafts[0].content, { email_body: "[Essai] Ancienne lettre d'un seul bloc" });

  const vide = enquete(true);
  const r3 = redaction();
  assert.deepEqual(await createDraft(fauxClient(vide), P, C, null, { siGarde: true, reecrire: { updatedAt: LE }, rediger: r3.rediger }), { skipped: true });
  assert.equal(vide.offer_drafts.length, 0);
});

test("M2 : « Régénérer » une lettre au destinataire corrigé à la main garde nom, civilité, adresse, e-mail et canal tels quels ; seul le texte change", async () => {
  const corrigee = enquete(false);
  corrigee.offer_drafts.push({
    id: "d1",
    project_id: P,
    company_id: C,
    kind: "prise_de_contact",
    status: "brouillon",
    sent_at: null,
    send_error: null,
    channel: "courrier",
    recipient_name: "[Essai] Requérant choisi",
    recipient_civilite: "madame",
    recipient_address: "[Essai] Route 1\n1700 Fribourg",
    recipient_email: null,
    recipient_phone: null,
    destinataire_corrige_le: "2026-11-16T09:00:00.000Z",
    content: { email_body: "[Essai] Ancien texte" },
  });
  const avant = structuredClone(corrigee.offer_drafts[0]);
  assert.deepEqual(await createDraft(fauxClient(corrigee), P, C, null, { rediger: redaction().rediger }), {});
  const d = corrigee.offer_drafts[0];
  const destinataire = (l: Record<string, unknown>) => [l.channel, l.recipient_name, l.recipient_civilite, l.recipient_address, l.recipient_email, l.recipient_phone, l.destinataire_corrige_le];
  assert.deepEqual(destinataire(d), destinataire(avant), "le destinataire corrigé ne bouge pas (l'architecte a pourtant un e-mail)");
  assert.deepEqual(d.content, { questions: ["[Essai] Nouvelle"] }, "le texte, lui, est refait");
});

test("point 3 : « Régénérer » pendant que le patron corrige le destinataire : sa correction reste, seul le texte est refait ; texte retouché pendant la rédaction : rien n'est remplacé", async () => {
  const { TEXTE_RETOUCHE } = await import("./create");
  const lettre = () => ({
    id: "d1",
    project_id: P,
    company_id: C,
    kind: "prise_de_contact",
    status: "brouillon",
    sent_at: null,
    send_error: null,
    channel: "email",
    recipient_email: null,
    recipient_name: null,
    updated_at: "2026-11-16T08:00:00.000000+00:00",
    content: { email_body: "[Essai] Ancien texte" },
  });
  // Le destinataire corrigé à la main pendant la rédaction (la marque posée, la date d'enregistrement changée).
  const corrige = enquete(false);
  corrige.offer_drafts.push(lettre());
  const r = redaction(() =>
    Object.assign(corrige.offer_drafts[0], { channel: "courrier", recipient_name: "[Essai] Requérant choisi", recipient_address: "[Essai] Route 1\n1700 Fribourg", destinataire_corrige_le: "2026-11-16T08:00:30.000Z", updated_at: "2026-11-16T08:00:30.000000+00:00" }),
  );
  assert.deepEqual(await createDraft(fauxClient(corrige), P, C, null, { rediger: r.rediger }), {});
  const d = corrige.offer_drafts[0];
  assert.deepEqual([d.channel, d.recipient_name, d.recipient_email, d.destinataire_corrige_le], ["courrier", "[Essai] Requérant choisi", null, "2026-11-16T08:00:30.000Z"], "la correction reste (l'architecte a pourtant un e-mail)");
  assert.deepEqual(d.content, { questions: ["[Essai] Nouvelle"] }, "le texte nouveau est écrit");
  // Le texte retouché par le patron pendant la rédaction : jamais remplacé en silence.
  const retouche = enquete(false);
  retouche.offer_drafts.push(lettre());
  const r2 = redaction(() => Object.assign(retouche.offer_drafts[0], { content: { email_body: "[Essai] Retouché par le patron" }, updated_at: "2026-11-16T08:00:40.000000+00:00" }));
  assert.deepEqual(await createDraft(fauxClient(retouche), P, C, null, { rediger: r2.rediger }), { error: TEXTE_RETOUCHE });
  assert.deepEqual(retouche.offer_drafts[0].content, { email_body: "[Essai] Retouché par le patron" });
});

test("point 4 : une offre dont l'e-mail a été changé à la main (marquée) le garde à « Régénérer » : l'adresse de l'adjudicateur ne revient pas", async () => {
  const ao: Tables = base({ kind: "offre", status: "brouillon", sent_at: null, recipient_email: "choisi@example.invalid", destinataire_corrige_le: "2026-11-16T09:00:00.000Z" });
  ao.follow_ups = [];
  assert.deepEqual(await createDraft(fauxClient(ao), P, C, null, { rediger: redaction().rediger }), {});
  assert.deepEqual([ao.offer_drafts[0].recipient_email, ao.offer_drafts[0].content], ["choisi@example.invalid", { questions: ["[Essai] Nouvelle"] }]);
  // Sans marque : l'adresse de l'adjudicateur, comme avant.
  const sans: Tables = base({ kind: "offre", status: "brouillon", sent_at: null, recipient_email: "ancien@example.invalid" });
  assert.deepEqual(await createDraft(fauxClient(sans), P, C, null, { rediger: redaction().rediger }), {});
  assert.equal(sans.offer_drafts[0].recipient_email, "essai@example.invalid");
});
