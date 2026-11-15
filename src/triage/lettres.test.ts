import assert from "node:assert/strict";
import { test } from "node:test";
import { ENVOI_EN_COURS } from "@/offers/texte-envoi";
import { lettresDuGarder, planLettres, resumeLettres, type LettreLue } from "./lettres";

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
  // Une rédaction partie, l'autre non : jamais « une lettre par entreprise se prépare » tout court.
  assert.deepEqual(resumeLettres(new Map([[A, "a_preparer"], [B, "a_preparer"]]), 1, 1, true), { sorte: "en_partie", prepare: 1, echecs: 1 });
  assert.deepEqual(resumeLettres(new Map([[A, "reprise"]]), 0, 0, false), { sorte: "preparation", n: 1, architecte: false });
});

// L'annulation d'un « Garder » : quelles lettres partent (créées par le geste), lesquelles retournent de côté (reprises par lui).
const GESTE = "2026-11-15T09:00:00.000Z";
const lue = (id: string, company_id: string, extra: Partial<LettreLue> = {}): LettreLue => ({
  id,
  company_id,
  kind: "prise_de_contact",
  status: "brouillon",
  sent_at: null,
  send_error: null,
  created_at: "2026-11-15T09:00:30.000Z",
  updated_at: "2026-11-15T09:00:30.000Z",
  ...extra,
});
const GARDEES = [
  { companyId: A, depuis: GESTE },
  { companyId: B, depuis: GESTE },
];

test("annuler « Garder » : seule la lettre créée par le geste et jamais retouchée est supprimée", () => {
  const lettres = [
    lue("creee", A),
    lue("retouchee", A, { company_id: B, updated_at: "2026-11-15T09:05:00.000Z" }),
    lue("partie", A, { status: "envoye", sent_at: "2026-11-15T09:02:00.000Z" }),
    lue("envoi_en_cours", B, { status: "envoye", send_error: ENVOI_EN_COURS, updated_at: "2026-11-15T09:03:00.000Z" }),
    lue("autre_entreprise", "c"),
    lue("offre", A, { kind: "offre" }),
    lue("avant", A, { created_at: "2026-11-10T08:00:00.000Z", updated_at: "2026-11-10T08:00:00.000Z" }),
  ];
  const r = lettresDuGarder(lettres, GARDEES);
  assert.deepEqual(r.aSupprimer.map((l) => l.id), ["creee"]);
  assert.deepEqual(r.aRemettreDeCote, [], "une lettre d'avant, jamais touchée par le geste, reste telle quelle");
});

test("annuler « Garder » : une lettre reprise par le geste (remise en préparation juste après) retourne de côté ; retouchée, elle reste", () => {
  const reprise = lue("reprise", A, { created_at: "2026-11-01T08:00:00.000Z", updated_at: "2026-11-15T09:00:01.000Z" });
  const retouchee = lue("retouchee", B, { created_at: "2026-11-01T08:00:00.000Z", updated_at: "2026-11-15T09:30:00.000Z" });
  assert.deepEqual(lettresDuGarder([reprise, retouchee], GARDEES).aRemettreDeCote.map((l) => l.id), ["reprise"]);
  // Les reprises désignées par le geste (« Annuler » juste après) : seulement celles-là.
  assert.deepEqual(lettresDuGarder([reprise], GARDEES, { repris: ["autre"] }).aRemettreDeCote, []);
});

test("« Changer » de A à A + B : la lettre de A, restée cochée, n'est ni supprimée ni remise de côté", () => {
  const lettres = [lue("lettre_a", A), lue("reprise_a", A, { created_at: "2026-11-01T08:00:00.000Z", updated_at: "2026-11-15T09:00:01.000Z" })];
  const r = lettresDuGarder(lettres, [{ companyId: A, depuis: GESTE }], { garderPour: [A, B] });
  assert.deepEqual([r.aSupprimer, r.aRemettreDeCote], [[], []]);
  // Puis « Garder » pour A et B : la lettre de A existe, seule B en reçoit une.
  assert.deepEqual([...planLettres([A, B], [lue("lettre_a", A)], null)], [
    [A, "existe"],
    [B, "a_preparer"],
  ]);
});

test("« Annuler » après « Changer » : la lettre gardée (née du premier « Garder ») se défait aussi, avec l'heure du premier geste", () => {
  // Premier « Garder » à 9 h 00, lettre de A écrite à 9 h 00 30 ; « Changer » à 9 h 02 (nouveau geste pour A et B).
  const lettreA = lue("lettre_a", A, { created_at: "2026-11-15T09:00:30.000Z", updated_at: "2026-11-15T09:00:30.000Z" });
  const lettreB = lue("lettre_b", B, { created_at: "2026-11-15T09:02:40.000Z", updated_at: "2026-11-15T09:02:40.000Z" });
  const changer = "2026-11-15T09:02:00.000Z";
  // Sans l'heure du premier geste, la lettre de A resterait (le chantier resterait gardé par elle).
  assert.deepEqual(lettresDuGarder([lettreA, lettreB], [{ companyId: A, depuis: changer }, { companyId: B, depuis: changer }]).aSupprimer.map((l) => l.id), ["lettre_b"]);
  assert.deepEqual(lettresDuGarder([lettreA, lettreB], [{ companyId: A, depuis: GESTE }, { companyId: B, depuis: GESTE }]).aSupprimer.map((l) => l.id), ["lettre_a", "lettre_b"]);
});
