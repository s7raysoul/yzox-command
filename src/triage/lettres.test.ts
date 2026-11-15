import assert from "node:assert/strict";
import { test } from "node:test";
import { planLettres, resumeLettres } from "./lettres";

// Une lettre par entreprise, jamais de lettre commune : ce que « Garder » fait pour chaque entreprise gardée.

const A = "a";
const B = "b";
const lettre = (company_id: string, status: string, kind = "prise_de_contact", sent_at: string | null = null) => ({ company_id, kind, status, sent_at });

test("deux entreprises gardent le même chantier : chacune a sa propre lettre (aucun message commun)", () => {
  const plan = planLettres([A, B], [], null);
  assert.deepEqual([...plan], [
    [A, "a_preparer"],
    [B, "a_preparer"],
  ]);
  assert.deepEqual(resumeLettres(plan, 2, 0, true), { sorte: "preparation", n: 2, architecte: true });
});

test("A gardé puis B gardé : la lettre de A ne bouge pas, B reçoit la sienne", () => {
  // Second geste, pour B seule (entreprise choisie) : A n'est même pas dans le geste.
  assert.deepEqual([...planLettres([B], [lettre(A, "brouillon")], null)], [[B, "a_preparer"]]);
  // Second geste en « Toutes », A recochée : sa lettre existe, rien n'est refait pour elle.
  assert.deepEqual([...planLettres([A, B], [lettre(A, "pret")], null)], [
    [A, "existe"],
    [B, "a_preparer"],
  ]);
});

test("ce qui existe déjà : lettre partie, message commun d'avant, lettre mise de côté, offre", () => {
  const plan = planLettres(
    ["envoyee", "commun", "commun_parti", "de_cote", "offre", "rien"],
    [lettre("envoyee", "envoye", "prise_de_contact", "2026-11-14T10:00:00Z"), lettre("de_cote", "ignore"), lettre("offre", "ignore", "offre")],
    { company_ids: ["commun", "commun_parti"], status: "pret" },
  );
  assert.equal(plan.get("envoyee"), "deja_ecrit");
  assert.equal(plan.get("commun"), "message_commun", "un ancien message commun encore à envoyer la couvre : pas de seconde lettre");
  assert.equal(plan.get("de_cote"), "reprise", "sa lettre mise de côté revient");
  assert.equal(plan.get("offre"), "existe", "une offre mise de côté n'est pas touchée");
  assert.equal(plan.get("rien"), "a_preparer");
  const parti = planLettres(["commun_parti"], [], { company_ids: ["commun_parti"], status: "envoye" });
  assert.equal(parti.get("commun_parti"), "deja_ecrit");
  const ecarte = planLettres(["x"], [], { company_ids: ["x"], status: "ignore" });
  assert.equal(ecarte.get("x"), "a_preparer", "un message commun écarté ne compte plus");
});

test("le résumé dit ce qui se passe vraiment", () => {
  assert.deepEqual(resumeLettres(new Map([[A, "existe"]]), 0, 0, true), { sorte: "existe" });
  assert.deepEqual(resumeLettres(new Map([[A, "deja_ecrit"]]), 0, 0, true), { sorte: "deja_ecrit" });
  assert.deepEqual(resumeLettres(new Map([[A, "a_preparer"]]), 0, 1, false), { sorte: "echec", n: 1 });
  assert.deepEqual(resumeLettres(new Map([[A, "reprise"]]), 0, 0, false), { sorte: "preparation", n: 1, architecte: false });
});
