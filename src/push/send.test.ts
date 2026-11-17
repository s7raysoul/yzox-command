import assert from "node:assert/strict";
import { test } from "node:test";
import {
  brouillonsGeste,
  clientGeste,
  devisPretGeste,
  feuilleGeste,
  questionsGeste,
  aRelancerGeste,
  signeGeste,
  triGeste,
  triProgress,
  type GestureRow,
  type PlanCompany,
  type PlanQuote,
} from "@/today/rules";
import { DAY_COUNT_KEYS, type DayCounts, type Geste } from "@/today/types";
import { pastilleDuJour } from "@/today/nombres-du-matin";
import { planAlert } from "./send";

// Dimanche 1er novembre 2026, comme les données locales.
const TODAY = "2026-11-01";
const MS = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";

const nombresAZero = Object.fromEntries(DAY_COUNT_KEYS.map((key) => [key, 0])) as Record<(typeof DAY_COUNT_KEYS)[number], number>;
const zero = { ...nombresAZero, lettres_a_relancer: 0 as number | null };

function counts(gestures: number): DayCounts {
  return { ...zero, toTriage: 0, toValidate: 0, gestures, entreprise: null, toutes: null };
}

const company = (id: string, name: string, complete = true): PlanCompany => ({
  id,
  name,
  cfc_codes: [],
  is_active: true,
  signatory_name: complete ? "Marc Sousa" : null,
  phone: complete ? "021 000 00 00" : null,
  email: complete ? "info@exemple.local" : null,
  base_locality: complete ? "Moudon" : null,
});

const companies = [
  company(MS, "MS Charpente et Couverture"),
  ...[1, 2, 3, 4, 5].map((n) => company(`00000000-0000-0000-0000-00000000000${n}`, `Entreprise ${n}`, false)),
];
const ctx = { today: TODAY, companies: new Map(companies.map((c) => [c.id, c])), letters: new Map([[MS, "MS"]]) };

const row = (kind: string, id: string, amount: number, eventAt: string): GestureRow => ({
  kind,
  ref: "devis",
  id,
  company_id: MS,
  project_id: null,
  amount_ht: amount,
  amount_ttc: null,
  due_on: null,
  event_at: eventAt,
});

const quote = (id: string, number: string, client: string | null): PlanQuote => ({
  id,
  number,
  client_name: client,
  client_email: null,
  sent_to: null,
  client_phone: null,
  company_id: MS,
  accepted_at: null,
  view_count: 0,
});

// Base locale, 2 nov. : 176 chantiers du jour, dont 78 dans les 2 groupes à mettre de côté (triageAViser : 2 + 20 = 22).
const triCounts = { ...zero, triage_due: 176, triage_en_liasse: 78, triage_liasses: 2, triage_closing_today: 21 };
const tri = triGeste(
  { ...triProgress({ decided: 0, due: 98, segments: [], closingSoon: 0, missed: 39, reserve: 0, today: TODAY }), liasses: 2 },
  triCounts,
)!;
// Lettres prêtes (zéro trou) et offres aux questions prêtes (draft_readiness).
const lettres = brouillonsGeste(2)!;
const questions = questionsGeste(4)!;
const relances = aRelancerGeste(3)!;
// La feuille des 5 entreprises : 11 trous de fiche dans 4 lettres.
const feuille = feuilleGeste(companies, { profile_holes: 11, profile_holes_drafts: 4 }, ctx)!;

const alert = (gestures: Geste[], total = gestures.length) => planAlert({ gestures, counts: counts(total) });

test("alerte du matin : rien à faire, pas d'alerte", () => {
  assert.equal(alert([]), null);
});

test("alerte du matin : une seule chose à faire, son détail en phrase, ouverte sur l'accueil", () => {
  assert.deepEqual(alert([lettres]), {
    title: "Relisez 2 lettres prêtes à partir",
    body: "Rien à compléter.",
    url: "/",
    tag: "plan",
    badge: 1,
  });
});

test("alerte du matin : deux et trois choses à faire, puis jamais plus de deux après le titre", () => {
  assert.equal(alert([lettres, questions])?.title, "Relisez 2 lettres prêtes à partir");
  assert.equal(alert([lettres, questions])?.body, "Puis : 4 offres aux questions prêtes.");
  assert.equal(alert([lettres, questions, relances])?.body, "Puis : 4 offres aux questions prêtes et 3 lettres et offres à relancer.");
  assert.equal(alert([lettres, questions, relances, feuille])?.body, "Puis : 4 offres aux questions prêtes et 3 lettres et offres à relancer.");
});

test("alerte du matin : le Tri avec ses liasses, le même nombre que la pastille (triageAViser)", () => {
  assert.equal(alert([tri, lettres])?.title, "Tri : 22 décisions, dont 2 groupes à mettre de côté");
  assert.equal(alert([tri, lettres])?.body, "Puis : 2 lettres prêtes.");
  assert.equal(alert([tri])?.body, "39 ont fermé hier sans décision.");
  assert.equal(alert([relances, tri, questions])?.body, "Puis : 22 décisions de tri et 4 offres aux questions prêtes.");
  // Les 20 cartes décidées, les 2 liasses pas encore visées : le titre dit le tout, sans « dont ».
  const triVisas = triGeste(
    { ...triProgress({ decided: 20, due: 78, segments: [], closingSoon: 0, missed: 0, reserve: 0, today: TODAY }), liasses: 2 },
    { ...triCounts, triage_due: 156, triage_decided_cards_today: 20 },
  )!;
  assert.equal(alert([triVisas, lettres])?.title, "Tri : 2 groupes à mettre de côté");
});

test("alerte du matin : comme la base locale, les deux devis signés n'en font qu'un ; pastille = choses à faire", () => {
  const question = clientGeste(
    row("client", "q-1", 18980.25, "2026-11-01T09:00:00Z"),
    quote("q-1", "2026-002", null),
    [{ quote_id: "q-1", kind: "question", body: "Les options sont-elles comprises ?", phone: null, created_at: "2026-11-01T09:00:00Z" }],
    ctx,
  );
  const signeA = signeGeste(row("signe", "q-2", 210232.98, "2026-10-30T10:00:00Z"), { quote: quote("q-2", "2026-001", "Client Exemple") }, ctx);
  const signeB = signeGeste(row("signe", "q-3", 15960, "2026-10-29T10:00:00Z"), { quote: quote("q-3", "2026-003", null) }, ctx);
  const devisPret = devisPretGeste(row("devis_pret", "q-5", 136.8, "2026-10-31T22:57:15Z"), quote("q-5", "2026-001", "Jean-Pierre Kuntzer -"), ctx);
  const message = alert([question, signeA, signeB, feuille, tri, questions, devisPret], 9);
  assert.deepEqual(message, {
    title: "Répondez à votre client",
    body: "Puis : 2 devis signés à planifier et les cartes des entreprises à compléter.",
    url: "/",
    tag: "plan",
    badge: 9,
  });
  // Un devis prêt seul après le titre : son libellé court.
  assert.equal(alert([tri, devisPret])?.body, "Puis : un devis prêt à envoyer.");
  // Une chose à faire seule : son détail, avec le sigle que l'écran écrit devant lui, une seule fois.
  assert.equal(alert([signeA])?.body, "Devis MS\u00a02026-001. Gagné le 30 oct.");
  assert.equal(alert([question])?.body, "« Les options sont-elles comprises ? » Question sur le devis MS\u00a02026-002, aujourd'hui à\u00a010\u00a0h.");
});

test("alerte du matin : titre coupé à 60 caractères avec « … »", () => {
  const long = signeGeste(
    row("signe", "q-4", 5000, "2026-10-31T10:00:00Z"),
    { quote: quote("q-4", "2026-004", "Société coopérative d'habitation des Hauts de Lavaux") },
    ctx,
  );
  const title = alert([long])!.title;
  assert.equal(title, "Fixez le début des travaux avec Société coopérative d'habit…");
  assert.equal(title.length, 60);
  // Un titre court reste entier.
  assert.equal(alert([relances])!.title, "Relancez 3 lettres et offres");
});

// Lot 13 : l'alerte des nouveautés du matin (alerteDuMatin), avec la pastille du jour (pastilleDuJour).
test("alerte des nouveautés : « 37 nouveaux avis ce matin, dont 12 notés 4 ou 5. », la pastille du jour sur l'icône", async () => {
  const { alerteDuMatin } = await import("./send");
  const nombres = {
    jour: TODAY,
    derniereCollecte: "2026-11-16T04:00:00Z",
    nouveau: 1317,
    nouveauxDuMatin: 37,
    nouveauxDuMatinParNote: { "0": 5, "1": 6, "2": 4, "3": 10, "4": 7, "5": 5 },
    nouveauxDuMatinSansNote: 0,
    nouveauxDuMatinForts: 12,
    finProche: 5,
    finProcheADecider: 3,
    collecte: "faite" as const,
    depuis: null,
  };
  // La pastille du jour (lue depuis minuit par l'appelant) : 12 forts + 2 fins proches d'avant.
  const badge = pastilleDuJour(counts(3), { nouveauxForts: 12, finProcheForts: 3, finProcheFortsDuJour: 1 });
  const message = alerteDuMatin(nombres, { gestures: [tri, lettres, relances], counts: counts(3) }, undefined, badge)!;
  assert.equal(message.title, "37 nouveaux avis ce matin, dont 12 notés 4 ou 5.");
  assert.equal(message.body, "3 appels d'offres notés 4 ou 5 finissent dans 7 jours. Aussi : 2 lettres prêtes et 3 lettres et offres à relancer.");
  assert.equal(message.url, "/");
  // Jamais le total de Nouveau (1317) : 12 forts du matin + 2 fins proches d'avant (la troisième est déjà parmi les nouveaux)
  // + les choses à faire hors Tri (ici aucune).
  assert.equal(message.badge, 14);
  // Aucun nouvel avis : pas d'alerte de nouveautés.
  assert.equal(alerteDuMatin({ ...nombres, nouveauxDuMatin: 0, nouveauxDuMatinForts: 0 }, { gestures: [lettres], counts: counts(1) }), null);
});

test("alerte du matin : une lecture des nombres manquée ne pose pas la marque « alertée » (le rattrapage la reprend) et laisse sa trace", async () => {
  const { alertNewProjects } = await import("./send");
  const avant = { pub: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv: process.env.VAPID_PRIVATE_KEY };
  // Des clés factices : seulement pour que l'alerte soit « configurée » ; aucun envoi n'est tenté (la lecture échoue avant).
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "[Essai]";
  process.env.VAPID_PRIVATE_KEY = "[Essai]";
  const ecritures: Record<string, unknown>[] = [];
  const admin = {
    rpc: async () => ({ data: null, error: { message: "panne" } }),
    from: () => {
      let valeurs: Record<string, unknown> | null = null;
      const b = {
        select: () => b,
        eq: () => b,
        in: () => b,
        gt: () => b,
        is: () => b,
        update: (v: Record<string, unknown>) => ((valeurs = v), b),
        maybeSingle: async () => ({ data: { created_at: "2026-11-16T04:00:00Z", payload: { matin: true }, result: { started: ["c1"] } }, error: null }),
        then: (resoudre: (r: unknown) => void) => {
          if (valeurs) ecritures.push(valeurs);
          resoudre({ count: 0, error: null, data: [] });
        },
      };
      return b;
    },
  } as never;
  try {
    await assert.rejects(alertNewProjects(admin, "lot-1"), /nombres du matin impossible/);
    assert.ok(!ecritures.some((v) => "alerted_at" in v), "pas de marque « alertée »");
    const trace = ecritures.find((v) => "result" in v)?.result as Record<string, unknown>;
    assert.deepEqual(trace.started, ["c1"], "le résultat d'avant est gardé");
    assert.match(String(trace.alerte_en_echec), /nombres du matin impossible : panne/);
  } finally {
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = avant.pub;
    process.env.VAPID_PRIVATE_KEY = avant.priv;
    if (avant.pub === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (avant.priv === undefined) delete process.env.VAPID_PRIVATE_KEY;
  }
});

// ——— Migration 20261115240000 : chaque alerte compte depuis son lot ———

type Op = [string, ...unknown[]];
/** Un faux client admin : chaque requête note ses opérations ; `repondre` rend la réponse (aucune base, aucun envoi). */
function fauxAdmin(repondre: (table: string, ops: Op[], fin: "un" | "liste") => unknown, rpc: (nom: string, args: Record<string, unknown>) => unknown) {
  const requetes: { table: string; ops: Op[] }[] = [];
  const admin = {
    rpc: async (nom: string, args: Record<string, unknown> = {}) => rpc(nom, args),
    from: (table: string) => {
      const ops: Op[] = [];
      requetes.push({ table, ops });
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "gt", "gte", "lt", "lte", "is", "update", "delete", "order", "limit"]) b[m] = (...a: unknown[]) => (ops.push([m, ...a]), b);
      b.maybeSingle = async () => repondre(table, ops, "un");
      b.then = (resoudre: (r: unknown) => void) => resoudre(repondre(table, ops, "liste"));
      return b;
    },
  } as never;
  return { admin, requetes };
}

async function avecClesFactices(fn: () => Promise<void>) {
  const avant = { pub: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv: process.env.VAPID_PRIVATE_KEY };
  // Des clés factices : seulement pour que l'alerte soit « configurée » ; aucun abonné, donc aucun envoi.
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "[Essai]";
  process.env.VAPID_PRIVATE_KEY = "[Essai]";
  try {
    await fn();
  } finally {
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = avant.pub;
    process.env.VAPID_PRIVATE_KEY = avant.priv;
    if (avant.pub === undefined) delete process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (avant.priv === undefined) delete process.env.VAPID_PRIVATE_KEY;
  }
}

const chiffres = (extra: Record<string, unknown> = {}) => ({ etapes: { nouveau: 10 }, nouveaux_du_matin: 0, nouveaux_du_matin_par_note: {}, collecte_du_matin: "faite", ...extra });

test("depuis d'un lot : la collecte du matin pour le lot planifié, son début pour une collecte lancée à la main", async () => {
  const { depuisDuLot } = await import("./send");
  assert.deepEqual(depuisDuLot({ created_at: "2026-11-16T04:00:00Z", payload: { matin: true } }), { sorte: "collecte_du_matin" });
  assert.deepEqual(depuisDuLot({ created_at: "2026-11-16T14:00:00Z", payload: {} }), {
    sorte: "instant",
    instant: "2026-11-16T14:00:00Z",
    libelle: "depuis la collecte de 15 h",
  });
});

test("collecte à la main l'après-midi : chantiers_chiffres depuis le début du lot ; aucun nouvel avis, aucune alerte (le lot est marqué)", async () => {
  const { alertNewProjects } = await import("./send");
  const appels: Record<string, unknown>[] = [];
  const { admin, requetes } = fauxAdmin(
    (table, ops, fin) => {
      if (table !== "jobs") return { data: [], error: null };
      if (ops.some((o) => o[0] === "update")) return { data: { created_at: "2026-11-16T14:00:00Z" }, error: null };
      if (fin === "un") return { data: { created_at: "2026-11-16T14:00:00Z", payload: {} }, error: null };
      return { count: 0, data: [], error: null };
    },
    (nom, args) => (appels.push({ nom, ...args }), { data: chiffres(), error: null }),
  );
  await avecClesFactices(async () => {
    assert.deepEqual(await alertNewProjects(admin, "lot-main"), { count: 0 });
  });
  // Elle ne recompte pas le matin : p_depuis est le début du lot.
  assert.deepEqual(appels, [{ nom: "chantiers_chiffres", p_depuis: "2026-11-16T14:00:00Z" }]);
  assert.ok(requetes.some((r) => r.ops.some((o) => o[0] === "update" && "alerted_at" in (o[1] as object))), "lot marqué alerté");
  assert.ok(!requetes.some((r) => r.table === "push_subscriptions"), "personne n'est alerté");
});

test("lot du matin pas encore vu fini par la base : ni alerte, ni marque (le rattrapage le reprend)", async () => {
  const { alertNewProjects } = await import("./send");
  const { admin, requetes } = fauxAdmin(
    (_t, _o, fin) => (fin === "un" ? { data: { created_at: "2026-11-16T04:00:00Z", payload: { matin: true } }, error: null } : { count: 0, data: [], error: null }),
    () => ({ data: chiffres({ collecte_du_matin: "pas_encore" }), error: null }),
  );
  await avecClesFactices(async () => {
    assert.equal(await alertNewProjects(admin, "lot-matin"), null);
  });
  assert.ok(!requetes.some((r) => r.ops.some((o) => o[0] === "update")));
});

test("collecte du matin en erreur : l'alerte le dit, ouverte sur les Réglages", async () => {
  const { alerteCollecteEnErreur } = await import("./send");
  assert.deepEqual(alerteCollecteEnErreur(4), {
    title: "Pas de collecte ce matin : elle a échoué.",
    body: "Aucun nouvel avis n'a été cherché. Vous pouvez la relancer depuis les Réglages.",
    url: "/parametres#collecte-du-matin",
    tag: "plan",
    badge: 4,
  });
});

test("rattrapage de 6 h 15 : une collecte à la main de la veille restée sans alerte n'est pas reprise, mais son échec est écrit", async () => {
  const { alertMissedBatches, ALERTE_PERDUE } = await import("./send");
  const ecrits: Record<string, unknown>[] = [];
  const { admin } = fauxAdmin(
    (table, ops, fin) => {
      const maj = ops.find((o) => o[0] === "update");
      if (maj) {
        ecrits.push(maj[1] as Record<string, unknown>);
        return { data: null, error: null };
      }
      if (fin === "un") return { data: { result: { started: ["c1"] } }, error: null };
      // Les lots des 3 dernières heures (lt) : aucun ; les plus anciens (lte) : celui d'hier 15 h, et un déjà noté.
      if (ops.some((o) => o[0] === "lte")) {
        return { data: [{ id: "lot-hier", result: { started: ["c1"] } }, { id: "lot-note", result: { alerte_en_echec: "panne" } }], error: null };
      }
      return { data: [], error: null };
    },
    () => ({ data: null, error: null }),
  );
  await avecClesFactices(async () => {
    assert.deepEqual(await alertMissedBatches(admin), []);
  });
  assert.equal(ecrits.length, 1, "un seul lot noté, celui qui n'avait pas de trace");
  const r = ecrits[0].result as Record<string, unknown>;
  assert.deepEqual([r.started, r.alerte_en_echec], [["c1"], ALERTE_PERDUE]);
  assert.ok(!ecrits.some((v) => "alerted_at" in v), "pas marqué alerté : les Réglages le montrent");
});

test("lot du matin, collecte en cours ou état inconnu : ni alerte, ni marque ; l'état inconnu est tracé dans le résultat du lot (point 13)", async () => {
  const { alertNewProjects, ETAT_INCONNU } = await import("./send");
  for (const etat of ["en_cours", "relancee"]) {
    const ecrits: Record<string, unknown>[] = [];
    const { admin, requetes } = fauxAdmin(
      (_t, ops, fin) => {
        const maj = ops.find((o) => o[0] === "update");
        if (maj) return (ecrits.push(maj[1] as Record<string, unknown>), { data: null, error: null });
        return fin === "un" ? { data: { created_at: "2026-11-16T04:00:00Z", payload: { matin: true }, result: { started: ["c1"] } }, error: null } : { count: 0, data: [], error: null };
      },
      () => ({ data: chiffres({ collecte_du_matin: etat, nouveaux_du_matin: 0 }), error: null }),
    );
    const avant = console.error;
    console.error = () => {};
    try {
      await avecClesFactices(async () => {
        assert.equal(await alertNewProjects(admin, "lot-matin"), null, etat);
      });
    } finally {
      console.error = avant;
    }
    assert.ok(!ecrits.some((v) => "alerted_at" in v), `${etat} : pas de marque`);
    assert.ok(!requetes.some((r) => r.table === "push_subscriptions"), `${etat} : personne n'est alerté`);
    const trace = ecrits.find((v) => "result" in v)?.result as Record<string, unknown> | undefined;
    if (etat === "relancee") assert.equal(trace?.alerte_en_echec, ETAT_INCONNU);
    else assert.equal(trace, undefined, "en cours : rien à tracer, le rattrapage reprendra");
  }
});
