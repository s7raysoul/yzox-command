import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTIVE_SOURCES } from "@/collectors";
import { COLLECTE_ARRETEE } from "./collecte-du-matin";
import { executeJob } from "./run";

// executeJob("daily") avec un faux client : aucune base, aucune collecte réelle (le lanceur des tâches suivantes est faux
// lui aussi). Le ménage (localités, devis, plans) lit d'autres tables : le faux client les refuse, executeJob l'ignore.

type Client = NonNullable<NonNullable<Parameters<typeof executeJob>[1]>["supabase"]>;
const JOB = "0b6c1f7e-2d3a-4e5f-8a9b-1c2d3e4f5a6b";

function faux({ payload, reglage, erreurAlerte, prise }: { payload: unknown; reglage: boolean | null; erreurAlerte?: string; prise?: "refusee" | "erreur" }) {
  const ecritures: Record<string, unknown>[] = [];
  const reglagesLus: number[] = [];
  const client = {
    from(table: string) {
      if (table === "jobs") {
        let valeurs: Record<string, unknown> | null = null;
        const r = {
          select: () => r,
          update: (v: Record<string, unknown>) => ((valeurs = v), r),
          eq: () => r,
          maybeSingle: async () => ({ data: { id: JOB, type: "daily", status: "queued", payload, created_by: null }, error: null }),
          then: (resoudre: (v: unknown) => void) => {
            if (valeurs) ecritures.push(valeurs);
            const erreur = valeurs && "alerted_at" in valeurs && erreurAlerte ? { message: erreurAlerte } : null;
            // La prise du lot (status « running ») : refusée (0 ligne, un autre l'a pris) ou en échec (l'écriture n'a pas abouti).
            if (valeurs?.status === "running" && prise) return resoudre(prise === "erreur" ? { error: { code: "08006", message: "coupure" }, data: null } : { error: null, data: [] });
            // Une écriture rend la ligne touchée (la prise conditionnelle du lot la relit).
            resoudre({ error: erreur, data: valeurs && !erreur ? [{ id: JOB }] : null });
          },
        };
        return r;
      }
      if (table === "app_settings") {
        reglagesLus.push(1);
        const r = {
          select: () => r,
          eq: () => r,
          maybeSingle: async () => ({
            data: reglage === null ? null : { daily_collect_enabled: reglage, daily_collect_changed_at: null, daily_collect_changed_by: null },
            error: null,
          }),
        };
        return r;
      }
      throw new Error(`table ${table} hors de l'essai`);
    },
    storage: {
      from() {
        throw new Error("stockage hors de l'essai");
      },
    },
  } as unknown as Client;
  const lances: { type: string; payload: unknown }[] = [];
  const startJob = (async (type: string, p: unknown) => {
    lances.push({ type, payload: p });
    return `collecte-${lances.length}`;
  }) as NonNullable<NonNullable<Parameters<typeof executeJob>[1]>["startJob"]>;
  return { client, startJob, ecritures, lances, reglagesLus };
}

const resultat = (ecritures: Record<string, unknown>[]) => {
  const fin = ecritures.find((e) => e.status === "done" || e.status === "error");
  assert.ok(fin, "statut final écrit");
  assert.equal(fin.status, "done", String(fin.error));
  return fin.result as Record<string, unknown>;
};

test("daily du matin, collecte arrêtée : aucune collecte lancée, le lot est marqué sans alerte, le résultat le dit", async () => {
  const f = faux({ payload: { matin: true }, reglage: false });
  await executeJob(JOB, { supabase: f.client, startJob: f.startJob });
  assert.deepEqual(f.lances, []);
  assert.ok(f.ecritures.some((e) => typeof e.alerted_at === "string"), "alerted_at posé");
  const r = resultat(f.ecritures);
  assert.equal(r.skipped, COLLECTE_ARRETEE);
  assert.deepEqual(r.started, []);
  assert.equal(r.alerte, undefined);
});

test("daily du matin, marque « sans alerte » refusée par la base : le résultat le dit", async () => {
  const f = faux({ payload: { matin: true }, reglage: false, erreurAlerte: "connexion perdue" });
  const avant = console.error;
  console.error = () => {};
  try {
    await executeJob(JOB, { supabase: f.client, startJob: f.startJob });
  } finally {
    console.error = avant;
  }
  const r = resultat(f.ecritures);
  assert.equal(r.skipped, COLLECTE_ARRETEE);
  assert.match(String(r.alerte), /connexion perdue/);
});

test("daily du matin, collecte en marche : une collecte par source, rattachée au lot", async () => {
  for (const reglage of [true, null]) {
    const f = faux({ payload: { matin: true }, reglage });
    await executeJob(JOB, { supabase: f.client, startJob: f.startJob });
    assert.deepEqual(
      f.lances,
      ACTIVE_SOURCES.map((s) => ({ type: "collect", payload: { sources: [s], daily: JOB, matin: true } })),
    );
    assert.ok(!f.ecritures.some((e) => "alerted_at" in e));
    const r = resultat(f.ecritures);
    assert.equal(r.skipped, undefined);
    assert.equal((r.started as string[]).length, ACTIVE_SOURCES.length);
  }
});

test("« Lancer la collecte » (sans marque du matin) : collecte toujours, sans lire l'interrupteur", async () => {
  const f = faux({ payload: {}, reglage: false });
  await executeJob(JOB, { supabase: f.client, startJob: f.startJob });
  assert.equal(f.lances.length, ACTIVE_SOURCES.length);
  // Sans la marque du matin : sur l'ancien chemin du tri (base sans réservation des avis), leur tri cède à une collecte du
  // matin de la même source (uneAutreCollecteTrie).
  assert.ok(f.lances.every((l) => !("matin" in (l.payload as Record<string, unknown>))));
  assert.equal(f.reglagesLus.length, 0);
  assert.equal(resultat(f.ecritures).skipped, undefined);
});

test("daily : un lot déjà pris par un autre ne lance aucune collecte et n'écrit aucun résultat", async () => {
  const f = faux({ payload: { matin: true }, reglage: true, prise: "refusee" });
  await executeJob(JOB, { supabase: f.client, startJob: f.startJob });
  assert.deepEqual(f.lances, []);
  assert.equal(f.ecritures.some((e) => e.status === "done" || e.status === "error"), false);
});

test("daily : si l'écriture de la prise échoue, les collectes du matin partent quand même et le journal le dit", async () => {
  const f = faux({ payload: { matin: true }, reglage: true, prise: "erreur" });
  const dits: unknown[][] = [];
  const avant = console.error;
  console.error = (...a: unknown[]) => void dits.push(a);
  try {
    await executeJob(JOB, { supabase: f.client, startJob: f.startJob });
  } finally {
    console.error = avant;
  }
  assert.equal(f.lances.filter((l) => l.type === "collect").length, ACTIVE_SOURCES.length);
  assert.ok(dits.some((d) => String(d[0]).includes("la prise de la tâche a échoué")), "erreur dite au journal");
});
