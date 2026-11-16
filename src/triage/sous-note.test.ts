import assert from "node:assert/strict";
import { test } from "node:test";
import { IMPOSSIBLE, RESERVE } from "./erreurs";
import { ECART_INCERTAIN, LISTE_CHANGEE, compterSousNote, ecartRecent, ecarterSousNote, regrouperEcarts, seuilValide } from "./sous-note";

// « Écarter sous telle note » passe par les fonctions de la base : ce qui part, ce qui revient, et les refus traduits.

type Reponse = { data?: unknown; error?: { code: string; message: string } | null };

/** Faux client : une réponse par fonction (le compte d'abord, puis l'écart), et .abortSignal() comme supabase-js. */
function client(reponse: Reponse, compte: Reponse | null = null) {
  const appels: { nom: string; args: Record<string, unknown> }[] = [];
  return {
    appels,
    c: {
      rpc: (nom: string, args: Record<string, unknown>) => {
        appels.push({ nom, args });
        const r = nom === "tri_compter_sous_note" && compte ? compte : reponse;
        const p = Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
        return Object.assign(p, { abortSignal: () => p });
      },
    } as never,
  };
}

const E = "00000000-0000-4000-8000-0000000000e1";
const EMPREINTE = "0123456789abcdef0123456789abcdef";
const G = "00000000-0000-4000-8000-0000000000d1";

test("compter : tri_compter_sous_note avec l'entreprise et le seuil ; le nombre, par note, les lettres et l'empreinte reviennent", async () => {
  const { c, appels } = client({ data: { entreprise: E, note: 3, total: 654, brouillons: 2, par_note: { "0": 387, "1": 248, "2": 19 }, empreinte: EMPREINTE } });
  const r = await compterSousNote(c, E, 3);
  assert.deepEqual(appels, [{ nom: "tri_compter_sous_note", args: { p_entreprise: E, p_note: 3 } }]);
  assert.deepEqual(r, { ok: true, entreprise: E, note: 3, total: 654, brouillons: 2, parNote: { "0": 387, "1": 248, "2": 19 }, empreinte: EMPREINTE });
});

const COMPTE = { data: { entreprise: E, note: 3, total: 654, brouillons: 2, par_note: { "0": 387, "1": 248, "2": 19 }, empreinte: EMPREINTE } };

test("écarter : recompte d'abord, puis l'empreinte du compte part telle quelle ; le geste revient pour « Annuler »", async () => {
  const { c, appels } = client({ data: { geste: G, n: 654, note: 3, brouillons_ecartes: 2, decided_at: "2026-11-16T09:00:00Z", par_note: { "0": 387, "1": 248, "2": 19 } } }, COMPTE);
  const r = await ecarterSousNote(c, E, 3, EMPREINTE);
  assert.deepEqual(appels, [
    { nom: "tri_compter_sous_note", args: { p_entreprise: E, p_note: 3 } },
    { nom: "tri_ecarter_sous_note", args: { p_entreprise: E, p_note: 3, p_empreinte: EMPREINTE } },
  ]);
  assert.equal(r.ok && r.geste, G);
  assert.equal(r.ok && r.n, 654);
  // Rien à écarter : la base ne crée pas de geste.
  const vide = client({ data: { geste: null, n: 0, note: 1, brouillons_ecartes: 0, decided_at: "x", par_note: { "0": 0 } } }, COMPTE);
  assert.deepEqual(await ecarterSousNote(vide.c, E, 1, EMPREINTE), { ok: true, geste: null, n: 0, note: 1, brouillonsEcartes: 0, decidedAt: "x", parNote: { "0": 0 } });
});

test("refus : 40001 « La liste a changé » (le panneau relit), les autres codes par erreurs.ts, jamais le texte de la base", async () => {
  const change = client({ error: { code: "40001", message: "La liste a changé : relisez le nombre avant d'écarter." } }, COMPTE);
  assert.deepEqual(await ecarterSousNote(change.c, E, 3, EMPREINTE), { ok: false, error: LISTE_CHANGEE, code: "40001", listeChangee: true });
  // YZ001 (la base du 16.11.2026) : reconnu par son code, la phrase vient de erreurs.ts.
  const yz = client({ error: { code: "YZ001", message: "texte de la base" } }, COMPTE);
  assert.deepEqual(await ecarterSousNote(yz.c, E, 3, EMPREINTE), { ok: false, error: LISTE_CHANGEE, code: "YZ001", listeChangee: true });
  // La même phrase sous un autre code : toujours reconnue (secours).
  const autreCode = client({ error: { code: "P0001", message: "La liste a changé : relisez le nombre avant d'écarter." } }, COMPTE);
  assert.equal(((await ecarterSousNote(autreCode.c, E, 3, EMPREINTE)) as { listeChangee?: boolean }).listeChangee, true);
  const hors = client({ error: { code: "42501", message: "réservé à l'équipe" } });
  assert.equal((await compterSousNote(hors.c, E, 3)).ok === false && (await compterSousNote(hors.c, E, 3) as { error: string }).error, RESERVE);
  const seuil = client({ error: { code: "22023", message: "écarter sous une note de 1 à 5" } });
  assert.equal(((await compterSousNote(seuil.c, E, 9)) as { error: string }).error, IMPOSSIBLE);
  // Réponse abîmée : une erreur, jamais un nombre inventé.
  const abime = client({ data: { total: "beaucoup" } });
  assert.equal((await compterSousNote(abime.c, E, 3)).ok, false);
});

test("seuils permis : sous 1 à sous 5", () => {
  assert.deepEqual([0, 1, 3, 5, 6, 2.5, "3"].map(seuilValide), [false, true, true, true, false, false, false]);
});

test("écarts en bloc : une ligne par geste, son nombre d'avis et son seuil, le plus récent d'abord", () => {
  const l = (geste: string, le: string, note = "Écarté en bloc le 16.11.2026 : notes sous 3") => ({ geste, company_id: E, note, decided_at: le });
  assert.deepEqual(regrouperEcarts([l("g1", "2026-11-15T08:00:00Z", "Écarté en bloc le 15.11.2026 : notes sous 2"), l("g2", "2026-11-16T08:00:00Z"), l("g2", "2026-11-16T08:00:00Z"), l("g1", "2026-11-15T08:00:00Z")]), [
    { geste: "g2", entreprise: E, note: 3, n: 2, le: "2026-11-16T08:00:00Z" },
    { geste: "g1", entreprise: E, note: 2, n: 2, le: "2026-11-15T08:00:00Z" },
  ]);
});

test("garde-fou : l'ensemble a changé depuis le compte → refus tout de suite, tri_ecarter_sous_note n'est jamais appelé", async () => {
  const autre = { data: { ...COMPTE.data, total: 653, empreinte: "ffffffffffffffffffffffffffffffff" } };
  const { c, appels } = client({ data: { geste: G, n: 653, note: 3, par_note: {} } }, autre);
  assert.deepEqual(await ecarterSousNote(c, E, 3, EMPREINTE), { ok: false, error: LISTE_CHANGEE, code: null, listeChangee: true });
  assert.deepEqual(appels.map((a) => a.nom), ["tri_compter_sous_note"], "aucune écriture : PostgREST relancerait le refus 40001 sans fin");
});

/** Faux client avec les écarts en bloc déjà en base (lecture de project_company_triage, par tranches). */
function clientAvecEcarts(ecart: Reponse, lignes: { geste: string; company_id: string; note: string; decided_at: string }[]) {
  const base = client(ecart, COMPTE);
  // Comme supabase-js : chaque filtre rend la requête, qui s'attend comme une promesse.
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    like: () => builder,
    order: () => builder,
    range: () => builder,
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: lignes, error: null }).then(ok),
  };
  return { ...base, c: Object.assign(base.c as object, { from: () => builder }) as never };
}

test("abandon après 30 s : l'écart retrouvé dans la relecture est rendu (« ont été écartés », avec son geste pour Annuler)", async () => {
  const maintenant = new Date().toISOString();
  const { c } = clientAvecEcarts({ error: { code: "20", message: "AbortError: This operation was aborted" } }, [
    { geste: G, company_id: E, note: "Écarté en bloc le 16.11.2026 : notes sous 3", decided_at: maintenant },
    { geste: G, company_id: E, note: "Écarté en bloc le 16.11.2026 : notes sous 3", decided_at: maintenant },
  ]);
  const r = await ecarterSousNote(c, E, 3, EMPREINTE);
  assert.equal(r.ok && r.relu, true);
  assert.equal(r.ok && r.geste, G);
  assert.equal(r.ok && r.n, 2);
});

test("abandon sans écart visible : l'issue est dite incertaine, jamais « rien n'a été écarté », et le nombre n'est pas relu", async () => {
  const { c } = clientAvecEcarts({ error: { code: "20", message: "AbortError" } }, []);
  assert.deepEqual(await ecarterSousNote(c, E, 3, EMPREINTE), { ok: false, error: ECART_INCERTAIN, code: null, incertain: true });
  // Un écart plus ancien (avant le clic) ou à un autre seuil n'est pas celui-ci.
  const vieux = clientAvecEcarts({ error: { code: "20", message: "AbortError" } }, [
    { geste: G, company_id: E, note: "Écarté en bloc le 10.11.2026 : notes sous 3", decided_at: "2026-11-10T08:00:00Z" },
  ]);
  assert.equal(((await ecarterSousNote(vieux.c, E, 3, EMPREINTE)) as { incertain?: boolean }).incertain, true);
});

test("l'écart récent : même entreprise, même seuil, depuis le clic (une minute de marge pour les horloges)", () => {
  const depuis = Date.parse("2026-11-16T10:00:00Z");
  const e = (geste: string, note: number, le: string, entreprise = E) => ({ geste, entreprise, note, n: 1, le });
  const liste = [e("a", 2, "2026-11-16T10:00:05Z"), e("b", 3, "2026-11-16T09:59:30Z"), e("c", 3, "2026-11-16T09:00:00Z")];
  assert.equal(ecartRecent(liste, E, 3, depuis)?.geste, "b");
  assert.equal(ecartRecent(liste, E, 4, depuis), null);
  assert.equal(ecartRecent(liste, "autre", 3, depuis), null);
});
