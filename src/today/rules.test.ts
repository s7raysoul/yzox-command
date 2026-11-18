import assert from "node:assert/strict";
import { test } from "node:test";
import { ailleursDe, alertLabels, aRelancerGeste, brouillonsGeste, buildGestures, chosesHorsTri, clientGeste, consultationLabel, devisPretGeste, documentsGeste, feuilleGeste, offreGardeeGeste, orderGestures, questionsGeste, messageSansTrou, readyGeste, reluGeste, sansSuiteGeste, signeGeste, startChoices, suiviGeste, type GestureRow, type PlanCompany, type PlanKept, type PlanQuote } from "./rules";
import { DAY_COUNT_KEYS, type ComptesDuJour, type DayCountKey, type Geste } from "./types";

// Dimanche 1er novembre 2026 : le jour des données locales.
const TODAY = "2026-11-01";

const MS = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";
const FS_PLATRE = "be3a8bb3-fef1-4d9b-9c30-4a367cd466dd";
const APS = "43b4f305-ae08-484f-b27f-cfa132c132b6";

function company(id: string, name: string, cfc: string[], fields: Partial<PlanCompany> = {}): PlanCompany {
  return { id, name, cfc_codes: cfc, is_active: true, signatory_name: null, phone: null, email: null, base_locality: null, ...fields };
}

// Les cinq entreprises de la base locale, toutes sans signataire, téléphone, e-mail ni localité de base.
const COMPANIES = [
  company("e6a3ea0c-4aeb-4835-b278-89026ceae0ee", "FS Chauffage et Sanitaire", ["24"]),
  company("9dc6945b-4b3d-4c5d-81dd-3958bb2cd791", "Uniform", []),
  company(APS, "APS Concept Carrelage", ["281"]),
  company(FS_PLATRE, "FS Plâtrerie et Peinture", ["285"]),
  company(MS, "MS Charpente et Couverture", ["214"]),
];

// Lettres des sceaux (companyMarksFrom), pour le sigle des devis.
const LETTERS = new Map([
  [MS, "MS"],
  [FS_PLATRE, "FSP"],
  [APS, "APS"],
]);

function ctx(companies = COMPANIES) {
  return { today: TODAY, companies: new Map(companies.map((c) => [c.id, c])), letters: LETTERS };
}

// Espace insécable du sigle (« MS 2026-002 ») et des heures.
const NB = "\u00a0";

function quote(id: string, companyId: string, number: string, fields: Partial<PlanQuote> = {}): PlanQuote {
  return {
    id,
    number,
    client_name: null,
    client_email: null,
    sent_to: null,
    client_phone: null,
    company_id: companyId,
    accepted_at: null,
    view_count: 0,
    ...fields,
  };
}

function row(kind: string, id: string, companyId: string, fields: Partial<GestureRow> = {}): GestureRow {
  return { kind, ref: "devis", id, company_id: companyId, project_id: null, amount_ht: null, amount_ttc: null, due_on: null, event_at: null, ...fields };
}

function counts(values: Partial<ComptesDuJour> = {}): ComptesDuJour {
  return { ...(Object.fromEntries(DAY_COUNT_KEYS.map((k) => [k, 0])) as Record<DayCountKey, number>), lettres_a_relancer: 0, ...values };
}

function geste(kind: Geste["kind"], key: string, fields: Partial<Geste> = {}): Geste {
  return {
    key,
    kind,
    title: key,
    shortLabel: key,
    detail: null,
    amount: null,
    sortAmount: 0,
    due: null,
    late: false,
    eventAt: null,
    companies: [],
    primary: { label: "Ouvrir", href: "/" },
    secondary: null,
    handleQuoteId: null,
    dismissQuoteId: null,
    tone: "neutre",
    devisRef: null,
    devisHref: null,
    ...fields,
  };
}

// ---------------------------------------------------------------------------------------------------------------------

test("classement : question, devis signé, devis relu, puis fiche à compléter", () => {
  const ordered = orderGestures([
    geste("mise_en_route", "mise_en_route"),
    geste("relu", "relu:devis:a", { sortAmount: 90_000 }),
    geste("signe", "signe:devis:b", { sortAmount: 50_000 }),
    geste("client", "client:devis:c", { sortAmount: 100 }),
  ]);
  assert.deepEqual(
    ordered.map((g) => g.kind),
    ["client", "signe", "relu", "mise_en_route"],
  );
});

/** Messages communs : tous prêts sans trou, sauf ce qui est donné. */
function ready(k: number, letters: number, holed = 0) {
  return { ready_contacts: k + holed, letters_to_post: letters, contacts_ready_clean: k };
}

test("classement : un message prêt qui ferme demain passe juste après les questions", () => {
  const urgent = readyGeste([{ status: "a_imprimer", window: { date: "2026-11-02", label: "Fin d'enquête" } }], ready(2, 2), ctx())!;
  assert.equal(urgent.kind, "urgent");
  assert.equal(urgent.title, "Postez 2 lettres avant demain");
  assert.equal(urgent.detail, "Le premier : fin d'enquête demain.");
  // Demain : l'encre fine, pas le rouge (le rouge est aujourd'hui).
  assert.equal(urgent.tone, "bientot");
  assert.deepEqual(urgent.due, { date: "2026-11-02", label: "Fin d'enquête", kind: "fenetre", passe: "Enquête close" });
  const ordered = orderGestures([geste("signe", "signe:devis:a", { sortAmount: 200_000 }), urgent, geste("client", "client:devis:b")]);
  assert.deepEqual(
    ordered.map((g) => g.kind),
    ["client", "urgent", "signe"],
  );
});

test("classement : dans un même rang, le retard d'abord, puis le montant décroissant, puis le plus récent", () => {
  const ordered = orderGestures([
    geste("suivi", "suivi:devis:petit", { sortAmount: 1_000 }),
    geste("suivi", "suivi:devis:gros", { sortAmount: 50_000 }),
    geste("suivi", "suivi:devis:retard", { sortAmount: 10, late: true }),
    geste("suivi", "suivi:devis:ancien", { sortAmount: 1_000, eventAt: "2026-10-01T08:00:00Z" }),
    geste("suivi", "suivi:devis:recent", { sortAmount: 1_000, eventAt: "2026-10-30T08:00:00Z" }),
  ]);
  assert.deepEqual(
    ordered.map((g) => g.key),
    ["suivi:devis:retard", "suivi:devis:gros", "suivi:devis:recent", "suivi:devis:ancien", "suivi:devis:petit"],
  );
});

test("décompte des choses à faire : une par devis, envoi ou offre gardée, une par chose groupée", () => {
  const c = counts({
    g_client: 1,
    g_signe: 2,
    g_relu: 0,
    g_suivi: 3,
    g_sans_suite: 1,
    g_part_non_envoyee: 1,
    g_devis_pret: 2,
    g_offre_gardee: 1,
    ready_contacts: 4,
    contacts_ready_clean: 3,
    companies_sheet_incomplete: 5,
    drafts_letters_ready: 1,
    drafts_questions_ready: 4,
    documents_expiring: 2,
  });
  // 11 une par une ; messages communs, feuille, lettres prêtes, questions prêtes, documents.
  assert.equal(chosesHorsTri(c), 11 + 5);
  assert.equal(chosesHorsTri(counts({ drafts_letters_ready: 1 })), 1);
  // Des messages communs prêts mais tous troués (aucun sans trou), aucune fiche incomplète : rien.
  assert.equal(chosesHorsTri(counts({ ready_contacts: 2, contacts_ready_clean: 0 })), 0);
  assert.equal(chosesHorsTri(counts()), 0);
});

test("classement : dans un même rang et à montant égal, l'échéance la plus proche d'abord", () => {
  const ordered = orderGestures([
    geste("offre_gardee", "offre_gardee:projet:sans", { eventAt: "2026-10-31T08:00:00Z" }),
    geste("offre_gardee", "offre_gardee:projet:loin", { due: { date: "2026-11-20T10:00:00Z", label: "Délai d'offre", kind: "fenetre" }, eventAt: "2026-11-01T08:00:00Z" }),
    geste("offre_gardee", "offre_gardee:projet:proche", { due: { date: "2026-11-03T10:00:00Z", label: "Délai d'offre", kind: "fenetre" }, eventAt: "2026-10-01T08:00:00Z" }),
    geste("offre_gardee", "offre_gardee:projet:jour", { due: { date: "2026-11-02", label: "Délai d'offre", kind: "fenetre" } }),
  ]);
  assert.deepEqual(
    ordered.map((g) => g.key),
    ["offre_gardee:projet:jour", "offre_gardee:projet:proche", "offre_gardee:projet:loin", "offre_gardee:projet:sans"],
  );
  // Le montant passe avant l'échéance.
  const byAmount = orderGestures([
    geste("suivi", "suivi:devis:proche", { sortAmount: 10, due: { date: "2026-11-02", label: "Prochaine action", kind: "action" } }),
    geste("suivi", "suivi:devis:gros", { sortAmount: 5_000, due: { date: "2026-11-09", label: "Prochaine action", kind: "action" } }),
  ]);
  assert.deepEqual(
    byAmount.map((g) => g.key),
    ["suivi:devis:gros", "suivi:devis:proche"],
  );
});

test("début des travaux : lundis proposés depuis un dimanche et depuis un lundi", () => {
  // Le dimanche, la semaine qui commence le lendemain est encore « cette semaine » (exemple du cahier des charges).
  assert.deepEqual(startChoices("2026-11-01"), [
    { date: "2026-11-09", label: "Semaine prochaine (lundi 9 novembre)" },
    { date: "2026-11-16", label: "Dans deux semaines (lundi 16 novembre)" },
    { date: "2026-12-07", label: "Dans un mois (lundi 7 décembre)" },
  ]);
  assert.deepEqual(startChoices("2026-11-02"), [
    { date: "2026-11-09", label: "Semaine prochaine (lundi 9 novembre)" },
    { date: "2026-11-16", label: "Dans deux semaines (lundi 16 novembre)" },
    { date: "2026-12-07", label: "Dans un mois (lundi 7 décembre)" },
  ]);
  // Le samedi, la semaine prochaine commence après-demain.
  assert.equal(startChoices("2026-10-31")[0].date, "2026-11-02");
  // L'année est écrite quand elle change, et le premier du mois s'écrit « 1er ».
  assert.equal(startChoices("2026-12-28")[0].label, "Semaine prochaine (lundi 4 janvier 2027)");
  assert.equal(startChoices("2027-02-22")[0].label, "Semaine prochaine (lundi 1er mars)");
});

test("textes : question du client, une ou plusieurs, avec Appeler, Écrire ou Ouvrir le devis", () => {
  const q = quote("q1", MS, "2026-002", { sent_to: "client@exemple.ch" });
  const r = row("client", "q1", MS, { amount_ht: 18980.25, event_at: "2026-11-01T00:14:57Z" });
  const message = { quote_id: "q1", kind: "question", body: "Bonjour, est-il possible de commencer en mars ?", phone: null, created_at: "2026-11-01T00:14:57Z" };
  const one = clientGeste(r, q, [message], ctx());
  assert.equal(one.title, "Répondez à votre client");
  // Le sigle du devis (sceau de l'entreprise) au lieu du « n° » seul.
  assert.equal(one.detail, `« Bonjour, est-il possible de commencer en mars ? » Question sur le devis MS${NB}2026-002, aujourd'hui à${NB}1${NB}h${NB}14.`);
  assert.equal(one.devisRef, `MS${NB}2026-002`);
  assert.equal(one.shortLabel, "une question de client");
  // L'objet de l'e-mail au client ne change pas.
  assert.deepEqual(one.primary, { label: "Écrire", href: "mailto:client@exemple.ch?subject=Votre%20devis%20n%C2%B0%202026-002", kind: "mailto" });
  assert.equal(one.secondary?.label, "Ouvrir le devis");
  assert.equal(one.secondary?.href, "/chantiers/devis/q1?depuis=accueil");
  assert.equal(one.handleQuoteId, "q1");
  assert.deepEqual(one.amount, { value: 18980.25, tax: "HT" });
  // Une question n'est ni un jour ni un trou : pas de rouge.
  assert.equal(one.tone, "neutre");

  const two = clientGeste(r, { ...q, client_name: "Mme Favre" }, [message, { ...message, phone: "079 123 45 67", created_at: "2026-10-31T15:10:00Z" }], ctx());
  assert.equal(two.title, "Répondez à Mme Favre");
  assert.equal(two.detail, `2 messages sur le devis MS${NB}2026-002, le dernier aujourd'hui à${NB}1${NB}h${NB}14.`);
  assert.deepEqual(two.primary, { label: "Appeler", href: "tel:0791234567", kind: "tel" });

  const silent = clientGeste(r, quote("q1", MS, "2026-002"), [message], ctx());
  assert.deepEqual(silent.primary, { label: "Ouvrir le devis", href: "/chantiers/devis/q1?depuis=accueil" });
  assert.equal(silent.secondary, null);

  const renew = clientGeste(r, q, [{ ...message, kind: "nouvelle_version", body: null }], ctx());
  assert.equal(renew.title, "Préparez une nouvelle version pour votre client");
  assert.equal(renew.detail, `Le lien du devis MS${NB}2026-002 n'était plus valable, aujourd'hui à${NB}1${NB}h${NB}14.`);
  assert.equal(renew.primary.label, "Ouvrir le devis");

  // Sans sceau connu pour l'entreprise : le « n° » seul.
  const sansSceau = clientGeste(r, q, [message], { ...ctx(), letters: new Map() });
  assert.equal(sansSceau.devisRef, "n° 2026-002");
  assert.equal(sansSceau.detail?.includes("Question sur le devis n° 2026-002"), true);
});

test("textes : devis signé en ligne, noté gagné, envoi gagné", () => {
  const online = signeGeste(
    row("signe", "q3", MS, { amount_ht: 15910.84, amount_ttc: 17199.64, event_at: "2026-10-31T19:25:37Z" }),
    { quote: quote("q3", MS, "2026-003", { accepted_at: "2026-10-31T19:25:37Z" }) },
    ctx(),
  );
  assert.equal(online.title, "Fixez le début des travaux avec votre client");
  // Le sigle est écrit devant le détail (« MS 2026-003 Signé hier. ») : la phrase ne le répète pas et commence par le mot
  // qui distingue la ligne.
  assert.equal(online.detail, "Signé hier.");
  // HT partout dans l'application interne (décision 7g), même signé en ligne.
  assert.deepEqual(online.amount, { value: 15910.84, tax: "HT" });
  assert.equal(online.sortAmount, 15910.84);
  assert.deepEqual(online.primary, { label: "Fixer le début", href: "/chantiers/devis/q3?depuis=accueil" });
  assert.equal(online.tone, "gagne");
  assert.equal(online.devisRef, `MS${NB}2026-003`);
  assert.equal(online.devisHref, "/chantiers/devis/q3?depuis=accueil");

  const noted = signeGeste(
    row("signe", "q1", MS, { amount_ht: 210232.98, event_at: "2026-10-31T18:01:33Z" }),
    { quote: quote("q1", MS, "2026-001", { client_name: "Client Exemple" }) },
    ctx(),
  );
  assert.equal(noted.title, "Fixez le début des travaux avec Client Exemple");
  assert.equal(noted.detail, "Gagné hier.");
  const older = signeGeste(row("signe", "q1", MS, { event_at: "2026-10-28T09:00:00Z" }), { quote: quote("q1", MS, "2026-001") }, ctx());
  assert.equal(older.detail, "Gagné le 28 oct.");
  assert.deepEqual(noted.amount, { value: 210232.98, tax: "HT" });

  const envoi = signeGeste(
    { ...row("signe", "e1", MS, { amount_ht: 42000, event_at: "2026-10-20T08:00:00Z" }), ref: "envoi", project_id: "p1" },
    { envoi: { id: "e1", kind: "prise_de_contact", project_id: "p1", company_id: MS, title: "Villa à Thierrens" } },
    ctx(),
  );
  assert.equal(envoi.title, "Fixez le début des travaux : Villa à Thierrens");
  assert.equal(envoi.detail, `Affaire notée gagnée le 20 octobre à${NB}10${NB}h.`);
  assert.equal(envoi.primary.href, `/chantiers/p1/lettre/${MS}?depuis=accueil`);
  assert.equal(envoi.devisRef, null);
  assert.equal(envoi.devisHref, null);
  assert.equal(envoi.tone, "gagne");
});

test("textes : devis relu, 1re et 3e consultation, Rappelez ou Relancez", () => {
  const r = row("relu", "q4", MS, { amount_ht: 5000, event_at: "2026-11-01T08:30:00Z", due_on: "2026-11-05" });
  const first = reluGeste(r, quote("q4", MS, "2026-004", { view_count: 1, client_phone: "021 555 00 00" }), ctx());
  assert.equal(first.title, "Rappelez votre client");
  assert.equal(first.detail, `Relu aujourd'hui à${NB}9${NB}h${NB}30 (1re consultation).`);
  assert.equal(first.devisHref, "/chantiers/devis/q4?depuis=accueil");
  assert.equal(first.primary.kind, "tel");
  assert.deepEqual(first.due, { date: "2026-11-05", label: "Prochaine action", kind: "action" });
  assert.equal(first.late, false);
  // Un devis relu n'est ni un jour ni un trou : pas de bande.
  assert.equal(first.tone, "neutre");
  const third = reluGeste(r, quote("q4", MS, "2026-004", { view_count: 3, client_name: "M. Rochat" }), ctx());
  assert.equal(third.title, "Relancez M. Rochat");
  assert.equal(third.detail, `Relu aujourd'hui à${NB}9${NB}h${NB}30 (3e consultation).`);
  assert.equal(consultationLabel(1), "1re consultation");
  assert.equal(consultationLabel(3), "3e consultation");
});

test("textes : suivi d'un devis en retard (plus jamais d'une lettre ni d'une offre, 20261117550000)", () => {
  const late = suiviGeste(row("suivi", "q5", MS, { due_on: "2026-10-28", event_at: "2026-10-27T23:00:00Z" }), { quote: quote("q5", MS, "2026-005") }, ctx());
  assert.equal(late.title, "Relancez votre client");
  assert.equal(late.detail, `Action prévue pour le devis MS${NB}2026-005.`);
  assert.equal(late.late, true);
  // Prochaine action en retard : « En retard » en rouge (kind « action »), jamais une fenêtre sortie.
  assert.deepEqual(late.due, { date: "2026-10-28", label: "Prochaine action", kind: "action" });
  assert.equal(late.tone, "jour");
  const tone = (due_on: string) => suiviGeste(row("suivi", "q5", MS, { due_on }), { quote: quote("q5", MS, "2026-005") }, ctx()).tone;
  assert.equal(tone("2026-11-04"), "bientot");
  assert.equal(tone("2026-11-12"), "neutre");
});

test("textes : un devis « suivi » par une relance prête, sans date arrivée (vide ou à venir) : « Une relance est prête », jamais une action prévue", () => {
  for (const due_on of [null, "2026-11-12"]) {
    const g = suiviGeste(row("suivi", "q5", MS, { due_on, event_at: "2026-10-20T09:00:00Z" }), { quote: quote("q5", MS, "2026-005") }, ctx());
    assert.equal(g.title, "Relancez votre client");
    assert.equal(g.detail, `Une relance est prête pour le devis MS${NB}2026-005 : relisez-la avant de l'envoyer.`, String(due_on));
    assert.equal(g.shortLabel, "une relance de devis prête");
    assert.equal(g.late, false);
    assert.doesNotMatch(`${g.title} ${g.detail} ${g.shortLabel}`, /null|undefined|NaN/);
  }
  // Sans date : pas d'échéance affichée. Date arrivée (aujourd'hui ou passée) : inchangé, « Action prévue ».
  assert.equal(suiviGeste(row("suivi", "q5", MS, { due_on: null }), { quote: quote("q5", MS, "2026-005") }, ctx()).due, null);
  for (const due_on of [TODAY, "2026-10-28"]) {
    assert.equal(suiviGeste(row("suivi", "q5", MS, { due_on }), { quote: quote("q5", MS, "2026-005") }, ctx()).detail, `Action prévue pour le devis MS${NB}2026-005.`);
  }
  // L'alerte du matin : deux relances prêtes se disent ensemble (« 2 relances de devis prêtes »).
  const deux = [1, 2].map((i) => suiviGeste(row("suivi", `q${i}`, MS, { due_on: null }), { quote: quote(`q${i}`, MS, `2026-00${i}`) }, ctx()));
  assert.deepEqual(alertLabels([deux[0], ...deux], 1), ["2 relances de devis prêtes"]);
});

test("textes : sans suite, avec ou sans e-mail du client, la feuille du Suivi d'abord", () => {
  const r = row("sans_suite", "q6", FS_PLATRE, { amount_ht: 17915.5, event_at: "2026-10-31T18:00:02Z" });
  const geste = sansSuiteGeste(r, quote("q6", FS_PLATRE, "2026-001"), ctx());
  assert.equal(geste.detail, "Envoyé hier à\u00a019\u00a0h, sans prochaine action ni e-mail du client.");
  assert.deepEqual(geste.primary, { label: "Ouvrir le devis", href: "/chantiers/devis/q6?depuis=accueil" });
  assert.equal(geste.secondary, null);
  assert.equal(geste.tone, "verifier");
  assert.equal(geste.devisRef, `FSP${NB}2026-001`);
  assert.equal(
    sansSuiteGeste(r, quote("q6", FS_PLATRE, "2026-001", { sent_to: "a@b.ch" }), ctx()).detail,
    "Envoyé hier à\u00a019\u00a0h, sans prochaine action.",
  );
});

test("textes : feuille des entreprises, une ou plusieurs ; ce qui manque, sans rien affirmer des lettres", () => {
  // 2 nov. : les 5 fiches sont vides.
  const many = feuilleGeste(COMPANIES, ctx())!;
  assert.equal(many.kind, "mise_en_route");
  assert.equal(many.title, "Complétez les cartes des 5 entreprises");
  assert.equal(many.detail, "Il manque le signataire, le téléphone, l'e-mail et la localité de base.");
  assert.deepEqual(many.primary, { label: "Compléter la carte", href: "/entreprises" });
  assert.equal(many.shortLabel, "les cartes des entreprises à compléter");
  assert.equal(many.tone, "neutre");

  // Une seule entreprise : sa fiche, la feuille ouverte sur elle.
  const ms = company(MS, "MS Charpente et Couverture", ["214"], { signatory_name: "Marc", email: "ms@exemple.ch" });
  const one = feuilleGeste([ms], ctx())!;
  assert.equal(one.title, "Complétez la carte de MS Charpente et Couverture");
  assert.equal(one.detail, "Il manque le téléphone et la localité de base.");
  assert.deepEqual(one.primary, { label: "Compléter la carte", href: `/carte-entreprise/${MS}` });
  assert.equal(one.tone, "neutre");
  assert.equal(feuilleGeste([company("x", "APS Concept Carrelage", ["281"])], ctx())?.title, "Complétez la carte d'APS Concept Carrelage");
  // Manques de plusieurs entreprises : dans l'ordre de la feuille, chacun une fois.
  const deux = [
    company("a", "A", [], { signatory_name: "X", phone: "1", email: "e", base_locality: null }),
    company("b", "B", [], { signatory_name: null, phone: "1", email: "e", base_locality: "Yverdon" }),
  ];
  assert.equal(feuilleGeste(deux, ctx())?.detail, "Il manque le signataire et la localité de base.");
  // Fiche complète, ou entreprise inactive : rien. Des espaces seuls sont un manque.
  const complete = { signatory_name: "A", phone: "1", email: "e", base_locality: "Lausanne" };
  assert.equal(feuilleGeste([company(MS, "MS", [], complete)], ctx()), null);
  assert.equal(feuilleGeste([company(MS, "MS", [], { is_active: false })], ctx()), null);
  assert.equal(feuilleGeste([company(MS, "MS", [], { ...complete, base_locality: "  " })], ctx())?.title, "Complétez la carte de MS");
});

test("textes : messages communs prêts sans trou, courrier, relances et documents au singulier et au pluriel", () => {
  const thursday = { date: "2026-11-05", label: "Fin d'enquête" as const };
  const prets = readyGeste([{ status: "pret", window: thursday }], ready(3, 1), ctx())!;
  assert.equal(prets.kind, "prets");
  assert.equal(prets.title, "Faites partir 3 messages communs");
  assert.equal(prets.detail, "Le premier : fin d'enquête dans 4 jours.");
  assert.equal(prets.shortLabel, "3 messages communs à envoyer");
  assert.deepEqual(prets.primary, { label: "Ouvrir vos lettres et offres", href: "/lettres-et-offres" });
  assert.equal(prets.tone, "bientot");
  // Toutes les lettres attendent au courrier : le bouton mène au courrier à poster (décision 7d).
  const letter = readyGeste([{ status: "a_imprimer", window: thursday }], ready(1, 1), ctx())!;
  assert.equal(letter.title, "Postez 1 lettre");
  assert.equal(letter.shortLabel, "1 lettre à poster");
  assert.deepEqual(letter.primary, { label: "Ouvrir les lettres à imprimer", href: "/lettres-a-imprimer" });
  const today = readyGeste([{ status: "pret", window: { date: TODAY, label: "Délai d'offre" } }], ready(1, 0), ctx())!;
  assert.equal(today.kind, "urgent");
  assert.equal(today.title, "Faites partir 1 message commun");
  assert.equal(today.detail, "Le premier : délai d'offre aujourd'hui.");
  assert.equal(today.tone, "jour");
  const far = readyGeste([{ status: "pret", window: { date: "2026-11-20", label: "Délai d'offre" } }], ready(1, 0), ctx())!;
  assert.equal(far.detail, "Le premier : délai d'offre le 20 nov.");
  assert.equal(far.tone, "neutre");
  // Le décompte est celui des messages sans trou ; les troués ne sont plus dits (le détail n'était montré nulle part).
  const holed = readyGeste([], ready(2, 0, 1), ctx())!;
  assert.equal(holed.title, "Faites partir 2 messages communs");
  assert.equal(holed.detail, null);
  assert.equal(holed.tone, "neutre");
  assert.equal(readyGeste([{ status: "pret", window: thursday }], ready(0, 0, 2), ctx()), null);

  // Un message troué ne partira pas : ni son échéance ni l'urgence ne se lisent sur lui (plan.ts filtre par
  // messageSansTrou).
  const troue = { email_subject: "Offre", email_body: "Bonjour, [à compléter : nom du maître d'ouvrage]", cover_letter: "Madame, Monsieur", call_script: "" };
  const net = { email_subject: "Offre", email_body: "Bonjour", cover_letter: "Madame, Monsieur [À compléter]", call_script: "" };
  assert.equal(messageSansTrou("email", troue), false);
  assert.equal(messageSansTrou(null, troue), false);
  // Un trou dans un texte que ce canal n'envoie pas ne compte pas (même règle que contacts_ready_clean).
  assert.equal(messageSansTrou("email", net), true);
  assert.equal(messageSansTrou("courrier", net), false);
  assert.equal(messageSansTrou("courrier", troue), true);
  // Tout crochet compte (migration 20261116160000), sauf « [Essai] », « [sic] » et une référence chiffrée.
  assert.equal(messageSansTrou("telephone", { call_script: "Bonjour [nom du chantier]" }), false);
  assert.equal(messageSansTrou("telephone", { call_script: "Bonjour, voir note [1]" }), true);
  assert.equal(messageSansTrou("telephone", { call_script: "Bonjour [a completer]" }), false);
  assert.equal(messageSansTrou("telephone", { call_script: "Bonjour [à compléter]" }), false);
  const messages = [
    { channel: "email", content: net, window: { date: "2026-11-11", label: "Fin d'enquête" as const } },
    { channel: "email", content: troue, window: { date: "2026-11-02", label: "Fin d'enquête" as const } },
  ];
  const partent = messages.filter((m) => messageSansTrou(m.channel, m.content)).map((m) => ({ status: "pret", window: m.window }));
  const sansUrgence = readyGeste(partent, ready(1, 0, 1), ctx())!;
  assert.equal(sansUrgence.kind, "prets");
  assert.equal(sansUrgence.detail, "Le premier : fin d'enquête le 11 nov.");
  assert.equal(sansUrgence.due?.date, "2026-11-11");

  assert.equal(aRelancerGeste(3)?.title, "Relancez 3 lettres et offres");
  assert.equal(aRelancerGeste(1)?.title, "Relancez 1 lettre ou offre");
  assert.equal(aRelancerGeste(1)?.shortLabel, "1 lettre ou offre à relancer");
  assert.equal(aRelancerGeste(1)?.tone, "neutre");
  assert.equal(aRelancerGeste(0), null);

  const docs = documentsGeste([{ company_id: MS, expired: false }], ctx())!;
  assert.equal(docs.title, "Renouvelez 1 document");
  assert.equal(docs.primary.href, `/entreprises/${MS}#documents`);
  assert.equal(docs.tone, "bientot");
  const expired = documentsGeste([{ company_id: MS, expired: true }, { company_id: FS_PLATRE, expired: false }], ctx())!;
  assert.equal(expired.title, "Renouvelez 2 documents");
  assert.equal(expired.primary.href, "/entreprises");
  // Un document expiré est sorti du dossier : jaune biffé, pas rouge.
  assert.equal(expired.tone, "sorti");
});

test("textes : lettres prêtes et questions prêtes (pièces d'abord)", () => {
  assert.equal(brouillonsGeste(0), null);
  const two = brouillonsGeste(2)!;
  assert.equal(two.title, "Relisez 2 lettres prêtes à partir");
  assert.equal(two.detail, "Rien à compléter.");
  assert.deepEqual(two.primary, { label: "Relire", href: "/lettres-et-offres?famille=lettres_a_relire" });
  assert.equal(two.shortLabel, "2 lettres prêtes");
  assert.equal(brouillonsGeste(1)?.title, "Relisez 1 lettre prête à partir");
  assert.equal(brouillonsGeste(1)?.shortLabel, "1 lettre prête");

  assert.equal(questionsGeste(0), null);
  const four = questionsGeste(4)!;
  assert.equal(four.kind, "questions");
  assert.equal(four.title, "Envoyez les questions de 4 offres");
  assert.equal(four.detail, "Les questions ont leur propre délai sur simap.");
  assert.deepEqual(four.primary, { label: "Voir les questions", href: "/lettres-et-offres?famille=offres_a_preparer" });
  assert.equal(four.shortLabel, "4 offres aux questions prêtes");
  assert.equal(questionsGeste(1)?.title, "Envoyez les questions de 1 offre");
  // Les questions passent juste après les lettres prêtes.
  assert.deepEqual(
    orderGestures([four, two]).map((g) => g.kind),
    ["brouillons", "questions"],
  );
});

/** Poste de devis : prix et total, ou sans prix (« À chiffrer »). */
function poste(designation: string, unitPrice: number | null, total: number | null) {
  return { cfc: "281.6", designation, quantity: 1, unit: "m2", unit_price: unitPrice, total };
}


test("textes : devis prêt, avec ou sans postes sans prix, « Ne pas l'envoyer »", () => {
  const r = row("devis_pret", "q7", APS, { amount_ht: 136.8, event_at: "2026-10-31T22:57:15Z" });
  const aps = quote("q7", APS, "2026-001", {
    client_name: "Jean-Pierre Kuntzer - ",
    positions: [poste("Carrelage extérieur de balcon", null, null), poste("Plinthe carrelée", 17.1, 136.8)],
  });
  const one = devisPretGeste(r, aps, ctx());
  assert.equal(one.kind, "devis_pret");
  assert.equal(one.title, "Envoyez le devis de Jean-Pierre Kuntzer");
  // La raison de la bande « à vérifier » d'abord : elle reste lisible quand la ligne se coupe.
  assert.equal(one.detail, "À chiffrer : 1 poste. Prêt, pas encore envoyé.");
  assert.equal(one.devisRef, `APS${NB}2026-001`);
  assert.deepEqual(one.amount, { value: 136.8, tax: "HT" });
  assert.deepEqual(one.primary, { label: "Ouvrir le devis", href: "/chantiers/devis/q7?depuis=accueil" });
  assert.equal(one.dismissQuoteId, "q7");
  assert.equal(one.handleQuoteId, null);
  assert.equal(one.tone, "verifier");
  assert.equal(one.shortLabel, "un devis prêt à envoyer");
  assert.equal(one.eventAt, "2026-10-31T22:57:15Z");

  const three = devisPretGeste(r, { ...aps, positions: [poste("a", null, null), poste("b", null, null), poste("c", null, null)] }, ctx());
  assert.equal(three.detail, "À chiffrer : 3 postes. Prêt, pas encore envoyé.");
  const priced = devisPretGeste({ ...r, amount_ht: 0 }, { ...aps, client_name: null, positions: [poste("b", 17.1, 136.8)] }, ctx());
  assert.equal(priced.title, "Envoyez le devis de votre client");
  assert.equal(priced.detail, "Prêt, pas encore envoyé.");
  assert.equal(priced.amount, null);
  assert.equal(priced.tone, "neutre");
  // Autres choses à faire : jamais « Ne pas l'envoyer ».
  assert.equal(sansSuiteGeste(r, aps, ctx()).dismissQuoteId, null);
});

function kept(fields: Partial<PlanKept> = {}, project: Partial<PlanKept["project"]> = {}): PlanKept {
  return {
    project_id: "p9",
    company_ids: [MS, FS_PLATRE],
    decided_at: "2026-10-31T09:15:00Z",
    project: {
      title: "RETROFIT DES CELLULES 6.4 kV DE JOULE PAR DE NOUVELLES CELLULES 24 KV SANS SF6",
      description: null,
      nature: null,
      commune: "Lausanne",
      offer_deadline: "2026-11-04T10:00:00Z",
      project_analyses: null,
      ...project,
    },
    drafts: [],
    ...fields,
  };
}

test("textes : offre gardée, titre en casse de phrase, délai, brouillon commencé", () => {
  const r: GestureRow = { ...row("offre_gardee", "p9", MS, { event_at: "2026-11-04T10:00:00Z", due_on: "2026-11-04" }), ref: "projet", project_id: "p9" };
  const geste = offreGardeeGeste(r, kept(), ctx());
  assert.equal(geste.kind, "offre_gardee");
  assert.equal(geste.key, "offre_gardee:projet:p9");
  assert.equal(geste.title, "Préparez l'offre : Retrofit des cellules 6.4 kV de joule par de…");
  // Titre de 60 caractères : coupé une seule fois, entre deux mots, le tout à 70 caractères au plus comme les autres titres.
  const sixty = offreGardeeGeste(r, kept({}, { title: "Transformation et agrandissement d'une villa familiale, Nyon" }), ctx()).title;
  assert.equal(sixty, "Préparez l'offre : Transformation et agrandissement d'une villa…");
  assert.ok(sixty.length <= 70);
  assert.equal(geste.detail, "Gardé au tri hier à\u00a010\u00a0h\u00a015.");
  assert.deepEqual(geste.due, { date: "2026-11-04T10:00:00Z", label: "Délai d'offre", kind: "fenetre", passe: "Délai d'offre passé" });
  assert.deepEqual(geste.primary, { label: "Préparer l'offre", href: "/chantiers/p9?depuis=accueil#offres" });
  assert.deepEqual(geste.companies.map((c) => c.id), [MS, FS_PLATRE]);
  assert.equal(geste.amount, null);
  assert.equal(geste.dismissQuoteId, null);
  assert.equal(geste.shortLabel, "une offre à préparer");
  assert.equal(geste.tone, "bientot");
  assert.equal(geste.devisRef, null);

  // Brouillon commencé par l'entreprise de la ligne : on l'ouvre.
  const started = offreGardeeGeste({ ...r, company_id: FS_PLATRE }, kept({ drafts: [{ id: "d1", company_id: FS_PLATRE, status: "brouillon" }] }), ctx());
  assert.equal(started.detail, "Gardé au tri hier à\u00a010\u00a0h\u00a015. Offre commencée, à compléter.");
  assert.deepEqual(started.primary, { label: "Ouvrir l'offre", href: `/chantiers/p9/offre/${FS_PLATRE}?depuis=accueil` });

  // Décision sans entreprise : company_id nul, pas de sceau.
  const none = offreGardeeGeste({ ...r, company_id: null }, kept({ company_ids: [] }), ctx());
  assert.deepEqual(none.companies, []);
  assert.equal(none.primary.label, "Préparer l'offre");

  // Ton : rouge le jour du délai, encre fine de demain à J-7, rien au-delà ; sans délai, celui de la ligne.
  const tone = (deadline: string | null, dueOn: string | null = null) =>
    offreGardeeGeste({ ...r, due_on: dueOn }, kept({}, { offer_deadline: deadline }), ctx()).tone;
  assert.equal(tone("2026-11-01T16:00:00Z"), "jour");
  assert.equal(tone("2026-11-02T09:30:00Z"), "bientot");
  assert.equal(tone("2026-11-08T10:00:00Z"), "bientot");
  assert.equal(tone("2026-11-09T10:00:00Z"), "neutre");
  assert.equal(tone(null), "neutre");
  assert.equal(tone(null, "2026-11-01"), "jour");
  assert.equal(offreGardeeGeste({ ...r, due_on: null }, kept({}, { offer_deadline: null }), ctx()).due, null);
});

test("base locale : les choses à faire avec les nombres du 2 novembre, dans l'ordre", () => {
  const dayCounts = counts({
    drafts_letters_ready: 0,
    drafts_questions_ready: 4,
    companies_sheet_incomplete: 5,
    g_client: 1,
    g_signe: 2,
    g_sans_suite: 1,
    g_part_non_envoyee: 1,
    g_devis_pret: 1,
  });
  const gestures = buildGestures({
    today: TODAY,
    counts: dayCounts,
    companies: COMPANIES,
    letters: LETTERS,
    rows: [
      row("sans_suite", "dc4b07c1-0267-4574-ac8b-9ce8dff88ddb", FS_PLATRE, { amount_ht: 17915.5, event_at: "2026-10-31T18:00:02.701Z" }),
      row("signe", "11111111-1111-4111-8111-111111111111", MS, { amount_ht: 210232.98, event_at: "2026-10-31T18:01:33.448Z" }),
      row("part_non_envoyee", "360cecf3-4a10-4e0f-b49b-d0835aed6353", FS_PLATRE, { amount_ht: 2800.2, event_at: "2026-10-31T19:25:08.521Z" }),
      row("signe", "14e66ea5-974d-44f8-a027-8c1aebf18d0c", MS, { amount_ht: 15910.84, amount_ttc: 17199.64, event_at: "2026-10-31T19:25:37.782Z" }),
      row("client", "894a09f7-37cb-48f7-9d29-1ca62e320def", MS, { amount_ht: 18980.25, event_at: "2026-11-01T00:14:57.795Z" }),
      row("devis_pret", "d309f335-5334-4ee7-9348-c0f2efebfdc7", APS, { amount_ht: 136.8, event_at: "2026-10-31T22:57:15.838Z" }),
    ],
    quotes: [
      quote("dc4b07c1-0267-4574-ac8b-9ce8dff88ddb", FS_PLATRE, "2026-001"),
      quote("11111111-1111-4111-8111-111111111111", MS, "2026-001", { client_name: "Client Exemple", sent_to: "client-test@exemple.local" }),
      quote("360cecf3-4a10-4e0f-b49b-d0835aed6353", FS_PLATRE, "2026-002"),
      quote("14e66ea5-974d-44f8-a027-8c1aebf18d0c", MS, "2026-003", { sent_to: "client-test@exemple.local", accepted_at: "2026-10-31T19:25:37.782Z" }),
      quote("894a09f7-37cb-48f7-9d29-1ca62e320def", MS, "2026-002", { sent_to: "client-test@exemple.local", accepted_at: "2026-11-01T00:15:01.153Z", view_count: 1 }),
      quote("d309f335-5334-4ee7-9348-c0f2efebfdc7", APS, "2026-001", {
        client_name: "Jean-Pierre Kuntzer -",
        positions: [poste("Carrelage extérieur de balcon", null, null), poste("Plinthe carrelée", 17.1, 136.8)],
      }),
    ],
    envois: [],
    messages: [
      {
        quote_id: "894a09f7-37cb-48f7-9d29-1ca62e320def",
        kind: "question",
        body: "Bonjour, est-il possible de commencer les travaux en mars ?",
        phone: null,
        created_at: "2026-11-01T00:14:57.795Z",
      },
    ],
    ready: [],
    documents: [],
    entreprise: null,
  });

  assert.deepEqual(
    gestures.map((g) => g.title),
    [
      "Répondez à votre client",
      "Fixez le début des travaux avec Client Exemple",
      "Fixez le début des travaux avec votre client",
      "Complétez les cartes des 5 entreprises",
      "Envoyez les questions de 4 offres",
      "Envoyez le devis de Jean-Pierre Kuntzer",
      "Donnez une suite au devis de votre client",
      "Envoyez la part FS Plâtrerie du devis groupé",
    ],
  );
  // 0 lettre prête : pas de ligne « Relisez … lettres prêtes ».
  assert.equal(
    gestures.some((g) => g.kind === "brouillons"),
    false,
  );
  // HT partout, y compris le devis signé en ligne (décision 7g).
  assert.deepEqual(gestures[1].amount, { value: 210232.98, tax: "HT" });
  assert.deepEqual(gestures[2].amount, { value: 15910.84, tax: "HT" });
  assert.equal(
    gestures.every((g) => g.amount == null || g.amount.tax === "HT"),
    true,
  );
  assert.deepEqual(gestures[5].amount, { value: 136.8, tax: "HT" });
  assert.equal(gestures[5].dismissQuoteId, "d309f335-5334-4ee7-9348-c0f2efebfdc7");
  assert.deepEqual(gestures[6].amount, { value: 17915.5, tax: "HT" });
  assert.equal(gestures[6].primary.href, "/chantiers/devis/dc4b07c1-0267-4574-ac8b-9ce8dff88ddb?depuis=accueil");
  assert.deepEqual(gestures[7].amount, { value: 2800.2, tax: "HT" });
  assert.equal(gestures[3].detail, "Il manque le signataire, le téléphone, l'e-mail et la localité de base.");
  // Sigles des devis.
  assert.deepEqual(
    gestures.map((g) => g.devisRef),
    [`MS${NB}2026-002`, `MS${NB}2026-001`, `MS${NB}2026-003`, null, null, `APS${NB}2026-001`, `FSP${NB}2026-001`, `FSP${NB}2026-002`],
  );
  assert.deepEqual(
    gestures.map((g) => g.tone),
    ["neutre", "gagne", "gagne", "neutre", "neutre", "verifier", "verifier", "verifier"],
  );
  // Même nombre que la part « choses à faire » de l'icône de l'application.
  assert.equal(chosesHorsTri(dayCounts), gestures.length);
  // Alerte du matin : les deux devis signés qui suivent la question n'en font qu'un.
  assert.equal(
    `Puis : ${alertLabels(gestures).join(" et ")}.`,
    "Puis : 2 devis signés à planifier et les cartes des entreprises à compléter.",
  );
});

test("alerte du matin : les choses d'une même sorte sont regroupées, au pluriel", () => {
  const label = (kind: Geste["kind"], key: string, shortLabel: string) => geste(kind, key, { shortLabel });
  const question = label("client", "client:devis:a", "une question de client");
  const version = label("client", "client:devis:b", "une demande de nouvelle version");
  const signeDevis = label("signe", "signe:devis:c", "un devis signé à planifier");
  const signeEnvoi = label("signe", "signe:envoi:d", "une affaire gagnée à planifier");
  const relances = label("relances", "relances", "3 lettres et offres à relancer");
  const brouillons = label("brouillons", "brouillons", "5 lettres prêtes");

  // La première chose à faire est le titre de l'alerte : le décompte commence à la deuxième.
  assert.deepEqual(alertLabels([signeDevis, signeDevis, relances, brouillons]), ["un devis signé à planifier", "3 lettres et offres à relancer"]);
  assert.deepEqual(alertLabels([relances, question, question, question, brouillons]), ["3 questions de client", "5 lettres prêtes"]);
  // Sortes mêlées : un libellé commun.
  assert.deepEqual(alertLabels([relances, question, version]), ["2 clients à qui répondre"]);
  assert.deepEqual(alertLabels([relances, signeDevis, signeEnvoi, brouillons]), ["2 affaires gagnées à planifier", "5 lettres prêtes"]);
  // Une seule chose à faire, ou aucune : rien après le titre.
  assert.deepEqual(alertLabels([relances]), []);
  assert.deepEqual(alertLabels([]), []);
  assert.deepEqual(alertLabels([relances, brouillons, question, signeDevis], 1, 3), ["5 lettres prêtes", "une question de client", "un devis signé à planifier"]);
});

// ---------------------------------------------------------------------------------------------------------------------
// Ailleurs (v3.5 « Pour quelle entreprise »)

// Décomptes de la base locale le 6 nov. à 20 h 29 (day_counts(t, X) et sa clé « toutes ») : seules les clés non nulles.
const TOUTES_6_NOV = counts({
  drafts_questions_ready: 4,
  companies_sheet_incomplete: 5,
  g_devis_pret: 1,
});
const ENTREPRISES_6_NOV = {
  MS: counts({
    drafts_questions_ready: 1,
    companies_sheet_incomplete: 1,
  }),
  FSC: counts({
    drafts_questions_ready: 1,
    companies_sheet_incomplete: 1,
  }),
  FSP: counts({
    companies_sheet_incomplete: 1,
  }),
  Uniform: counts({
    drafts_questions_ready: 2,
    companies_sheet_incomplete: 1,
  }),
  APS: counts({
    companies_sheet_incomplete: 1,
    g_devis_pret: 1,
  }),
};

test("ailleurs : clé par clé, les nombres du 6 novembre (3 pour MS, FSC, FSP et Uniform, 2 pour APS)", () => {
  const choses = Object.fromEntries(Object.entries(ENTREPRISES_6_NOV).map(([nom, x]) => [nom, ailleursDe(TOUTES_6_NOV, x).choses]));
  assert.deepEqual(choses, { MS: 3, FSC: 3, FSP: 3, Uniform: 3, APS: 2 });
  // La différence des nombres de choses à faire (1 pour MS) cachait les questions prêtes et les feuilles des autres.
  assert.equal(chosesHorsTri(TOUTES_6_NOV) - chosesHorsTri(ENTREPRISES_6_NOV.MS), 1);
  for (const x of Object.values(ENTREPRISES_6_NOV)) assert.equal(ailleursDe(TOUTES_6_NOV, x).clients, 0);
});

test("ailleurs : questions prêtes, relances et clients des autres entreprises ; rien quand X est toutes", () => {
  // Une chose groupée de X ne cache pas celle des autres.
  assert.equal(ailleursDe(counts({ drafts_questions_ready: 4 }), counts({ drafts_questions_ready: 1 })).choses, 1);
  assert.ok(ailleursDe(counts({ lettres_a_relancer: 5 }), counts({ lettres_a_relancer: 1 })).choses >= 1);
  // Les clients qui attendent ailleurs sont comptés à part, et dans les choses.
  assert.deepEqual(ailleursDe(counts({ g_client: 3, g_signe: 1 }), counts({ g_client: 1 })), { choses: 3, clients: 2 });
  // X = toutes : rien ailleurs.
  assert.deepEqual(ailleursDe(TOUTES_6_NOV, TOUTES_6_NOV), { choses: 0, clients: 0 });
});

test("feuille des entreprises : avec une entreprise choisie, la ligne ne nomme qu'elle ; sans, les 5", () => {
  const input = (entreprise: string | null) => ({
    today: TODAY,
    counts: counts({ companies_sheet_incomplete: entreprise ? 1 : 5 }),
    companies: COMPANIES,
    letters: LETTERS,
    rows: [],
    quotes: [],
    envois: [],
    messages: [],
    ready: [],
    documents: [],
    entreprise,
  });
  const feuille = (entreprise: string | null) => buildGestures(input(entreprise)).find((g) => g.kind === "mise_en_route")!;
  const ms = feuille(MS);
  assert.equal(ms.title, "Complétez la carte de MS Charpente et Couverture");
  assert.deepEqual(ms.primary, { label: "Compléter la carte", href: `/carte-entreprise/${MS}` });
  assert.deepEqual(
    ms.companies.map((c) => c.id),
    [MS],
  );
  assert.equal(ms.detail, "Il manque le signataire, le téléphone, l'e-mail et la localité de base.");
  const toutes = feuille(null);
  assert.equal(toutes.title, "Complétez les cartes des 5 entreprises");
  assert.equal(toutes.companies.length, 5);
});

test("lettres à relancer : le geste, l'alerte et la pastille disent le nombre de la liste ouverte (lettres_a_relancer), pas les relances préparées", () => {
  // Les relances préparées ne sont plus un nombre de day_counts : seule la liste ouverte (lettres_a_relancer) dit le nombre.
  const input = (aRelancer: number) => ({
    today: TODAY,
    counts: counts({ lettres_a_relancer: aRelancer }),
    companies: COMPANIES,
    letters: LETTERS,
    rows: [],
    quotes: [],
    envois: [],
    messages: [],
    ready: [],
    documents: [],
    entreprise: null,
  });
  const relances = (aRelancer: number) => buildGestures(input(aRelancer)).filter((g) => g.kind === "relances");
  // Quatre lignes « à relancer » (dont des dates de relance arrivées sans relance préparée) : 4.
  const quatre = relances(4);
  assert.equal(quatre.length, 1);
  assert.equal(quatre[0].title, "Relancez 4 lettres et offres");
  assert.equal(quatre[0].shortLabel, "4 lettres et offres à relancer");
  assert.equal(quatre[0].primary.href, "/lettres-et-offres?famille=a_relancer");
  assert.equal(relances(1)[0].title, "Relancez 1 lettre ou offre");
  // La liste est vide : pas de geste (la relance d'un devis se dit avec son devis).
  assert.deepEqual(relances(0), []);
  // La pastille de l'icône compte le sujet une fois, quand la liste n'est pas vide ; les relances préparées seules n'y comptent plus.
  const zero = counts({});
  assert.equal(chosesHorsTri(counts({ lettres_a_relancer: 4 })) - chosesHorsTri(zero), 1);
  // « Ailleurs » : les lettres à relancer des autres entreprises.
  assert.equal(ailleursDe(counts({ lettres_a_relancer: 5 }), counts({ lettres_a_relancer: 5 })).choses, ailleursDe(zero, zero).choses);
  assert.equal(ailleursDe(counts({ lettres_a_relancer: 5 }), counts({ lettres_a_relancer: 1 })).choses - ailleursDe(zero, zero).choses, 1);
});

test("lettres à relancer absentes (null : la lecture de la liste a manqué) : ni geste, ni pastille, ni « Ailleurs » ; les autres nombres continuent", () => {
  const absent = counts({ lettres_a_relancer: null, drafts_letters_ready: 2, g_signe: 1 });
  const gestes = buildGestures({
    today: TODAY,
    counts: absent,
    companies: COMPANIES,
    letters: LETTERS,
    rows: [],
    quotes: [],
    envois: [],
    messages: [],
    ready: [],
    documents: [],
    entreprise: null,
  });
  // Pas de « Relancez 0 lettres et offres » : aucun geste des relances ; les lettres prêtes restent.
  assert.deepEqual(gestes.filter((g) => g.kind === "relances"), []);
  assert.ok(gestes.some((g) => g.kind === "brouillons"));
  assert.ok(gestes.every((g) => !/\\b0 lettre|NaN|null/.test(`${g.title} ${g.shortLabel}`)));
  // La pastille : les autres choses (une une par une, les lettres prêtes), rien pour le sujet absent.
  assert.equal(chosesHorsTri(absent), chosesHorsTri(counts({ lettres_a_relancer: 0, drafts_letters_ready: 2, g_signe: 1 })));
  assert.equal(chosesHorsTri(absent), 2);
  // « Ailleurs » : absent d'un côté ou de l'autre, le sujet ne compte pas ; les autres nombres oui.
  const toutes = counts({ lettres_a_relancer: 4, drafts_letters_ready: 3 });
  const ici = counts({ lettres_a_relancer: null, drafts_letters_ready: 1 });
  assert.equal(ailleursDe(toutes, ici).choses, 1);
  assert.equal(ailleursDe({ ...toutes, lettres_a_relancer: null }, counts({ lettres_a_relancer: 1 })).choses, 1);
  assert.equal(ailleursDe(toutes, counts({ lettres_a_relancer: 1, drafts_letters_ready: 1 })).choses, 2, "lus des deux côtés : compté");
});

test("un devis, une relance à valider, une date à venir (20261117540000 : « suivi ») : une seule chose dans la pastille et dans « Ailleurs »", () => {
  const zero = counts({});
  // La base le compte dans g_suivi (les relances préparées ne sont plus un nombre de day_counts) : une seule chose.
  const devis = counts({ g_suivi: 1 });
  assert.equal(chosesHorsTri(devis) - chosesHorsTri(zero), 1);
  assert.equal(ailleursDe(devis, zero).choses - ailleursDe(zero, zero).choses, 1);
});

test("le rappel d'un devis (20261117550000) : sa ligne, ses mots dans l'alerte, compté une fois (pastille, « Ailleurs »)", async () => {
  const { rappelDevisGeste } = await import("./rules");
  const { rappelEnClair } = await import("@/chantiers/aujourdhui");
  const g = rappelDevisGeste(row("rappel_devis", "q7", MS, { event_at: "2026-10-01T09:00:00Z", amount_ht: 18000 }), quote("q7", MS, "2026-007", { client_name: "M. Rochat" }), ctx());
  assert.equal(g.kind, "rappel_devis");
  assert.equal(g.title, "Le devis de M. Rochat attend depuis un mois");
  assert.equal(g.detail, "Gagné, perdu, ou le laisser ?");
  assert.equal(g.shortLabel, "un devis qui attend une réponse");
  assert.equal(g.due, null);
  assert.match(g.primary.href, /\/chantiers\/devis\/q7/);
  // La ligne d'« Aussi à faire » : la question entière.
  assert.equal(rappelEnClair(g.kind, g.title, g.detail, []).titre, "Le devis de M. Rochat attend depuis un mois : gagné, perdu, ou le laisser ?");
  // buildGestures le reconnaît ; deux devis se disent ensemble dans l'alerte.
  const input = {
    today: TODAY, counts: counts({ g_rappel_devis: 2 }), companies: COMPANIES, letters: LETTERS,
    rows: [row("rappel_devis", "q7", MS, { event_at: "2026-10-01T09:00:00Z" }), row("rappel_devis", "q8", MS, { event_at: "2026-10-01T09:00:00Z" })],
    quotes: [quote("q7", MS, "2026-007"), quote("q8", MS, "2026-008")], envois: [], messages: [], ready: [], documents: [], entreprise: null,
  };
  const gestes = buildGestures(input).filter((x) => x.kind === "rappel_devis");
  assert.equal(gestes.length, 2);
  assert.deepEqual(alertLabels([gestes[0], ...gestes], 1), ["2 devis qui attendent une réponse"]);
  // Compté une fois chacun, comme les autres gestes : pastille et « Ailleurs ».
  const zero = counts({});
  assert.equal(chosesHorsTri(counts({ g_rappel_devis: 2 })) - chosesHorsTri(zero), 2);
  assert.equal(ailleursDe(counts({ g_rappel_devis: 3 }), counts({ g_rappel_devis: 1 })).choses - ailleursDe(zero, zero).choses, 2);
  // Zéro : rien ; les lettres à relancer absentes (null) n'y changent rien.
  assert.equal(chosesHorsTri(counts({ g_rappel_devis: 0 })), chosesHorsTri(zero));
  assert.equal(chosesHorsTri(counts({ g_rappel_devis: 1, lettres_a_relancer: null })) - chosesHorsTri(counts({ lettres_a_relancer: null })), 1);
  // La clé est lue de day_counts, et la sorte fait partie des rappels d'« Aussi à faire ».
  const { DAY_COUNT_KEYS: cles } = await import("./types");
  assert.ok(cles.includes("g_rappel_devis"));
  const { SORTES_RAPPELS } = await import("./plan");
  assert.ok((SORTES_RAPPELS as readonly string[]).includes("rappel_devis"));
});

test("un sujet, un compte : une lettre dont la date est arrivée ne se dit et ne compte que par « Relancez N lettres et offres »", () => {
  // La base (20261117550000) ne rend plus de « suivi » d'envoi : g_suivi ne compte que les devis.
  const lettre = counts({ g_suivi: 0, lettres_a_relancer: 1 });
  const zero = counts({});
  assert.equal(chosesHorsTri(lettre) - chosesHorsTri(zero), 1, "une seule chose dans la pastille");
  assert.equal(ailleursDe(counts({ lettres_a_relancer: 1 }), counts({ lettres_a_relancer: 0 })).choses - ailleursDe(zero, zero).choses, 1, "une seule dans « Ailleurs »");
  // Une ligne « suivi » d'envoi venue d'une base ancienne : pas de « Faites le point » en plus du geste des lettres.
  const input = {
    today: TODAY, counts: lettre, companies: COMPANIES, letters: LETTERS,
    rows: [{ ...row("suivi", "e2", MS, { due_on: TODAY }), ref: "envoi", project_id: "p2" }],
    quotes: [], envois: [{ id: "e2", kind: "prise_de_contact", project_id: "p2", company_id: MS, title: "(Essai) Rural à Moudon" }], messages: [], ready: [], documents: [], entreprise: null,
  };
  const gestes = buildGestures(input).filter((g) => g.kind === "suivi" || g.kind === "relances");
  assert.deepEqual(gestes.map((g) => g.kind), ["relances"], "aucun « suivi » de lettre, un seul geste des lettres");
  assert.equal(gestes[0].title, "Relancez 1 lettre ou offre");
  // L'alerte : plus de « une action de suivi prévue » pour une lettre ; des suivis groupés sont des relances de devis.
  assert.deepEqual(alertLabels([gestes[0], ...gestes], 1), ["1 lettre ou offre à relancer"]);
  const d = [1, 2].map((i) => suiviGeste(row("suivi", `q${i}`, MS, { due_on: TODAY }), { quote: quote(`q${i}`, MS, `2026-00${i}`) }, ctx()));
  assert.deepEqual(alertLabels([d[0], ...d], 1), ["2 relances de devis prévues"]);
});
