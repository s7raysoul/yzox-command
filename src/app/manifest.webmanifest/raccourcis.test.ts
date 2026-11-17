import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { GET } from "./route";

// Décision du patron (17.11.2026) : l'appui long sur l'icône mène aux nouveaux écrans. Rien d'autre ne change dans le
// manifeste (nom, icônes, couleurs).
test("manifeste : les trois raccourcis de l'icône mènent au tour, au nouveau devis et aux lettres et offres", async () => {
  const m = (await GET().json()) as { shortcuts: { name: string; short_name: string; url: string }[]; background_color: string; icons: unknown[] };
  assert.deepEqual(
    m.shortcuts.map((r) => [r.name, r.short_name, r.url]),
    [
      ["Faire le tour", "Tour", "/tour"],
      ["Nouveau devis", "Devis", "/chantiers/devis/nouveau"],
      ["Vos lettres et offres", "Lettres", "/lettres-et-offres"],
    ],
  );
  // Chaque raccourci mène à une page qui existe.
  for (const dossier of ["tour", "chantiers/devis/nouveau", "lettres-et-offres"]) {
    assert.equal(existsSync(`src/app/(app)/(plein-ecran)/${dossier}/page.tsx`), true, dossier);
  }
  // Le reste ne bouge pas.
  assert.equal(m.background_color, "#edf1f0");
  assert.equal(m.icons.length, 3);
});
