import assert from "node:assert/strict";
import { test } from "node:test";
import { jamaisTouchee, REECRITE } from "./reecriture";

// « Jamais touchée » (décision du patron du 16.11.2026) : dans le doute, non.

const LE = "2026-11-10T06:00:00.123456+00:00";
const lettre = { status: "brouillon", created_at: LE, updated_at: LE, content: { email_body: "[Essai]" }, sent_at: null, repris_de_la_carte: [] };

test("jamais touchée : date d'enregistrement exactement celle de la création, brouillon, rien de fait, ancienne consigne", () => {
  assert.equal(jamaisTouchee(lettre), true);
  // Base d'avant le lot 4 (colonnes absentes) : comme vides.
  assert.equal(jamaisTouchee({ status: "brouillon", created_at: LE, updated_at: LE, content: { cover_letter: "x" } }), true);
  assert.equal(jamaisTouchee({ ...lettre, updated_at: "2026-11-10T06:00:00.123457+00:00" }), false, "au millionième près");
  assert.equal(jamaisTouchee({ ...lettre, created_at: "" , updated_at: "" }), false);
  assert.equal(jamaisTouchee({ ...lettre, group_member: true }), false);
  assert.equal(jamaisTouchee({ ...lettre, contact_id: "m1" }), false);
  assert.equal(jamaisTouchee({ ...lettre, next_action_on: "2026-11-20" }), false);
  assert.equal(jamaisTouchee({ ...lettre, repris_de_la_carte: null }), true);
  assert.equal(jamaisTouchee({ ...lettre, content: null }), false);
  assert.equal(jamaisTouchee({ ...lettre, content: { aide_memoire: null } }), false, "déjà écrite avec la consigne actuelle");
  assert.equal(REECRITE, "Réécrite avec la nouvelle mise en forme");
});

type Ligne = Record<string, unknown>;
function faux(tables: Record<string, Ligne[]>, { exportee = "absente" }: { exportee?: "absente" | "ok" | "refus" } = {}) {
  const ecritures: Ligne[] = [];
  const client = {
    // lettre_exportee : absente d'une base d'avant 20261116200000 (PGRST202), sinon posée par la base.
    rpc: async (nom: string, a: { p_draft: string }) => {
      if (exportee === "absente") return { data: null, error: { code: "PGRST202", message: `function ${nom} not found` } };
      if (exportee === "refus") return { data: null, error: { code: "42501", message: "réservé à l'équipe" } };
      ecritures.push({ rpc: nom, ...a });
      return { data: { draft: a.p_draft }, error: null };
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const champ = (l: Ligne, k: string) => (k.startsWith("result->>") ? (l.result as Ligne | null)?.[k.slice(9)] : l[k]);
      const vises = () => (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        order: () => b,
        limit: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => champ(l, k) === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        update: (v: Ligne) => ((valeurs = v), b),
        maybeSingle: async () => ({ data: vises()[0] ?? null, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
          if (valeurs) {
            for (const l of v) {
              ecritures.push({ table, ...valeurs });
              Object.assign(l, valeurs, { updated_at: "touchee" });
            }
          }
          return Promise.resolve({ data: v, error: null }).then(r);
        },
      };
      return b;
    },
  };
  return { client: client as never, ecritures };
}

test("D3 : une lettre postée ou au courrier à poster n'est jamais « jamais touchée »", () => {
  assert.equal(jamaisTouchee({ ...lettre, status: "envoye", sent_at: "2026-11-12T08:00:00.000Z" }), false, "postée");
  assert.equal(jamaisTouchee({ ...lettre, status: "pret" }), false, "au courrier à poster (prête, par la poste)");
});

test("R2 / B13 / point 8 : un export en Word compte comme une retouche, par lettre_exportee seulement ; une erreur n'est jamais avalée", async () => {
  const { noterExportWord } = await import("./reecriture");
  const avecLaBase = faux({ offer_drafts: [{ id: "d1", ...lettre }] }, { exportee: "ok" });
  assert.deepEqual(await noterExportWord(avecLaBase.client, "d1"), { notee: true });
  assert.deepEqual(avecLaBase.ecritures, [{ rpc: "lettre_exportee", p_draft: "d1" }]);
  assert.equal(jamaisTouchee({ ...lettre, exportee_le: "2026-11-16T10:00:00.000Z" }), false, "une lettre exportée est touchée");
  // Une erreur de la base (fonction absente comprise) : dite et notée dans le journal ; plus jamais l'ancienne écriture.
  const erreurs: unknown[] = [];
  const avant = console.error;
  console.error = (...a: unknown[]) => void erreurs.push(a);
  try {
    const lignes = [{ id: "d1", ...lettre }];
    const f = faux({ offer_drafts: lignes });
    assert.deepEqual(await noterExportWord(f.client, "d1"), { notee: false, code: "PGRST202" });
    assert.deepEqual(f.ecritures, [], "aucune écriture de remplacement");
    // (remplace l'ancienne assertion sur f.ecritures, qui attendait l'écriture de secours) : la lettre reste telle quelle, sa date
    // d'enregistrement ne bouge pas.
    assert.deepEqual(lignes, [{ id: "d1", ...lettre }]);
    const g = faux({ offer_drafts: [{ id: "d1", ...lettre }] }, { exportee: "refus" });
    assert.deepEqual(await noterExportWord(g.client, "d1"), { notee: false, code: "42501" });
    // (remplace l'ancienne assertion sur g.ecritures) : un refus de la base n'écrit rien non plus, ni dans la table ni par rpc.
    assert.deepEqual(g.ecritures, []);
  } finally {
    console.error = avant;
  }
  assert.equal(erreurs.length, 2);
  assert.match(JSON.stringify(erreurs[1]), /42501/);
});

test("keepProject (partie pure) : rien si le geste n'a rien changé ; jamais une entreprise dont la rédaction est en cours ; seulement le plan « existe »", async () => {
  const { entreprisesAReecrire } = await import("./reecriture");
  const plan = new Map([["c1", "existe"], ["c2", "a_preparer"], ["c3", "existe"], ["c4", "deja_ecrit"]]);
  assert.deepEqual(entreprisesAReecrire(["c1", "c2", "c3", "c4"], plan, new Set(["c3"]), false), ["c1"]);
  assert.deepEqual(entreprisesAReecrire(["c1", "c2", "c3", "c4"], plan, new Set(), true), []);
});

test("lancerLesReecritures : une tâche par lettre jamais touchée (avec la date lue) ; rien pour une lettre touchée ou en rédaction", async () => {
  const { lancerLesReecritures } = await import("./reecriture");
  const f = faux({
    offer_drafts: [
      { ...lettre, project_id: "p1", company_id: "c1" },
      { ...lettre, project_id: "p1", company_id: "c2", updated_at: "2026-11-11T00:00:00.000000+00:00" },
      { ...lettre, project_id: "p1", company_id: "c3" },
    ],
  });
  const lances: unknown[] = [];
  assert.equal(await lancerLesReecritures(f.client, "p1", ["c1", "c2", "c3"], async (p) => void lances.push(p), new Set(["c3"])), 1);
  assert.deepEqual(lances, [{ projectId: "p1", companyId: "c1", reecrire: true, lu: LE }]);
});

test("lireReecriture : la dernière tâche terminée qui a réécrit cette lettre ; aucune : null", async () => {
  const { lireReecriture } = await import("./reecriture");
  const f = faux({ jobs: [{ type: "draft", status: "done", result: { lettreReecrite: "d1", reecrite: true }, finished_at: "2026-11-16T10:00:00.000Z", created_at: "2026-11-16T09:59:00.000Z" }] });
  assert.deepEqual(await lireReecriture(f.client, "d1"), { le: "2026-11-16T10:00:00.000Z" });
  assert.equal(await lireReecriture(f.client, "d2"), null);
});
