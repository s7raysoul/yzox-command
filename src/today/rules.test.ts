import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alertLabels,
  brouillonsGeste,
  buildGestures,
  clientGeste,
  consultationLabel,
  devisPretGeste,
  documentsGeste,
  gestureCount,
  miseEnRouteGeste,
  offreGardeeGeste,
  orderGestures,
  readyGeste,
  relancesGeste,
  reluGeste,
  sansSuiteGeste,
  signeGeste,
  startChoices,
  suiviGeste,
  triDetail,
  triGeste,
  triProgress,
  triProgressSentence,
  type GestureRow,
  type PlanCompany,
  type PlanKept,
  type PlanQuote,
} from "./rules";
import { DAY_COUNT_KEYS, type DayCountKey, type Geste } from "./types";

// Dimanche 1er novembre 2026 : le jour des données locales.
const TODAY = "2026-11-01";

const MS = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";
const FS_PLATRE = "be3a8bb3-fef1-4d9b-9c30-4a367cd466dd";

function company(id: string, name: string, cfc: string[], fields: Partial<PlanCompany> = {}): PlanCompany {
  return { id, name, cfc_codes: cfc, is_active: true, signatory_name: null, phone: null, email: null, ...fields };
}

// Les cinq entreprises de la base locale, toutes sans signataire, téléphone ni e-mail.
const COMPANIES = [
  company("e6a3ea0c-4aeb-4835-b278-89026ceae0ee", "FS Chauffage et Sanitaire", ["24"]),
  company("9dc6945b-4b3d-4c5d-81dd-3958bb2cd791", "Uniform", []),
  company("43b4f305-ae08-484f-b27f-cfa132c132b6", "APS Concept Carrelage", ["281"]),
  company(FS_PLATRE, "FS Plâtrerie et Peinture", ["285"]),
  company(MS, "MS Charpente et Couverture", ["214"]),
];

function ctx(companies = COMPANIES) {
  return { today: TODAY, companies: new Map(companies.map((c) => [c.id, c])) };
}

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

function counts(values: Partial<Record<DayCountKey, number>> = {}): Record<DayCountKey, number> {
  return { ...(Object.fromEntries(DAY_COUNT_KEYS.map((k) => [k, 0])) as Record<DayCountKey, number>), ...values };
}

function tri(decided: number, due: number, extra: Partial<Parameters<typeof triProgress>[0]> = {}) {
  return triProgress({ decided, due, segments: [], closingSoon: 0, missed: 0, reserve: 0, today: TODAY, ...extra });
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
    tone: "neutral",
    ...fields,
  };
}

// ---------------------------------------------------------------------------------------------------------------------

test("tri : progression du lot de 20", () => {
  assert.deepEqual(
    (({ target, done, extra, remaining }) => ({ target, done, extra, remaining }))(tri(0, 0)),
    { target: 0, done: 0, extra: 0, remaining: 0 },
  );
  const pick = (t: ReturnType<typeof tri>) => [t.target, t.done, t.extra, t.remaining];
  assert.deepEqual(pick(tri(7, 176)), [20, 7, 0, 13]);
  assert.deepEqual(pick(tri(20, 176)), [20, 20, 0, 0]);
  assert.deepEqual(pick(tri(26, 150)), [20, 20, 6, 0]);
  // 5 chantiers en tout aujourd'hui, 2 déjà triés.
  assert.deepEqual(pick(tri(2, 3)), [5, 2, 0, 3]);
  assert.equal(tri(0, 0).closingDay, "mardi");
});

test("tri : titre, phrase et bouton", () => {
  assert.equal(triGeste(tri(0, 176))?.title, "Triez les 20 chantiers du jour");
  assert.equal(triGeste(tri(0, 176))?.primary.label, "Trier les chantiers");
  assert.equal(triGeste(tri(7, 176))?.title, "Encore 13 chantiers à trier aujourd'hui");
  assert.equal(triGeste(tri(7, 176))?.primary.label, "Reprendre le tri");
  assert.equal(triGeste(tri(4, 1))?.title, "Triez le dernier chantier du jour");
  assert.equal(triGeste(tri(20, 176)), null);
  assert.equal(triGeste(tri(0, 0)), null);
  assert.equal(triGeste(tri(0, 1))?.shortLabel, "1 chantier à trier");
  assert.equal(triGeste(tri(0, 176))?.shortLabel, "20 chantiers à trier");

  assert.equal(triDetail(tri(0, 20, { closingSoon: 1 })), "Les plus urgents d'abord : 1 ferme d'ici mardi.");
  assert.equal(triDetail(tri(0, 20, { closingSoon: 3 })), "Les plus urgents d'abord : 3 ferment d'ici mardi.");
  assert.equal(
    triDetail(tri(0, 20, { closingSoon: 2, missed: 1 })),
    "Les plus urgents d'abord : 2 ferment d'ici mardi. Hier, 1 chantier pertinent a fermé sans décision.",
  );
  assert.equal(triDetail(tri(0, 20, { missed: 4 })), "Hier, 4 chantiers pertinents ont fermé sans décision.");
  assert.equal(triDetail(tri(0, 20)), null);
});

test("tri : ligne sous le mètre, la même sur l'accueil et dans le Tri, au singulier et au pluriel", () => {
  assert.equal(triProgressSentence(tri(0, 1)), "0 sur 1. Encore 1 pour finir le chantier du jour.");
  assert.equal(triProgressSentence(tri(0, 2)), "0 sur 2. Encore 2 pour finir les 2 du jour.");
  assert.equal(triProgressSentence(tri(7, 176)), "7 sur 20. Encore 13 pour finir les 20 du jour.");
  assert.equal(triProgressSentence(tri(1, 0)), "Le chantier du jour est trié.");
  assert.equal(triProgressSentence(tri(2, 0)), "Les 2 du jour sont triés.");
  assert.equal(triProgressSentence(tri(26, 150)), "Les 20 du jour sont triés. Et 6 de plus.");
  assert.equal(triProgressSentence(tri(0, 0)), null);
});

test("classement : question, devis signé, devis relu, fiche à compléter, puis Tri", () => {
  const ordered = orderGestures([
    geste("tri", "tri"),
    geste("mise_en_route", "mise_en_route"),
    geste("relu", "relu:devis:a", { sortAmount: 90_000 }),
    geste("signe", "signe:devis:b", { sortAmount: 50_000 }),
    geste("client", "client:devis:c", { sortAmount: 100 }),
  ]);
  assert.deepEqual(
    ordered.map((g) => g.kind),
    ["client", "signe", "relu", "mise_en_route", "tri"],
  );
});

test("classement : un message prêt qui ferme demain passe juste après les questions", () => {
  const urgent = readyGeste(
    [{ status: "a_imprimer", window: { date: "2026-11-02", label: "Fin d'enquête" } }],
    { ready_contacts: 2, letters_to_post: 2 },
    ctx(),
  )!;
  assert.equal(urgent.kind, "urgent");
  assert.equal(urgent.title, "Postez 2 lettres avant demain");
  assert.equal(urgent.detail, "Le premier ferme demain (fin d'enquête).");
  assert.equal(urgent.tone, "warning");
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
    companies_incomplete: 5,
    followups_to_validate: 0,
    drafts_sendable: 4,
    drafts_blocked: 6,
    documents_expiring: 2,
  });
  assert.equal(gestureCount(c, { remaining: 20 }), 11 + 5);
  assert.equal(gestureCount(c, { remaining: 0 }), 11 + 4);
  // Des brouillons bloqués seulement : aucune chose « brouillons ».
  assert.equal(gestureCount(counts({ drafts_blocked: 6 }), { remaining: 0 }), 0);
  assert.equal(gestureCount(counts({ drafts_sendable: 1 }), { remaining: 0 }), 1);
  assert.equal(gestureCount(counts(), { remaining: 0 }), 0);
});

test("classement : dans un même rang et à montant égal, l'échéance la plus proche d'abord", () => {
  const ordered = orderGestures([
    geste("offre_gardee", "offre_gardee:projet:sans", { eventAt: "2026-10-31T08:00:00Z" }),
    geste("offre_gardee", "offre_gardee:projet:loin", { due: { date: "2026-11-20T10:00:00Z", label: "Délai d'offre" }, eventAt: "2026-11-01T08:00:00Z" }),
    geste("offre_gardee", "offre_gardee:projet:proche", { due: { date: "2026-11-03T10:00:00Z", label: "Délai d'offre" }, eventAt: "2026-10-01T08:00:00Z" }),
    geste("offre_gardee", "offre_gardee:projet:jour", { due: { date: "2026-11-02", label: "Délai d'offre" } }),
  ]);
  assert.deepEqual(
    ordered.map((g) => g.key),
    ["offre_gardee:projet:jour", "offre_gardee:projet:proche", "offre_gardee:projet:loin", "offre_gardee:projet:sans"],
  );
  // Le montant passe avant l'échéance.
  const byAmount = orderGestures([
    geste("suivi", "suivi:devis:proche", { sortAmount: 10, due: { date: "2026-11-02", label: "Prochaine action" } }),
    geste("suivi", "suivi:devis:gros", { sortAmount: 5_000, due: { date: "2026-11-09", label: "Prochaine action" } }),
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
  assert.equal(one.detail, "« Bonjour, est-il possible de commencer en mars ? » Question sur le devis n° 2026-002, aujourd'hui à\u00a01\u00a0h\u00a014.");
  assert.equal(one.shortLabel, "une question de client");
  assert.deepEqual(one.primary, { label: "Écrire", href: "mailto:client@exemple.ch?subject=Votre%20devis%20n%C2%B0%202026-002", kind: "mailto" });
  assert.equal(one.secondary?.label, "Ouvrir le devis");
  assert.equal(one.handleQuoteId, "q1");
  assert.deepEqual(one.amount, { value: 18980.25, tax: "HT" });

  const two = clientGeste(r, { ...q, client_name: "Mme Favre" }, [message, { ...message, phone: "079 123 45 67", created_at: "2026-10-31T15:10:00Z" }], ctx());
  assert.equal(two.title, "Répondez à Mme Favre");
  assert.equal(two.detail, "2 messages sur le devis n° 2026-002, le dernier aujourd'hui à\u00a01\u00a0h\u00a014.");
  assert.deepEqual(two.primary, { label: "Appeler", href: "tel:0791234567", kind: "tel" });

  const silent = clientGeste(r, quote("q1", MS, "2026-002"), [message], ctx());
  assert.deepEqual(silent.primary, { label: "Ouvrir le devis", href: `/entreprises/${MS}/devis/q1` });
  assert.equal(silent.secondary, null);

  const renew = clientGeste(r, q, [{ ...message, kind: "nouvelle_version", body: null }], ctx());
  assert.equal(renew.title, "Préparez une nouvelle version pour votre client");
  assert.equal(renew.detail, "Le lien du devis n° 2026-002 n'était plus valable, aujourd'hui à\u00a01\u00a0h\u00a014.");
  assert.equal(renew.primary.label, "Ouvrir le devis");
});

test("textes : devis signé en ligne, noté gagné, envoi gagné", () => {
  const online = signeGeste(
    row("signe", "q3", MS, { amount_ht: 15910.84, amount_ttc: 17199.64, event_at: "2026-10-31T19:25:37Z" }),
    { quote: quote("q3", MS, "2026-003", { accepted_at: "2026-10-31T19:25:37Z" }) },
    ctx(),
  );
  assert.equal(online.title, "Fixez le début des travaux avec votre client");
  assert.equal(online.detail, "Devis n° 2026-003 signé hier à\u00a020\u00a0h\u00a025.");
  assert.deepEqual(online.amount, { value: 17199.64, tax: "TTC" });
  assert.equal(online.sortAmount, 15910.84);
  assert.deepEqual(online.primary, { label: "Fixer le début", href: "/gagne/devis/q3" });
  assert.equal(online.tone, "success");

  const noted = signeGeste(
    row("signe", "q1", MS, { amount_ht: 210232.98, event_at: "2026-10-31T18:01:33Z" }),
    { quote: quote("q1", MS, "2026-001", { client_name: "Client Exemple" }) },
    ctx(),
  );
  assert.equal(noted.title, "Fixez le début des travaux avec Client Exemple");
  assert.equal(noted.detail, "Devis n° 2026-001 noté gagné hier à\u00a019\u00a0h\u00a001.");
  assert.deepEqual(noted.amount, { value: 210232.98, tax: "HT" });

  const envoi = signeGeste(
    { ...row("signe", "e1", MS, { amount_ht: 42000, event_at: "2026-10-20T08:00:00Z" }), ref: "envoi", project_id: "p1" },
    { envoi: { id: "e1", project_id: "p1", company_id: MS, title: "Villa à Thierrens" } },
    ctx(),
  );
  assert.equal(envoi.title, "Fixez le début des travaux : Villa à Thierrens");
  assert.equal(envoi.detail, "Affaire notée gagnée le 20 octobre à\u00a010\u00a0h.");
  assert.equal(envoi.primary.href, "/gagne/envoi/e1");
});

test("textes : devis relu, 1re et 3e consultation, Rappelez ou Relancez", () => {
  const r = row("relu", "q4", MS, { amount_ht: 5000, event_at: "2026-11-01T08:30:00Z", due_on: "2026-11-05" });
  const first = reluGeste(r, quote("q4", MS, "2026-004", { view_count: 1, client_phone: "021 555 00 00" }), ctx());
  assert.equal(first.title, "Rappelez votre client");
  assert.equal(first.detail, "Votre devis n° 2026-004 a été relu aujourd'hui à\u00a09\u00a0h\u00a030 (1re consultation).");
  assert.equal(first.primary.kind, "tel");
  assert.deepEqual(first.due, { date: "2026-11-05", label: "Prochaine action" });
  assert.equal(first.late, false);
  const third = reluGeste(r, quote("q4", MS, "2026-004", { view_count: 3, client_name: "M. Rochat" }), ctx());
  assert.equal(third.title, "Relancez M. Rochat");
  assert.equal(third.detail, "Votre devis n° 2026-004 a été relu aujourd'hui à\u00a09\u00a0h\u00a030 (3e consultation).");
  assert.equal(consultationLabel(1), "1re consultation");
  assert.equal(consultationLabel(3), "3e consultation");
});

test("textes : suivi d'un devis en retard et d'un envoi", () => {
  const late = suiviGeste(row("suivi", "q5", MS, { due_on: "2026-10-28", event_at: "2026-10-27T23:00:00Z" }), { quote: quote("q5", MS, "2026-005") }, ctx());
  assert.equal(late.title, "Relancez votre client");
  assert.equal(late.detail, "Action prévue pour le devis n° 2026-005.");
  assert.equal(late.late, true);
  assert.equal(late.tone, "warning");
  const envoi = suiviGeste(
    { ...row("suivi", "e2", MS, { due_on: TODAY }), ref: "envoi", project_id: "p2" },
    { envoi: { id: "e2", project_id: "p2", company_id: MS, title: "Transformation d'un rural en deux logements à Moudon" } },
    ctx(),
  );
  assert.equal(envoi.title, "Faites le point : Transformation d'un rural en deux logements à Moudon");
  assert.equal(envoi.detail, "Action prévue pour MS Charpente et Couverture.");
  assert.deepEqual(envoi.primary, { label: "Ouvrir le suivi", href: `/projets/p2/offre/${MS}` });
  assert.equal(envoi.late, false);
});

test("textes : sans suite, avec ou sans e-mail du client, la feuille du Suivi d'abord", () => {
  const r = row("sans_suite", "q6", FS_PLATRE, { amount_ht: 17915.5, event_at: "2026-10-31T18:00:02Z" });
  const geste = sansSuiteGeste(r, quote("q6", FS_PLATRE, "2026-001"), ctx());
  assert.equal(geste.detail, "Envoyé hier à\u00a019\u00a0h, sans prochaine action ni e-mail du client.");
  assert.deepEqual(geste.primary, { label: "Ouvrir le suivi", href: "/suivi?devis=q6" });
  assert.deepEqual(geste.secondary, { label: "Ouvrir le devis", href: `/entreprises/${FS_PLATRE}/devis/q6` });
  assert.equal(
    sansSuiteGeste(r, quote("q6", FS_PLATRE, "2026-001", { sent_to: "a@b.ch" }), ctx()).detail,
    "Envoyé hier à\u00a019\u00a0h, sans prochaine action.",
  );
});

test("textes : fiches à compléter, une ou plusieurs entreprises", () => {
  const one = miseEnRouteGeste([company(MS, "MS Charpente et Couverture", ["214"], { signatory_name: "Marc", email: "ms@exemple.ch" })], ctx())!;
  assert.equal(one.title, "Complétez la fiche de MS Charpente et Couverture");
  assert.equal(one.detail, "Il manque le téléphone : vos messages contiendraient « [à compléter] » et ne pourraient pas partir.");
  assert.deepEqual(one.primary, { label: "Compléter la fiche", href: `/entreprises/${MS}#vitrine` });
  const elided = miseEnRouteGeste([company("x", "APS Concept Carrelage", ["281"])], ctx())!;
  assert.equal(elided.title, "Complétez la fiche d'APS Concept Carrelage");
  const many = miseEnRouteGeste(COMPANIES, ctx())!;
  assert.equal(many.title, "Complétez les fiches de 5 entreprises");
  assert.equal(many.detail, "Il manque le signataire, le téléphone et l'e-mail : vos messages contiendraient « [à compléter] » et ne pourraient pas partir.");
  assert.deepEqual(many.primary, { label: "Compléter les fiches", href: "/entreprises" });
  assert.equal(miseEnRouteGeste([company(MS, "MS", [], { signatory_name: "A", phone: "1", email: "e" })], ctx()), null);
});

test("textes : messages prêts, relances, brouillons et documents au singulier et au pluriel", () => {
  const thursday = { date: "2026-11-05", label: "Fin d'enquête" as const };
  const ready = readyGeste([{ status: "pret", window: thursday }], { ready_contacts: 3, letters_to_post: 1 }, ctx())!;
  assert.equal(ready.kind, "prets");
  assert.equal(ready.title, "Faites partir 3 messages communs");
  assert.equal(ready.detail, "Le premier ferme jeudi (fin d'enquête).");
  assert.equal(ready.shortLabel, "3 messages communs à envoyer");
  const letter = readyGeste([{ status: "a_imprimer", window: thursday }], { ready_contacts: 1, letters_to_post: 1 }, ctx())!;
  assert.equal(letter.title, "Postez 1 lettre");
  assert.equal(letter.shortLabel, "1 lettre à poster");
  const today = readyGeste([{ status: "pret", window: { date: TODAY, label: "Délai d'offre" } }], { ready_contacts: 1, letters_to_post: 0 }, ctx())!;
  assert.equal(today.kind, "urgent");
  assert.equal(today.title, "Faites partir 1 message commun");
  assert.equal(today.detail, "Le premier ferme aujourd'hui (délai d'offre).");
  assert.equal(today.tone, "danger");

  assert.equal(relancesGeste(3)?.title, "Validez 3 relances");
  assert.equal(relancesGeste(1)?.title, "Validez 1 relance");
  assert.equal(relancesGeste(1)?.shortLabel, "1 relance à valider");
  assert.equal(relancesGeste(0), null);
  assert.equal(brouillonsGeste(5)?.title, "Relisez 5 brouillons prêts à partir");
  assert.equal(brouillonsGeste(1)?.title, "Relisez 1 brouillon prêt à partir");

  const docs = documentsGeste([{ company_id: MS, expired: false }], ctx())!;
  assert.equal(docs.title, "Renouvelez 1 document");
  assert.equal(docs.primary.href, `/entreprises/${MS}#documents`);
  assert.equal(docs.tone, "warning");
  const expired = documentsGeste([{ company_id: MS, expired: true }, { company_id: FS_PLATRE, expired: false }], ctx())!;
  assert.equal(expired.title, "Renouvelez 2 documents");
  assert.equal(expired.primary.href, "/entreprises");
  assert.equal(expired.tone, "danger");
});

const APS = "43b4f305-ae08-484f-b27f-cfa132c132b6";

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
  assert.equal(one.detail, "Devis n° 2026-001 prêt, pas encore envoyé. 1 poste sans prix.");
  assert.deepEqual(one.amount, { value: 136.8, tax: "HT" });
  assert.deepEqual(one.primary, { label: "Ouvrir le devis", href: `/entreprises/${APS}/devis/q7` });
  assert.equal(one.dismissQuoteId, "q7");
  assert.equal(one.handleQuoteId, null);
  assert.equal(one.tone, "warning");
  assert.equal(one.shortLabel, "un devis prêt à envoyer");
  assert.equal(one.eventAt, "2026-10-31T22:57:15Z");

  const three = devisPretGeste(r, { ...aps, positions: [poste("a", null, null), poste("b", null, null), poste("c", null, null)] }, ctx());
  assert.equal(three.detail, "Devis n° 2026-001 prêt, pas encore envoyé. 3 postes sans prix.");
  const priced = devisPretGeste({ ...r, amount_ht: 0 }, { ...aps, client_name: null, positions: [poste("b", 17.1, 136.8)] }, ctx());
  assert.equal(priced.title, "Envoyez le devis de votre client");
  assert.equal(priced.detail, "Devis n° 2026-001 prêt, pas encore envoyé.");
  assert.equal(priced.amount, null);
  assert.equal(priced.tone, "neutral");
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
  assert.deepEqual(geste.due, { date: "2026-11-04T10:00:00Z", label: "Délai d'offre" });
  assert.deepEqual(geste.primary, { label: "Préparer l'offre", href: "/projets/p9?depuis=accueil#offres" });
  assert.deepEqual(geste.companies.map((c) => c.id), [MS, FS_PLATRE]);
  assert.equal(geste.amount, null);
  assert.equal(geste.dismissQuoteId, null);
  assert.equal(geste.shortLabel, "une offre à préparer");
  assert.equal(geste.tone, "warning");

  // Brouillon commencé par l'entreprise de la ligne : on l'ouvre.
  const started = offreGardeeGeste({ ...r, company_id: FS_PLATRE }, kept({ drafts: [{ id: "d1", company_id: FS_PLATRE, status: "brouillon" }] }), ctx());
  assert.equal(started.detail, "Gardé au tri hier à\u00a010\u00a0h\u00a015. Brouillon commencé, à compléter.");
  assert.deepEqual(started.primary, { label: "Ouvrir le brouillon", href: `/projets/p9/offre/${FS_PLATRE}?depuis=accueil` });

  // Décision sans entreprise : company_id nul, pas de sceau.
  const none = offreGardeeGeste({ ...r, company_id: null }, kept({ company_ids: [] }), ctx());
  assert.deepEqual(none.companies, []);
  assert.equal(none.primary.label, "Préparer l'offre");

  // Ton : jaune le jour même, orange de demain à J-7, neutre au-delà ou sans délai, jamais rouge.
  const tone = (deadline: string | null) => offreGardeeGeste(r, kept({}, { offer_deadline: deadline }), ctx()).tone;
  assert.equal(tone("2026-11-01T16:00:00Z"), "signal");
  assert.equal(tone("2026-11-02T09:30:00Z"), "warning");
  assert.equal(tone("2026-11-08T10:00:00Z"), "warning");
  assert.equal(tone("2026-11-09T10:00:00Z"), "neutral");
  assert.equal(tone(null), "neutral");
  assert.equal(offreGardeeGeste({ ...r, due_on: null }, kept({}, { offer_deadline: null }), ctx()).due, null);
});

test("base locale : les choses à faire du 1er novembre, dans l'ordre", () => {
  const dayCounts = counts({
    triage_due: 176,
    triage_reserve: 749,
    triage_closing_2d: 61,
    drafts_sendable: 4,
    drafts_blocked: 6,
    companies_active: 5,
    companies_incomplete: 5,
    g_client: 1,
    g_signe: 2,
    g_sans_suite: 1,
    g_part_non_envoyee: 1,
    g_devis_pret: 1,
  });
  const triToday = triProgress({ decided: 0, due: 176, segments: [], closingSoon: 61, missed: 0, reserve: 749, today: TODAY });
  const gestures = buildGestures({
    today: TODAY,
    counts: dayCounts,
    tri: triToday,
    companies: COMPANIES,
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
  });

  assert.deepEqual(
    gestures.map((g) => g.title),
    [
      "Répondez à votre client",
      "Fixez le début des travaux avec Client Exemple",
      "Fixez le début des travaux avec votre client",
      "Complétez les fiches de 5 entreprises",
      "Triez les 20 chantiers du jour",
      "Relisez 4 brouillons prêts à partir",
      "Envoyez le devis de Jean-Pierre Kuntzer",
      "Donnez une suite au devis de votre client",
      "Envoyez la part FS Plâtrerie du devis groupé",
    ],
  );
  assert.deepEqual(gestures[1].amount, { value: 210232.98, tax: "HT" });
  assert.deepEqual(gestures[2].amount, { value: 17199.64, tax: "TTC" });
  assert.deepEqual(gestures[6].amount, { value: 136.8, tax: "HT" });
  assert.equal(gestures[6].dismissQuoteId, "d309f335-5334-4ee7-9348-c0f2efebfdc7");
  assert.deepEqual(gestures[7].amount, { value: 17915.5, tax: "HT" });
  assert.equal(gestures[7].primary.href, "/suivi?devis=dc4b07c1-0267-4574-ac8b-9ce8dff88ddb");
  assert.deepEqual(gestures[8].amount, { value: 2800.2, tax: "HT" });
  assert.equal(gestures[4].detail, "Les plus urgents d'abord : 61 ferment d'ici mardi.");
  // Même nombre que l'icône de l'application.
  assert.equal(gestureCount(dayCounts, triToday), gestures.length);
  // Alerte du matin : les deux devis signés qui suivent la question n'en font qu'un.
  assert.equal(
    `Puis : ${alertLabels(gestures).join(" et ")}.`,
    "Puis : 2 devis signés à planifier et 5 fiches d'entreprise à compléter.",
  );
});

test("alerte du matin : les choses d'une même sorte sont regroupées, au pluriel", () => {
  const label = (kind: Geste["kind"], key: string, shortLabel: string) => geste(kind, key, { shortLabel });
  const question = label("client", "client:devis:a", "une question de client");
  const version = label("client", "client:devis:b", "une demande de nouvelle version");
  const signeDevis = label("signe", "signe:devis:c", "un devis signé à planifier");
  const signeEnvoi = label("signe", "signe:envoi:d", "une affaire gagnée à planifier");
  const tri20 = label("tri", "tri", "20 chantiers à trier");
  const brouillons = label("brouillons", "brouillons", "5 brouillons à relire");

  // La première chose à faire est le titre de l'alerte : le décompte commence à la deuxième.
  assert.deepEqual(alertLabels([signeDevis, signeDevis, tri20, brouillons]), ["un devis signé à planifier", "20 chantiers à trier"]);
  assert.deepEqual(alertLabels([tri20, question, question, question, brouillons]), ["3 questions de client", "5 brouillons à relire"]);
  // Sortes mêlées : un libellé commun.
  assert.deepEqual(alertLabels([tri20, question, version]), ["2 clients à qui répondre"]);
  assert.deepEqual(alertLabels([tri20, signeDevis, signeEnvoi, brouillons]), ["2 affaires gagnées à planifier", "5 brouillons à relire"]);
  // Une seule chose à faire, ou aucune : rien après le titre.
  assert.deepEqual(alertLabels([tri20]), []);
  assert.deepEqual(alertLabels([]), []);
  assert.deepEqual(alertLabels([tri20, brouillons, question, signeDevis], 1, 3), ["5 brouillons à relire", "une question de client", "un devis signé à planifier"]);
});
