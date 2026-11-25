import assert from "node:assert/strict";
import { test } from "node:test";
import { REMPLACEMENT_IMPOSSIBLE, REMPLACEMENT_NON_CONFIRME, importPriceFile } from "./library";

// « Remplacer » la bibliothèque de prix (contrôle externe, 26.11.2026) : en une transaction par la fonction SQL
// bibliotheque_remplacer, et l'import d'avant (suppression puis paquets de 500) seulement si la base n'a pas encore la
// fonction. Faux client en mémoire : aucune base, aucun réseau, aucun prix réel.

type Ligne = Record<string, unknown>;
type Erreur = { code?: string; message: string } | null;

const ENTREPRISE = "00000000-0000-4000-8000-0000000000e1";
const CHEMIN = `prix/${ENTREPRISE}/00000000-0000-4000-8000-0000000000f1/liste.csv`;
const CSV = "CFC;Désignation;Unité;Prix unitaire;Notes\n281;[Essai] Chape;m2;45.50;[Essai]\n;[Essai] Divers;;12;\n";

function faux({ rpc, insertion }: { rpc: () => { data: unknown; error: Erreur }; insertion?: (n: number) => Erreur }) {
  const journal: string[] = [];
  const appels: { nom: string; args: Ligne }[] = [];
  const fichiers: Record<string, Uint8Array> = { [CHEMIN]: new TextEncoder().encode(CSV) };
  let paquets = 0;
  const seau = {
    download: async (p: string) => (fichiers[p] ? { data: new Blob([fichiers[p] as BlobPart]), error: null } : { data: null, error: { message: "absent" } }),
    remove: async (ps: string[]) => {
      const partis = ps.filter((p) => p in fichiers);
      partis.forEach((p) => delete fichiers[p]);
      return { data: partis.map((name) => ({ name })), error: null };
    },
  };
  const db = {
    rpc: async (nom: string, args: Ligne) => {
      appels.push({ nom, args });
      journal.push(`rpc ${nom}`);
      return rpc();
    },
    from: (table: string) => ({
      delete: () => ({
        eq: async () => {
          journal.push(`delete ${table}`);
          return { error: null };
        },
      }),
      insert: async (lignes: Ligne[]) => {
        journal.push(`insert ${table} ${lignes.length}`);
        return { error: insertion?.(++paquets) ?? null };
      },
    }),
  };
  const admin = { storage: { from: () => seau } };
  return { db, admin, journal, appels, fichiers };
}

async function importer(f: ReturnType<typeof faux>) {
  // Le faux client n'a que ce que l'import utilise.
  type Client = Parameters<typeof importPriceFile>[0];
  return importPriceFile(f.db as unknown as Client, f.admin as unknown as Client, { companyId: ENTREPRISE, path: CHEMIN, replace: true });
}

test("Remplacer : une seule écriture, la fonction de la base, avec les lignes lues ; rien d'autre n'est supprimé ni inséré", async () => {
  const f = faux({ rpc: () => ({ data: 2, error: null }) });
  const r = await importer(f);
  assert.deepEqual(r, { message: "2 lignes importées (bibliothèque remplacée)." });
  assert.deepEqual(f.journal, ["rpc bibliotheque_remplacer"]);
  assert.deepEqual(f.appels[0].args, {
    p_company: ENTREPRISE,
    p_lignes: [
      { cfc: "281", designation: "[Essai] Chape", unit: "m2", unit_price: 45.5, notes: "[Essai]" },
      { cfc: null, designation: "[Essai] Divers", unit: null, unit_price: 12, notes: null },
    ],
  });
  assert.deepEqual(Object.keys(f.fichiers), [], "le dépôt est retiré du stockage");
});

test("Remplacer : la base refuse (coupure, base occupée, ligne refusée) : les prix d'avant restent, rien n'est supprimé", async () => {
  for (const error of [
    { code: "57014", message: "canceling statement due to statement timeout" },
    { code: "22023", message: "Ligne 2 de la liste invalide : rien n'a été remplacé." },
    { code: "42501", message: "Réservé à l'équipe." },
    { code: "PGRST301", message: "JWT expired" },
  ]) {
    const f = faux({ rpc: () => ({ data: null, error }) });
    const r = await importer(f);
    assert.deepEqual(r, { error: REMPLACEMENT_IMPOSSIBLE }, error.message);
    assert.equal(r.error, "Remplacement impossible : vos prix d'avant sont toujours là.");
    assert.deepEqual(f.journal, ["rpc bibliotheque_remplacer"], "ni suppression ni paquet après le refus");
    assert.deepEqual(Object.keys(f.fichiers), [], "le dépôt est retiré du stockage");
  }
});

test("Remplacer, réponse perdue (réseau, passerelle : erreur sans code) : on ne prétend pas que les prix d'avant sont là", async () => {
  // Comme postgrest-js quand fetch échoue : code vide.
  const f = faux({ rpc: () => ({ data: null, error: { code: "", message: "TypeError: fetch failed" } }) });
  const r = await importer(f);
  assert.deepEqual(r, { error: REMPLACEMENT_NON_CONFIRME });
  assert.equal(r.error, "Remplacement non confirmé (connexion coupée) : rechargez la page pour voir les prix en place.");
  assert.deepEqual(f.journal, ["rpc bibliotheque_remplacer"], "ni suppression ni paquet");
});

test("Remplacer, base sans la fonction (PGRST202 ou 42883, avant la migration) : l'import d'avant, suppression puis paquets", async () => {
  for (const code of ["PGRST202", "42883"]) {
    const f = faux({ rpc: () => ({ data: null, error: { code, message: "fonction introuvable" } }) });
    const r = await importer(f);
    assert.deepEqual(r, { message: "2 lignes importées (bibliothèque remplacée)." }, code);
    assert.deepEqual(f.journal, ["rpc bibliotheque_remplacer", "delete price_items", "insert price_items 2"], code);
  }
  // Dans ce repli seulement, le comportement d'aujourd'hui, échec d'un paquet compris.
  const f = faux({ rpc: () => ({ data: null, error: { code: "PGRST202", message: "fonction introuvable" } }), insertion: () => ({ message: "refus" }) });
  assert.deepEqual(await importer(f), { error: "Import interrompu : 0 lignes importées sur 2." });
});
