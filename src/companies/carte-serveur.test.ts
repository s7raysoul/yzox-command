import assert from "node:assert/strict";
import { test } from "node:test";
import { enregistrerCarte, etatCarte } from "./carte-serveur";

// La carte de l'entreprise enregistrée (lot 4), avec un faux client : aucune base. Coordonnées inventées, « [Essai] ».

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b1";
const C = "00000000-0000-4000-8000-0000000000c1";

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
        // « c.is.null,c.eq. » seulement (le champ encore vide).
        or: (expr: string) => {
          const c = expr.split(".")[0];
          filtres.push((l) => l[c] == null || l[c] === "");
          return b;
        },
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

test("carte : « les mêmes pour toutes mes entreprises » remplit seulement les champs vides des autres, jamais d'écrasement", async () => {
  const c = { ...entreprise(C, "[Essai] C"), signatory_name: "[Essai] Paul Propre", phone: "021 111 11 11" };
  const { client, ecritures } = fauxClient([entreprise(A, "[Essai] A"), entreprise(B, "[Essai] B"), c]);
  const r = await enregistrerCarte(client, A, { signatory_name: "[Essai] Jean Exemple", signatory_role: "Directeur", phone: "", email: "a@example.invalid" }, { memePourToutes: true });
  assert.equal(r.error, undefined);
  // A : sa carte telle que saisie (le téléphone vide est effacé chez A seulement).
  assert.deepEqual(ecritures[0].ids, [A]);
  // B (tout vide) : signataire et fonction ; C : sa fonction seulement, son signataire et son téléphone restent les siens.
  assert.deepEqual(ecritures.slice(1), [
    { table: "companies", valeurs: { signatory_name: "[Essai] Jean Exemple", signatory_role: "Directeur" }, ids: [B] },
    { table: "companies", valeurs: { signatory_role: "Directeur" }, ids: [C] },
  ]);
  assert.equal(c.signatory_name, "[Essai] Paul Propre");
  assert.equal(c.phone, "021 111 11 11", "une saisie vide n'efface rien chez les autres");
  assert.match(r.message ?? "", /Aussi pour \[Essai\] B \(vide jusque-là\) : le signataire et la fonction du signataire\./);
  assert.match(r.message ?? "", /Aussi pour \[Essai\] C \(vide jusque-là\) : la fonction du signataire\./);
});

test("carte : « les mêmes pour toutes » avec seulement des valeurs vides ne touche aucune autre entreprise", async () => {
  const b = { ...entreprise(B, "[Essai] B"), phone: "021 222 22 22" };
  const { client, ecritures } = fauxClient([entreprise(A, "[Essai] A"), b]);
  await enregistrerCarte(client, A, { phone: "", signatory_name: "" }, { memePourToutes: true });
  assert.deepEqual(ecritures.map((e) => e.ids), [[A]]);
  assert.equal(b.phone, "021 222 22 22");
});

test("carte refusée : rien n'est écrit ; état de la carte d'après manquesFiche", async () => {
  const { client, ecritures } = fauxClient([entreprise(A, "[Essai] A")]);
  assert.equal((await enregistrerCarte(client, A, { email: "pas une adresse" })).error, "L'adresse e-mail n'est pas valide.");
  assert.equal((await enregistrerCarte(client, "x", { phone: "1" })).error, "Entreprise introuvable.");
  assert.deepEqual(ecritures, []);
  const e = await etatCarte(client, A);
  assert.deepEqual([e?.complete, e?.manquesFiche], [false, ["signataire", "telephone", "email", "localite"]]);
});
