import assert from "node:assert/strict";
import { test } from "node:test";
import { nettoyerFichiersOrphelins } from "./fichiers-orphelins";

// Le rattrapage du matin retire les fichiers d'une entreprise qui n'existe plus ; faux dépôts en mémoire, rien n'est supprimé.

const VIVANTE = "11111111-1111-4111-8111-111111111111";
const PARTIE = "22222222-2222-4222-8222-222222222222";

function admin({ entreprisesIllisibles = false } = {}) {
  const fichiers: Record<string, string[]> = {
    documents: [`${VIVANTE}/a1/attestation.pdf`, `${PARTIE}/b1/attestation.pdf`, `${PARTIE}/b2/rc.pdf`, "pas-une-entreprise/x.pdf"],
    logos: [`${VIVANTE}/l.png`, `${PARTIE}/l.png`],
  };
  const retires: string[] = [];
  const client = {
    from: () => ({ select: async () => (entreprisesIllisibles ? { data: null, error: { message: "coupé" } } : { data: [{ id: VIVANTE }], error: null }) }),
    storage: {
      from: (depot: string) => ({
        list: async (dossier: string) => {
          const prefixe = dossier ? `${dossier}/` : "";
          const dessous = fichiers[depot].filter((f) => f.startsWith(prefixe)).map((f) => f.slice(prefixe.length));
          const noms = [...new Set(dessous.map((d) => d.split("/")[0]))];
          return { data: noms.map((n) => ({ name: n, id: dessous.includes(n) ? `id-${n}` : null })), error: null };
        },
        remove: async (chemins: string[]) => {
          retires.push(...chemins.map((c) => `${depot}:${c}`));
          return { data: chemins.map((name) => ({ name })), error: null };
        },
      }),
    },
  } as never;
  return { client, retires };
}

test("rattrapage du matin : les fichiers d'une entreprise supprimée partent ; jamais ceux d'une entreprise qui existe", async () => {
  const { client, retires } = admin();
  assert.deepEqual(await nettoyerFichiersOrphelins(client), { dossiers: 2, supprimes: 3, restes: 0 });
  assert.deepEqual(retires.sort(), [`documents:${PARTIE}/b1/attestation.pdf`, `documents:${PARTIE}/b2/rc.pdf`, `logos:${PARTIE}/l.png`].sort());
});

test("rattrapage du matin : sans la liste des entreprises, rien n'est touché", async () => {
  const { client, retires } = admin({ entreprisesIllisibles: true });
  await assert.rejects(nettoyerFichiersOrphelins(client), /entreprises illisibles/);
  assert.deepEqual(retires, []);
});
