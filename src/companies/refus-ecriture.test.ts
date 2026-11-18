import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { enregistrerCarte } from "./carte-serveur";
import { ENREGISTREMENT_PAS_ABOUTI, refusDeLEcriture } from "./refus-ecriture";

// Enregistrer la fiche ou la carte d'une entreprise recalcule ses notes (environ 1,2 s, notes en table) : l'écran montre qu'il
// travaille et refuse un second appui ; une attente dépassée ou un interblocage se dit d'une phrase simple, rien n'est écrit,
// on réessaie sans dommage. Faux client : aucune base.

test("attente dépassée, verrou, interblocage, écritures croisées : la phrase simple ; tout autre refus : la phrase de l'écran", () => {
  for (const code of ["57014", "55P03", "40P01", "40001"]) assert.equal(refusDeLEcriture({ code }, "autre"), ENREGISTREMENT_PAS_ABOUTI, code);
  assert.equal(ENREGISTREMENT_PAS_ABOUTI, "L'enregistrement n'a pas abouti : réessayez. Rien n'a été modifié.");
  for (const e of [{ code: "42501" }, { code: "23514" }, { code: null }, null, undefined]) assert.equal(refusDeLEcriture(e, "autre"), "autre");
});

test("carte : la localité de base (qui recalcule les notes) refusée par un interblocage : la phrase simple, rien de plus n'est fait", async () => {
  const fiche = { id: "00000000-0000-4000-8000-0000000000a1", name: "[Essai] A", is_active: true, legal_name: null, address: null, base_locality: null, base_east: null, phone: null, email: null, signatory_name: null, signatory_role: null, signature: null, activity_description: null, cfc_codes: [], website: null };
  const tables: string[] = [];
  const client = {
    from: (table: string) => {
      tables.push(table);
      let ecriture = false;
      const b = {
        select: () => b,
        eq: () => b,
        update: () => ((ecriture = true), b),
        maybeSingle: async () => ({ data: { ...fiche }, error: null }),
        then: (ok: (x: unknown) => unknown) => Promise.resolve(ecriture ? { data: null, error: { code: "40P01", message: "deadlock detected" } } : { data: [], error: null }).then(ok),
      };
      return b;
    },
  } as never;
  const r = await enregistrerCarte(client, fiche.id, { npa_localite: "1700 Fribourg" }, { geocoder: (async () => ({ east: 1, north: 2, label: "1700 Fribourg" })) as never });
  assert.equal(r.error, ENREGISTREMENT_PAS_ABOUTI);
  // Rien après l'écriture refusée : pas de report dans les lettres (aucune autre table lue ou écrite).
  assert.deepEqual([...new Set(tables)], ["companies"]);
});

test("les deux écrans : « Enregistrer » montre qu'il travaille et refuse un second appui ; la fiche et sa création disent la phrase", () => {
  const fiche = readFileSync("src/app/(app)/(coque)/entreprises/company-form.tsx", "utf8");
  assert.match(fiche, /<Bouton type="submit" enCours=\{pending\}/);
  assert.match(fiche, /\{pending \? "Enregistrement…" : submitLabel\}/);
  assert.match(fiche, /\{state\.error && !pending && <Avis ton="erreur"/);
  // Soumission à la main : les champs restent après un refus (on réessaie tel quel) ; un envoi pendant l'enregistrement est ignoré.
  assert.match(fiche, /e\.preventDefault\(\);[\s\S]{0,260}if \(pending\) return;\n\s*const formData = new FormData\(e\.currentTarget\);/);
  const carte = readFileSync("src/app/(app)/_carte/panneau-carte.tsx", "utf8");
  assert.match(carte, /<Bouton large onClick=\{enregistrer\} enCours=\{pending\}>/);
  assert.match(carte, /verrouille=\{pending\}/);
  // Le bouton du kit, en cours : aria-disabled et un clic sans effet (kit.test.ts) ; la soumission du formulaire passe par ce clic.
  const bouton = readFileSync("src/kit/bouton.tsx", "utf8");
  assert.match(bouton, /if \(enCours\) event\.preventDefault\(\);/);
  const actions = readFileSync("src/app/(app)/(coque)/entreprises/actions.ts", "utf8");
  assert.equal((actions.match(/refusDeLEcriture\(error, "L'enregistrement a échoué\. Réessayez\."\)/g) ?? []).length, 2, "création et modification");
});
