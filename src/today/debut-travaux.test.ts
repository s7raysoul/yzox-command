import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BORNES_DEBUT, DATE_PLUS_REMISE, ecrireDebut, jetonDuDebutEfface, lireDebut, lireJetonDuDebutEfface, lireLeDebut } from "./debut-travaux";
import { buildAgendaEvents } from "@/agenda/events";
import { buildIcs } from "@/agenda/ics";

// Le début des travaux : posé, ou effacé ; une fausse base en mémoire, aucune base réelle.

const Q = "44444444-4444-4444-8444-444444444444";
const AUJOURDHUI = "2026-11-17";
type Ligne = Record<string, unknown>;

let ecritures = 0;
function fausseBase(tables: Record<string, Ligne[]>) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const b: Record<string, unknown> = {
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        is: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        select: () => b,
        maybeSingle: async () => {
          const v = (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
          return { data: v[0] ? { ...v[0] } : null, error: null };
        },
        then: (r: (x: unknown) => unknown) => {
          const v = (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
          // updated_at posé par la base à chaque écriture (quotes_updated_at, offer_drafts_updated_at).
          if (valeurs) for (const l of v) Object.assign(l, valeurs, { updated_at: `2026-11-17T10:00:00.${String(++ecritures).padStart(6, "0")}+00:00` });
          return Promise.resolve({ data: v.map((l) => ({ ...l })), error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
}

/** Une base pour les Délais : chaque lecture rend la table telle quelle (les filtres de dates ne sont pas rejoués). */
function baseDesDelais(tables: Record<string, Ligne[]>) {
  return {
    from(table: string) {
      const b: Record<string, unknown> = new Proxy(
        {},
        { get: (_t, nom) => (nom === "then" ? (r: (x: unknown) => unknown) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(r) : () => b) },
      );
      return b;
    },
  } as never;
}

test("le début des travaux s'efface (null) ; une date vide ou hors bornes reste refusée", () => {
  assert.deepEqual(lireDebut(null, AUJOURDHUI), { day: null });
  assert.deepEqual(lireDebut("", AUJOURDHUI), { error: BORNES_DEBUT });
  assert.deepEqual(lireDebut("2026-10-01", AUJOURDHUI), { error: BORNES_DEBUT });
  assert.deepEqual(lireDebut("2027-03-01", AUJOURDHUI), { day: "2027-03-01" });
});

test("effacer : la date d'un devis ou d'un envoi gagné part ; un envoi pas gagné, un identifiant faux sont refusés", async () => {
  const t = {
    quotes: [{ id: Q, works_start_on: "2026-12-01" }],
    offer_drafts: [
      { id: Q, status: "envoye", group_member: false, outcome: "gagne", works_start_on: "2026-12-02" },
    ],
  };
  assert.ok("ok" in (await ecrireDebut(fausseBase(t), "devis", Q, null, AUJOURDHUI)));
  assert.equal(t.quotes[0].works_start_on, null);
  assert.ok("ok" in (await ecrireDebut(fausseBase(t), "envoi", Q, null, AUJOURDHUI)));
  assert.equal(t.offer_drafts[0].works_start_on, null);
  t.offer_drafts[0].outcome = "perdu";
  assert.deepEqual(await ecrireDebut(fausseBase(t), "envoi", Q, null, AUJOURDHUI), { error: "Envoi gagné introuvable." });
  assert.deepEqual(await ecrireDebut(fausseBase(t), "devis", "pas-un-id", null, AUJOURDHUI), { error: "Affaire introuvable." });
});

test("une date effacée n'apparaît ni dans les Délais ni dans le calendrier abonné", async () => {
  const devis = { id: Q, company_id: "c1", number: "2026-001", title: "Balcons (Essai)", accepted_title: null, client_name: "M. Martin (Essai)", companies: { name: "(Essai) SA" } };
  const avec = await buildAgendaEvents(baseDesDelais({ quotes: [{ ...devis, works_start_on: "2026-12-01" }] }), { from: AUJOURDHUI, to: "2027-01-31" }, { companies: Promise.resolve([]) });
  assert.equal(avec.filter((e) => e.type === "chantier").length, 1);
  const sans = await buildAgendaEvents(baseDesDelais({ quotes: [{ ...devis, works_start_on: null }] }), { from: AUJOURDHUI, to: "2027-01-31" }, { companies: Promise.resolve([]) });
  assert.deepEqual(sans.filter((e) => e.type === "chantier"), []);
  assert.doesNotMatch(buildIcs(sans, { appUrl: "https://exemple.invalid" }), /chantier-devis-/);
  // La base, elle, ne rend même pas la ligne : les deux lectures bornent la date (une date nulle ne passe pas un « >= »).
  const events = readFileSync(join(process.cwd(), "src/agenda/events.ts"), "utf8");
  assert.equal(events.match(/\.gte\("works_start_on", from\)/g)?.length, 2);
  const ics = readFileSync(join(process.cwd(), "src/app/api/agenda.ics/route.ts"), "utf8");
  assert.match(ics, /buildAgendaEvents\(/);
});

test("l'ancienne feuille « Chantier signé » garde son action, qui refuse toujours une date vide ; effacer est à côté", () => {
  const actions = readFileSync(join(process.cwd(), "src/today/actions.ts"), "utf8");
  assert.match(actions, /export async function setWorksStart\(/);
  assert.match(actions, /ecrireDebut\(supabase, kind, id, String\(day \?\? ""\), todayZurich\(\)\)/);
  assert.match(actions, /export async function effacerWorksStart\(kind: "devis" \| "envoi", id: string\)/);
  assert.match(actions, /ecrireDebut\(supabase, kind, id, null, todayZurich\(\)\)/);
});

test("« Annuler » après « Effacer » remet la date effacée, même passée de plus d'un mois ; la saisie ordinaire garde ses bornes", async () => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const ancienne = "2026-09-01";
  const t = { quotes: [{ id: Q, works_start_on: ancienne }] as Ligne[], offer_drafts: [] as Ligne[] };
  // Effacer : la date d'avant est lue ; le jeton la garde, avec la marque de la ligne laissée par cet effacement.
  assert.equal(await lireLeDebut(fausseBase(t), "devis", Q), ancienne);
  const efface = await ecrireDebut(fausseBase(t), "devis", Q, null, AUJOURDHUI);
  assert.ok("ok" in efface && efface.marque);
  const jeton = jetonDuDebutEfface({ kind: "devis", id: Q, day: ancienne, marque: efface.marque! });
  // La saisie ordinaire refuse cette date (plus d'un mois en arrière) ; la remise, par le jeton, la reprend telle quelle.
  assert.deepEqual(await ecrireDebut(fausseBase(t), "devis", Q, ancienne, AUJOURDHUI), { error: BORNES_DEBUT });
  const lu = lireJetonDuDebutEfface(jeton, "devis", Q);
  assert.deepEqual(lu, { day: ancienne, marque: efface.marque });
  const remis = await ecrireDebut(fausseBase(t), "devis", Q, lu!.day, AUJOURDHUI, { remise: true, marque: lu!.marque });
  assert.ok("ok" in remis);
  assert.equal(t.quotes[0].works_start_on, ancienne);
  // Le jeton ne vaut que pour cette affaire ; changé, il ne se lit pas ; sans marque, rien n'est remis.
  assert.equal(lireJetonDuDebutEfface(jeton, "envoi", Q), null);
  assert.equal(lireJetonDuDebutEfface(jeton, "devis", "55555555-5555-4555-8555-555555555555"), null);
  assert.equal(lireJetonDuDebutEfface(`${jeton.slice(0, -4)}AAAA`, "devis", Q), null);
  assert.deepEqual(await ecrireDebut(fausseBase(t), "devis", Q, ancienne, AUJOURDHUI, { remise: true }), { error: DATE_PLUS_REMISE });
  assert.match(DATE_PLUS_REMISE, /^[a-zà-ü][^:]*$/);
});

test("un ancien jeton ne remet rien : effacer A, poser B, effacer B, puis le jeton de A est refusé ; celui de B remet B", async () => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const t = { quotes: [{ id: Q, works_start_on: "2026-12-07" }] as Ligne[], offer_drafts: [] as Ligne[] };
  const effaceA = await ecrireDebut(fausseBase(t), "devis", Q, null, AUJOURDHUI);
  assert.ok("ok" in effaceA);
  const jetonA = lireJetonDuDebutEfface(jetonDuDebutEfface({ kind: "devis", id: Q, day: "2026-12-07", marque: effaceA.marque! }), "devis", Q)!;
  assert.ok("ok" in (await ecrireDebut(fausseBase(t), "devis", Q, "2026-12-14", AUJOURDHUI)));
  const effaceB = await ecrireDebut(fausseBase(t), "devis", Q, null, AUJOURDHUI);
  assert.ok("ok" in effaceB);
  assert.deepEqual(await ecrireDebut(fausseBase(t), "devis", Q, jetonA.day, AUJOURDHUI, { remise: true, marque: jetonA.marque }), {
    error: "la date a changé depuis l'effacement. Rien n'a été annulé.",
  });
  assert.equal(t.quotes[0].works_start_on, null);
  assert.ok("ok" in (await ecrireDebut(fausseBase(t), "devis", Q, "2026-12-14", AUJOURDHUI, { remise: true, marque: effaceB.marque! })));
  assert.equal(t.quotes[0].works_start_on, "2026-12-14");
  // Une date posée après l'effacement : le jeton de cet effacement ne l'écrase pas.
  const effaceC = await ecrireDebut(fausseBase(t), "devis", Q, null, AUJOURDHUI);
  assert.ok("ok" in effaceC);
  await ecrireDebut(fausseBase(t), "devis", Q, "2027-01-04", AUJOURDHUI);
  assert.ok("error" in (await ecrireDebut(fausseBase(t), "devis", Q, "2026-12-14", AUJOURDHUI, { remise: true, marque: effaceC.marque! })));
  assert.equal(t.quotes[0].works_start_on, "2027-01-04");
});

test("les actions : effacerWorksStart rend le jeton, remettreWorksStart ne prend la date que du jeton", () => {
  const actions = readFileSync(join(process.cwd(), "src/today/actions.ts"), "utf8");
  const effacer = actions.slice(actions.indexOf("export async function effacerWorksStart("), actions.indexOf("export async function remettreWorksStart("));
  assert.match(effacer, /annulation: jetonDuDebutEfface\(\{ kind, id, day: avant, marque: ecrit\.marque \}\)/);
  const remettre = actions.slice(actions.indexOf("export async function remettreWorksStart("), actions.indexOf("function revalider("));
  assert.match(remettre, /export async function remettreWorksStart\(kind: "devis" \| "envoi", id: string, annulation: string\)/);
  assert.match(remettre, /lireJetonDuDebutEfface\(annulation, kind, id\)/);
  assert.match(remettre, /\{ remise: true, marque: lu\.marque \}/);
  // setWorksStart n'a pas d'option de remise : sa saisie reste bornée.
  const saisie = actions.slice(actions.indexOf("export async function setWorksStart("), actions.indexOf("export async function effacerWorksStart("));
  assert.doesNotMatch(saisie, /remise/);
});
