import assert from "node:assert/strict";
import { test } from "node:test";
import { PLACEHOLDER_RE } from "./holes";
import { remplirUnTrou } from "./trou";

// « Trou par trou » (fillHole) avec un faux client : tout crochet que la base rend se remplit (lot 4, tout crochet compte).

type Ligne = Record<string, unknown>;
const SIGNATURE = "Madame, Monsieur,\n\nNous avons vu votre projet de villa.\n\nMeilleures salutations\n\n[Nom du signataire]\n[Fonction]\n[Téléphone]";

function fauxClient(lettre: Ligne) {
  return {
    rpc: async () => ({ data: [...String((lettre.content as { email_body: string }).email_body).matchAll(new RegExp(PLACEHOLDER_RE.source, PLACEHOLDER_RE.flags))], error: null }),
    from() {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const b = {
        select: () => b,
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        maybeSingle: async () => ({ data: filtres.every((f) => f(lettre)) ? { ...lettre } : null, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const vise = filtres.every((f) => f(lettre));
          if (valeurs && vise) Object.assign(lettre, valeurs, { updated_at: `${lettre.updated_at}+` });
          return Promise.resolve({ data: vise ? [{ id: lettre.id }] : [], error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
}

const D = "00000000-0000-4000-8000-0000000000d1";
const lettre = (): Ligne => ({ id: D, project_id: "p1", company_id: "c1", status: "brouillon", updated_at: "t1", content: { email_subject: "Villa", email_body: SIGNATURE, cover_letter: "" } });

test("trou par trou : « [Nom du signataire] », « [Fonction] », « [Téléphone] » se remplissent comme « [à compléter : … ] »", async () => {
  const l = lettre();
  for (const [rang, jeton, valeur] of [
    [1, "[Nom du signataire]", "Jean Essai"],
    [1, "[Fonction]", "Directeur"],
    [1, "[Téléphone]", "026 000 00 00"],
  ] as const) {
    const r = await remplirUnTrou(fauxClient(l), D, { champ: "email_body", indice: null, rang, jeton }, valeur);
    assert.equal(r.error, undefined, jeton);
  }
  assert.ok(String((l.content as { email_body: string }).email_body).endsWith("Meilleures salutations\n\nJean Essai\nDirecteur\n026 000 00 00"));
  // Plus aucun passage.
  assert.equal([...String((l.content as { email_body: string }).email_body).matchAll(new RegExp(PLACEHOLDER_RE.source, PLACEHOLDER_RE.flags))].length, 0);
});

test("trou par trou : ce qui n'est pas un passage, ou une réponse qui en est un, est refusé", async () => {
  const l = lettre();
  assert.deepEqual(await remplirUnTrou(fauxClient(l), D, { champ: "email_body", indice: null, rang: 1, jeton: "Nom du signataire" }, "x"), { error: "Trou introuvable : rechargez la page." });
  assert.deepEqual(await remplirUnTrou(fauxClient(l), D, { champ: "email_body", indice: null, rang: 1, jeton: "[1]" }, "x"), { error: "Trou introuvable : rechargez la page." }, "une référence chiffrée n'est pas un passage");
  assert.deepEqual(await remplirUnTrou(fauxClient(l), D, { champ: "email_body", indice: null, rang: 1, jeton: "[Nom du signataire]" }, "[Signataire]"), { error: "Écrivez la réponse, pas un nouveau trou." });
  assert.deepEqual(await remplirUnTrou(fauxClient(l), D, { champ: "email_body", indice: null, rang: 2, jeton: "[Nom du signataire]" }, "Jean"), { error: "Ce trou a changé entre-temps : rechargez la page." });
});
