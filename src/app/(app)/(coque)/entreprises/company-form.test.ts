import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Tables } from "@/lib/database.types";
import { CompanyForm } from "./company-form";

const fiche = (cfc_codes: string[]) => ({ id: "x", name: "Essai", cfc_codes, cantons: ["VD"], project_sizes: ["grand"], communes: [] }) as unknown as Tables<"companies">;
const page = (codes: string[]) => renderToString(createElement(CompanyForm, { company: fiche(codes), action: async () => ({}), submitLabel: "Enregistrer" }));
const AVERTISSEMENT = "Avec « 283 Faux-plafonds » coché, l&#x27;entreprise reçoit tous les faux-plafonds, bois compris";

test("fiche : l'aide des faux-plafonds est affichée ; l'avertissement seulement avec 283 et un sous-code cochés", () => {
  assert.ok(page(["271", "283.2"]).includes("Faux-plafonds : cochez les matériaux que l&#x27;entreprise pose"));
  assert.ok(page(["271", "283", "283.2"]).includes(AVERTISSEMENT));
  assert.ok(!page(["271", "283.1", "283.2", "283.3", "283.5"]).includes(AVERTISSEMENT));
  assert.ok(!page(["271", "283"]).includes(AVERTISSEMENT));
});
