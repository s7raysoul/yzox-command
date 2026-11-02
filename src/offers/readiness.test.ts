import assert from "node:assert/strict";
import { test } from "node:test";
import { draftBlockers, feuVert, missingLine, primaryBlocker, type ReadinessRow } from "./readiness";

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
    sendable: true,
    ...fields,
  };
}

// Les 10 brouillons ouverts de la base locale du 1er novembre 2026 (draft_readiness) : 4 peuvent partir, 6 sont bloqués.
const BASE: ReadinessRow[] = [
  row("1b06ad82-a3da-4deb-8f68-8a5ae42cd64b", MS, "43a075e9-0cfd-4fac-8bca-40f598813814", { kind: "offre" }),
  row("7e5a3c4b-1bf6-46bd-8896-5bf3a79e62a4", UNIFORM, "32cf1e7c-05ef-45dc-b748-d73cc4737fbd", { kind: "offre" }),
  row("7a8b38f9-c36b-4e48-b295-5d8c0a7731e5", UNIFORM, "891654e1-a050-44db-95cc-b9f882dc534b", { kind: "offre" }),
  row("d09711eb-36bb-4762-8b94-8f0b1d0a17c1", FS_CHAUFFAGE, "8451c36d-f854-4547-ab6b-550a15691238", { kind: "offre" }),
  row("5bb8b066-6d96-4ebd-ad10-f29754f62e6a", FS_CHAUFFAGE, "134e1e55-8cb2-410e-9c48-072d4126a374", { kind: "offre", window_closed_on: "2026-10-30", sendable: false }),
  row("8dfb33f9-18ad-429b-977a-7916ad1ff11a", MS, "418ff0e7-4eae-454a-8019-e19dbc21950b", { missing_recipient: true, placeholders: 2, sendable: false }),
  row("4e42217c-ef6c-4912-b94f-38afb0709f44", MS, "7559af3d-88b0-40b6-85b1-25f1561660af", { missing_recipient: true, placeholders: 1, sendable: false }),
  row("ce140b8e-482c-4d22-bc7f-d758568cf9f3", FS_PLATRE, "081e651b-4582-41fa-91b8-8ca1e65e7036", { kind: "offre", missing_recipient: true, sendable: false }),
  row("79f7b743-78a7-4447-99d4-fb042d5b4a70", FS_PLATRE, "d244fa26-df0f-4032-aa79-2e3581919f8a", { missing_recipient: true, placeholders: 2, sendable: false }),
  row("7c7b9e00-3620-4e8b-b813-c3ac5d99ce23", FS_PLATRE, "4b2a6e97-0135-45f9-949b-af0a542de3e1", { missing_recipient: true, placeholders: 1, sendable: false }),
];

// Les cinq entreprises de la base locale, toutes sans signataire, téléphone ni e-mail.
const COMPANIES = [
  { id: FS_CHAUFFAGE, name: "FS Chauffage et Sanitaire", signatory_name: null, phone: null, email: null },
  { id: UNIFORM, name: "Uniform", signatory_name: null, phone: null, email: null },
  { id: APS, name: "APS Concept Carrelage", signatory_name: null, phone: null, email: null },
  { id: FS_PLATRE, name: "FS Plâtrerie et Peinture", signatory_name: null, phone: null, email: null },
  { id: MS, name: "MS Charpente et Couverture", signatory_name: null, phone: null, email: null },
];

const ctx = (r: ReadinessRow, companyShort: string, profileGaps: ("signataire" | "téléphone" | "e-mail")[] = []) => ({
  projectId: r.project_id,
  companyId: r.company_id,
  companyShort,
  profileGaps,
});

test("causes : chacune, dans l'ordre (fenêtre, message commun, destinataire, texte) ; rien pour un brouillon qui peut partir", () => {
  assert.deepEqual(draftBlockers(BASE[0]), []);
  assert.equal(primaryBlocker(BASE[0]), null);
  const all = row("d", MS, "p", {
    sendable: false,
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
  assert.deepEqual(primaryBlocker(all), { cause: "fenetre", closedOn: "2026-10-30" });
  assert.deepEqual(primaryBlocker({ ...all, window_closed_on: null }), { cause: "message_commun" });
  assert.deepEqual(primaryBlocker(BASE[5]), { cause: "destinataire" });
  assert.deepEqual(primaryBlocker(row("d", MS, "p", { sendable: false, kind: "offre", empty_text: true })), { cause: "texte", placeholders: 0, empty: true });
  // Base locale : 5 sans destinataire, 1 fenêtre fermée.
  const groups = BASE.flatMap((r) => primaryBlocker(r)?.cause ?? []);
  assert.deepEqual(
    [groups.filter((c) => c === "destinataire").length, groups.filter((c) => c === "fenetre").length, groups.length],
    [5, 1, 6],
  );
});

test("ligne « Il manque » : destinataire, fiche, passages, questions, plusieurs causes, fenêtre, message commun", () => {
  const draft = row("d1", FS_PLATRE, "p1", { sendable: false, missing_recipient: true });
  assert.deepEqual(missingLine(draft, ctx(draft, "FS Plâtrerie")), {
    text: "Il manque : le destinataire",
    href: `/projets/p1/offre/${FS_PLATRE}?depuis=a-valider#destinataire`,
  });

  const gaps = row("d2", FS_PLATRE, "p2", { sendable: false, placeholders: 2 });
  assert.deepEqual(missingLine(gaps, ctx(gaps, "FS Plâtrerie", ["signataire", "téléphone", "e-mail"])), {
    text: "Il manque : le signataire, le téléphone et l'e-mail de FS Plâtrerie",
    href: `/entreprises/${FS_PLATRE}#administratif`,
  });
  assert.equal(missingLine(gaps, ctx(gaps, "FS Plâtrerie", ["téléphone"]))?.href, `/entreprises/${FS_PLATRE}#coordonnees`);
  assert.equal(missingLine(gaps, ctx(gaps, "APS Concept", ["e-mail"]))?.text, "Il manque : l'e-mail d'APS Concept");

  assert.deepEqual(missingLine(gaps, ctx(gaps, "FS Plâtrerie")), {
    text: "Il manque : 2 passages à compléter dans le texte",
    href: `/projets/p2/offre/${FS_PLATRE}?depuis=a-valider#texte`,
  });
  const onePassage = { ...gaps, placeholders: 1 };
  assert.equal(missingLine(onePassage, ctx(onePassage, "FS Plâtrerie"))?.text, "Il manque : 1 passage à compléter dans le texte");

  const noQuestion = row("d3", FS_CHAUFFAGE, "p3", { kind: "offre", sendable: false, empty_text: true });
  assert.deepEqual(missingLine(noQuestion, ctx(noQuestion, "FS Chauffage")), {
    text: "Il manque : les questions à l'adjudicateur",
    href: `/projets/p3/offre/${FS_CHAUFFAGE}?depuis=a-valider#texte`,
  });

  // Plusieurs causes : sans virgule avant « et », le lien de la première.
  const two = row("d4", FS_PLATRE, "p4", { sendable: false, missing_recipient: true, placeholders: 1 });
  assert.deepEqual(missingLine(two, ctx(two, "FS Plâtrerie", ["signataire"])), {
    text: "Il manque : le destinataire et le signataire de FS Plâtrerie",
    href: `/projets/p4/offre/${FS_PLATRE}?depuis=a-valider#destinataire`,
  });
  assert.equal(
    missingLine(two, ctx(two, "FS Plâtrerie", ["signataire", "téléphone", "e-mail"]))?.text,
    "Il manque : le destinataire, le signataire, le téléphone et l'e-mail de FS Plâtrerie",
  );

  const closed = BASE[4];
  assert.deepEqual(missingLine(closed, ctx(closed, "FS Chauffage")), {
    text: "La fenêtre a fermé le 30 oct.",
    href: `/projets/${closed.project_id}/offre/${FS_CHAUFFAGE}?depuis=a-valider`,
  });
  const common = row("d5", MS, "p5", { sendable: false, common_message: true, missing_recipient: true });
  assert.deepEqual(missingLine(common, ctx(common, "MS Charpente")), {
    text: "Un message commun part déjà pour ce chantier.",
    href: "/projets/p5/contact?depuis=a-valider",
  });

  assert.equal(missingLine(BASE[0], ctx(BASE[0], "MS Charpente")), null);
});

test("Feu vert : les 10 brouillons de la base, le plus utile d'abord, l'envoi direct en dernier", () => {
  const items = feuVert(BASE, COMPANIES, new Set());
  assert.deepEqual(
    items.map((i) => [i.title, i.touched, i.unblocked]),
    [
      ["Saisir 5 destinataires", 5, 1],
      ["Compléter le texte de 4 brouillons", 4, 0],
      ["Compléter la fiche de MS Charpente", 2, 0],
      ["Compléter la fiche de FS Plâtrerie", 2, 0],
      ["Écarter 1 brouillon dont la fenêtre a fermé", 1, 0],
      ["Envoi direct non réglé pour MS Charpente, Uniform et FS Chauffage", 4, 0],
    ],
  );
  const [recipients, texts, ficheMs] = items;
  assert.equal(recipients.detail, "1 brouillon pourra partir, 4 auront encore du texte à compléter.");
  assert.equal(recipients.links.length, 5);
  assert.deepEqual(recipients.links[0], {
    label: "Prise de contact de MS Charpente",
    href: "/projets/418ff0e7-4eae-454a-8019-e19dbc21950b/offre/c51ac66c-0f8a-44ec-8bf7-7813f5e5d631?depuis=a-valider#destinataire",
  });
  assert.equal(texts.detail, "4 attendront encore leur destinataire.");
  assert.equal(texts.links[0].href.endsWith("#texte"), true);
  assert.equal(ficheMs.detail, "Il manque le signataire, le téléphone et l'e-mail. Puis remplacez les passages à compléter de ses 2 brouillons.");
  assert.deepEqual(ficheMs.links, [{ label: "Ouvrir la fiche", href: `/entreprises/${MS}#administratif` }]);
  assert.deepEqual(items[4].links, [{ label: "Offre de FS Chauffage", href: "#brouillon-5bb8b066-6d96-4ebd-ad10-f29754f62e6a" }]);
  const mail = items[5];
  assert.equal(mail.detail, "Vos brouillons partent depuis votre messagerie.");
  assert.deepEqual(
    mail.links.map((l) => l.label),
    ["Régler l'envoi de MS Charpente", "Régler l'envoi d'Uniform", "Régler l'envoi de FS Chauffage"],
  );
  assert.equal(mail.links[1].href, `/entreprises/${UNIFORM}#envoi`);
});

test("Feu vert : titres repris, fiches complètes, envoi réglé, tri par brouillons qui pourront partir", () => {
  const complete = COMPANIES.map((c) => ({ ...c, signatory_name: "Marc", phone: "021 000 00 00", email: "info@exemple.local" }));
  const rows = [
    { ...row("a", MS, "pa", { sendable: false, missing_recipient: true }), title: "Villa à Crissier" },
    row("b", MS, "pb", { sendable: false, missing_recipient: true }),
    row("c", MS, "pc", { sendable: false, placeholders: 1 }),
    row("d", MS, "pd", { sendable: false, placeholders: 1 }),
    row("e", MS, "pe", { sendable: false, placeholders: 2 }),
    row("f", MS, "pf", { sendable: false, common_message: true }),
    row("g", MS, "pg"),
  ];
  const items = feuVert(rows, complete, new Set([MS]));
  assert.deepEqual(
    items.map((i) => [i.key, i.touched, i.unblocked]),
    [
      ["textes", 3, 3],
      ["destinataires", 2, 2],
      ["messages-communs", 1, 0],
    ],
  );
  assert.equal(items[0].title, "Compléter le texte de 3 brouillons");
  assert.equal(items[0].detail, "3 brouillons pourront partir.");
  assert.equal(items[1].links[0].label, "Villa à Crissier");
  assert.equal(items[1].detail, "2 brouillons pourront partir.");
  assert.equal(items[2].title, "Écarter 1 brouillon déjà couvert par un message commun");
  assert.deepEqual(feuVert([row("g", MS, "pg")], complete, new Set([MS])), []);
  assert.equal(feuVert([row("x", UNIFORM, "px", { sendable: false, missing_recipient: true })], COMPANIES, new Set())[0].title, "Saisir 1 destinataire");
});
