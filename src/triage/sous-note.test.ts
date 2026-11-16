import assert from "node:assert/strict";
import { test } from "node:test";
import { IMPOSSIBLE, RESERVE } from "./erreurs";
import { ECART_INCERTAIN, ECART_TROP_LONG, LISTE_CHANGEE, abandon, compterSousNote, ecarterSousNote, lireEcarts, nouvelEcart, seuilValide } from "./sous-note";

// « Écarter sous telle note » passe par les fonctions de la base : ce qui part, ce qui revient, et les refus traduits.

type Reponse = { data?: unknown; error?: { code: string; message: string } | null };

/** Faux client : une réponse par fonction (le compte d'abord, puis l'écart), et .abortSignal() comme supabase-js. */
function client(reponse: Reponse, compte: Reponse | null = null, ecarts: Reponse | ((n: number) => Reponse) = { data: [] }) {
  const appels: { nom: string; args: Record<string, unknown> }[] = [];
  return {
    appels,
    c: {
      rpc: (nom: string, args: Record<string, unknown>) => {
        appels.push({ nom, args });
        const n = appels.filter((a) => a.nom === "tri_ecarts_en_bloc").length;
        const r = nom === "tri_compter_sous_note" && compte ? compte : nom === "tri_ecarts_en_bloc" ? (typeof ecarts === "function" ? ecarts(n) : ecarts) : reponse;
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
    // Les gestes en bloc déjà là (pour reconnaître le sien après un abandon), puis l'écart.
    { nom: "tri_ecarts_en_bloc", args: { p_entreprise: E, p_jours: 1 } },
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


test("garde-fou : l'ensemble a changé depuis le compte → refus tout de suite, tri_ecarter_sous_note n'est jamais appelé", async () => {
  const autre = { data: { ...COMPTE.data, total: 653, empreinte: "ffffffffffffffffffffffffffffffff" } };
  const { c, appels } = client({ data: { geste: G, n: 653, note: 3, par_note: {} } }, autre);
  assert.deepEqual(await ecarterSousNote(c, E, 3, EMPREINTE), { ok: false, error: LISTE_CHANGEE, code: null, listeChangee: true });
  assert.deepEqual(appels.map((a) => a.nom), ["tri_compter_sous_note"], "aucune écriture : PostgREST relancerait le refus 40001 sans fin");
});


const MOI = "00000000-0000-4000-8000-0000000000f1";
const COLLEGUE = "00000000-0000-4000-8000-0000000000f2";
const ecart = (geste: string, note = 3, plus: Record<string, unknown> = {}) => ({ geste, entreprise: E, note, decide_le: new Date().toISOString(), decide_par: MOI, decide_par_nom: "Membre", n: 654, restants: 654, ...plus });

test("écarts en bloc : tri_ecarts_en_bloc, un geste par ligne avec n, restants et l'auteur ; une ligne abîmée est ignorée", () => {
  assert.deepEqual(lireEcarts([ecart("g1", 3, { restants: 640, decide_le: "2026-11-16T09:00:00Z" }), { geste: "g2" }]), [
    { geste: "g1", entreprise: E, note: 3, n: 654, restants: 640, le: "2026-11-16T09:00:00Z", par: "Membre", parId: MOI },
  ]);
  assert.equal(nouvelEcart(lireEcarts([ecart("g1"), ecart("g2")]), E, 3, ["g1"])?.geste, "g2");
  assert.equal(nouvelEcart(lireEcarts([ecart("g1"), ecart("g2", 4)]), E, 3, ["g1"]), null, "un autre seuil n'est pas ce geste");
});

test("abandon après 30 s : le geste nouveau (absent avant l'appel) est l'écart, rendu « relu » avec son geste pour Annuler", async () => {
  // 1re lecture (avant l'appel) : g1 seulement ; 2e (après l'abandon) : g1 et G.
  const { c } = client({ error: { code: "20", message: "AbortError" } }, COMPTE, (n) => ({ data: n <= 1 ? [ecart("g1")] : [ecart(G), ecart("g1")] }));
  const r = await ecarterSousNote(c, E, 3, EMPREINTE);
  assert.equal(r.ok && r.relu, true);
  assert.equal(r.ok && r.geste, G);
});

test("abandon sans geste nouveau, ou sans liste d'avant : l'issue est dite incertaine, jamais « rien n'a été écarté »", async () => {
  const sans = client({ error: { code: "20", message: "AbortError" } }, COMPTE, { data: [ecart("g1")] });
  assert.deepEqual(await ecarterSousNote(sans.c, E, 3, EMPREINTE), { ok: false, error: ECART_INCERTAIN, code: null, incertain: true });
  const illisible = client({ error: { code: "20", message: "AbortError" } }, COMPTE, { error: { code: "XX000", message: "panne" } });
  assert.equal(((await ecarterSousNote(illisible.c, E, 3, EMPREINTE)) as { incertain?: boolean }).incertain, true);
});

test("après une réponse perdue : jamais l'écart d'un collègue, ni un écart d'avant le compte, pris pour celui du patron", () => {
  const depuis = Date.parse("2026-11-16T10:00:00Z");
  const liste = lireEcarts([
    ecart("collegue", 3, { decide_par: COLLEGUE, decide_le: "2026-11-16T10:00:03Z" }),
    ecart("ancien", 3, { decide_le: "2026-11-16T09:50:00Z" }),
    ecart("le-mien", 3, { decide_le: "2026-11-16T10:00:02Z" }),
  ]);
  assert.equal(nouvelEcart(liste, E, 3, [], { utilisateur: MOI, depuis })?.geste, "le-mien");
  assert.equal(nouvelEcart(liste.filter((e) => e.geste !== "le-mien"), E, 3, [], { utilisateur: MOI, depuis }), null);
});

test("délai dépassé dans la base (57014) : échec net, « rien n'a été écarté » ; l'abandon de l'application seul est incertain", async () => {
  const trop = client({ error: { code: "57014", message: "canceling statement due to statement timeout" } }, COMPTE, { data: [] });
  assert.deepEqual(await ecarterSousNote(trop.c, E, 3, EMPREINTE), { ok: false, error: ECART_TROP_LONG, code: "57014" });
  assert.equal(abandon({ code: "57014", message: "statement timeout" }), false);
  assert.equal(abandon({ code: "20", message: "AbortError" }), true);
  assert.equal(abandon({ code: "", message: "TimeoutError: The operation was aborted due to timeout" }), true);
  assert.equal(abandon({ code: "", message: "TypeError: fetch failed" }), true);
});
