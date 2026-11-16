import assert from "node:assert/strict";
import { test } from "node:test";
import { enregistrerCarte, etatCarte } from "./carte-serveur";

// La carte de l'entreprise enregistrée (lot 4), avec un faux client : aucune base. Coordonnées inventées, « [Essai] ».

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b1";

function fauxClient(companies: Record<string, unknown>[]) {
  const ecritures: { table: string; valeurs: Record<string, unknown>; ids: unknown[] }[] = [];
  const client = {
    rpc: async () => ({ data: [], error: null }),
    from(table: string) {
      const filtres: ((l: Record<string, unknown>) => boolean)[] = [];
      let valeurs: Record<string, unknown> | null = null;
      const lignes = () => (table === "companies" ? companies : []);
      const b = {
        select: () => b,
        order: () => b,
        update: (v: Record<string, unknown>) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => l[k] !== v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        is: () => b,
        maybeSingle: async () => ({ data: lignes().find((l) => filtres.every((f) => f(l))) ?? null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => {
          const vises = lignes().filter((l) => filtres.every((f) => f(l)));
          if (valeurs) {
            ecritures.push({ table, valeurs, ids: vises.map((l) => l.id) });
            for (const l of vises) Object.assign(l, valeurs);
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  } as never;
  return { client, ecritures };
}

const entreprise = (id: string, nom: string) => ({
  id,
  name: nom,
  is_active: true,
  legal_name: null,
  address: null,
  base_locality: null,
  base_east: null,
  phone: null,
  email: null,
  signatory_name: null,
  signatory_role: null,
  signature: null,
  activity_description: null,
  cfc_codes: [],
  website: null,
});

test("carte : les champs reçus seulement ; la localité de base vide prend « NPA localité », située ; ce qui manque est rendu", async () => {
  const { client, ecritures } = fauxClient([entreprise(A, "[Essai] A"), entreprise(B, "[Essai] B")]);
  const situe = async () => ({ east: 2578000, north: 1183000, label: "Fribourg" });
  const r = await enregistrerCarte(client, A, { legal_name: "[Essai] A SA", address: "Rue de l'Essai 3", npa_localite: "1700 Fribourg", phone: "026 000 00 00" }, { geocoder: situe as never });
  assert.equal(r.error, undefined);
  assert.deepEqual(ecritures[0], {
    table: "companies",
    valeurs: { legal_name: "[Essai] A SA", phone: "026 000 00 00", address: "Rue de l'Essai 3\n1700 Fribourg", base_locality: "Fribourg", base_east: 2578000, base_north: 1183000, base_label: "Fribourg" },
    ids: [A],
  });
  assert.equal(ecritures.length, 1, "les autres entreprises ne bougent pas");
  assert.deepEqual(r.manques.find((m) => m.companyId === A)?.manques, ["email", "signatory_name", "signatory_role"]);
  assert.match(r.message ?? "", /^Carte enregistrée\. Il manque encore 3 informations\.$/);
});

test("carte : « les mêmes pour toutes mes entreprises » recopie seulement le signataire, sa fonction et le téléphone", async () => {
  const { client, ecritures } = fauxClient([entreprise(A, "[Essai] A"), entreprise(B, "[Essai] B")]);
  await enregistrerCarte(client, A, { signatory_name: "[Essai] Jean Exemple", signatory_role: "Directeur", email: "a@example.invalid" }, { memePourToutes: true });
  assert.deepEqual(ecritures[1], { table: "companies", valeurs: { signatory_name: "[Essai] Jean Exemple", signatory_role: "Directeur" }, ids: [B] });
  assert.equal(ecritures.length, 2, "l'e-mail reste celui de A");
});

test("carte refusée : rien n'est écrit ; état de la carte d'après manquesFiche", async () => {
  const { client, ecritures } = fauxClient([entreprise(A, "[Essai] A")]);
  assert.equal((await enregistrerCarte(client, A, { email: "pas une adresse" })).error, "L'adresse e-mail n'est pas valide.");
  assert.equal((await enregistrerCarte(client, "x", { phone: "1" })).error, "Entreprise introuvable.");
  assert.deepEqual(ecritures, []);
  const e = await etatCarte(client, A);
  assert.deepEqual([e?.complete, e?.manquesFiche], [false, ["signataire", "telephone", "email", "localite"]]);
});
