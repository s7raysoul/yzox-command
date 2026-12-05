import assert from "node:assert/strict";
import { test } from "node:test";
import { debutDuMoisAZurich, resteDuMois } from "./plafond";

// Ce qui reste du plafond ce mois, par une lecture légère (troisième relecture). La base est remplacée.

test("début du mois à l'heure de Zurich : minuit du 1er, en hiver comme en été", () => {
  assert.equal(debutDuMoisAZurich(new Date("2026-12-04T10:00:00Z")).toISOString(), "2026-11-30T23:00:00.000Z");
  assert.equal(debutDuMoisAZurich(new Date("2026-07-15T10:00:00Z")).toISOString(), "2026-06-30T22:00:00.000Z");
  // Le 1er à 0 h 30 à Zurich est déjà le nouveau mois.
  assert.equal(debutDuMoisAZurich(new Date("2026-11-30T23:30:00Z")).toISOString(), "2026-11-30T23:00:00.000Z");
});

test("reste du mois : seules les lignes qui coûtent (soldées payantes, réservations en cours), jamais négatif", async () => {
  const vues: string[] = [];
  const faux = (lignes: { cout_usd: number }[] | null) =>
    ({
      from: (t: string) => ({
        select: () => ({
          gte: (_c: string, v: string) => {
            vues.push(`${t}>=${v}`);
            return {
              gt: (c: string, n: number) => {
                vues.push(`${c}>${n}`);
                return { limit: async (l: number) => (vues.push(`limit ${l}`), lignes ? { data: lignes, error: null } : { data: null, error: { message: "x" } }) };
              },
            };
          },
        }),
      }),
    }) as never;
  assert.equal(await resteDuMois(faux([{ cout_usd: 0.29 }, { cout_usd: 2.484 }]), 5, new Date("2026-12-04T10:00:00Z")), 2.226);
  assert.deepEqual(vues.slice(0, 3), ["architectes_recherches>=2026-11-30T23:00:00.000Z", "cout_usd>0", "limit 1000"]);
  // 1 000 lignes rendues : la limite de l'API est peut-être atteinte, le reste n'est pas sûr.
  assert.equal(await resteDuMois(faux(Array.from({ length: 1000 }, () => ({ cout_usd: 0.01 }))), 5), null);
  assert.equal(await resteDuMois(faux([{ cout_usd: 9 }]), 5), 0);
  assert.equal(await resteDuMois(faux(null), 5), null);
});
