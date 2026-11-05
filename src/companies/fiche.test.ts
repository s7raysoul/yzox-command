import assert from "node:assert/strict";
import { test } from "node:test";
import { ficheVide, manquesFiche, manquesTexte, trouDeFicheVide, trousDeFiche, type ManqueFiche } from "./fiche";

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

test("trous de fiche par entreprise : la règle du décompte fiche de day_counts", () => {
  type Fiche = { signatory_name: string | null; phone: string | null; email: string | null; base_locality: string | null; signature: string | null };
  const vide: Fiche = { signatory_name: null, phone: " ", email: null, base_locality: null, signature: null };
  const signee: Fiche = { ...PLEIN, signature: null };
  // Un signataire sans signature écrite : le trou de signature est couvert (l'e-mail et la lettre ajoutent la fiche).
  assert.equal(trouDeFicheVide("signature", { ...vide, signatory_name: "Marc Favre" }), false);
  assert.equal(trouDeFicheVide("signature", { ...vide, signature: "Marc Favre, directeur" }), false);
  assert.equal(trouDeFicheVide("signature", vide), true);
  assert.equal(trouDeFicheVide("telephone", vide), true);
  assert.equal(trouDeFicheVide(null, vide), false);

  const companies = new Map<string, Fiche>([
    ["fsc", vide],
    ["fsp", vide],
    ["ms", signee],
  ]);
  const rows = new Map([
    ["d1", { window_closed_on: null, common_message: false }],
    ["d2", { window_closed_on: null, common_message: false }],
    ["d3", { window_closed_on: "2026-10-30", common_message: false }],
    ["d4", { window_closed_on: null, common_message: true }],
    ["d5", { window_closed_on: null, common_message: false }],
  ]);
  const holes = [
    { draft_id: "d1", company_id: "fsp", champ_fiche: "telephone" },
    { draft_id: "d1", company_id: "fsp", champ_fiche: "localite" },
    { draft_id: "d1", company_id: "fsp", champ_fiche: null },
    { draft_id: "d2", company_id: "fsp", champ_fiche: "signature" },
    // Fenêtre fermée, message commun : ne comptent pas.
    { draft_id: "d3", company_id: "fsc", champ_fiche: "telephone" },
    { draft_id: "d4", company_id: "fsc", champ_fiche: "email" },
    // Fiche remplie : le trou arrive prérempli, il ne compte pas.
    { draft_id: "d5", company_id: "ms", champ_fiche: "telephone" },
    // Brouillon inconnu de draft_readiness (changé entre les deux lectures).
    { draft_id: "d9", company_id: "fsp", champ_fiche: "telephone" },
  ];
  const parEntreprise = trousDeFiche(holes, rows, companies);
  assert.deepEqual([...parEntreprise], [["fsp", { trous: 3, lettres: 2 }]]);
  assert.equal(parEntreprise.get("fsc"), undefined);
});
