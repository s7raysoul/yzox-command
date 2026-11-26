import assert from "node:assert/strict";
import { test } from "node:test";
import { collecteIncomplete } from "@/jobs/budget-collecte";
import {
  analyzePending,
  ATTENTE_DES_AUTRES_MS,
  LOT_RESERVE,
  PRISE_EN_ECHEC_AU_JOURNAL,
  RESERVATION_ABSENTE_AU_JOURNAL,
  reservationAbsente,
  TOURS_D_ATTENTE_MAX,
} from "./analyze";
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

test("une erreur de la base après la première prise : le tri s'arrête proprement, garde ce qu'il a fait, et le code va au journal", async () => {
  for (const code of ["XX000", "PGRST003", "57014", "40P01"]) {
    const base = fausseBase(avis(40), { reponses: { 2: { code, message: "panne passagère" } } });
    const ia = fausseIA();
    const { r: s, dits } = await sansJournal(() => analyzePending({ limit: 600, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser }));
    assert.deepEqual([s.analyzed, s.arrete, s.restants], [25, "base", 15], code);
    assert.ok(s.estimatedCostUsd! > 0, "le coût du travail déjà fait reste dans le résultat");
    assert.equal(base.reservations.size, 0, "rendu");
    assert.deepEqual(dits, [[PRISE_EN_ECHEC_AU_JOURNAL, { tache: "t1", code }]]);
  }
});

test("collecteIncomplete dit pourquoi le tri s'est arrêté", () => {
  const r = (arrete: "base" | "ia" | "autre", restants: number) => collecteIncomplete([], { arrete, restants })?.reste;
  assert.deepEqual(r("base", 15), ["tri : arrêté, la base ne répondait pas ; 15 avis pas encore triés, repris à la prochaine collecte"]);
  assert.deepEqual(r("ia", 175), ["tri : arrêté, le service d'IA ne répondait pas ; 175 avis pas encore triés, repris à la prochaine collecte"]);
  assert.deepEqual(r("autre", 10), ["tri : 10 avis sont encore en cours de tri par une autre collecte"]);
  assert.deepEqual(r("autre", 1), ["tri : 1 avis est encore en cours de tri par une autre collecte"]);
});

test("un retour des réservations en échec se note au journal, sans changer le tri", async () => {
  const base = fausseBase(avis(3), { rendreEnErreur: true });
  const ia = fausseIA();
  const { r: s, dits } = await sansJournal(() => analyzePending({ limit: 600, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser }));
  assert.equal(s.analyzed, 3);
  assert.equal(dits.length, 1);
  assert.match(String(dits[0][0]), /réservations non rendues/);
});

test("un avis en échec est retenté une fois dans le même passage, et une seule", async () => {
  // Une panne passagère : réussi au second essai.
  const base = fausseBase(avis(3));
  let essais = 0;
  const ia = fausseIA({ echoue: (id) => id === "p001" && ++essais === 1 });
  const s = await analyzePending({ limit: 600, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser });
  assert.deepEqual(ia.envoyes, ["p000", "p001", "p002", "p001"]);
  assert.deepEqual([s.analyzed, s.failed, s.arrete], [3, 0, undefined]);
  const rendus = base.appels.filter((a) => a.nom === "analyse_rendre").map((a) => a.args.p_projets);
  assert.deepEqual(rendus[0], ["p001"], "rendu avant la nouvelle prise");
  assert.deepEqual(base.reservees(), [25, 26], "une seule prise de plus");

  // Une panne qui dure : deux envois en tout, puis l'avis attend la collecte suivante.
  const b2 = fausseBase(avis(3));
  const ia2 = fausseIA({ echoue: (id) => id === "p001" });
  const s2 = await analyzePending({ limit: 600, tache: "t2" }, { supabase: b2.client as never, analyser: ia2.analyser });
  assert.deepEqual(ia2.envoyes, ["p000", "p001", "p002", "p001"]);
  assert.deepEqual([s2.analyzed, s2.failed], [2, 1], "compté une fois en échec");
  assert.equal(b2.reservations.size, 0);
});

test("le rattrapage n'envoie que les avis en échec : ce que la prise rend d'autre est rendu sans être envoyé (limite atteinte)", async () => {
  const base = fausseBase(avis(30));
  let essais = 0;
  const ia = fausseIA({ echoue: (id) => id === "p003" && ++essais === 1 });
  const s = await analyzePending({ limit: 25, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser });
  assert.equal(ia.envoyes.length, 26, "25 neufs, plus p003 une seconde fois");
  assert.deepEqual(ia.envoyes.filter((id) => id === "p003").length, 2);
  assert.ok(!ia.envoyes.some((id) => ["p025", "p026", "p027", "p028", "p029"].includes(id)), "la limite tient");
  assert.equal(s.analyzed, 25);
  assert.equal(base.reservations.size, 0);
});

test("pas de rattrapage quand l'heure est passée", async () => {
  const base = fausseBase(avis(10));
  let t = 0;
  const ia = fausseIA({ echoue: (id) => id === "p000", avant: () => void (t += 60_000) });
  const s = await analyzePending({ limit: 600, tache: "t1", debutMax: 3 * 60_000 }, { supabase: base.client as never, analyser: ia.analyser, maintenant: () => t });
  assert.equal(s.arrete, "temps");
  assert.equal(new Set(ia.envoyes).size, ia.envoyes.length, "aucun avis envoyé deux fois");
});

test("un refus de l'IA, enregistré, ne compte pas comme un échec : le tri continue", async () => {
  const base = fausseBase(avis(60));
  const ia = fausseIA({ refuse: () => true });
  const s = await analyzePending({ limit: 600, tache: "t1" }, { supabase: base.client as never, analyser: ia.analyser });
  assert.equal(ia.envoyes.length, 60);
  assert.deepEqual([s.analyzed, s.failed, s.arrete], [0, 60, undefined]);
});

test("l'IA indisponible : arrêt après un lot entier d'échecs de suite, et le résultat le dit", async () => {
  const panne = fausseBase(avis(200));
  const ia = fausseIA({ echoue: () => true });
  const s = await analyzePending({ limit: 600, tache: "t2" }, { supabase: panne.client as never, analyser: ia.analyser });
  assert.ok(ia.envoyes.length <= LOT_RESERVE + 4, `${ia.envoyes.length} envoyés`);
  assert.ok(panne.reservees().length <= 2, "pas de rattrapage");
  assert.deepEqual([s.analyzed, s.arrete, s.restants], [0, "ia", 200]);
  assert.equal(panne.reservations.size, 0);
});

/** Une collecte d'un lot (attendreLesAutres) pendant qu'une autre tâche « A » tient les dix premiers avis. */
function avecUneAutre({ liberer }: { liberer: boolean }) {
  const base = fausseBase(avis(30));
  for (const p of avis(10)) base.reservations.set(p.id, "A");
  let t = 0;
  const attentes: number[] = [];
  const attendre = async (ms: number) => {
    attentes.push(ms);
    t += ms;
    // Pendant la première attente, A finit : cinq avis triés, cinq rendus sans analyse (ses échecs).
    if (liberer && attentes.length === 1) {
      for (const p of avis(5)) base.analyses.set(p.id, { project_id: p.id });
      for (const p of avis(10)) base.reservations.delete(p.id);
    }
  };
  return { base, attentes, attendre, maintenant: () => t };
}

test("collecte d'un lot : elle ne finit pas tant qu'une autre tient des avis de sa source, et reprend ce qui s'est libéré", async () => {
  const f = avecUneAutre({ liberer: true });
  const ia = fausseIA();
  const s = await analyzePending(
    { limit: 600, tache: "B", debutMax: 11 * 60_000, attendreLesAutres: true },
    { supabase: f.base.client as never, analyser: ia.analyser, maintenant: f.maintenant, attendre: f.attendre },
  );
  assert.deepEqual(f.attentes, [ATTENTE_DES_AUTRES_MS], "une attente");
  assert.deepEqual(ia.envoyes.slice(20).sort(), ["p005", "p006", "p007", "p008", "p009"], "les avis rendus par A, triés ici");
  assert.deepEqual([s.analyzed, s.arrete], [25, undefined]);
  assert.equal(f.base.reservations.size, 0);
});

test("collecte d'un lot : l'heure atteinte avec des avis encore tenus par une autre, elle le dit, sans dépasser l'heure", async () => {
  const f = avecUneAutre({ liberer: false });
  const ia = fausseIA();
  const debutMax = 100_000;
  const s = await analyzePending(
    { limit: 600, tache: "B", debutMax, attendreLesAutres: true },
    { supabase: f.base.client as never, analyser: ia.analyser, maintenant: f.maintenant, attendre: f.attendre },
  );
  assert.deepEqual([s.arrete, s.restants], ["autre", 10]);
  assert.equal(f.attentes.length, 3, "25 s, 50 s, 75 s : la suivante dépasserait l'heure");
  assert.ok(f.maintenant() < debutMax);
  assert.equal(ia.envoyes.length, 20);
  assert.equal([...f.base.reservations.values()].filter((t) => t === "A").length, 10, "ceux de A restent à A");
});

test("collecte d'un lot : plafond des tours, même avec une horloge qui n'avance pas", async () => {
  const f = avecUneAutre({ liberer: false });
  let attentes = 0;
  const s = await analyzePending(
    { limit: 600, tache: "B", debutMax: 11 * 60_000, attendreLesAutres: true },
    { supabase: f.base.client as never, analyser: fausseIA().analyser, maintenant: () => 0, attendre: async () => void attentes++ },
  );
  assert.equal(attentes, TOURS_D_ATTENTE_MAX);
  assert.deepEqual([s.arrete, s.restants], ["autre", 10]);
});

test("sans la marque d'un lot, ou pour ses propres échecs, la collecte n'attend pas", async () => {
  const f = avecUneAutre({ liberer: false });
  const s = await analyzePending({ limit: 600, tache: "B", debutMax: 11 * 60_000 }, { supabase: f.base.client as never, analyser: fausseIA().analyser, maintenant: f.maintenant, attendre: f.attendre });
  assert.deepEqual([f.attentes.length, s.arrete], [0, undefined]);

  const base = fausseBase(avis(5));
  let attentes = 0;
  const s2 = await analyzePending(
    { limit: 600, tache: "B", debutMax: 11 * 60_000, attendreLesAutres: true },
    { supabase: base.client as never, analyser: fausseIA({ echoue: (id) => id === "p002" }).analyser, maintenant: () => 0, attendre: async () => void attentes++ },
  );
  assert.deepEqual([attentes, s2.arrete, s2.failed], [0, undefined, 1], "p002, en échec deux fois, attend la collecte suivante");
  assert.equal(base.reservations.size, 0);
});

test("deux collectes d'un lot en même temps, chacune avec un échec : aucune n'attend l'autre jusqu'à l'heure", async () => {
  const base = fausseBase(avis(60));
  let t = 0;
  let attentes = 0;
  const deps = (echoue: string) => ({
    supabase: base.client as never,
    analyser: fausseIA({ echoue: (id) => id === echoue }).analyser,
    maintenant: () => t,
    attendre: async (ms: number) => void ((t += ms), attentes++),
  });
  const opts = (tache: string) => ({ limit: 600, tache, debutMax: 11 * 60_000, attendreLesAutres: true });
  const [a, b] = await Promise.all([analyzePending(opts("A"), deps("p001")), analyzePending(opts("B"), deps("p002"))]);
  assert.ok(t < 11 * 60_000 - ATTENTE_DES_AUTRES_MS, `horloge à ${t} ms`);
  assert.ok(attentes <= 4, `${attentes} attentes`);
  assert.ok(a.arrete === undefined && b.arrete === undefined);
  assert.equal(base.reservations.size, 0);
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

// Rejoué par le relecteur (seconde relecture) : deux exécutions de la même tâche (prise en doute), et un échec chez la première.
test("même tâche deux fois + un échec : un avis rendu en route n'est jamais rendu une seconde fois sous l'autre exécution", { timeout: 10_000 }, async () => {
  const base = fausseBase(avis(200));
  let ouvrirA!: () => void;
  const porteA = new Promise<void>((r) => (ouvrirA = r));
  let rattrapageAtteint!: () => void;
  const aLaPorte = new Promise<void>((r) => (rattrapageAtteint = r));
  let nA = 0;
  // A : sa deuxième prise (celle du rattrapage) attend, après avoir rendu p003.
  const clientA = {
    ...base.client,
    from: base.client.from.bind(base.client),
    rpc: async (nom: string, args: Record<string, unknown>) => {
      if (nom === "analyse_reserver" && ++nA === 2) {
        rattrapageAtteint();
        await porteA;
      }
      return base.client.rpc(nom, args);
    },
  };
  let essais = 0;
  const iaA = fausseIA({ echoue: (id) => id === "p003" && ++essais === 1 });
  const pA = analyzePending({ limit: 25, tache: "U" }, { supabase: clientA as never, analyser: iaA.analyser });
  await aLaPorte;
  // B, sous le même identifiant, prend p003 et l'envoie ; son appel reste en route pendant que A finit.
  let libererP003!: () => void;
  const p003Bloque = new Promise<void>((r) => (libererP003 = r));
  let bTientP003!: () => void;
  const bTient = new Promise<void>((r) => (bTientP003 = r));
  const iaB = fausseIA();
  const envoyesB: string[] = [];
  const analyserB = async (p: { id: string }, o: { signal?: AbortSignal }) => {
    envoyesB.push(p.id);
    if (p.id === "p003" && envoyesB.filter((x) => x === "p003").length === 1) {
      bTientP003();
      await p003Bloque;
    }
    return iaB.analyser(p as never, o);
  };
  const pB = analyzePending({ limit: 600, tache: "U" }, { supabase: base.client as never, analyser: analyserB as never });
  await bTient;
  ouvrirA();
  await pA;
  assert.equal(base.reservations.get("p003"), "U", "la fin de A n'efface pas la réservation que B tient pendant son appel");
  setTimeout(libererP003, 20);
  await pB;
  const fois = envoyesB.filter((x) => x === "p003").length + iaA.envoyes.filter((x) => x === "p003").length;
  assert.equal(fois, 2, "un échec chez A, un envoi chez B : jamais un troisième");
  const tous = [...iaA.envoyes, ...envoyesB].filter((x) => x !== "p003");
  assert.equal(new Set(tous).size, tous.length, "aucun autre avis envoyé deux fois");
  assert.equal(base.reservations.size, 0);
});

test("collecte d'un lot : ses propres échecs, plus récents, n'empêchent pas de reprendre ce que l'autre a rendu", { timeout: 10_000 }, async () => {
  const base = fausseBase(avis(200));
  const tenusParA = avis(200).slice(190).map((p) => p.id);
  for (const id of tenusParA) base.reservations.set(id, "A");
  let t = 0;
  let attentes = 0;
  const attendre = async (ms: number) => {
    t += ms;
    if (++attentes === 1) for (const id of tenusParA) base.reservations.delete(id);
  };
  // Une trentaine d'échecs qui durent parmi les plus récents (plus de 25 : chaque prise de 25 n'en serait faite que d'eux).
  const vus = new Map<string, number>();
  const echoue = (id: string) => {
    const n = Number(id.slice(1));
    const k = (vus.get(id) ?? 0) + 1;
    vus.set(id, k);
    if (n >= 100 || n % 2) return false;
    return k === 1 ? true : n % 4 === 0;
  };
  const ia = fausseIA({ echoue });
  const s = await analyzePending(
    { limit: 600, tache: "B", debutMax: 11 * 60_000, attendreLesAutres: true },
    { supabase: base.client as never, analyser: ia.analyser, maintenant: () => t, attendre },
  );
  assert.deepEqual(ia.envoyes.filter((id) => tenusParA.includes(id)).sort(), tenusParA, "les avis rendus par A sont triés ici");
  assert.deepEqual([attentes, s.arrete], [1, undefined]);
  assert.equal(base.reservations.size, 0);
});

test("collecte d'un lot : le compte exclut exactement ses échecs, même si une autre tâche en a trié un", async () => {
  const base = fausseBase(avis(12));
  base.reservations.set("p011", "A");
  let t = 0;
  const attendre = async (ms: number) => {
    t += ms;
    // L'autre tâche a repris et trié p000, l'échec de celle-ci : la soustraction (1 - 1) dirait à tort « plus rien ».
    base.analyses.set("p000", { project_id: "p000" });
  };
  const s = await analyzePending(
    { limit: 600, tache: "B", debutMax: 100_000, attendreLesAutres: true },
    { supabase: base.client as never, analyser: fausseIA({ echoue: (id) => id === "p000" }).analyser, maintenant: () => t, attendre },
  );
  assert.deepEqual([s.arrete, s.restants], ["autre", 1], "p011, que l'autre tient encore");
  assert.ok(base.appels.length > 0);
});

test("collecte d'un lot : le compte illisible ne finit pas « complète » en silence", async () => {
  const base = fausseBase(avis(5), { compteEnErreur: true });
  let attentes = 0;
  const s = await analyzePending(
    { limit: 600, tache: "B", debutMax: 11 * 60_000, attendreLesAutres: true },
    { supabase: base.client as never, analyser: fausseIA().analyser, maintenant: () => 0, attendre: async () => void attentes++ },
  );
  assert.deepEqual([s.analyzed, s.arrete, attentes], [5, "base", 0]);
});

test("collecte d'un lot : la limite atteinte pendant l'attente finit comme dans la boucle principale", async () => {
  const base = fausseBase(avis(30));
  for (const p of avis(10)) base.reservations.set(p.id, "A");
  let t = 0;
  let attentes = 0;
  const attendre = async (ms: number) => {
    t += ms;
    if (++attentes === 1) for (const p of avis(10)) base.reservations.delete(p.id);
  };
  const ia = fausseIA();
  const s = await analyzePending(
    { limit: 25, tache: "B", debutMax: 11 * 60_000, attendreLesAutres: true },
    { supabase: base.client as never, analyser: ia.analyser, maintenant: () => t, attendre },
  );
  assert.deepEqual([ia.envoyes.length, s.analyzed, s.arrete, attentes], [25, 25, undefined, 1]);
  assert.equal(base.reservations.size, 0, "les avis pris en trop sont rendus");
});

// Troisième relecture : deux exécutions de la même tâche (même identifiant). L'échec de A, rendu pour son rattrapage, est pris
// par B ; le rattrapage de A ne le reprend donc pas, mais il restait dans ses échecs : en les écartant avant d'attendre, A le
// rendait une seconde fois et effaçait la réservation de B pendant son appel ; une troisième collecte le payait à nouveau.
test("même tâche, un échec repris par l'autre exécution : la première ne rend pas ce qu'elle ne tient plus", { timeout: 10_000 }, async () => {
  const base = fausseBase(avis(10));
  let ouvrirA!: () => void;
  const porteA = new Promise<void>((r) => (ouvrirA = r));
  let aLaPorte!: () => void;
  const atteint = new Promise<void>((r) => (aLaPorte = r));
  let prisesDeA = 0;
  const clientA = {
    ...base.client,
    from: base.client.from.bind(base.client),
    rpc: async (nom: string, args: Record<string, unknown>) => {
      // La deuxième prise de A (celle du rattrapage) attend que B tienne p003 et l'ait en vol.
      if (nom === "analyse_reserver" && ++prisesDeA === 2) {
        aLaPorte();
        await porteA;
      }
      return base.client.rpc(nom, args);
    },
  };
  const iaA = fausseIA({ echoue: (id) => id === "p003" });
  let t = 0;
  const pA = analyzePending(
    { limit: 600, tache: "U", debutMax: 11 * 60_000, attendreLesAutres: true },
    { supabase: clientA as never, analyser: iaA.analyser, maintenant: () => t, attendre: async (ms) => void (t += ms) },
  );
  await atteint;
  let liberer!: () => void;
  const bloque = new Promise<void>((r) => (liberer = r));
  let tient!: () => void;
  const bTient = new Promise<void>((r) => (tient = r));
  const iaB = fausseIA();
  const envoyesB: string[] = [];
  const pB = analyzePending(
    { limit: 600, tache: "U" },
    {
      supabase: base.client as never,
      analyser: (async (p: { id: string }, o: never) => {
        envoyesB.push(p.id);
        if (p.id === "p003") {
          tient();
          await bloque;
        }
        return iaB.analyser(p as never, o);
      }) as never,
    },
  );
  await bTient;
  ouvrirA();
  await sansJournal(() => pA);
  assert.equal(base.reservations.get("p003"), "U", "la réservation de B tient après la fin de A");
  // Une troisième collecte (autre tâche) pendant l'appel de B : elle ne reçoit pas p003.
  const iaC = fausseIA();
  await analyzePending({ limit: 600, tache: "C" }, { supabase: base.client as never, analyser: iaC.analyser });
  assert.ok(!iaC.envoyes.includes("p003"), "p003 n'est pas payé une seconde fois");
  liberer();
  await pB;
  assert.deepEqual(envoyesB.filter((id) => id === "p003"), ["p003"], "B l'envoie une fois");
});
