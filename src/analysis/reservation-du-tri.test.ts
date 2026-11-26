import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzePending, LOT_RESERVE, RESERVATION_ABSENTE_AU_JOURNAL, reservationAbsente } from "./analyze";
import { avis, fausseBase, fausseIA } from "./tri-essai";

// Le tri par l'IA avec la réservation des avis (analyse_reserver, migration 20261127100000). Une fausse base imite les deux
// fonctions (mêmes règles que supabase/tests/reservation_du_tri.sql : un avis, une tâche au plus ; une tâche ne reçoit jamais
// un avis qu'elle tient) ; une fausse IA répond à la place du service : aucun appel réel, aucune base.

const sansJournal = async <T>(f: () => Promise<T>) => {
  const avant = { warn: console.warn, error: console.error };
  const dits: unknown[][] = [];
  console.warn = (...a: unknown[]) => void dits.push(a);
  console.error = (...a: unknown[]) => void dits.push(a);
  try {
    return { r: await f(), dits };
  } finally {
    Object.assign(console, avant);
  }
};

test("par lots de 25 jusqu'à la limite, dans l'ordre de la vue, et tout est rendu à la fin", async () => {
  const base = fausseBase(avis(60));
  const ia = fausseIA();
  const s = await analyzePending({ limit: 55, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser });
  assert.equal(LOT_RESERVE, 25);
  assert.deepEqual(base.reservees(), [25, 25, 5], "la limite totale ne change pas");
  assert.equal(s.analyzed, 55);
  assert.equal(s.chemin, "reservation");
  assert.deepEqual(ia.envoyes, avis(55).map((p) => p.id), "du plus récent au plus ancien, comme la vue");
  const rendre = base.appels.filter((a) => a.nom === "analyse_rendre");
  assert.equal(rendre.length, 1, "une fois, à la fin");
  assert.equal(rendre[0].args.p_tache, "t1");
  assert.deepEqual(rendre[0].args.p_projets, avis(55).map((p) => p.id), "seulement ce que ce passage a reçu");
  assert.equal(base.reservations.size, 0);
  assert.equal(base.lecturesDeLaVue.length, 0, "la vue n'est pas lue");
  assert.equal(s.arrete, undefined);
});

test("la source vidée : un lot incomplet suffit, pas d'appel de plus", async () => {
  const base = fausseBase(avis(30));
  const ia = fausseIA();
  const s = await analyzePending({ limit: 600, tache: "t1", sources: ["vd-camac"] }, { supabase: base.client as never, analyser: ia.analyser });
  assert.deepEqual(base.reservees(), [25, 25]);
  assert.deepEqual(base.appels[0].args.p_sources, ["vd-camac"]);
  assert.equal(s.analyzed, 30);
});

test("aucun avis envoyé à l'IA sans avoir été rendu par la réservation", async () => {
  // Une autre tâche tient déjà p001 et p002 : ce passage ne les reçoit pas, ne les envoie pas.
  const base = fausseBase(avis(5));
  base.reservations.set("p001", "autre");
  base.reservations.set("p002", "autre");
  const ia = fausseIA();
  await analyzePending({ limit: 600, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser });
  assert.deepEqual(ia.envoyes, ["p000", "p003", "p004"]);
  assert.deepEqual([...base.reservations], [["p001", "autre"], ["p002", "autre"]], "celles de l'autre tâche restent");
});

test("l'heure passée : plus rien n'est envoyé ni réservé, tout est rendu, les restants sont comptés", async () => {
  const base = fausseBase(avis(100));
  let t = 0;
  // Chaque appel à l'IA prend une minute ; plus aucun envoi après 7 minutes.
  const ia = fausseIA({ avant: () => void (t += 60_000) });
  const s = await analyzePending({ limit: 600, tache: "t1", debutMax: 7 * 60_000 }, { supabase: base.client as never, analyser: ia.analyser, maintenant: () => t });
  assert.equal(s.arrete, "temps");
  assert.ok(ia.envoyes.length >= 7 && ia.envoyes.length < 25, `${ia.envoyes.length} envoyés`);
  assert.deepEqual(base.reservees(), [25], "pas de lot de plus après l'heure");
  assert.equal(s.restants, 100 - s.analyzed, "tous les avis encore sans analyse, pas seulement ceux du lot");
  assert.equal(base.appels.at(-1)!.nom, "analyse_rendre");
  assert.equal(base.reservations.size, 0, "les avis pas triés se reprennent tout de suite");
});

test("base occupée (55P03) au premier appel : un nouvel essai, puis le tri continue", async () => {
  const base = fausseBase(avis(10), { reponses: { 1: { code: "55P03", message: "lock timeout" } } });
  const ia = fausseIA();
  const s = await analyzePending({ limit: 600, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser });
  assert.deepEqual(base.reservees(), [25, 25]);
  assert.equal(s.analyzed, 10);
  assert.equal(s.arrete, undefined);
});

test("base occupée deux fois de suite : le tri s'arrête proprement, sans erreur, et le dit", async () => {
  const occupee = { code: "55P03", message: "lock timeout" };
  // Au premier lot : rien n'est réservé, rien n'est envoyé, rien à rendre.
  const b1 = fausseBase(avis(10), { reponses: { 1: occupee, 2: occupee } });
  const ia1 = fausseIA();
  const s1 = await analyzePending({ limit: 600, tache: "t1" }, { supabase: b1.client as never, analyser: ia1.analyser });
  assert.deepEqual([s1.analyzed, s1.arrete, s1.restants, ia1.envoyes.length], [0, "base", 10, 0]);
  assert.equal(b1.appels.filter((a) => a.nom === "analyse_rendre").length, 0);
  // Au deuxième lot : le premier est trié, rendu, et le reste attend la collecte suivante.
  const b2 = fausseBase(avis(40), { reponses: { 2: occupee, 3: occupee } });
  const ia2 = fausseIA();
  const s2 = await analyzePending({ limit: 600, tache: "t1" }, { supabase: b2.client as never, analyser: ia2.analyser });
  assert.deepEqual([s2.analyzed, s2.arrete, s2.restants], [25, "base", 15]);
  assert.equal(b2.reservations.size, 0);
});

test("la fonction absente (PGRST202) : tout le passage prend l'ancien chemin, une ligne au journal", async () => {
  const base = fausseBase(avis(30), { reponses: { 1: { code: "PGRST202", message: "Could not find the function public.analyse_reserver" } } });
  const ia = fausseIA();
  let cedes = 0;
  const { r: s, dits } = await sansJournal(() =>
    analyzePending({ limit: 600, tache: "t1", ceder: async () => (cedes++, false) }, { supabase: base.client as never, analyser: ia.analyser }),
  );
  assert.equal(s.chemin, "ancien");
  assert.equal(s.analyzed, 30);
  assert.equal(cedes, 1, "la règle « qui cède à qui » est demandée, une fois");
  assert.deepEqual(base.reservees(), [25], "un seul appel à la réservation");
  assert.equal(base.appels.filter((a) => a.nom === "analyse_rendre").length, 0);
  assert.ok(base.lecturesDeLaVue.length >= 1, "la vue projects_to_analyze");
  assert.deepEqual(base.lecturesDeLaVue[0], "500", "par lots de 500, comme avant");
  assert.deepEqual(dits, [[RESERVATION_ABSENTE_AU_JOURNAL]]);
});

test("ancien chemin : une autre collecte trie ces sources, rien n'est trié ni payé", async () => {
  const base = fausseBase(avis(30), { reponses: { 1: { code: "42883", message: "function public.analyse_reserver(uuid, integer, text[]) does not exist" } } });
  const ia = fausseIA();
  const { r: s } = await sansJournal(() => analyzePending({ limit: 600, tache: "t1", ceder: async () => true }, { supabase: base.client as never, analyser: ia.analyser }));
  assert.deepEqual([s.cede, s.chemin, s.analyzed, ia.envoyes.length, base.lecturesDeLaVue.length], [true, "ancien", 0, 0, 0]);
});

test("toute autre erreur n'est pas un repli : elle lève, sans lire la vue ni appeler l'IA", async () => {
  for (const erreur of [
    { code: "42883", message: "function public.lots_cfc_of(uuid) does not exist" },
    { code: "22023", message: "analyse_reserver : de 1 à 1000 avis par prise" },
    { code: "42501", message: "permission denied for function analyse_reserver" },
  ]) {
    const base = fausseBase(avis(10), { reponses: { 1: erreur } });
    const ia = fausseIA();
    let cedes = 0;
    await assert.rejects(analyzePending({ limit: 600, tache: "t1", ceder: async () => (cedes++, true) }, { supabase: base.client as never, analyser: ia.analyser }), (e: Error) => e.message === erreur.message);
    assert.deepEqual([ia.envoyes.length, base.lecturesDeLaVue.length, cedes], [0, 0, 0], erreur.code);
  }
});

test("une erreur en route : les appels en cours finissent, ce qui a été reçu est rendu, puis l'erreur lève", async () => {
  const base = fausseBase(avis(40), { reponses: { 2: { code: "XX000", message: "panne de la base" } } });
  const ia = fausseIA();
  await assert.rejects(analyzePending({ limit: 600, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser }), /panne de la base/);
  assert.equal(base.analyses.size, 25, "le premier lot est trié et enregistré");
  assert.equal(base.reservations.size, 0, "rendu avant l'erreur");
});

test("un retour des réservations en échec se note au journal, sans changer le tri", async () => {
  const base = fausseBase(avis(3), { rendreEnErreur: true });
  const ia = fausseIA();
  const { r: s, dits } = await sansJournal(() => analyzePending({ limit: 600, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser }));
  assert.equal(s.analyzed, 3);
  assert.equal(dits.length, 1);
  assert.match(String(dits[0][0]), /réservations non rendues/);
});

test("un avis en échec n'est pas repris dans le même passage ; l'IA indisponible arrête le passage après un lot", async () => {
  const base = fausseBase(avis(3));
  const ia = fausseIA({ echoue: (id) => id === "p001" });
  const s = await analyzePending({ limit: 600, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser });
  assert.deepEqual(ia.envoyes, ["p000", "p001", "p002"], "une seule fois");
  assert.deepEqual([s.analyzed, s.failed], [2, 1]);
  assert.equal(base.reservations.size, 0, "p001 rendu : repris au passage suivant");

  const panne = fausseBase(avis(200));
  const ia2 = fausseIA({ echoue: () => true });
  const s2 = await analyzePending({ limit: 600, tache: "t2" }, { supabase: panne.client as never, analyser: ia2.analyser });
  assert.ok(ia2.envoyes.length <= LOT_RESERVE + 4, `${ia2.envoyes.length} envoyés`);
  assert.ok(panne.reservees().length <= 2);
  assert.equal(s2.analyzed, 0);
});

test("deux passages en même temps ne reçoivent jamais le même avis, et trient tout à eux deux", async () => {
  for (const [ta, tb] of [["matin", "a-la-demande"], ["meme-tache", "meme-tache"]]) {
    const base = fausseBase(avis(120));
    const parTache: Record<string, string[]> = { a: [], b: [] };
    const iaA = fausseIA();
    const iaB = fausseIA();
    const deps = (ia: ReturnType<typeof fausseIA>) => ({ supabase: base.client as never, analyser: ia.analyser });
    const [sa, sb] = await Promise.all([
      analyzePending({ limit: 600, tache: ta }, deps(iaA)),
      analyzePending({ limit: 600, tache: tb }, deps(iaB)),
    ]);
    parTache.a = iaA.envoyes;
    parTache.b = iaB.envoyes;
    const tous = [...parTache.a, ...parTache.b];
    assert.equal(new Set(tous).size, tous.length, `${ta}/${tb} : aucun avis envoyé deux fois`);
    assert.equal(tous.length, 120, "tous triés");
    assert.ok(parTache.a.length > 0 && parTache.b.length > 0, "les deux se partagent le travail");
    assert.equal(sa.analyzed + sb.analyzed, 120);
    assert.equal(base.reservations.size, 0);
  }
});

test("reservationAbsente : PGRST202, ou 42883 qui nomme analyse_reserver ; rien d'autre", () => {
  assert.equal(reservationAbsente({ code: "PGRST202", message: "Could not find the function" }), true);
  assert.equal(reservationAbsente({ code: "42883", message: "function public.analyse_reserver(uuid, integer, text[]) does not exist" }), true);
  assert.equal(reservationAbsente({ code: "42883", message: "function public.notes_recalculer(uuid) does not exist" }), false);
  assert.equal(reservationAbsente({ code: "55P03", message: "analyse_reserver(" }), false);
  assert.equal(reservationAbsente(null), false);
});
