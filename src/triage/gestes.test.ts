import assert from "node:assert/strict";
import { test } from "node:test";
import { DEUX_GESTES } from "./erreurs";
import { annulerGesteTri, deciderTri, lireDecide, mettreDeCoteTri } from "./gestes";

// Les gestes passent par les fonctions de la base : ce qui part (nom, paramètres), ce qui revient, et les refus traduits.

function client(reponse: { data?: unknown; error?: { code: string; message: string } | null }) {
  const appels: { nom: string; args: Record<string, unknown> }[] = [];
  return {
    appels,
    c: {
      rpc: async (nom: string, args: Record<string, unknown>) => (appels.push({ nom, args }), { data: reponse.data ?? null, error: reponse.error ?? null }),
    } as never,
  };
}

const A = "00000000-0000-4000-8000-0000000000a0";
const B = "00000000-0000-4000-8000-0000000000b0";
const P = "00000000-0000-4000-8000-0000000000c1";
const G = "00000000-0000-4000-8000-0000000000d1";

test("garder pour une entreprise : tri_decider avec elle seule ; le geste revient pour « Annuler »", async () => {
  const { c, appels } = client({
    data: { geste: G, decided_at: "2026-11-15T09:00:00Z", inchange: false, lignes: [{ company_id: A, decision: "garder", avant: null, brouillons_ecartes: 0 }] },
  });
  const r = await deciderTri(c, { projectId: P, companyIds: [A], decision: "garder" });
  assert.deepEqual(appels, [{ nom: "tri_decider", args: { p_project_id: P, p_company_ids: [A], p_decision: "garder" } }]);
  assert.equal(r.ok && r.geste, G);
  assert.deepEqual(r.ok && r.lignes, [{ companyId: A, decision: "garder", avant: null, brouillonsEcartes: 0 }]);
});

test("écarter pour tout le groupe et plus tard : motif, précision, date ou permis passent tels quels", async () => {
  const e = client({ data: { geste: G, decided_at: "x", lignes: [] } });
  await deciderTri(e.c, { projectId: P, companyIds: [A, B], decision: "ecarter", reason: "trop_loin", note: "loin" });
  assert.deepEqual(e.appels[0].args, { p_project_id: P, p_company_ids: [A, B], p_decision: "ecarter", p_reason: "trop_loin", p_note: "loin" });
  const p = client({ data: { geste: G, decided_at: "x", lignes: [] } });
  await deciderTri(p.c, { projectId: P, companyIds: [A], decision: "plus_tard", permit: true });
  assert.deepEqual(p.appels[0].args, { p_project_id: P, p_company_ids: [A], p_decision: "plus_tard", p_snooze_permit: true });
});

test("deux gestes en même temps : la base refuse (40P01), l'écran dit « rechargez »", async () => {
  const { c } = client({ error: { code: "40P01", message: "deadlock detected" } });
  assert.deepEqual(await deciderTri(c, { projectId: P, companyIds: [A], decision: "garder" }), { ok: false, error: DEUX_GESTES, code: "40P01" });
  const a = client({ error: { code: "40P01", message: "deadlock detected" } });
  assert.deepEqual(await annulerGesteTri(a.c, G), { ok: false, error: DEUX_GESTES, code: "40P01" });
});

test("« Annuler » : exactement le geste rendu, par son identifiant (jamais une décision reconstruite)", async () => {
  const { c, appels } = client({ data: { n: 2, deja: 0, brouillons_rendus: 1, chantiers: [P] } });
  assert.deepEqual(await annulerGesteTri(c, G), { ok: true, n: 2, deja: 0, brouillonsRendus: 1, chantiers: [P] });
  assert.deepEqual(appels, [{ nom: "tri_annuler_geste", args: { p_geste: G } }]);
  const deja = client({ error: { code: "P0002", message: "rien à annuler : ce geste est déjà défait ou remplacé" } });
  const r = await annulerGesteTri(deja.c, G);
  assert.equal(!r.ok && r.error, "Rien à annuler : ce geste est déjà défait ou remplacé.");
});

test("mettre de côté : pour l'entreprise choisie, ou pour toutes (sans liste)", async () => {
  const une = client({ data: { liasse: G, n: 2, lignes: 2, ignores: 0 } });
  assert.deepEqual(await mettreDeCoteTri(une.c, "sans_contact", [P], [A]), { ok: true, liasse: G, n: 2, lignes: 2, ignores: 0 });
  assert.deepEqual(une.appels[0].args, { p_regle: "sans_contact", p_project_ids: [P], p_company_ids: [A] });
  const toutes = client({ data: { liasse: null, n: 0, lignes: 0, ignores: 1 } });
  await mettreDeCoteTri(toutes.c, "autre_metier", [P], null);
  assert.deepEqual(toutes.appels[0].args, { p_regle: "autre_metier", p_project_ids: [P] });
});

test("une réponse abîmée n'est jamais prise pour un geste écrit", () => {
  assert.equal(lireDecide(null), null);
  assert.equal(lireDecide({ geste: G, decided_at: "x", lignes: [{ decision: "garder" }] }), null);
  assert.deepEqual(lireDecide({ geste: G, decided_at: "x", inchange: true, lignes: [{ company_id: A, decision: "garder", avant: { pour: "chantier", decision: "non_retenue", decided_by: null, decided_at: "y" } }] }), {
    geste: G,
    decidedAt: "x",
    inchange: true,
    lignes: [{ companyId: A, decision: "garder", avant: { pour: "chantier", decision: "non_retenue", decidedBy: null, decidedAt: "y" }, brouillonsEcartes: 0 }],
  });
});

test("retirer la décision d'un chantier (registre, « Remettre à trier ») : tri_retirer_decision ; le refus 55000 en clair", async () => {
  const { retirerDecisionTri, texteLettresRendues } = await import("./gestes");
  const { RESTE } = await import("./erreurs");
  const ok = client({ data: { retirees: [{ entreprise: A }], recopiees: 2, brouillons_rendus: 1 } });
  assert.deepEqual(await retirerDecisionTri(ok.c, P, A), { ok: true, retirees: 1, recopiees: 2, brouillonsRendus: 1 });
  assert.deepEqual(ok.appels[0], { nom: "tri_retirer_decision", args: { p_projet: P, p_entreprise: A } });
  const tout = client({ data: { retirees: [], recopiees: 0, brouillons_rendus: 0 } });
  await retirerDecisionTri(tout.c, P, null);
  assert.deepEqual(tout.appels[0].args, { p_projet: P }, "pour tout le groupe : sans entreprise");
  const refus = client({ error: { code: "55000", message: "Ce chantier a déjà une lettre envoyée, un message commun ou un devis pour cette entreprise : sa décision reste." } });
  assert.deepEqual(await retirerDecisionTri(refus.c, P, A), { ok: false, error: RESTE, code: "55000" });
  const rien = client({ error: { code: "P0002", message: "rien à retirer : aucune décision pour cette entreprise sur ce chantier" } });
  const r = await retirerDecisionTri(rien.c, P, A);
  assert.equal(!r.ok && r.error, "Rien à remettre à trier : ce chantier n'a plus de décision.");
  assert.equal(texteLettresRendues(1), "1 lettre remise en préparation.");
  assert.equal(texteLettresRendues(2), "2 lettres remises en préparation.");
  assert.equal(texteLettresRendues(0), null);
});

test("« Annuler la décision » de la fiche (undoSavedDecision) : tri_retirer_decision, jamais d'écriture de project_triage", async () => {
  const { annulerDecisionEnregistree } = await import("./gestes");
  const { ETAT } = await import("./erreurs");
  // Un chantier de l'ancien Tri dont une entreprise a déjà retiré sa décision : les autres ont leur copie « recopie ». Pour tout
  // le groupe, la base retire tout (les copies comprises) ; le client n'a que rpc : aucune écriture directe n'est possible.
  const ok = client({ data: { retirees: [{ entreprise: A }, { entreprise: B }], recopiees: 0, brouillons_rendus: 2 } });
  assert.deepEqual(await annulerDecisionEnregistree(ok.c, P, null), { message: "Décision annulée : le chantier revient à trier. 2 lettres remises en préparation." });
  assert.deepEqual(ok.appels, [{ nom: "tri_retirer_decision", args: { p_projet: P } }]);
  const une = client({ data: { retirees: [{ entreprise: A }], recopiees: 1, brouillons_rendus: 0 } });
  await annulerDecisionEnregistree(une.c, P, A);
  assert.deepEqual(une.appels[0].args, { p_projet: P, p_entreprise: A });
  // Rien à retirer : dit, pas « Décision annulée » sans rien changer.
  const rien = client({ error: { code: "P0002", message: "rien à retirer : aucune décision sur ce chantier" } });
  assert.deepEqual(await annulerDecisionEnregistree(rien.c, P, null), { error: "Rien à annuler : ce chantier n'a plus de décision." });
  // Refus de la base (une lettre partie… ou le futur refus des copies encore là) : en clair, jamais le texte brut.
  const copies = client({ error: { code: "55000", message: "résumé : des copies existent encore" } });
  assert.deepEqual(await annulerDecisionEnregistree(copies.c, P, null), { error: ETAT });
});
