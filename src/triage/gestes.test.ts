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
      // Aucun message commun ouvert (lu seulement après un refus 55000 de tri_retirer_decision).
      from: () => {
        const b = { select: () => b, eq: () => b, in: () => b, contains: () => b, limit: async () => ({ data: [], error: null }) };
        return b;
      },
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
  assert.ok(r.ok && !("toutLaisse" in r));
  assert.equal(r.geste, G);
  assert.deepEqual(r.lignes, [{ companyId: A, decision: "garder", avant: null, brouillonsEcartes: 0 }]);
  // Réponse d'avant la 270000 (sans ecrites) : toutes les entreprises des lignes sont écrites.
  assert.deepEqual([r.ecrites, r.laissees], [[A], []]);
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
    ecrites: [A],
    laissees: [],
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

test("retrait refusé (55000) avec un message commun encore ouvert : « Écartez d'abord le message commun de ce chantier. »", async () => {
  const { retirerDecisionTri, ECARTEZ_LE_MESSAGE_COMMUN } = await import("./gestes");
  const { RESTE } = await import("./erreurs");
  const avec = (messages: unknown[]) =>
    ({
      rpc: async () => ({ data: null, error: { code: "55000", message: "Ce chantier a déjà une lettre envoyée, un message commun ou un devis : ses décisions restent." } }),
      from: () => {
        const b = { select: () => b, eq: () => b, in: () => b, contains: () => b, limit: async () => ({ data: messages, error: null }) };
        return b;
      },
    }) as never;
  assert.deepEqual(await retirerDecisionTri(avec([{ id: "m1" }]), P, null), { ok: false, error: ECARTEZ_LE_MESSAGE_COMMUN, code: "55000" });
  assert.deepEqual(await retirerDecisionTri(avec([]), P, A), { ok: false, error: RESTE, code: "55000" });
});

test("sans écraser (270000) : p_sans_ecraser passe ; ecrites et laissees reviennent ; toutes laissées : rien d'écrit, pas de geste", async () => {
  const une = client({
    data: { geste: G, decided_at: "x", inchange: false, lignes: [{ company_id: A, decision: "garder", avant: null, brouillons_ecartes: 0 }], ecrites: [A], laissees: [B] },
  });
  const r = await deciderTri(une.c, { projectId: P, companyIds: [A, B], decision: "garder", sansEcraser: true });
  assert.deepEqual(une.appels[0].args, { p_project_id: P, p_company_ids: [A, B], p_decision: "garder", p_sans_ecraser: true });
  assert.ok(r.ok && !("toutLaisse" in r));
  assert.deepEqual([r.ecrites, r.laissees], [[A], [B]]);
  const toutes = client({ data: { geste: null, decided_at: null, inchange: false, lignes: [], ecrites: [], laissees: [A, B] } });
  assert.deepEqual(await deciderTri(toutes.c, { projectId: P, companyIds: [A, B], decision: "ecarter", reason: "trop_loin", sansEcraser: true }), {
    ok: true,
    toutLaisse: true,
    laissees: [A, B],
  });
  // Sans le paramètre (une seule entreprise visée) : rien n'est envoyé de plus.
  const seule = client({ data: { geste: G, decided_at: "x", lignes: [] } });
  await deciderTri(seule.c, { projectId: P, companyIds: [A], decision: "plus_tard", snoozeUntil: "2026-12-01" });
  assert.equal("p_sans_ecraser" in seule.appels[0].args, false);
});

test("sans écraser selon ce que dit l'écran, jamais selon le nombre d'entreprises ; absent : vrai", async () => {
  const { sansEcraserDe } = await import("./gestes");
  assert.equal(sansEcraserDe(undefined), true);
  assert.equal(sansEcraserDe({}), true);
  assert.equal(sansEcraserDe({ sansEcraser: true }), true);
  assert.equal(sansEcraserDe({ sansEcraser: false }), false);
  // Une valeur qui n'est pas exactement « faux » (venue du navigateur) : le côté sûr.
  assert.equal(sansEcraserDe({ sansEcraser: "non" as never }), true);
});

test("« Toutes » avec une seule entreprise visée qui a décidé entre-temps : laissée, rien d'écrit, « avait déjà décidé »", async () => {
  const { sansEcraserDe, texteToutLaisse } = await import("./gestes");
  // L'écran en « Toutes » n'envoie qu'une entreprise (la seule encore à décider sur sa ligne figée) ; elle a été gardée ailleurs.
  const base = client({ data: { geste: null, decided_at: null, inchange: false, lignes: [], ecrites: [], laissees: [A] } });
  const r = await deciderTri(base.c, { projectId: P, companyIds: [A], decision: "ecarter", reason: "trop_loin", sansEcraser: sansEcraserDe(undefined) });
  assert.deepEqual(base.appels[0].args, { p_project_id: P, p_company_ids: [A], p_decision: "ecarter", p_reason: "trop_loin", p_sans_ecraser: true });
  assert.deepEqual(r, { ok: true, toutLaisse: true, laissees: [A] });
  assert.equal(texteToutLaisse(1, ["Plâtrerie"]), "Plâtrerie avait déjà décidé : rien n'a changé.");
  assert.equal(texteToutLaisse(3, []), "Toutes avaient déjà décidé : rien n'a changé.");
  // Entreprise choisie, ou « Changer » (sansEcraser faux) : comme avant, la décision est remplacée (pas de p_sans_ecraser).
  for (const options of [{ sansEcraser: false }, { sansEcraser: false, vue: { entreprise: A, decision: "garder" } }]) {
    const choisie = client({ data: { geste: G, decided_at: "x", lignes: [{ company_id: A, decision: "ecarter" }] } });
    const e = await deciderTri(choisie.c, { projectId: P, companyIds: [A], decision: "ecarter", reason: "trop_loin", sansEcraser: sansEcraserDe(options) });
    assert.equal("p_sans_ecraser" in choisie.appels[0].args, false);
    assert.ok(e.ok && !("toutLaisse" in e) && e.geste === G);
  }
});

test("entreprise choisie sur une vue lue : p_attendu pour la seule entreprise du geste, contrôlé par la base (280000)", async () => {
  const { attenduDe, DECIDE_ENTRE_TEMPS } = await import("./gestes");
  assert.deepEqual(attenduDe({ sansEcraser: false, vue: { entreprise: A, decision: null } }, [A]), { attendu: { [A]: null } });
  assert.deepEqual(attenduDe({ sansEcraser: false, vue: { entreprise: A, decision: "garder" } }, [A]), { attendu: { [A]: "garder" } });
  // Sans contrôle demandé : « Toutes » (sans écraser), ou pas de vue.
  assert.deepEqual(attenduDe({ vue: { entreprise: A, decision: null } }, [A]), { attendu: null });
  assert.deepEqual(attenduDe({ sansEcraser: false }, [A]), { attendu: null });
  // Une vue qui ne porte pas sur la seule entreprise du geste, ou mal formée : refusée, jamais envoyée.
  assert.deepEqual(attenduDe({ sansEcraser: false, vue: { entreprise: A, decision: null } }, [A, B]), { error: DECIDE_ENTRE_TEMPS });
  assert.deepEqual(attenduDe({ sansEcraser: false, vue: { entreprise: B, decision: null } }, [A]), { error: DECIDE_ENTRE_TEMPS });
  assert.deepEqual(attenduDe({ sansEcraser: false, vue: { entreprise: A, decision: "non_retenue" } }, [A]), { error: DECIDE_ENTRE_TEMPS });
  assert.deepEqual(attenduDe({ sansEcraser: false, vue: { entreprise: "x", decision: null } }, [A]), { error: "Entreprise introuvable." });

  // tri_decider reçoit p_attendu tel quel ; YZ002 (décidé entre-temps) se dit en clair, rien n'est écrit.
  const refus = client({ error: { code: "YZ002", message: "Cette entreprise a décidé entre-temps : rechargez." } });
  const r = await deciderTri(refus.c, { projectId: P, companyIds: [A], decision: "ecarter", reason: "trop_loin", attendu: { [A]: null } });
  assert.deepEqual(refus.appels, [{ nom: "tri_decider", args: { p_project_id: P, p_company_ids: [A], p_decision: "ecarter", p_reason: "trop_loin", p_attendu: { [A]: null } } }]);
  assert.deepEqual(r, { ok: false, error: DECIDE_ENTRE_TEMPS, code: "YZ002" });
  // Sans attendu : le paramètre n'est pas envoyé.
  const sans = client({ data: { geste: G, decided_at: "x", lignes: [] } });
  await deciderTri(sans.c, { projectId: P, companyIds: [A], decision: "garder", attendu: null });
  assert.equal("p_attendu" in sans.appels[0].args, false);
});

test("chaque fonction de la base appelée par les gestes du Tri existe (le nom d'un appel ne change jamais en silence)", async () => {
  const { readFileSync } = await import("node:fs");
  const types = readFileSync("src/lib/database.types.ts", "utf8");
  for (const fichier of ["src/triage/gestes.ts", "src/app/(app)/_decisions/gestes-actions.ts", "src/app/(app)/_decisions/actions.ts"]) {
    const noms = [...readFileSync(fichier, "utf8").matchAll(/\.rpc\("([a-z_]+)"/g)].map((m) => m[1]);
    for (const nom of noms) assert.ok(types.includes(`"${nom}":`), `${fichier} appelle ${nom}, absente de la base`);
  }
  // Les paramètres de tri_decider envoyés par deciderTri sont ceux de la base.
  const decider = types.slice(types.indexOf('"tri_decider":'), types.indexOf("Returns", types.indexOf('"tri_decider":')));
  for (const p of ["p_project_id", "p_company_ids", "p_decision", "p_reason", "p_note", "p_snooze_until", "p_snooze_permit", "p_sans_ecraser", "p_attendu"]) {
    assert.ok(decider.includes(`"${p}"`), `tri_decider n'a pas ${p}`);
  }
});

test("les trois actions de geste prennent la protection de l'écran (sansEcraserDe), jamais le nombre d'entreprises", async () => {
  const { readFileSync } = await import("node:fs");
  const actions = readFileSync("src/app/(app)/_decisions/gestes-actions.ts", "utf8");
  assert.equal(actions.match(/sansEcraser: sansEcraserDe\(options\)/g)?.length, 3);
  assert.equal(actions.match(/const vue = attenduDe\(options, choix\.ids\)/g)?.length, 3);
  assert.equal(actions.match(/attendu: vue\.attendu/g)?.length, 3);
  assert.doesNotMatch(actions, /length > 1/);
  const decisions = readFileSync("src/app/(app)/_decisions/actions.ts", "utf8");
  assert.match(decisions, /keepProject\(projectId, ids, options\)/);
});
