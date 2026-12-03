import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { ouvrirBaseSimulee, URL_SIMULEE, type BaseSimulee } from "@/test/base-simulee";
import { COLLECTORS } from "./index";
import { CHEMIN_DE_SECOURS, PASSAGE_PARTIEL, dernierPassageComplet, phraseDuPassage, runCollectors } from "./run";
import type { Collector, ProjectRecord } from "./types";

// Une source lue par un chemin de secours (Vaud par le service de carte, 1.12.2026) : le passage est enregistré « success »
// avec sa phrase, il compte comme complet pour la collecte suivante, et les avis s'enregistrent comme d'habitude. Base
// simulée en mémoire (src/test/base-simulee.ts) : rien ne sort de la machine, rien n'est écrit dans une vraie base.

const passage = (started_at: string, error: string | null) => ({ started_at, error });

test("le point de départ : le dernier passage complet, sans phrase ou lu par un chemin de secours ; jamais un passage partiel", () => {
  const secours = passage("2026-12-02T05:00:00Z", `${CHEMIN_DE_SECOURS} : lu par le service de carte`);
  const partiel = passage("2026-12-03T05:00:00Z", `${PASSAGE_PARTIEL} : le service des communes ne répondait plus`);
  const ancien = passage("2026-11-30T05:00:00Z", null);
  assert.equal(dernierPassageComplet([partiel, secours, ancien]), secours);
  assert.equal(dernierPassageComplet([partiel, ancien]), ancien);
  assert.equal(dernierPassageComplet([partiel]), null);
  assert.equal(dernierPassageComplet([]), null);
});

test("la phrase du passage : la collecte partielle l'emporte (elle retient le point de départ), sinon le secours", () => {
  const partielle = { raison: "communes" as const, communes: 2, detail: `${PASSAGE_PARTIEL} : le service des communes ne répondait plus` };
  assert.equal(phraseDuPassage(null, null), null);
  assert.equal(phraseDuPassage(null, "lu par le service de carte"), `${CHEMIN_DE_SECOURS} : lu par le service de carte`);
  assert.equal(phraseDuPassage(partielle, "lu par le service de carte"), partielle.detail);
});

const PROJET: ProjectRecord = {
  source: "vd_camac",
  source_ref: "253449",
  kind: "enquete",
  canton: "VD",
  commune: "Exempleville",
  nature: "Construction nouvelle",
  description: "Couvert à voiture",
  lv95_east: 2504910,
  lv95_north: 1134650,
  published_on: "2026-11-18",
  inquiry_start: "2026-11-18",
  inquiry_end: "2026-12-17",
  official_url: null,
  raw: { NO_CAMAC: 253449 },
};

let base: BaseSimulee;
const avant = COLLECTORS.vd_camac;
const env = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, cle: process.env.SUPABASE_SECRET_KEY };

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_SIMULEE;
  process.env.SUPABASE_SECRET_KEY = "cle-simulee";
});

afterEach(() => {
  base?.fermer();
  COLLECTORS.vd_camac = avant;
  process.env.NEXT_PUBLIC_SUPABASE_URL = env.url;
  process.env.SUPABASE_SECRET_KEY = env.cle;
});

test("collecte lue par le secours : « success » avec la phrase, avis enregistrés, et le passage suivant repart de lui", async () => {
  base = ouvrirBaseSimulee({
    // Du plus récent au plus ancien (la base simulée ne trie pas) : un passage lu par le secours, puis un passage sans phrase.
    collector_runs: [
      { source: "vd_camac", status: "success", started_at: "2026-12-02T05:00:00Z", error: `${CHEMIN_DE_SECOURS} : lu par le service de carte` },
      { source: "vd_camac", status: "success", started_at: "2026-11-30T05:00:00Z", error: null },
    ],
    projects: [],
  });
  let depuis: Date | null = null;
  const faux: Collector = {
    source: "vd_camac",
    async collect({ since, secours }) {
      depuis = since;
      secours?.("lu par le service de carte de l'État de Vaud, parce que son adresse habituelle est en panne.");
      return [PROJET];
    },
  };
  COLLECTORS.vd_camac = faux;

  const [resume] = await runCollectors(["vd_camac"]);
  assert.equal(resume.status, "success");
  assert.equal(resume.fetched, 1);
  assert.equal(resume.created, 1);
  assert.equal(resume.secours, "lu par le service de carte de l'État de Vaud, parce que son adresse habituelle est en panne.");
  assert.equal(resume.partielle, undefined);
  // Le point de départ : le passage lu par le secours (2.12), moins les deux jours de marge.
  assert.equal(depuis!.toISOString(), "2026-11-30T05:00:00.000Z");

  const projets = base.ecritures.filter((e) => e.startsWith("POST projects"));
  assert.equal(projets.length, 1);
  assert.match(projets[0], /"source_ref":"253449"/);
  assert.match(projets[0], /"lv95_east":2504910/);
  const fin = base.ecritures.find((e) => e.startsWith("PATCH collector_runs") && e.includes('"status":"success"'));
  assert.ok(fin, base.ecritures.join("\n"));
  assert.match(fin, /"error":"Chemin de secours : lu par le service de carte de l'État de Vaud, parce que son adresse habituelle est en panne\."/);
});

test("collecte par l'adresse habituelle : aucune phrase, rien ne change", async () => {
  base = ouvrirBaseSimulee({ collector_runs: [], projects: [] });
  COLLECTORS.vd_camac = { source: "vd_camac", collect: async () => [PROJET] };
  const [resume] = await runCollectors(["vd_camac"]);
  assert.equal(resume.status, "success");
  assert.equal(resume.secours, undefined);
  const fin = base.ecritures.find((e) => e.startsWith("PATCH collector_runs") && e.includes('"status":"success"'));
  assert.ok(fin);
  assert.doesNotMatch(fin, /"error"/);
});
