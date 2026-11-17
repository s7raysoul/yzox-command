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
    /** Un refus forcé de bordereau_telecharge (son code), pour l'essai d'une note qui échoue. */
    pannes: { telecharge: null as string | null },
    storage: { from: () => ({ download: async (p: string) => (fichiers[p] ? { data: new Blob([fichiers[p] as BlobPart]), error: null } : { data: null, error: { message: "absent" } }) }) },
    // bordereau_confirmer (migration 20261116200000), tel qu'il est écrit : refus pour une offre déposée, un chiffrage relu
    // (YZ003) ou pas prêt ; une réponse par feuille, la dernière remplace ; une autre empreinte ou une autre lecture repart de
    // zéro ; la date du chiffrage ne change pas.
    rpc: async (nom: string, a: { p_estimate: string; p_feuille: number; p_reponse: string; p_empreinte: string; p_lu: string }) => {
      // Le délai de la base (chiffrage_delai, 20261116220000).
      if (nom === "chiffrage_delai") return { data: "00:15:00", error: null };
      // bordereau_telecharge (20261117310000), tel qu'il est écrit : 22023 pour un nombre de prix nul ou négatif, P0002, 55000 ;
      // pose les deux colonnes (l'heure de la base), sans toucher updated_at ni la confirmation.
      if (nom === "bordereau_telecharge") {
        const t = a as unknown as { p_estimate: string; p_prix: number | null };
        if (client.pannes.telecharge) return { data: null, error: { code: client.pannes.telecharge, message: "refus" } };
        if (t.p_prix === null || t.p_prix < 0) return { data: null, error: { code: "22023", message: "bordereau_telecharge : un nombre de prix, 0 ou plus" } };
        const e = (tables.estimates ?? []).find((x) => x.id === t.p_estimate);
        if (!e) return { data: null, error: { code: "P0002", message: "chiffrage introuvable" } };
        if ((tables.offer_drafts ?? []).some((d) => d.project_id === e.project_id && d.company_id === e.company_id && d.kind === "offre" && d.depose_le)) {
          return { data: null, error: { code: "55000", message: "L'offre est déposée : son chiffrage ne se relance plus." } };
        }
        Object.assign(e, { bordereau_telecharge_le: "2026-11-17T09:30:00.000000+00:00", bordereau_telecharge_prix: t.p_prix });
        ecritures.push({ table: "estimates", bordereau_telecharge_prix: t.p_prix });
        return { data: { estimate: e.id, telecharge_le: e.bordereau_telecharge_le, prix: t.p_prix }, error: null };
      }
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
          return Promise.resolve({ data: v.map((l) => (valeurs ? { id: l.id } : { ...l })), error: null }).then(r);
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
    dossier_series: [{ id: "s1", project_id: "p1", path: "dossier-series/p1/u/serie.xlsx", name: "Série (Essai).xlsx", lisible: true, deposee_le: "2026-11-16T08:00:00.000Z" }],
  };
  const client = fauxClient(tables, { "dossier-series/p1/u/serie.xlsx": fichier });
  return { client: client as never, tables, estimate, apercu: apercuBordereau(lu.lecture, positions), fichier };
}

test("S3 : la réponse est gardée avec le chiffrage (qui, quand, l'aperçu lu) ; le fichier n'est rempli qu'une fois chaque feuille répondue", async () => {
  const { client, estimate, apercu } = await monde();
  const avant = await apercuDuChiffrage(client, client, "e1");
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

/** La migration 20261116200000, telle qu'elle est dans la branche ; null si elle manque (le test échoue alors). */
async function migration200000(): Promise<string | null> {
  const { existsSync, readFileSync } = await import("node:fs");
  const chemin = "supabase/migrations/20261116200000_relecture_trois.sql";
  return existsSync(chemin) ? readFileSync(chemin, "utf8") : null;
}

test("B1 : bordereau_confirmer rend la clé que le serveur lit (confirmation), dans la forme qu'il relit ; la date du chiffrage ne bouge pas", async () => {
  // La migration est dans la branche : sans elle, le test échoue (il ne se saute jamais).
  const sql = await migration200000();
  assert.ok(sql !== null, "migration 20261116200000 introuvable dans supabase/migrations");
  const corps = sql.slice(sql.indexOf("create function public.bordereau_confirmer("), sql.indexOf("$$;", sql.indexOf("create function public.bordereau_confirmer(")));
  assert.ok(corps.startsWith("create function public.bordereau_confirmer(p_estimate uuid, p_feuille integer, p_reponse text, p_empreinte text, p_lu timestamptz default null)"));
  // La clé rendue : ecrireConfirmation lit data.confirmation.
  assert.ok(corps.includes("return jsonb_build_object('estimate', p_estimate, 'confirmation', v_conf, 'updated_at', v_e.updated_at);"));
  // Sa forme : celle que confirmationLue relit (version 1, empreinte, lecture_lue_le, une réponse par feuille : rang, nom,
  // réponse, qui, quand).
  assert.ok(corps.includes("v_conf := jsonb_build_object('version', 1, 'empreinte', p_empreinte, 'lecture_lue_le', v_lue_le, 'feuilles', v_feuilles);"));
  assert.ok(corps.includes("jsonb_build_object('rang', p_feuille, 'nom', v_nom, 'reponse', p_reponse,"));
  assert.ok(corps.includes("'par', (select auth.uid()), 'le', now()"));
  assert.ok(corps.includes("raise exception 'Le chiffrage a été refait entre-temps : rechargez la page.' using errcode = 'YZ003'"));
  // La date du chiffrage (la clé lu de l'écran) ne bouge pas quand seule la confirmation change.
  const declencheur = sql.slice(sql.indexOf("create function public.estimates_updated_at()"), sql.indexOf("$$;", sql.indexOf("create function public.estimates_updated_at()")));
  assert.ok(declencheur.includes("if (to_jsonb(new) - 'confirmation' - 'updated_at') = (to_jsonb(old) - 'confirmation' - 'updated_at') then\n    new.updated_at := old.updated_at;"));
  // 20261116220000 la resserre : l'ancienne date seulement si la confirmation change, et rien d'autre.
  const { readFileSync } = await import("node:fs");
  const q = readFileSync("supabase/migrations/20261116220000_relecture_quatre.sql", "utf8");
  assert.ok(q.includes("if new.confirmation is distinct from old.confirmation\n    and (to_jsonb(new) - 'confirmation' - 'updated_at') = (to_jsonb(old) - 'confirmation' - 'updated_at') then\n    new.updated_at := old.updated_at;"));
  // Et le serveur lit bien cette clé : une réponse sans « confirmation » n'est pas prise pour une confirmation.
  const { client, apercu } = await monde();
  const r = await confirmerUneFeuille(client, "e1", { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  assert.deepEqual(r, { reste: ["CFC 282"] });
});

test("point 15 : l'aperçu dit, case par case, le prix qui ira dans la case ou la raison de la laisser vide, et les comptes par feuille ; l'empreinte n'en dépend pas", async () => {
  const { client, estimate, apercu } = await monde();
  const a = await apercuDuChiffrage(client, client, "e1");
  assert.ok(!("error" in a));
  assert.equal(a.prevision.raison, null);
  assert.deepEqual(
    a.prevision.feuilles.map((f) => [f.nom, f.recevront, f.resterontVides, f.dejaRemplies, f.cases.E2]),
    [
      ["CFC 281", 1, 0, 0, { case: "E2", prix: 10, aVerifier: null }],
      ["CFC 282", 1, 0, 0, { case: "E2", prix: 10, aVerifier: null }],
    ],
  );
  // Un prix retiré sur une feuille : la case dit pourquoi elle restera vide ; l'aperçu confirmé (son empreinte) ne change pas.
  const postes = estimate.positions as { feuille: string; unit_price: number | null }[];
  postes.find((p) => p.feuille === "CFC 282")!.unit_price = null;
  const b = await apercuDuChiffrage(client, client, "e1");
  assert.ok(!("error" in b));
  assert.equal(b.apercu.empreinte, apercu.empreinte);
  assert.deepEqual([b.prevision.feuilles[1].recevront, b.prevision.feuilles[1].resterontVides, b.prevision.feuilles[1].cases.E2], [0, 1, { case: "E2", vide: "Sans prix : à chiffrer par vous." }]);
  // Aucun fichier n'est fabriqué ni rien n'est écrit pour l'aperçu.
  assert.deepEqual((client as unknown as { ecritures: unknown[] }).ecritures, []);
  // La série plus gardée : l'aperçu reste lisible, la prévision dit pourquoi elle manque.
  Object.assign(estimate, { serie_id: null });
  const c = await apercuDuChiffrage(client, client, "e1");
  assert.ok(!("error" in c));
  assert.deepEqual(c.prevision, { raison: "La série de prix chiffrée n'est plus gardée : déposez-la à nouveau, puis relancez le chiffrage.", feuilles: [] });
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

test("route du bordereau : 409 tant qu'une feuille attend sa réponse, ou si les prix ou les réponses ont changé depuis le compte rendu ; puis le fichier", async () => {
  const { reponseDuBordereau, compteRenduDuChiffrage, jetonLu, PRIX_CHANGES } = await import("./bordereau-serveur");
  const { client, apercu, estimate } = await mondeRoute();
  const appel = (lu: string) => reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu });
  const attente = await appel(jetonLu(estimate));
  assert.equal(attente.status, 409);
  assert.match((await attente.json()).error, /Répondez d'abord pour les feuilles/);
  await confirmerUneFeuille(client, ID, { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  await confirmerUneFeuille(client, ID, { rang: 2, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  const cr = await compteRenduDuChiffrage(client, client, ID);
  assert.ok(!("error" in cr));
  // M2 : le jeton couvre la date du chiffrage et la confirmation ; 32 caractères hexadécimaux, rien à échapper.
  assert.match(cr.lu, /^[0-9a-f]{32}$/);
  assert.equal(cr.lu, jetonLu(estimate));
  assert.equal("fichier" in cr, false, "le compte rendu ne porte pas le fichier");
  // Une réponse changée après le compte rendu (la date du chiffrage ne bouge pas) : rien n'est fabriqué.
  await confirmerUneFeuille(client, ID, { rang: 2, reponse: "non", empreinteVue: apercu.empreinte, par: "u1" });
  assert.equal(estimate.updated_at, "t1");
  const reponseChangee = await appel(cr.lu);
  assert.deepEqual([reponseChangee.status, (await reponseChangee.json()).error], [409, PRIX_CHANGES]);
  const cr2 = await compteRenduDuChiffrage(client, client, ID);
  assert.ok(!("error" in cr2) && cr2.lu !== cr.lu);
  // Les prix changent après le compte rendu (une autre date) : rien n'est fabriqué.
  Object.assign(estimate, { updated_at: "t2" });
  const change = await appel(cr2.lu);
  assert.deepEqual([change.status, (await change.json()).error], [409, PRIX_CHANGES]);
  const ok = await appel(jetonLu(estimate));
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
      { id: "s1", project_id: "p1", empreinte: "a".repeat(64), lisible: true, path: "x", name: "a.xlsx", deposee_le: "2026-11-16T08:00:00.000Z" },
      { id: "s2", project_id: "p1", empreinte: "b".repeat(64), lisible: true, path: "y", name: "b.xlsx", deposee_le: "2026-11-16T09:00:00.000Z" },
    ],
    projects: [{ id: "p1", offer_deadline: "2099-01-01T00:00:00.000Z" }],
    offer_drafts: [{ project_id: "p1", company_id: "c1", kind: "offre", status: "brouillon", depose_le: null }],
    estimates: [],
    price_items: [{ id: "i1", company_id: "c1" }],
    jobs: [],
  };
  const c = clientEssai(tables) as never;
  assert.deepEqual(await choisirEtChiffrer(c, c, { projectId: "p2", serieId: "s1", companyId: "c1", lancer: async () => undefined }), { error: "Série introuvable : rechargez la page." });
  assert.deepEqual(await choisirEtChiffrer(c, c, { projectId: "p1", serieId: "s2", companyId: "c1", lancer: async () => undefined }), { message: "Série choisie : le chiffrage est lancé." });
  assert.deepEqual((tables.dossier_series_choix ?? []).map((x) => [x.company_id, x.serie_id]), [["c1", "s2"]]);
  const panne = async () => {
    throw new Error("file pleine");
  };
  tables.jobs = [];
  tables.estimates = [];
  const r = await choisirEtChiffrer(c, c, { projectId: "p1", serieId: "s1", companyId: "c1", lancer: panne });
  assert.deepEqual(r, { error: "Série choisie, mais le chiffrage n'a pas pu partir : relancez-le depuis la page de l'offre." });
  assert.equal(tables.estimates[0].status, "error", "la réservation est rendue et dit l'échec");
});

test("S-3 : après un échec sur une autre série choisie, l'aperçu et le compte rendu le disent, et la route refuse le fichier", async () => {
  const { reponseDuBordereau, compteRenduDuChiffrage, jetonLu, AUTRE_SERIE, SERIE_PLUS_RECENTE } = await import("./bordereau-serveur");
  const { client, apercu, estimate, tables } = await mondeRoute();
  await confirmerUneFeuille(client, ID, { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  await confirmerUneFeuille(client, ID, { rang: 2, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  // La même série : rien à dire, le fichier part.
  const a = await apercuDuChiffrage(client, client, ID);
  assert.ok(!("error" in a));
  assert.deepEqual(a.chiffrage, {
    etat: "termine",
    dernierEchec: null,
    serieChiffree: { id: "s1", nom: "Série (Essai).xlsx", deposeeLe: "2026-11-16T08:00:00.000Z", chiffreeLe: (estimate.lecture as { lue_le: string }).lue_le },
    serieRetenue: { id: "s1", nom: "Série (Essai).xlsx" },
    autreSerie: null,
    echec: null,
    sansListeDePrix: null,
    telecharge: null,
    bordereauPerime: false,
  });
  assert.equal((await reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: jetonLu(estimate) })).status, 200);
  // Le patron choisit une nouvelle série ; son chiffrage échoue : l'ancien reste « terminé », avec le message de l'échec.
  (tables.dossier_series as Ligne[]).push({ id: "s2", project_id: "p1", path: "dossier-series/p1/v/nouvelle.xlsx", name: "Nouvelle (Essai).xlsx", lisible: true, deposee_le: "2026-11-16T11:00:00.000Z" });
  (tables as Record<string, Ligne[]>).dossier_series_choix = [{ project_id: "p1", company_id: "c1", serie_id: "s2", choisie_le: "2026-11-16T11:05:00.000Z" }];
  Object.assign(estimate, { error: "Erreur du service d'IA (529) : réessayez.", file_name: "Série (Essai).xlsx" });
  const b = await apercuDuChiffrage(client, client, ID);
  assert.ok(!("error" in b));
  assert.equal(b.chiffrage.etat, "termine_dernier_echec");
  assert.equal(b.chiffrage.dernierEchec, "Le dernier chiffrage a échoué : Erreur du service d'IA (529) : réessayez. Le chiffrage affiché est celui de « Série (Essai).xlsx ».");
  assert.deepEqual([b.chiffrage.serieChiffree?.id, b.chiffrage.serieRetenue?.id, b.chiffrage.autreSerie], ["s1", "s2", AUTRE_SERIE]);
  // Point 16 : un seul champ pour la phrase de tête (autre série d'abord, puis le dernier échec).
  assert.equal(b.avertissement, AUTRE_SERIE);
  assert.equal(a.avertissement, null);
  const cr = await compteRenduDuChiffrage(client, client, ID);
  assert.ok(!("error" in cr));
  assert.deepEqual([cr.chiffrage.autreSerie, cr.avertissement], [AUTRE_SERIE, AUTRE_SERIE]);
  const refus = await reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: cr.lu });
  assert.deepEqual([refus.status, (await refus.json()).error], [409, "Ce chiffrage est celui d'une autre série que celle que vous avez choisie : relancez le chiffrage."]);
  // S2 : les deux phrases, l'autre série et le dernier échec (aucune n'est tue).
  assert.deepEqual(b.avertissements, [AUTRE_SERIE, b.chiffrage.dernierEchec]);
  // La nouvelle arrivée sans être choisie (aucune choisie) : plus récente que la série chiffrée, la route refuse.
  (tables as Record<string, Ligne[]>).dossier_series_choix = [];
  const recente = await reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: jetonLu(estimate) });
  assert.deepEqual([recente.status, (await recente.json()).error], [409, SERIE_PLUS_RECENTE]);
});

test("S1 : une série plus récente (un rectificatif) arrivée après le choix ou le dépôt de la série chiffrée : la route refuse, même pour un dépôt à part", async () => {
  const { reponseDuBordereau, jetonLu, SERIE_PLUS_RECENTE } = await import("./bordereau-serveur");
  const pret = async () => {
    const m = await mondeRoute();
    await confirmerUneFeuille(m.client, ID, { rang: 1, reponse: "oui", empreinteVue: m.apercu.empreinte, par: "u1" });
    await confirmerUneFeuille(m.client, ID, { rang: 2, reponse: "oui", empreinteVue: m.apercu.empreinte, par: "u1" });
    const route = () => reponseDuBordereau({ connecte: true, supabase: m.client, admin: m.client, estimateId: ID, lu: jetonLu(m.estimate) });
    return { ...m, series: m.tables.dossier_series as Ligne[], route };
  };
  // 1. A choisie (à 9 h) et chiffrée, puis D arrive (à 10 h) : refus, la phrase de la base.
  const a = await pret();
  (a.tables as Record<string, Ligne[]>).dossier_series_choix = [{ project_id: "p1", company_id: "c1", serie_id: "s1", choisie_le: "2026-11-16T09:00:00.000Z" }];
  assert.equal((await a.route()).status, 200, "A seule : servie");
  a.series.push({ id: "d", project_id: "p1", path: "x", name: "Rectificatif (Essai).xlsx", lisible: true, deposee_le: "2026-11-16T10:00:00.000Z" });
  const refusA = await a.route();
  assert.deepEqual([refusA.status, (await refusA.json()).error], [409, SERIE_PLUS_RECENTE]);
  const ap = await apercuDuChiffrage(a.client, a.client, ID);
  assert.ok(!("error" in ap));
  assert.deepEqual(ap.avertissements, [SERIE_PLUS_RECENTE]);
  // Une série illisible plus récente (un plan PDF pris pour une série) ne compte pas.
  a.series[1].lisible = false;
  assert.equal((await a.route()).status, 200);
  // Une série plus ancienne que le choix ne compte pas non plus.
  Object.assign(a.series[1], { lisible: true, deposee_le: "2026-11-16T08:30:00.000Z" });
  assert.equal((await a.route()).status, 200);
  // 2. Dépôt à part (la série chiffrée, jamais choisie), puis une série du dossier plus récente : refus.
  const b = await pret();
  Object.assign(b.estimate, { source: "depot" });
  b.series.push({ id: "dossier", project_id: "p1", path: "y", name: "Série du dossier (Essai).xlsx", lisible: true, deposee_le: "2026-11-16T12:00:00.000Z" });
  const refusB = await b.route();
  assert.deepEqual([refusB.status, (await refusB.json()).error], [409, SERIE_PLUS_RECENTE]);
  // Une série du dossier plus ancienne que le dépôt : le dépôt à part reste le choix du patron, servi.
  b.series[1].deposee_le = "2026-11-16T07:00:00.000Z";
  assert.equal((await b.route()).status, 200);
  // 3. Dépôt à part seul : servi.
  const c = await pret();
  Object.assign(c.estimate, { source: "depot" });
  assert.equal((await c.route()).status, 200);
});

test("point 6 : le compte rendu se fait sans fabriquer le fichier, et dit exactement ce que le fichier contiendra", async () => {
  const { compteRenduDuChiffrage } = await import("./bordereau-serveur");
  const { client, apercu } = await mondeRoute();
  await confirmerUneFeuille(client, ID, { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  await confirmerUneFeuille(client, ID, { rang: 2, reponse: "non", empreinteVue: apercu.empreinte, par: "u1" });
  const cr = await compteRenduDuChiffrage(client, client, ID);
  const vrai = await remplirDuChiffrage(client, client, ID);
  assert.ok(!("error" in cr) && "rempli" in vrai && vrai.rempli.fichier);
  const sans = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => !["fichier", "lu", "chiffrage", "avertissements", "avertissement"].includes(k)));
  assert.deepEqual(sans(cr as unknown as Record<string, unknown>), sans(vrai.rempli as unknown as Record<string, unknown>));
  // Le remplissage à blanc ne rend jamais de fichier.
  const blanc = await remplirDuChiffrage(client, client, ID, undefined, { fabriquer: false });
  assert.ok("rempli" in blanc && blanc.rempli.fichier === null);
});

test("M6 : le compte rendu passe aussi la garde « marque » : il ne promet jamais un fichier que le vrai remplissage refuserait", async () => {
  const { remplirBordereau, RAISONS } = await import("./remplir");
  const { confirmerTout } = await import("./bordereau-essai");
  const { estimate, fichier } = await monde();
  const lecture = estimate.lecture as never;
  const postes = estimate.positions as never;
  const confirmation = confirmerTout(apercuBordereau(lecture, postes), lecture);
  // Un fichier rendu qui gagnerait une mention de l'application (simulé : la sortie en compte une de plus).
  let n = 0;
  const gagne = () => n++;
  const blanc = remplirBordereau({ fichier, nom: "x.xlsx", postes, lecture, confirmation, aBlanc: true, compterMarques: gagne });
  n = 0;
  const vrai = remplirBordereau({ fichier, nom: "x.xlsx", postes, lecture, confirmation, compterMarques: gagne });
  assert.deepEqual([vrai.fichier, vrai.raison], [null, RAISONS.marque]);
  assert.deepEqual([blanc.fichier, blanc.raison, blanc.mis.length], [null, RAISONS.marque, 0], "le compte rendu dit le même refus");
});

test("point 2 : un bordereau chiffré avant la détection élargie est prévenu aussi — les lignes « Fourniture | Pose » relues depuis le fichier ; un oui donné sans les voir ne vaut plus", async () => {
  const { reponseDuBordereau, jetonLu } = await import("./bordereau-serveur");
  const { classeurXml: cx, feuilleXml: fx, ligne: lg, texte: tx, entete: et, poste: po } = await import("./bordereau-essai");
  let rows = et() + lg(2, tx("B2", "[Essai] Chapitre 1")) + po(3) + po(4) + lg(5, tx("E5", "Livraison") + tx("F5", "Montage"));
  for (let r = 6; r <= 9; r++) rows += po(r);
  const fichier = cx([{ nom: "CFC 281", fichier: "sheet1.xml", xml: fx(rows) }]);
  const lu = await lireBordereau(fichier, "Série (Essai).xlsx");
  // La lecture gardée par un chiffrage d'avant : sans ces lignes (l'ancienne détection ne voyait pas « Livraison | Montage »).
  const ancienne = structuredClone(lu.lecture);
  for (const f of ancienne.feuilles) delete f.lignesDeuxPrix;
  const positions = lu.positions.map((p) => ({ ...p, unit_price: 10, confidence: "haute" as const, item_unit: p.unit }));
  const estimate = { id: ID, project_id: "p1", company_id: "c1", status: "done", positions, lecture: ancienne, confirmation: null, serie_id: "s1", updated_at: "t1", projects: { id: "p1" }, companies: { id: "c1" } };
  const tables = {
    estimates: [estimate],
    offer_drafts: [{ project_id: "p1", company_id: "c1", kind: "offre", depose_le: null }],
    dossier_series: [{ id: "s1", project_id: "p1", path: "dossier-series/p1/u/serie.xlsx", name: "Série (Essai).xlsx", lisible: true, deposee_le: "2026-11-16T08:00:00.000Z" }],
  };
  const client = fauxClient(tables, { "dossier-series/p1/u/serie.xlsx": fichier }) as never;
  const a = await apercuDuChiffrage(client, client, ID);
  assert.ok(!("error" in a));
  assert.deepEqual(a.apercu.feuilles[0].lignesDeuxPrix.map((l) => l.ligne), [5], "relue depuis le fichier");
  assert.equal(a.apercu.feuilles[0].alertesDeuxPrix.length, 1);
  const vieil = apercuBordereau(ancienne, positions);
  assert.notEqual(a.apercu.empreinte, vieil.empreinte);
  // Un oui donné sur l'aperçu d'avant (sans la ligne) : refusé, l'aperçu a changé.
  assert.deepEqual(await confirmerUneFeuille(client, ID, { rang: 1, reponse: "oui", empreinteVue: vieil.empreinte, par: "u1", admin: client }), { error: APERCU_CHANGE });
  // Le oui donné en voyant la ligne : le fichier part.
  assert.deepEqual(await confirmerUneFeuille(client, ID, { rang: 1, reponse: "oui", empreinteVue: a.apercu.empreinte, par: "u1", admin: client }), { reste: [] });
  assert.equal((await reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: jetonLu(estimate) })).status, 200);
});

test("tour 13, 1 : l'aperçu dit qu'une entreprise n'a aucune liste de prix (la phrase pour l'écran)", async () => {
  const { SANS_LISTE_DE_PRIX } = await import("./reservation");
  const { clientEssai } = await import("./client-essai");
  const { estimate, fichier } = await monde();
  const tables: Record<string, Ligne[]> = {
    estimates: [{ ...estimate, id: ID }],
    offer_drafts: [{ project_id: "p1", company_id: "c1", kind: "offre", depose_le: null }],
    dossier_series: [{ id: "s1", project_id: "p1", path: "dossier-series/p1/u/serie.xlsx", name: "Série (Essai).xlsx", lisible: true, deposee_le: "2026-11-16T08:00:00.000Z" }],
    price_items: [],
  };
  const c = clientEssai(tables, { "dossier-series/p1/u/serie.xlsx": fichier }) as never;
  const a = await apercuDuChiffrage(c, c, ID);
  assert.ok(!("error" in a));
  assert.equal(a.chiffrage.sansListeDePrix, SANS_LISTE_DE_PRIX);
  tables.price_items = [{ id: "i1", company_id: "c1" }];
  const b = await apercuDuChiffrage(c, c, ID);
  assert.ok(!("error" in b));
  assert.equal(b.chiffrage.sansListeDePrix, null);
});

test("tour 14, point 1 : quand le fichier part, la route note la date et le nombre de prix mis ; un échec de la note se journalise, le fichier part quand même", async () => {
  const { reponseDuBordereau, compteRenduDuChiffrage, noterLeTelechargement } = await import("./bordereau-serveur");
  const { client, apercu, estimate } = await mondeRoute();
  const c = client as unknown as { pannes: { telecharge: string | null } };
  await confirmerUneFeuille(client, ID, { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  await confirmerUneFeuille(client, ID, { rang: 2, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  const cr = await compteRenduDuChiffrage(client, client, ID);
  assert.ok(!("error" in cr));
  // Un refus (rien n'est noté tant que le fichier n'est pas fabriqué) : pas de note.
  assert.equal((await reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: null })).status, 400);
  assert.equal((estimate as Ligne).bordereau_telecharge_le, undefined);
  // Le fichier part : la date de la base et le nombre de prix mis (un par feuille ici) ; ni la date du chiffrage ni les réponses.
  const avant = JSON.stringify(estimate.confirmation);
  const ok = await reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: cr.lu });
  assert.equal(ok.status, 200);
  assert.deepEqual([(estimate as Ligne).bordereau_telecharge_le, (estimate as Ligne).bordereau_telecharge_prix], ["2026-11-17T09:30:00.000000+00:00", 2]);
  assert.equal(estimate.updated_at, "t1");
  assert.equal(JSON.stringify(estimate.confirmation), avant);
  // La note refusée (ici 55000, une offre déposée entre-temps) : le fichier part, le journal garde le code, jamais le message.
  const journal: unknown[][] = [];
  const origine = console.error;
  console.error = (...x: unknown[]) => void journal.push(x);
  try {
    c.pannes.telecharge = "55000";
    const encore = await reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: cr.lu });
    assert.equal(encore.status, 200);
    assert.ok((await encore.arrayBuffer()).byteLength > 0);
    assert.deepEqual(journal, [["Téléchargement du bordereau non noté", { code: "55000" }]]);
    // Une panne du client (une exception) : pareil, false et une ligne au journal.
    const panne = { rpc: async () => { throw new TypeError("réseau"); } } as never;
    assert.equal(await noterLeTelechargement(panne, ID, 2), false);
    assert.deepEqual(journal[1], ["Téléchargement du bordereau non noté", { classe: "TypeError", code: null }]);
  } finally {
    console.error = origine;
    c.pannes.telecharge = null;
  }
  // Les refus de la base que la note traduit en false : un nombre négatif (22023), un chiffrage introuvable (P0002).
  console.error = () => undefined;
  try {
    assert.equal(await noterLeTelechargement(client, ID, -1), false);
    assert.equal(await noterLeTelechargement(client, "e1a2b3c4-0000-4000-8000-000000000999", 1), false);
    assert.equal(await noterLeTelechargement(client, ID, 0), true, "0 prix : noté");
  } finally {
    console.error = origine;
  }
});

test("tour 14, point 1 : 20261117310000 — bordereau_telecharge(p_estimate, p_prix), ses refus et sa réponse (ce que noterLeTelechargement appelle)", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const nom = readdirSync("supabase/migrations").find((f) => f.startsWith("20261117310000"));
  assert.ok(nom, "migration 20261117310000 introuvable dans supabase/migrations");
  const sql = readFileSync(`supabase/migrations/${nom}`, "utf8");
  const f = sql.slice(sql.indexOf("create function public.bordereau_telecharge("), sql.indexOf("$$;", sql.indexOf("create function public.bordereau_telecharge(")));
  assert.ok(f.startsWith("create function public.bordereau_telecharge(p_estimate uuid, p_prix integer)\nreturns jsonb"));
  for (const code of ["42501", "22023", "P0002", "55000"]) assert.ok(f.includes(`errcode = '${code}'`), code);
  assert.ok(f.includes("update public.estimates e set bordereau_telecharge_le = v_le, bordereau_telecharge_prix = p_prix where e.id = p_estimate;"));
  assert.ok(sql.includes("grant execute on function public.bordereau_telecharge(uuid, integer) to authenticated, service_role;"));
});

test("tour 14 (relecture) : bordereauPerime — un prix changé après le téléchargement le dit ; un téléchargement ou un oui seuls, non", async () => {
  const { reponseDuBordereau, compteRenduDuChiffrage } = await import("./bordereau-serveur");
  const { bordereauPerime } = await import("./saisie");
  const { client, apercu, estimate } = await mondeRoute();
  Object.assign(estimate, { updated_at: "2026-11-17T09:00:00.000000+00:00" });
  await confirmerUneFeuille(client, ID, { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  await confirmerUneFeuille(client, ID, { rang: 2, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  const avant = await apercuDuChiffrage(client, client, ID);
  assert.ok(!("error" in avant));
  assert.deepEqual([avant.chiffrage.telecharge, avant.chiffrage.bordereauPerime], [null, false], "jamais téléchargé");
  const cr = await compteRenduDuChiffrage(client, client, ID);
  assert.ok(!("error" in cr));
  assert.equal((await reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: cr.lu })).status, 200);
  // Téléchargé à 09:30 (la base ne change pas updated_at pour la note) : à jour.
  const apres = await apercuDuChiffrage(client, client, ID);
  assert.ok(!("error" in apres));
  assert.deepEqual([apres.chiffrage.telecharge, apres.chiffrage.bordereauPerime], [{ le: "2026-11-17T09:30:00.000000+00:00", prix: 2 }, false]);
  // Un prix gardé à 10:00 : la date d'enregistrement passe après le téléchargement, le fichier n'a plus les bons prix.
  Object.assign(estimate, { updated_at: "2026-11-17T10:00:00.000000+00:00" });
  const perime = await apercuDuChiffrage(client, client, ID);
  assert.ok(!("error" in perime));
  assert.equal(perime.chiffrage.bordereauPerime, true);
  const cr2 = await compteRenduDuChiffrage(client, client, ID);
  assert.ok(!("error" in cr2) && cr2.chiffrage.bordereauPerime === true, "le compte rendu le dit aussi");
  // Retéléchargé : de nouveau à jour (la note prend l'heure de la base, après le changement).
  assert.equal(bordereauPerime({ updated_at: "2026-11-17T10:00:00Z", bordereau_telecharge_le: "2026-11-17T10:05:00Z" }), false);
  assert.equal(bordereauPerime({ updated_at: "2026-11-17T10:00:00Z", bordereau_telecharge_le: null }), false);
  assert.equal(bordereauPerime({ updated_at: "pas une date", bordereau_telecharge_le: "2026-11-17T10:05:00Z" }), false);
});

test("relecture finale, point 6 : la version lue pour fabriquer le fichier va à bordereau_telecharge ; périmé quand la version a avancé", async () => {
  const { reponseDuBordereau, compteRenduDuChiffrage, noterLeTelechargement } = await import("./bordereau-serveur");
  const { bordereauPerime } = await import("./saisie");
  const { client, apercu, estimate } = await mondeRoute();
  Object.assign(estimate, { version: 3 });
  const appels: unknown[] = [];
  const c = client as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<unknown> };
  const rpc = c.rpc;
  c.rpc = async (n, a) => (n === "bordereau_telecharge" && appels.push(a), rpc(n, a));
  await confirmerUneFeuille(client, ID, { rang: 1, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  await confirmerUneFeuille(client, ID, { rang: 2, reponse: "oui", empreinteVue: apercu.empreinte, par: "u1" });
  const cr = await compteRenduDuChiffrage(client, client, ID);
  assert.ok(!("error" in cr));
  assert.equal((await reponseDuBordereau({ connecte: true, supabase: client, admin: client, estimateId: ID, lu: cr.lu })).status, 200);
  assert.deepEqual(appels, [{ p_estimate: ID, p_prix: 2, p_version: 3 }]);
  // La règle : la version du fichier contre celle du chiffrage (un prix gardé pendant la fabrication : 3 < 4, périmé).
  assert.equal(bordereauPerime({ updated_at: "2026-11-17T09:00:00Z", bordereau_telecharge_le: "2026-11-17T10:00:00Z", version: 4, bordereau_telecharge_version: 3 }), true);
  assert.equal(bordereauPerime({ updated_at: "2026-11-17T11:00:00Z", bordereau_telecharge_le: "2026-11-17T10:00:00Z", version: 3, bordereau_telecharge_version: 3 }), false, "la version tranche, pas la date");
  // Une base sans le paramètre (PGRST202) : la note repart sans la version.
  const vus: unknown[] = [];
  const ancienne = { rpc: async (_n: string, a: Record<string, unknown>) => (vus.push(a), "p_version" in a ? { error: { code: "PGRST202" } } : { error: null }) } as never;
  assert.equal(await noterLeTelechargement(ancienne, ID, 2, 3), true);
  assert.deepEqual(vus, [{ p_estimate: ID, p_prix: 2, p_version: 3 }, { p_estimate: ID, p_prix: 2 }]);
});
