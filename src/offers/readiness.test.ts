import assert from "node:assert/strict";
import { test } from "node:test";
import {
  draftBlockers,
  phraseFeuille,
  type ReadinessRow,
} from "./readiness";

const MS = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";
const UNIFORM = "9dc6945b-4b3d-4c5d-81dd-3958bb2cd791";
const FS_CHAUFFAGE = "e6a3ea0c-4aeb-4835-b278-89026ceae0ee";
const FS_PLATRE = "be3a8bb3-fef1-4d9b-9c30-4a367cd466dd";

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



test("envoi : causes inchangées, dans l'ordre (fenêtre, message commun, destinataire, texte) ; rien pour ce qui peut partir", () => {
  assert.deepEqual(draftBlockers(BASE[0]), []);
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
});

test("lettre : une offre aux questions prêtes et à la lettre trouée ne bloque pas l'envoi des questions", () => {
  const pully = BASE[1];
  assert.deepEqual(draftBlockers(pully), []);
});

test("feuille : la phrase", () => {
  assert.equal(phraseFeuille(11, 4), "Vos réponses compléteront 11 passages dans 4 lettres.");
  assert.equal(phraseFeuille(1, 1), "Vos réponses compléteront 1 passage dans 1 lettre.");
  assert.equal(phraseFeuille(0, 0), "Ces renseignements servent à chaque nouvelle lettre.");
});

test("holes_depart : ce qui retient le départ ; une lettre par e-mail dont seule la lettre Word a un trou n'est pas « à trous » ; repli sur holes", async () => {
  const { trousQuiRetiennent } = await import("./readiness");
  assert.equal(trousQuiRetiennent({ holes: 2, holes_depart: 0 }), 0);
  assert.equal(trousQuiRetiennent({ holes: 2, holes_depart: 1 }), 1);
  assert.equal(trousQuiRetiennent({ holes: 2 }), 2, "base d'avant : holes");
  assert.equal(trousQuiRetiennent({ holes: 2, holes_depart: null }), 2);
});

test("point 9 : la carte de l'entreprise, selon la base (carte_manques) : une cause de « pas prête » et de « ne part pas », dite dans ses mots", () => {
  const r = row("d1", MS, "p1", { letter_ready: false, sendable: false, carte_manques: ["le signataire", "le téléphone"] });
  assert.deepEqual(draftBlockers(r), [{ cause: "carte", manques: ["le signataire", "le téléphone"] }]);
});
