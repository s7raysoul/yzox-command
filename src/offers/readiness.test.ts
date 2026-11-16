import assert from "node:assert/strict";
import { test } from "node:test";
import {
  draftBlockers,
  etatLettre,
  feuVert,
  feuilleHref,
  lettreBlockers,
  missingLine,
  phraseFeuille,
  phraseWord,
  primaryBlocker,
  trousLabel,
  type ReadinessRow,
} from "./readiness";

const MS = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";
const UNIFORM = "9dc6945b-4b3d-4c5d-81dd-3958bb2cd791";
const FS_CHAUFFAGE = "e6a3ea0c-4aeb-4835-b278-89026ceae0ee";
const FS_PLATRE = "be3a8bb3-fef1-4d9b-9c30-4a367cd466dd";
const APS = "43b4f305-ae08-484f-b27f-cfa132c132b6";

function row(draftId: string, companyId: string, projectId: string, fields: Partial<ReadinessRow> = {}): ReadinessRow {
  return {
    draft_id: draftId,
    company_id: companyId,
    project_id: projectId,
    kind: "prise_de_contact",
    missing_recipient: false,
    placeholders: 0,
    empty_text: false,
    window_closed_on: null,
    common_message: false,
    holes: 0,
    fiche_manques: 0,
    questions_ready: false,
    letter_ready: true,
    sendable: true,
    ...fields,
  };
}

/** Offre aux questions prêtes et à la lettre trouée, fiche vide (les 4 offres de la base). */
const offre = (holes: number, fields: Partial<ReadinessRow> = {}): Partial<ReadinessRow> => ({
  kind: "offre",
  holes,
  fiche_manques: 11,
  questions_ready: true,
  letter_ready: false,
  sendable: true,
  ...fields,
});

/** Prise de contact sans destinataire, trouée. */
const contact = (placeholders: number, holes: number): Partial<ReadinessRow> => ({
  missing_recipient: true,
  placeholders,
  holes,
  letter_ready: false,
  sendable: false,
});

// Les 10 brouillons ouverts de la base locale (draft_readiness, 2 et 3 novembre 2026) : 0 lettre prête, 4 offres aux
// questions prêtes, 60 trous dont 53 dans des lettres qui peuvent encore partir.
const BASE: ReadinessRow[] = [
  row("1b06ad82-a3da-4deb-8f68-8a5ae42cd64b", MS, "43a075e9-0cfd-4fac-8bca-40f598813814", offre(9)),
  row("7e5a3c4b-1bf6-46bd-8896-5bf3a79e62a4", UNIFORM, "32cf1e7c-05ef-45dc-b748-d73cc4737fbd", offre(8)),
  row("7a8b38f9-c36b-4e48-b295-5d8c0a7731e5", UNIFORM, "891654e1-a050-44db-95cc-b9f882dc534b", offre(6)),
  row("d09711eb-36bb-4762-8b94-8f0b1d0a17c1", FS_CHAUFFAGE, "8451c36d-f854-4547-ab6b-550a15691238", offre(8)),
  row("5bb8b066-6d96-4ebd-ad10-f29754f62e6a", FS_CHAUFFAGE, "134e1e55-8cb2-410e-9c48-072d4126a374", offre(7, { window_closed_on: "2026-10-30", questions_ready: false, sendable: false })),
  row("8dfb33f9-18ad-429b-977a-7916ad1ff11a", MS, "418ff0e7-4eae-454a-8019-e19dbc21950b", contact(2, 5)),
  row("4e42217c-ef6c-4912-b94f-38afb0709f44", MS, "7559af3d-88b0-40b6-85b1-25f1561660af", contact(1, 3)),
  row("ce140b8e-482c-4d22-bc7f-d758568cf9f3", FS_PLATRE, "081e651b-4582-41fa-91b8-8ca1e65e7036", offre(8, { missing_recipient: true, questions_ready: false, sendable: false })),
  row("79f7b743-78a7-4447-99d4-fb042d5b4a70", FS_PLATRE, "d244fa26-df0f-4032-aa79-2e3581919f8a", contact(2, 4)),
  row("7c7b9e00-3620-4e8b-b813-c3ac5d99ce23", FS_PLATRE, "4b2a6e97-0135-45f9-949b-af0a542de3e1", contact(1, 2)),
];

// Les cinq entreprises de la base locale, toutes sans signataire, téléphone, e-mail ni localité.
const COMPANIES = [
  { id: FS_CHAUFFAGE, name: "FS Chauffage et Sanitaire", signatory_name: null, phone: null, email: null, base_locality: null },
  { id: UNIFORM, name: "Uniform", signatory_name: null, phone: null, email: null, base_locality: null },
  { id: APS, name: "APS Concept Carrelage", signatory_name: null, phone: null, email: null, base_locality: null },
  { id: FS_PLATRE, name: "FS Plâtrerie et Peinture", signatory_name: null, phone: null, email: null, base_locality: null },
  { id: MS, name: "MS Charpente et Couverture", signatory_name: null, phone: null, email: null, base_locality: null },
];

const ctx = (r: ReadinessRow) => ({ projectId: r.project_id, companyId: r.company_id });

test("état de la lettre : prête, questions prêtes, bloquée ; les nombres de la base", () => {
  assert.equal(etatLettre(row("d", MS, "p")), "lettre_prete");
  assert.equal(etatLettre(BASE[1]), "questions_pretes");
  assert.equal(etatLettre(BASE[5]), "bloquee");
  // Une lettre prête l'emporte sur ses questions prêtes.
  assert.equal(etatLettre(row("d", MS, "p", { kind: "offre", questions_ready: true })), "lettre_prete");
  const etats = BASE.map(etatLettre);
  assert.deepEqual(
    [etats.filter((e) => e === "lettre_prete").length, etats.filter((e) => e === "questions_pretes").length, etats.filter((e) => e === "bloquee").length],
    [0, 4, 6],
  );
  // Trous des lettres qui peuvent encore partir (day_counts.drafts_holes, drafts_with_holes) : 53 dans 9.
  const open = BASE.filter((r) => !r.window_closed_on && !r.common_message);
  assert.deepEqual([open.reduce((s, r) => s + r.holes, 0), open.filter((r) => r.holes > 0).length], [53, 9]);
});

test("envoi : causes inchangées, dans l'ordre (fenêtre, message commun, destinataire, texte) ; rien pour ce qui peut partir", () => {
  assert.deepEqual(draftBlockers(BASE[0]), []);
  assert.equal(primaryBlocker(BASE[0]), null);
  const all = row("d", MS, "p", {
    sendable: false,
    letter_ready: false,
    window_closed_on: "2026-10-30",
    common_message: true,
    missing_recipient: true,
    placeholders: 2,
    empty_text: false,
  });
  assert.deepEqual(draftBlockers(all), [
    { cause: "fenetre", closedOn: "2026-10-30" },
    { cause: "message_commun" },
    { cause: "destinataire" },
    { cause: "texte", placeholders: 2, empty: false },
  ]);
  assert.deepEqual(primaryBlocker({ ...all, window_closed_on: null }), { cause: "message_commun" });
  assert.deepEqual(primaryBlocker(BASE[5]), { cause: "destinataire" });
  // Base locale : 5 sans destinataire (dont l'offre d'Yverdon), 1 fenêtre fermée.
  const groups = BASE.flatMap((r) => primaryBlocker(r)?.cause ?? []);
  assert.deepEqual([groups.filter((c) => c === "destinataire").length, groups.filter((c) => c === "fenetre").length, groups.length], [5, 1, 6]);
});

test("lettre : une offre aux questions prêtes et à la lettre trouée ne bloque pas l'envoi des questions", () => {
  const pully = BASE[1];
  assert.deepEqual(draftBlockers(pully), []);
  assert.deepEqual(lettreBlockers(pully), [
    { cause: "texte", placeholders: 8, empty: false },
    { cause: "fiche", manques: 11 },
  ]);
});

test("lettre : causes dans l'ordre, destinataire d'une prise de contact seulement, fiche d'une offre seulement", () => {
  assert.deepEqual(lettreBlockers(row("d", MS, "p")), []);
  assert.deepEqual(lettreBlockers(BASE[4]), [
    { cause: "fenetre", closedOn: "2026-10-30" },
    { cause: "texte", placeholders: 7, empty: false },
    { cause: "fiche", manques: 11 },
  ]);
  assert.deepEqual(lettreBlockers(BASE[5]), [{ cause: "destinataire" }, { cause: "texte", placeholders: 5, empty: false }]);
  // L'offre d'Yverdon n'a pas d'adresse de l'adjudicateur : sa lettre (le Word) n'en a pas besoin.
  assert.equal(lettreBlockers(BASE[7]).some((b) => b.cause === "destinataire"), false);
  // Prise de contact sans trou à l'e-mail vide.
  assert.deepEqual(lettreBlockers(row("d", MS, "p", { letter_ready: false, sendable: false, empty_text: true })), [
    { cause: "texte", placeholders: 0, empty: true },
  ]);
  // Offre sans trou, fiche complète, lettre pas prête : la lettre d'accompagnement est vide.
  assert.deepEqual(lettreBlockers(row("d", MS, "p", { kind: "offre", letter_ready: false, questions_ready: true })), [
    { cause: "texte", placeholders: 0, empty: true },
  ]);
  // Offre sans trou, fiche incomplète : la fiche seule.
  assert.deepEqual(lettreBlockers(row("d", MS, "p", { kind: "offre", letter_ready: false, fiche_manques: 3 })), [{ cause: "fiche", manques: 3 }]);
  const tout = row("d", MS, "p", { letter_ready: false, sendable: false, window_closed_on: "2026-10-30", common_message: true, missing_recipient: true, holes: 2 });
  assert.deepEqual(
    lettreBlockers(tout).map((b) => b.cause),
    ["fenetre", "message_commun", "destinataire", "texte"],
  );
});

test("trous et feuille : les phrases", () => {
  assert.equal(trousLabel(1), "1 trou");
  assert.equal(trousLabel(8), "8 trous");
  assert.equal(trousLabel(0), "0 trou");
  assert.equal(phraseFeuille(11, 4), "Vos réponses rempliront 11 trous dans 4 lettres.");
  assert.equal(phraseFeuille(1, 1), "Vos réponses rempliront 1 trou dans 1 lettre.");
  assert.equal(phraseFeuille(0, 0), "Ces renseignements servent à chaque nouvelle lettre.");
  assert.equal(phraseWord(11, "Uniform"), "Le Word laisse 11 renseignements vides\u00a0: fiche d'Uniform.");
  assert.equal(phraseWord(1, "FS Chauffage"), "Le Word laisse 1 renseignement vide\u00a0: fiche de FS Chauffage.");
});

test("ligne « Il manque » : destinataire, texte vide, fenêtre, message commun ; ni trous ni fiche", () => {
  const draft = row("d1", FS_PLATRE, "p1", { letter_ready: false, sendable: false, missing_recipient: true });
  assert.deepEqual(missingLine(draft, ctx(draft)), {
    text: "Il manque : le destinataire",
    href: `/projets/p1/offre/${FS_PLATRE}?depuis=a-valider#destinataire`,
  });
  const two = { ...draft, empty_text: true };
  assert.deepEqual(missingLine(two, ctx(two)), {
    text: "Il manque : le destinataire et le texte de l'e-mail",
    href: `/projets/p1/offre/${FS_PLATRE}?depuis=a-valider#destinataire`,
  });
  // L'enveloppe de la carte dit déjà « Destinataire à trouver » : la ligne ne le répète pas.
  assert.equal(missingLine(draft, { ...ctx(draft), enveloppe: true }), null);
  assert.deepEqual(missingLine(two, { ...ctx(two), enveloppe: true }), {
    text: "Il manque : le texte de l'e-mail",
    href: `/projets/p1/offre/${FS_PLATRE}?depuis=a-valider#texte`,
  });
  const emptyLetter = row("d2", UNIFORM, "p2", { kind: "offre", letter_ready: false, questions_ready: true });
  assert.deepEqual(missingLine(emptyLetter, ctx(emptyLetter)), {
    text: "Il manque : la lettre d'accompagnement",
    href: `/projets/p2/offre/${UNIFORM}?depuis=a-valider#texte`,
  });
  // Trous et fiche : la pastille et la ligne du Word les disent, pas « Il manque ».
  assert.equal(missingLine(BASE[1], ctx(BASE[1])), null);
  assert.equal(missingLine(BASE[5], ctx(BASE[5]))?.text, "Il manque : le destinataire");
  assert.equal(missingLine(BASE[7], ctx(BASE[7])), null);

  // Fenêtre fermée : le lexique de l'échelle du temps, sans point (la lettre l'écrit en pastille).
  assert.deepEqual(missingLine(BASE[4], ctx(BASE[4])), {
    text: "Délai d'offre passé le 30 oct.",
    href: `/projets/${BASE[4].project_id}/offre/${FS_CHAUFFAGE}?depuis=a-valider`,
  });
  const enquete = row("d6", MS, "p6", { letter_ready: false, sendable: false, window_closed_on: "2026-05-30" });
  assert.equal(missingLine(enquete, ctx(enquete))?.text, "Enquête close le 30 mai");
  const common = row("d5", MS, "p5", { letter_ready: false, sendable: false, common_message: true, missing_recipient: true });
  assert.deepEqual(missingLine(common, ctx(common)), {
    text: "Un message commun part déjà pour ce chantier.",
    href: "/projets/p5/contact?depuis=a-valider",
  });
  assert.equal(missingLine(row("d", MS, "p"), ctx(row("d", MS, "p"))), null);
});

test("Feu vert : les 10 brouillons de la base, le plus utile d'abord, l'envoi direct en dernier", () => {
  const items = feuVert(BASE, COMPANIES, new Set(), { trous: 11, lettres: 4 });
  assert.deepEqual(
    items.map((i) => [i.title, i.touched, i.unblocked]),
    [
      ["Remplir les trous de 9 lettres", 9, 0],
      ["Compléter 4 fiches pour le Word", 5, 0],
      ["Remplir la feuille des entreprises", 4, 0],
      ["Saisir 4 destinataires", 4, 0],
      ["Écarter 1 brouillon dont la fenêtre a fermé", 1, 0],
      ["Envoi direct non réglé pour MS Charpente, Uniform et FS Chauffage", 4, 0],
    ],
  );
  const [trous, word, feuille, recipients] = items;
  assert.equal(trous.detail, "5 attendront encore leur fiche complète, 4 attendront encore leur destinataire.");
  assert.equal(trous.links.length, 9);
  assert.deepEqual(trous.links[1], {
    label: "Offre d'Uniform",
    href: "/projets/32cf1e7c-05ef-45dc-b748-d73cc4737fbd/offre/9dc6945b-4b3d-4c5d-81dd-3958bb2cd791?trous=1&depuis=a-valider",
  });
  assert.equal(word.detail, "5 auront encore des trous.");
  assert.deepEqual(word.links[0], { label: "Compléter la fiche de MS Charpente", href: `/entreprises/${MS}?depuis=a-valider#administratif` });
  assert.equal(feuille.detail, "Vos réponses rempliront 11 trous dans 4 lettres.");
  assert.deepEqual(feuille.links, [{ label: "Remplir la feuille", href: "/entreprises/feuille?depuis=a-valider" }]);
  assert.equal(recipients.detail, "4 auront encore des trous.");
  assert.deepEqual(recipients.links[0], {
    label: "Prise de contact de MS Charpente",
    href: "/projets/418ff0e7-4eae-454a-8019-e19dbc21950b/offre/c51ac66c-0f8a-44ec-8bf7-7813f5e5d631?depuis=a-valider#destinataire",
  });
  assert.deepEqual(items[4].links, [{ label: "Offre de FS Chauffage", href: "#brouillon-5bb8b066-6d96-4ebd-ad10-f29754f62e6a" }]);
  const mail = items[5];
  assert.equal(mail.detail, "Vos brouillons partent depuis votre messagerie.");
  assert.deepEqual(
    mail.links.map((l) => l.label),
    ["Régler l'envoi de MS Charpente", "Régler l'envoi d'Uniform", "Régler l'envoi de FS Chauffage"],
  );
  // Sans les trous de fiche lus en base : la phrase des manques.
  assert.equal(
    feuVert(BASE, COMPANIES, new Set()).find((i) => i.key === "feuille")?.detail,
    "Il manque le signataire, le téléphone, l'e-mail et la localité de base : vos lettres auraient des trous.",
  );
});

test("Feu vert d'une entreprise choisie : sa feuille, ses trous (6 dans 2 lettres pour MS), le même nombre que la feuille", () => {
  const ms = BASE.filter((r) => r.company_id === MS);
  const msCompanies = COMPANIES.filter((c) => c.id === MS);
  const feuille = feuVert(ms, msCompanies, new Set(), { trous: 6, lettres: 2, entreprise: { id: MS, short: "MS Charpente" } }).find((i) => i.key === "feuille");
  assert.equal(feuille?.title, "Remplir la feuille de MS Charpente");
  assert.equal(feuille?.detail, "Vos réponses rempliront 6 trous dans 2 lettres.");
  assert.equal(feuille?.touched, 2);
  assert.deepEqual(feuille?.links, [{ label: "Remplir la feuille", href: `/entreprises/feuille?entreprise=${MS}&depuis=a-valider` }]);
  assert.equal(feuilleHref(MS), `/entreprises/feuille?entreprise=${MS}&depuis=a-valider`);
  // Élision du nom, comme le bloc « Feuille d'Uniform ».
  const uniform = feuVert(
    BASE.filter((r) => r.company_id === UNIFORM),
    COMPANIES.filter((c) => c.id === UNIFORM),
    new Set(),
    { trous: 0, lettres: 0, entreprise: { id: UNIFORM, short: "Uniform" } },
  ).find((i) => i.key === "feuille");
  assert.equal(uniform?.title, "Remplir la feuille d'Uniform");
  assert.equal(uniform?.links[0].href, `/entreprises/feuille?entreprise=${UNIFORM}&depuis=a-valider`);
  // Sans entreprise (null ou absente) : la feuille entière, comme en v3.4.
  for (const entreprise of [null, undefined]) {
    const toutes = feuVert(BASE, COMPANIES, new Set(), { trous: 11, lettres: 4, entreprise }).find((i) => i.key === "feuille");
    assert.equal(toutes?.title, "Remplir la feuille des entreprises");
    assert.deepEqual(toutes?.links, [{ label: "Remplir la feuille", href: "/entreprises/feuille?depuis=a-valider" }]);
  }
  assert.equal(feuilleHref(null), "/entreprises/feuille?depuis=a-valider");
});

test("Feu vert : titres repris, fiches complètes, envoi réglé, tri par lettres qui seront prêtes", () => {
  const complete = COMPANIES.map((c) => ({ ...c, signatory_name: "Marc", phone: "021 000 00 00", email: "info@exemple.local", base_locality: "Moudon" }));
  const blocked = { letter_ready: false, sendable: false };
  const rows = [
    { ...row("a", MS, "pa", { ...blocked, missing_recipient: true }), title: "Villa à Crissier" },
    row("b", MS, "pb", { ...blocked, missing_recipient: true }),
    row("c", MS, "pc", { ...blocked, holes: 1 }),
    row("d", MS, "pd", { ...blocked, holes: 1 }),
    row("e", MS, "pe", { ...blocked, holes: 2, empty_text: true }),
    row("f", MS, "pf", { ...blocked, common_message: true }),
    row("g", MS, "pg"),
  ];
  const items = feuVert(rows, complete, new Set([MS]));
  assert.deepEqual(
    items.map((i) => [i.key, i.touched, i.unblocked]),
    [
      ["trous", 3, 3],
      ["destinataires", 2, 2],
      ["messages-communs", 1, 0],
    ],
  );
  assert.equal(items[0].title, "Remplir les trous de 3 lettres");
  assert.equal(items[0].detail, "3 lettres seront prêtes.");
  assert.equal(items[1].links[0].label, "Villa à Crissier");
  assert.equal(items[1].detail, "2 lettres seront prêtes.");
  assert.equal(items[2].title, "Écarter 1 brouillon déjà couvert par un message commun");
  assert.deepEqual(feuVert([row("g", MS, "pg")], complete, new Set([MS])), []);
  // Texte vide sans trou : « Compléter le texte », lien vers le champ.
  const vide = feuVert([row("v", MS, "pv", { ...blocked, empty_text: true })], complete, new Set([MS]));
  assert.deepEqual([vide[0].title, vide[0].links[0].href], ["Compléter le texte d'une lettre", `/projets/pv/offre/${MS}?depuis=a-valider#texte`]);
  assert.equal(feuVert([row("x", UNIFORM, "px", { ...blocked, missing_recipient: true })], COMPANIES, new Set()).find((i) => i.key === "destinataires")?.title, "Saisir 1 destinataire");
});

test("« Il manque » selon le canal (270000) : le texte de la lettre, ce qu'il faut dire, le texte de l'e-mail", async () => {
  const { emptyWords, missingLine, feuVert } = await import("./readiness");
  assert.equal(emptyWords("offre", "courrier"), "la lettre d'accompagnement");
  assert.equal(emptyWords("prise_de_contact", "courrier"), "le texte de la lettre");
  assert.equal(emptyWords("prise_de_contact", "telephone"), "ce qu'il faut dire");
  assert.equal(emptyWords("prise_de_contact", "email"), "le texte de l'e-mail");
  assert.equal(emptyWords("prise_de_contact", null), "le texte de l'e-mail");
  const ligne = {
    draft_id: "d1",
    company_id: "c1",
    project_id: "p1",
    kind: "prise_de_contact" as const,
    missing_recipient: false,
    placeholders: 0,
    empty_text: true,
    window_closed_on: null,
    common_message: false,
    holes: 0,
    fiche_manques: 0,
    questions_ready: false,
    letter_ready: false,
    sendable: false,
  };
  assert.match(missingLine({ ...ligne, canal: "courrier" }, { projectId: "p1", companyId: "c1" })?.text ?? "", /le texte de la lettre$/);
  assert.match(missingLine({ ...ligne, canal: "telephone" }, { projectId: "p1", companyId: "c1" })?.text ?? "", /ce qu'il faut dire$/);
  assert.match(missingLine(ligne, { projectId: "p1", companyId: "c1" })?.text ?? "", /le texte de l'e-mail$/);
  // « Envoi direct non réglé » : jamais pour une lettre qui ne part pas par e-mail.
  const prete = { ...ligne, empty_text: false, letter_ready: true, sendable: true };
  const entreprise = { id: "c1", name: "[Essai] Entreprise", signatory_name: "x", phone: "x", email: "x", base_locality: "x" };
  assert.ok(feuVert([{ ...prete, canal: "email" }], [entreprise], new Set()).some((i) => i.key === "envoi-direct"));
  assert.ok(!feuVert([{ ...prete, canal: "courrier" }], [entreprise], new Set()).some((i) => i.key === "envoi-direct"));
});

test("holes_depart : ce qui retient le départ ; une lettre par e-mail dont seule la lettre Word a un trou n'est pas « à trous » ; repli sur holes", async () => {
  const { trousQuiRetiennent, lettreBlockers } = await import("./readiness");
  assert.equal(trousQuiRetiennent({ holes: 2, holes_depart: 0 }), 0);
  assert.equal(trousQuiRetiennent({ holes: 2, holes_depart: 1 }), 1);
  assert.equal(trousQuiRetiennent({ holes: 2 }), 2, "base d'avant : holes");
  assert.equal(trousQuiRetiennent({ holes: 2, holes_depart: null }), 2);
  const prete = { ...contact(0, 1), holes_depart: 0, letter_ready: false, empty_text: false } as ReadinessRow;
  assert.equal(lettreBlockers(prete).some((c) => c.cause === "texte"), false, "le trou de la lettre Word ne retient pas l'e-mail");
});

test("point 9 : la carte de l'entreprise, selon la base (carte_manques) : une cause de « pas prête » et de « ne part pas », dite dans ses mots", () => {
  const r = row("d1", MS, "p1", { letter_ready: false, sendable: false, carte_manques: ["le signataire", "le téléphone"] });
  assert.deepEqual(lettreBlockers(r), [{ cause: "carte", manques: ["le signataire", "le téléphone"] }]);
  assert.deepEqual(draftBlockers(r), [{ cause: "carte", manques: ["le signataire", "le téléphone"] }]);
  assert.deepEqual(missingLine(r, { projectId: "p1", companyId: MS }), {
    text: "Il manque : le signataire et le téléphone sur la carte de l'entreprise",
    href: `/carte-entreprise/${MS}`,
  });
  // Une base d'avant (sans la colonne), ou rien qui manque : aucune cause de plus.
  assert.deepEqual(lettreBlockers(row("d2", MS, "p1", { letter_ready: false, sendable: false, empty_text: true })).map((c) => c.cause), ["texte"]);
  assert.deepEqual(lettreBlockers(row("d3", MS, "p1", { carte_manques: [] })), []);
});
