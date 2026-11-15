import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { chercher, lireChiffresDuJour, lireRail, rechercheValable } from "./lecture";

// Faux client : enregistre l'appel (fonction, arguments, filtres) et rend la réponse donnée, comme le constructeur de
// requêtes de supabase-js (méthodes chaînées, puis await).
function fauxClient(reponse: { data: unknown; error: { message: string } | null }) {
  const appels: { fn: string; args: Record<string, unknown>; chaine: [string, ...unknown[]][] }[] = [];
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      const appel = { fn, args, chaine: [] as [string, ...unknown[]][] };
      appels.push(appel);
      const builder = {
        eq: (...a: unknown[]) => (appel.chaine.push(["eq", ...a]), builder),
        order: (...a: unknown[]) => (appel.chaine.push(["order", ...a]), builder),
        limit: (...a: unknown[]) => (appel.chaine.push(["limit", ...a]), builder),
        then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(reponse).then(resolve, reject),
      };
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, appels };
}

const LIGNE = {
  cle: "q:00000000-0000-4000-8000-0000000000b8",
  project_id: null,
  quote_id: "00000000-0000-4000-8000-0000000000b8",
  etape: "devis",
  hors_rail: null,
  rang: 4,
  sous_etat: "a_completer",
  blocage: "prix_manquant",
  company_ids: ["43b4f305-ae08-484f-b27f-cfa132c132b6"],
  sorte: "devis_plans",
  canton: null,
  commune: null,
  titre: "Nouveaux balcons",
  architecte: null,
  client: "Jean-Pierre Kuntzer",
  echeance_type: null,
  echeance_on: null,
  echeance_at: null,
  inquiry_end: null,
  offer_deadline: null,
  questions_on: null,
  relance_on: null,
  sent_via: null,
  entre_le: "2026-10-31T09:00:00+00:00",
  trous: 0,
  prix_manquants: 1,
  liasse_regle: null,
  tri: null,
  a_rendre: false,
  a_relire: false,
  en_attente_infos: false,
  devis_a_envoyer: true,
  relance_a_faire: false,
};

test("lireRail : jour, choix d'entreprises, filtre de la liste, ordre et limite", async () => {
  const { client, appels } = fauxClient({ data: [LIGNE], error: null });
  const lignes = await lireRail(client, { aujourdhui: "2026-11-15", entreprises: ["43b4f305-ae08-484f-b27f-cfa132c132b6"], liste: "devis_a_envoyer", limite: 20 });
  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].client, "Jean-Pierre Kuntzer");
  assert.equal(lignes[0].devisAEnvoyer, true);
  assert.equal(appels[0].fn, "chantiers_rail");
  assert.deepEqual(appels[0].args, { p_today: "2026-11-15", p_companies: ["43b4f305-ae08-484f-b27f-cfa132c132b6"] });
  assert.deepEqual(appels[0].chaine[0], ["eq", "devis_a_envoyer", true]);
  assert.deepEqual(appels[0].chaine.at(-1), ["limit", 20]);
});

test("lireRail : toutes les entreprises (choix vide ou nul) et aucune liste", async () => {
  const { client, appels } = fauxClient({ data: [], error: null });
  await lireRail(client, { aujourdhui: "2026-11-15", entreprises: [] });
  await lireRail(client, { aujourdhui: "2026-11-15", entreprises: null });
  assert.equal(appels[0].args.p_companies, undefined);
  assert.equal(appels[1].args.p_companies, undefined);
  assert.ok(!appels[0].chaine.some(([m]) => m === "eq" || m === "limit"));
});

test("lireRail et lireChiffresDuJour : une erreur de la base se dit", async () => {
  const { client } = fauxClient({ data: null, error: { message: "permission denied" } });
  await assert.rejects(lireRail(client), /Lecture des chantiers impossible : permission denied/);
  await assert.rejects(lireChiffresDuJour(client), /Lecture des nombres du jour impossible/);
});

test("lireChiffresDuJour : la réponse est vérifiée", async () => {
  const { client, appels } = fauxClient({ data: { a_trier: 1 }, error: null });
  await assert.rejects(lireChiffresDuJour(client, { aujourdhui: "2026-11-15" }), /manquant/);
  assert.equal(appels[0].fn, "chantiers_chiffres");
});

test("chercher : rangé par famille, texte trop court sans aller-retour", async () => {
  const { client, appels } = fauxClient({
    data: [
      { famille: "client", id: "a", project_id: null, titre: "Jean-Pierre Kuntzer", detail: "2525 Le Landeron · 1 devis", sorte: null, canton: null, quand: "2026-10-31", company_ids: ["x"] },
      { famille: "devis", id: "b", project_id: "p", titre: "Nouveaux balcons", detail: "2026-001", sorte: "done", canton: null, quand: "2026-10-31", company_ids: ["x"] },
      { famille: "inconnue", id: "c", project_id: null, titre: "?", detail: null, sorte: null, canton: null, quand: null, company_ids: null },
    ],
    error: null,
  });
  const r = await chercher(client, "kuntzer", 3);
  assert.deepEqual(Object.keys(r), ["chantier", "architecte", "client", "lettre", "devis"]);
  assert.equal(r.client[0].titre, "Jean-Pierre Kuntzer");
  assert.equal(r.devis[0].projectId, "p");
  assert.deepEqual(appels[0].args, { p_q: "kuntzer", p_limite: 3 });

  const vide = await chercher(client, " k ");
  assert.equal(appels.length, 1, "pas d'aller-retour pour un caractère");
  assert.ok(Object.values(vide).every((l) => l.length === 0));
});

test("rechercheValable : deux caractères au moins, hors espaces", () => {
  assert.equal(rechercheValable("ab"), true);
  assert.equal(rechercheValable(" a "), false);
  assert.equal(rechercheValable(""), false);
});
