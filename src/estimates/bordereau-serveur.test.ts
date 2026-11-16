import assert from "node:assert/strict";
import { test } from "node:test";
import { apercuBordereau } from "./apercu";
import { classeurXml, entete, feuilleXml, poste } from "./bordereau-essai";
import { APERCU_CHANGE, apercuDuChiffrage, confirmerUneFeuille, remplirDuChiffrage } from "./bordereau-serveur";
import { lireBordereau } from "./lecture";
import { OFFRE_DEPOSEE_CHIFFRAGE } from "./run";

// Le bordereau côté serveur (S3, relecture du 16.11.2026) : la confirmation est gardée avec le chiffrage et relue dans la base,
// jamais reçue d'une requête ; un nouveau chiffrage la rend caduque ; le fichier rempli n'est fabriqué que lorsque chaque feuille
// a sa réponse. Faux client, classeur fabriqué, prix inventés : aucune base, aucun appel à l'IA.

type Ligne = Record<string, unknown>;
function fauxClient(tables: Record<string, Ligne[]>, fichiers: Record<string, Uint8Array> = {}) {
  const ecritures: Ligne[] = [];
  const client = {
    ecritures,
    storage: { from: () => ({ download: async (p: string) => (fichiers[p] ? { data: new Blob([fichiers[p] as BlobPart]), error: null } : { data: null, error: { message: "absent" } }) }) },
    // bordereau_confirmer (migration 20261116200000), tel qu'il est écrit : refus pour une offre déposée, un chiffrage relu
    // (YZ003) ou pas prêt ; une réponse par feuille, la dernière remplace ; une autre empreinte ou une autre lecture repart de
    // zéro ; la date du chiffrage ne change pas.
    rpc: async (nom: string, a: { p_estimate: string; p_feuille: number; p_reponse: string; p_empreinte: string; p_lu: string }) => {
      assert.equal(nom, "bordereau_confirmer");
      const e = (tables.estimates ?? []).find((x) => x.id === a.p_estimate);
      if (!e) return { data: null, error: { code: "P0002", message: "chiffrage introuvable" } };
      if ((tables.offer_drafts ?? []).some((d) => d.project_id === e.project_id && d.company_id === e.company_id && d.kind === "offre" && d.depose_le)) {
        return { data: null, error: { code: "55000", message: "L'offre est déposée : son chiffrage ne se relance plus." } };
      }
      if (a.p_lu && e.updated_at !== a.p_lu) return { data: null, error: { code: "YZ003", message: "Le chiffrage a été refait entre-temps" } };
      const lecture = e.lecture as { lue_le?: string; feuilles: { rang: number; nom: string }[] };
      const nomFeuille = lecture.feuilles.find((f) => f.rang === a.p_feuille)?.nom;
      if (!nomFeuille) return { data: null, error: { code: "P0002", message: "feuille introuvable" } };
      const avant = e.confirmation as { empreinte?: string; lecture_lue_le?: string | null; feuilles?: { rang: number }[] } | null;
      const garde = avant && avant.empreinte === a.p_empreinte && (avant.lecture_lue_le ?? null) === (lecture.lue_le ?? null) ? (avant.feuilles ?? []).filter((f) => f.rang !== a.p_feuille) : [];
      const feuilles = [...garde, { rang: a.p_feuille, nom: nomFeuille, reponse: a.p_reponse, par: "u-session", le: "2026-11-16T10:00:00.000000+00:00" }].sort((x, y) => x.rang - y.rang);
      const confirmation = { version: 1, empreinte: a.p_empreinte, lecture_lue_le: lecture.lue_le ?? null, feuilles };
      e.confirmation = confirmation;
      ecritures.push({ table: "estimates", confirmation });
      return { data: { estimate: e.id, confirmation, updated_at: e.updated_at }, error: null };
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const vises = () => (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        maybeSingle: async () => ({ data: vises()[0] ? { ...vises()[0] } : null, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
          if (valeurs) {
            ecritures.push({ table, ...valeurs });
            for (const l of v) Object.assign(l, valeurs, { updated_at: `${String(l.updated_at)}+1` });
          }
          return Promise.resolve({ data: v.map((l) => ({ id: l.id })), error: null }).then(r);
        },
      };
      return b;
    },
  };
  return client as never as ReturnType<typeof Object> & { ecritures: Ligne[] };
}

async function monde(deposee = false) {
  const fichier = classeurXml([
    { nom: "CFC 281", fichier: "sheet1.xml", xml: feuilleXml(entete() + poste(2)) },
    { nom: "CFC 282", fichier: "sheet2.xml", xml: feuilleXml(entete() + poste(2)) },
  ]);
  const lu = await lireBordereau(fichier, "Série (Essai).xlsx");
  const positions = lu.positions.map((p) => ({ ...p, unit_price: 10, confidence: "haute" as const, item_unit: p.unit, item_label: "[Essai] Article" }));
  const estimate = { id: "e1", project_id: "p1", company_id: "c1", status: "done", positions, lecture: lu.lecture, confirmation: null, serie_id: "s1", updated_at: "t1", projects: { id: "p1" }, companies: { id: "c1" } };
  const tables = {
    estimates: [estimate],
    offer_drafts: [{ project_id: "p1", company_id: "c1", kind: "offre", depose_le: deposee ? "2026-11-16T09:00:00.000Z" : null }],
    dossier_series: [{ id: "s1", project_id: "p1", path: "dossier-series/p1/u/serie.xlsx", name: "Série (Essai).xlsx" }],
  };
  const client = fauxClient(tables, { "dossier-series/p1/u/serie.xlsx": fichier });
  return { client: client as never, tables, estimate, apercu: apercuBordereau(lu.lecture, positions), fichier };
}

test("S3 : la réponse est gardée avec le chiffrage (qui, quand, l'aperçu lu) ; le fichier n'est rempli qu'une fois chaque feuille répondue", async () => {
  const { client, estimate, apercu } = await monde();
  const avant = await apercuDuChiffrage(client, "e1");
  assert.ok(!("error" in avant));
  assert.deepEqual([avant.pret, avant.sansReponse], [false, ["CFC 281", "CFC 282"]]);
  assert.deepEqual(await remplirDuChiffrage(client, client, "e1"), { error: "Répondez d'abord pour les feuilles « CFC 281 », « CFC 282 » : rien n'est rempli.", statut: 409 });
  // Un aperçu lu avant un changement : rien n'est gardé.
  assert.deepEqual(await confirmerUneFeuille(client, "e1", { rang: 1, reponse: "oui", empreinteVue: "0".repeat(64), par: "u1" }), { error: APERCU_CHANGE });
  assert.deepEqual(await confirmerUneFeuille(client, "e1", { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1", le: "2026-11-16T10:00:00.000Z" }), { reste: ["CFC 282"] });
  // Qui et quand : posés par la base (la session et l'heure), jamais par l'appelant.
  assert.deepEqual((estimate.confirmation as unknown as { feuilles: unknown[] }).feuilles, [{ rang: 1, nom: "CFC 281", reponse: "oui", par: "u-session", le: "2026-11-16T10:00:00.000000+00:00" }]);
  assert.equal(estimate.updated_at, "t1", "la date du chiffrage ne change pas");
  assert.deepEqual(await confirmerUneFeuille(client, "e1", { rang: 2, reponse: "non", empreinteVue: apercu.empreinte, par: "u2" }), { reste: [] });
  const r = await remplirDuChiffrage(client, client, "e1");
  assert.ok("rempli" in r && r.rempli.fichier);
  assert.equal(r.rempli.nom, "Série (Essai).xlsx", "le nom du fichier d'origine");
  assert.deepEqual(r.rempli.mis.map((m) => [m.feuille, m.case, m.article]), [["CFC 281", "E2", "[Essai] Article"]]);
});

test("S3 : un nouveau chiffrage (une autre lecture) rend la confirmation caduque ; une offre déposée ne se confirme plus", async () => {
  const { client, estimate, apercu } = await monde();
  await confirmerUneFeuille(client, "e1", { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  await confirmerUneFeuille(client, "e1", { rang: 2, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  // Le chiffrage refait : même fichier, mêmes postes, mais une autre lecture.
  Object.assign(estimate, { lecture: { ...estimate.lecture, lue_le: "2026-11-17T08:00:00.000Z" } });
  const r = await remplirDuChiffrage(client, client, "e1");
  assert.ok("error" in r && /Répondez d'abord/.test(r.error));
  const d = await monde(true);
  assert.deepEqual(await confirmerUneFeuille(d.client, "e1", { rang: 1, reponse: "oui", empreinteVue: d.apercu.empreinte, par: "u1" }), { error: OFFRE_DEPOSEE_CHIFFRAGE });
});

test("B1 : la forme de la confirmation est celle que garde la base (migration 20261116200000, si elle est dans cette branche)", async (t) => {
  const { existsSync, readFileSync } = await import("node:fs");
  const chemin = "supabase/migrations/20261116200000_relecture_trois.sql";
  if (!existsSync(chemin)) return t.skip("migration 20261116200000 pas encore dans cette branche");
  const sql = readFileSync(chemin, "utf8");
  assert.ok(sql.includes("create function public.bordereau_confirmer(p_estimate uuid, p_feuille integer, p_reponse text, p_empreinte text, p_lu timestamptz default null)"));
  assert.ok(sql.includes("jsonb_build_object('version', 1, 'empreinte', p_empreinte, 'lecture_lue_le', v_lue_le, 'feuilles', v_feuilles)"));
  assert.ok(sql.includes("jsonb_build_object('rang', p_feuille, 'nom', v_nom, 'reponse', p_reponse,"));
  assert.ok(sql.includes("'par', (select auth.uid()), 'le', now()"));
  assert.ok(sql.includes("raise exception 'Le chiffrage a été refait entre-temps : rechargez la page.' using errcode = 'YZ003'"));
});

// La route du fichier rempli et les actions de l'écran (B9) : leurs refus, ses en-têtes et le nom du fichier.
const ID = "e1a2b3c4-0000-4000-8000-000000000001";
async function mondeRoute() {
  const m = await monde();
  Object.assign(m.estimate, { id: ID });
  return m;
}

test("route du bordereau : 401 sans session, 404 pour un identifiant ou un chiffrage introuvable, 400 sans la date du compte rendu", async () => {
  const { reponseDuBordereau } = await import("./bordereau-serveur");
  const { client } = await mondeRoute();
  const appel = (o: Partial<Parameters<typeof reponseDuBordereau>[0]>) => reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: "t1", ...o });
  assert.equal((await appel({ connecte: false })).status, 401);
  assert.equal((await appel({ estimateId: "pas-un-uuid" })).status, 404);
  assert.equal((await appel({ estimateId: "e1a2b3c4-0000-4000-8000-000000000999" })).status, 404);
  const sansLu = await appel({ lu: null });
  assert.equal(sansLu.status, 400);
  assert.equal(sansLu.headers.get("cache-control"), "no-store, private");
});

test("route du bordereau : 409 tant qu'une feuille attend sa réponse, ou si les prix ont changé depuis le compte rendu ; puis le fichier", async () => {
  const { reponseDuBordereau, compteRenduDuChiffrage, PRIX_CHANGES } = await import("./bordereau-serveur");
  const { client, apercu, estimate } = await mondeRoute();
  const appel = (lu: string) => reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu });
  const attente = await appel("t1");
  assert.equal(attente.status, 409);
  assert.match((await attente.json()).error, /Répondez d'abord pour les feuilles/);
  await confirmerUneFeuille(client, ID, { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  await confirmerUneFeuille(client, ID, { rang: 2, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  const cr = await compteRenduDuChiffrage(client, client, ID);
  assert.ok(!("error" in cr));
  assert.equal(cr.lu, "t1", "la date à renvoyer à la route");
  assert.equal("fichier" in cr, false, "le compte rendu ne porte pas le fichier");
  // Les prix changent après le compte rendu (une autre date) : rien n'est fabriqué.
  Object.assign(estimate, { updated_at: "t2" });
  const change = await appel("t1");
  assert.deepEqual([change.status, (await change.json()).error], [409, PRIX_CHANGES]);
  const ok = await appel("t2");
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(ok.headers.get("content-disposition"), `attachment; filename="bordereau.xlsx"; filename*=UTF-8''${encodeURIComponent("Série (Essai).xlsx")}`);
  assert.equal(ok.headers.get("cache-control"), "no-store, private");
  assert.ok((await ok.arrayBuffer()).byteLength > 0);
});

test("choisirSerie (partie serveur) : une série d'un autre chantier refusée ; « Série choisie » seulement quand le chiffrage est parti", async () => {
  const { choisirEtChiffrer } = await import("./bordereau-serveur");
  const { clientEssai } = await import("./client-essai");
  const tables: Record<string, Ligne[]> = {
    dossier_series: [
      { id: "s1", project_id: "p1", empreinte: "a".repeat(64), lisible: true, choisie: false, path: "x", name: "a.xlsx" },
      { id: "s2", project_id: "p1", empreinte: "b".repeat(64), lisible: true, choisie: false, path: "y", name: "b.xlsx" },
    ],
    projects: [{ id: "p1", offer_deadline: "2099-01-01T00:00:00.000Z" }],
    offer_drafts: [{ project_id: "p1", company_id: "c1", kind: "offre", status: "brouillon", depose_le: null }],
    estimates: [],
    price_items: [{ id: "i1", company_id: "c1" }],
    jobs: [],
  };
  const c = clientEssai(tables) as never;
  assert.deepEqual(await choisirEtChiffrer(c, c, { projectId: "p2", serieId: "s1", lancer: async () => undefined }), { error: "Série introuvable : rechargez la page." });
  assert.deepEqual(await choisirEtChiffrer(c, c, { projectId: "p1", serieId: "s2", lancer: async () => undefined }), { message: "Série choisie : le chiffrage est lancé." });
  assert.deepEqual(tables.dossier_series.map((s) => s.choisie), [false, true]);
  const panne = async () => {
    throw new Error("file pleine");
  };
  tables.jobs = [];
  tables.estimates = [];
  const r = await choisirEtChiffrer(c, c, { projectId: "p1", serieId: "s1", lancer: panne });
  assert.deepEqual(r, { error: "Série choisie, mais le chiffrage n'a pas pu partir : relancez-le depuis la page de l'offre." });
  assert.equal(tables.estimates[0].status, "error", "la réservation est rendue et dit l'échec");
});
