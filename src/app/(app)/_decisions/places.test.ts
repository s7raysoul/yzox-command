import assert from "node:assert/strict";
import { test } from "node:test";
import { placerLignes } from "./places";

const l = (cle: string) => ({ cle });
const cles = (r: { ligne: { cle: string }; enPlace: unknown }[]) => r.map((x) => (x.enPlace ? `${x.ligne.cle}*` : x.ligne.cle));

test("offres A, B, C ; A gardée : la page se relit avec B et C ; tout reste visible, A à sa place (défaut A)", () => {
  const places = [{ ligne: l("A"), index: 0 }];
  // Carte dépliée : chaque ligne relue est montrée, en plus de la ligne décidée.
  assert.deepEqual(cles(placerLignes([l("B"), l("C")], places, "toutes")), ["A*", "B", "C"]);
  // Carte repliée à trois : A garde sa place et compte dans les trois.
  assert.deepEqual(cles(placerLignes([l("B"), l("C"), l("D")], places, 3)), ["A*", "B", "C"]);
});

test("à trier : trois places, la ligne décidée reste où elle était, la suivante comble à son départ", () => {
  assert.deepEqual(cles(placerLignes([l("A"), l("B"), l("C"), l("D")], [], 3)), ["A", "B", "C"]);
  assert.deepEqual(cles(placerLignes([l("A"), l("C"), l("D")], [{ ligne: l("B"), index: 1 }], 3)), ["A", "B*", "C"]);
  // Une ligne décidée encore relue (annulation arrivée) n'apparaît qu'une fois.
  assert.deepEqual(cles(placerLignes([l("A"), l("B"), l("C")], [{ ligne: l("B"), index: 1 }], 3)), ["A", "B*", "C"]);
});

test("une ligne décidée posée au-delà du plafond reste visible au bout", () => {
  assert.deepEqual(cles(placerLignes([l("A")], [{ ligne: l("Z"), index: 5 }], 3)), ["A", "Z*"]);
});

test("fusion par clé : un avis gardé pour une entreprise, redescendu plus bas à la relecture (« Toutes »), n'est jamais affiché deux fois", () => {
  // A (noté 5 pour Carrelage seule) gardé pour Carrelage : il reste à trier pour les autres, sa note retombe, la relecture le
  // remet après C ; tant que son message est là, il reste à sa place et n'est pas répété plus bas.
  const places = [{ ligne: l("A"), index: 0 }];
  assert.deepEqual(cles(placerLignes([l("B"), l("C"), l("A"), l("D")], places, "toutes")), ["A*", "B", "C", "D"]);
  // Une même clé rendue deux fois par des lectures : une seule ligne.
  assert.deepEqual(cles(placerLignes([l("B"), l("B"), l("C")], [], "toutes")), ["B", "C"]);
});
