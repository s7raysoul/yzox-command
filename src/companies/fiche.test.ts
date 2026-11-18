import assert from "node:assert/strict";
import { test } from "node:test";
import { ficheVide, manquesFiche, manquesTexte, type ManqueFiche } from "./fiche";

const CHAMPS = ["signatory_name", "phone", "email", "base_locality"] as const;
const MANQUES: ManqueFiche[] = ["signataire", "telephone", "email", "localite"];
const PLEIN = { signatory_name: "Marc Favre", phone: "021 000 00 00", email: "info@exemple.local", base_locality: "Moudon" };

test("manques : les 16 combinaisons de vide et de plein, dans l'ordre de la feuille", () => {
  for (let mask = 0; mask < 16; mask++) {
    // Bit levé : champ vide, écrit tour à tour null, "" et des espaces seuls.
    const fiche = { ...PLEIN };
    CHAMPS.forEach((champ, i) => {
      if (mask & (1 << i)) (fiche as Record<string, string | null>)[champ] = [null, "", "   "][(mask + i) % 3];
    });
    assert.deepEqual(
      manquesFiche(fiche),
      MANQUES.filter((_, i) => mask & (1 << i)),
      `combinaison ${mask}`,
    );
  }
});

test("manques : espaces seuls valent vide ; une tabulation ou un saut de ligne non, comme trim() de PostgreSQL", () => {
  // Base locale : select trim(E' \t') = '' donne f, et btrim(E'\n') = '' donne f (day_counts lit les champs ainsi).
  assert.deepEqual(manquesFiche({ ...PLEIN, phone: "   ", email: "" }), ["telephone", "email"]);
  assert.deepEqual(manquesFiche({ ...PLEIN, phone: " \t", email: "\n" }), []);
  assert.deepEqual(manquesFiche(PLEIN), []);
  assert.equal(ficheVide(null), true);
  assert.equal(ficheVide("  Moudon "), false);
});

test("texte des manques : article, virgules et « et »", () => {
  assert.equal(manquesTexte(["signataire", "telephone", "email", "localite"]), "le signataire, le téléphone, l'e-mail et la localité de base");
  assert.equal(manquesTexte(["signataire", "telephone", "email"]), "le signataire, le téléphone et l'e-mail");
  assert.equal(manquesTexte(["localite"]), "la localité de base");
  assert.equal(manquesTexte([]), "");
});

test("entreprises actives avec un manque : le même nombre que day_counts.companies_sheet_incomplete", () => {
  // Règle SQL de day_counts : coalesce(trim(x), '') = '' sur l'un des 4 champs, entreprises actives seulement ; trim()
  // n'ôte que les espaces (U+0020).
  const trimSql = (x: string) => x.replace(/^ +| +$/g, "");
  const sql = (c: Record<(typeof CHAMPS)[number], string | null>) => CHAMPS.some((champ) => trimSql(c[champ] ?? "") === "");
  const fixtures = [
    { ...PLEIN, is_active: true },
    { ...PLEIN, base_locality: null, is_active: true },
    { ...PLEIN, signatory_name: "  ", is_active: true },
    { ...PLEIN, phone: null, email: null, is_active: false },
    { signatory_name: null, phone: null, email: null, base_locality: null, is_active: true },
    { ...PLEIN, email: "", is_active: true },
    { ...PLEIN, phone: "\t", is_active: true },
  ];
  const actives = fixtures.filter((c) => c.is_active);
  assert.equal(actives.filter((c) => manquesFiche(c).length > 0).length, actives.filter(sql).length);
  assert.equal(actives.filter((c) => manquesFiche(c).length > 0).length, 4);
});
