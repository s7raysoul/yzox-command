import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BORNES_DEBUT, ecrireDebut, lireDebut } from "./debut-travaux";
import { buildAgendaEvents } from "@/agenda/events";
import { buildIcs } from "@/agenda/ics";

// Le début des travaux : posé, ou effacé ; une fausse base en mémoire, aucune base réelle.

const Q = "44444444-4444-4444-8444-444444444444";
const AUJOURDHUI = "2026-11-17";
type Ligne = Record<string, unknown>;

function fausseBase(tables: Record<string, Ligne[]>) {
  return {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const b: Record<string, unknown> = {
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        select: () => b,
        then: (r: (x: unknown) => unknown) => {
          const v = (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
          if (valeurs) for (const l of v) Object.assign(l, valeurs);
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
  assert.deepEqual(await ecrireDebut(fausseBase(t), "devis", Q, null, AUJOURDHUI), { ok: true });
  assert.equal(t.quotes[0].works_start_on, null);
  assert.deepEqual(await ecrireDebut(fausseBase(t), "envoi", Q, null, AUJOURDHUI), { ok: true });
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
