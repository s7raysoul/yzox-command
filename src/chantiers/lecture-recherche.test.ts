import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { chercherPour, lireChantiers, lireCommune, rangerResultats } from "./lecture-recherche";

// Lectures de la migration 20261117300000 : la recherche par entreprise avec ses totaux, plusieurs chantiers d'un coup, la
// liste d'une commune. Faux client : chaque appel rend la réponse suivante, et l'appel est noté.

function fauxClient(reponses: { data: unknown; error: { message: string; code?: string } | null }[]) {
  const appels: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      appels.push({ fn, args });
      return Promise.resolve(reponses.shift() ?? { data: null, error: { message: "plus de réponse" } });
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, appels };
}

const E1 = "00000000-0000-4000-8000-0000000000e1";
const P1 = "00000000-0000-4000-8000-0000000000a1";
const P2 = "00000000-0000-4000-8000-0000000000a2";

function ligne(projet: string, etape: string) {
  return {
    cle: `p:${projet}`,
    project_id: projet,
    quote_id: null,
    etape,
    hors_rail: null,
    rang: 1,
    sous_etat: null,
    blocage: null,
    company_ids: [E1],
    sorte: "enquete",
    canton: "NE",
    commune: "Cressier",
    titre: "[Essai] Villa",
    architecte: null,
    client: null,
    echeance_type: null,
    echeance_on: null,
    echeance_at: null,
    inquiry_end: null,
    offer_deadline: null,
    questions_on: null,
    relance_on: null,
    sent_via: null,
    entre_le: "2026-11-01T09:00:00+00:00",
    trous: 0,
    prix_manquants: 0,
    liasse_regle: null,
    tri: null,
    a_rendre: false,
    a_relire: false,
    questions_a_envoyer: false,
    en_attente_infos: false,
    devis_a_envoyer: false,
    devis_a_completer: false,
    relance_a_faire: false,
    listes: [etape],
  };
}

const brut = (famille: string, id: string, total: number, plus: Record<string, unknown> = {}) => ({
  famille,
  id,
  project_id: null,
  titre: "x",
  detail: null,
  sorte: null,
  canton: null,
  quand: null,
  company_ids: null,
  commune: null,
  total,
  ...plus,
});

test("la recherche passe l'entreprise choisie à la base et rend le total de chaque famille (« 20 sur 57 »)", async () => {
  const { client, appels } = fauxClient([
    { data: [brut("chantier", "c1", 57, { commune: " Cressier ", canton: "NE" }), brut("devis", "d1", 1, { company_ids: [E1] })], error: null },
  ]);
  const r = await chercherPour(client, "cressier", 20, [E1]);
  assert.deepEqual(appels[0].args, { p_q: "cressier", p_limite: 20, p_companies: [E1] });
  assert.equal(r.chantier.total, 57);
  assert.equal(r.chantier.lignes[0].commune, "Cressier");
  assert.equal(r.devis.total, 1);
  assert.deepEqual(r.client, { lignes: [], total: 0 });
  // Toutes : la base reçoit « pas de filtre ».
  const toutes = fauxClient([{ data: [], error: null }]);
  await chercherPour(toutes.client, "cressier", 6, null);
  assert.equal(toutes.appels[0].args.p_companies, undefined);
  // Trop court : aucun aller-retour.
  const court = fauxClient([]);
  await chercherPour(court.client, "c", 6, null);
  assert.equal(court.appels.length, 0);
});

test("un total absent ou plus petit que les lignes rendues lève une erreur (jamais un nombre inventé)", () => {
  assert.throws(() => rangerResultats([brut("devis", "d1", 0)]), /incohérent/);
  assert.throws(() => rangerResultats([{ ...brut("devis", "d1", 1), total: null }]), /total manquant/);
});

test("plusieurs chantiers en deux lectures : l'entreprise choisie, puis toutes pour ceux qui lui manquent", async () => {
  const { client, appels } = fauxClient([
    { data: { lignes: [ligne(P1, "garde")] }, error: null },
    { data: { lignes: [ligne(P2, "devis")] }, error: null },
  ]);
  const lus = await lireChantiers(client, [P1, P2, P1], [E1]);
  assert.equal(appels.length, 2);
  assert.deepEqual(appels[0].args, { p_companies: [E1], p_cles: [`p:${P1}`, `p:${P2}`], p_chiffres: false });
  assert.deepEqual(appels[1].args, { p_companies: undefined, p_cles: [`p:${P2}`], p_chiffres: false });
  assert.equal(lus.get(P1)?.horsChoix, false);
  assert.equal(lus.get(P1)?.ligne.etape, "garde");
  assert.equal(lus.get(P2)?.horsChoix, true);
  // Toutes : une seule lecture.
  const toutes = fauxClient([{ data: { lignes: [ligne(P1, "nouveau")] }, error: null }]);
  await lireChantiers(toutes.client, [P1, P2], null);
  assert.equal(toutes.appels.length, 1);
});

test("plus de 100 chantiers se lisent par paquets de 100 ; aucun chantier, aucune lecture", async () => {
  const ids = Array.from({ length: 150 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  const { client, appels } = fauxClient([
    { data: { lignes: [] }, error: null },
    { data: { lignes: [] }, error: null },
  ]);
  await lireChantiers(client, ids, null);
  assert.deepEqual(appels.map((a) => (a.args.p_cles as string[]).length), [100, 50]);
  const vide = fauxClient([]);
  assert.equal((await lireChantiers(vide.client, [], [E1])).size, 0);
  assert.equal(vide.appels.length, 0);
});

test("la liste d'une commune : la commune et le canton ensemble, le total, les avis connus ; une réponse coupée lève une erreur", async () => {
  const { client, appels } = fauxClient([
    { data: { jour: "2026-11-17", total: 2, suite: false, lignes: [ligne(P1, "nouveau"), ligne(P2, "garde")], commune: { commune: "Cressier", canton: "NE", chantiers: 5 } }, error: null },
  ]);
  const page = await lireCommune(client, { entreprises: [E1], commune: "Cressier", canton: "NE" });
  assert.equal(appels[0].args.p_commune, "Cressier");
  assert.equal(appels[0].args.p_canton, "NE");
  assert.equal(page.total, 2);
  assert.equal(page.chantiersConnus, 5);
  assert.equal(page.lignes.length, 2);
  const coupee = fauxClient([
    { data: { jour: "2026-11-17", total: 3, suite: false, lignes: [ligne(P1, "nouveau")], commune: { chantiers: 3 } }, error: null },
  ]);
  await assert.rejects(lireCommune(coupee.client, { commune: "Cressier", canton: "NE" }), /coupée/);
});

test("la commune garde le type pour la suite et distingue une ancienne clé d'une panne", async () => {
  const { client, appels } = fauxClient([
    { data: { jour: "2027-01-01", total: 51, premier_rang: 51, suite: false, lignes: [ligne(P2, "garde")], commune: { chantiers: 51, termines: 0 } }, error: null },
    { data: null, error: { message: "clé d'une autre liste", code: "22023" } },
    { data: null, error: { message: "base occupée", code: "YZ503" } },
  ]);
  const options = { entreprises: [E1], type: "enquete", commune: "Cressier", canton: "NE", limite: 50, apresCle: "k1" } as const;
  const page = await lireCommune(client, options);
  assert.equal(page.total, 51);
  assert.equal(page.premierRang, 51);
  assert.equal(page.lignes.length, 1);
  assert.equal(appels.length, 1);
  assert.equal(appels[0].args.p_sorte, "enquete");
  assert.equal(appels[0].args.p_apres_cle, "k1");
  await assert.rejects(lireCommune(client, options), { cleRefusee: true, code: "22023" });
  await assert.rejects(lireCommune(client, options), { cleRefusee: false, code: "YZ503" });
});

test("la liste d'une commune montre tout : les avis terminés sans décision viennent à part, comptés par la base", async () => {
  const termine = { ...ligne(P2, "nouveau"), etape: null, hors_rail: "termine", sous_etat: "termine", rang: 0, listes: [], company_ids: [] };
  const { client } = fauxClient([
    { data: { jour: "2026-11-17", total: 2, suite: false, lignes: [ligne(P1, "garde"), termine], commune: { commune: "Fribourg", canton: "FR", chantiers: 2, termines: 1 } }, error: null },
  ]);
  const page = await lireCommune(client, { commune: "Fribourg", canton: "FR" });
  assert.deepEqual(page.lignes.map((l) => l.projectId), [P1]);
  assert.deepEqual(page.termines.map((l) => l.projectId), [P2]);
  assert.equal(page.termines[0].sousEtat, "termine");
  assert.equal(page.termines[0].etape, null);
  assert.equal(page.nombreTermines, 1);
  assert.equal(page.total, 2);
  // Plus de lignes « termine » que la base n'en annonce : erreur, jamais un nombre faux.
  const faux = fauxClient([
    { data: { jour: "2026-11-17", total: 1, suite: false, lignes: [termine], commune: { chantiers: 1, termines: 0 } }, error: null },
  ]);
  await assert.rejects(lireCommune(faux.client, { commune: "Fribourg", canton: "FR" }), /incohérents/);
});

test("recherche : un devis sans chantier indiqué ne redit pas le client (« M. Dupont / 2026-001 »)", async () => {
  const { ligneDeDevis, rangerResultats } = await import("./lecture-recherche");
  assert.deepEqual(ligneDeDevis("[Essai] M. Dupont", "2026-001 · [Essai] M. Dupont"), { titre: "[Essai] M. Dupont", detail: "2026-001" });
  assert.deepEqual(ligneDeDevis("Villa Dupont, Pully", "2026-001 · [Essai] M. Dupont"), { titre: "Villa Dupont, Pully", detail: "2026-001 · [Essai] M. Dupont" });
  assert.deepEqual(ligneDeDevis("Balcons", "2026-002"), { titre: "Balcons", detail: "2026-002" });
  const g = rangerResultats([{ famille: "devis", id: "q1", project_id: null, titre: "[Essai] M. Dupont", detail: "2026-001 · [Essai] M. Dupont", sorte: "done", canton: null, quand: "2026-11-17", company_ids: ["c1"], commune: null, total: 1 }]);
  assert.deepEqual([g.devis.lignes[0].titre, g.devis.lignes[0].detail], ["[Essai] M. Dupont", "2026-001"]);
});
