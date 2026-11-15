import assert from "node:assert/strict";
import { test } from "node:test";
import { CFC_CODES, OUTPUT_SCHEMA, SYSTEM_PROMPT, describeProject } from "./prompt";

test("consigne : la liste des codes proposés à l'IA, faux-plafonds par matériau compris", () => {
  assert.deepEqual(CFC_CODES, [
    "112", "201", "211", "214", "221", "222", "224", "225", "225.4", "226", "227", "228", "23", "24", "25", "258", "26",
    "271", "272", "273", "281", "281.6", "282.4", "283", "283.2", "283.3", "283.4", "285", "287", "421",
  ]);
  for (const line of [
    "- 283 : Faux-plafonds",
    "- 283.2 : Faux-plafonds en plâtre",
    "- 283.3 : Faux-plafonds en fibres minérales",
    "- 283.4 : Faux-plafonds en bois",
    "- 225.4 : Revêtements coupe-feu",
  ]) {
    assert.ok(SYSTEM_PROMPT.includes(line), line);
  }
  assert.deepEqual(OUTPUT_SCHEMA.properties.trades.items.properties.cfc.enum, CFC_CODES);
  assert.deepEqual(OUTPUT_SCHEMA.required, ["summary", "work_type", "size", "is_relevant_work", "trades"], "format de sortie inchangé");
});

test("consigne A : le carrelage des logements neufs ou transformés, jamais sans salles d'eau, pas pour la chape seule", () => {
  assert.match(SYSTEM_PROMPT, /construction neuve, un agrandissement ou une transformation lourde de logements/);
  assert.match(SYSTEM_PROMPT, /EMS, hôtel : partout où il y a des salles d'eau\), note aussi 281\.6 et 282\.4 même si le texte ne parle pas de carrelage, en « moyenne »/);
  assert.match(SYSTEM_PROMPT, /« logements neufs : salles d'eau carrelées probables »/);
  assert.match(SYSTEM_PROMPT, /Jamais pour un bâtiment sans salles d'eau \(hangar, halle, dépôt, garage, route, toiture ou façade seule\)/);
  assert.match(SYSTEM_PROMPT, /n'est que de la chape .* → 281 seul, sans carrelage/);
});

test("consigne B : faux-plafonds selon le matériau, jamais de la menuiserie ; coupe-feu distinct de l'étanchéité", () => {
  assert.match(SYSTEM_PROMPT, /283\.4 en bois ou dérivés du bois ; 283\.2 en plâtre ; 283\.3 en fibres minérales/);
  assert.match(SYSTEM_PROMPT, /Un faux-plafond en bois → 283\.4 seul : ni menuiserie intérieure \(273\), ni plâtrerie \(271\)/);
  assert.match(SYSTEM_PROMPT, /matériau non précisé → 283 et aussi 271, avec une raison comme « faux-plafonds, matériau non précisé »/);
  assert.match(SYSTEM_PROMPT, /Un faux-plafond n'est jamais de la menuiserie intérieure \(273/);
  assert.match(SYSTEM_PROMPT, /225 pour l'étanchéité \(toitures plates/);
  assert.match(SYSTEM_PROMPT, /225\.4 pour les revêtements et obturations coupe-feu/);
  assert.match(SYSTEM_PROMPT, /Ne note pas 225\.4 pour une étanchéité, ni 225 pour du coupe-feu/);
  assert.match(SYSTEM_PROMPT, /lot 283\.4 → 283\.4, lot 225\.4 → 225\.4/);
  assert.match(SYSTEM_PROMPT, /un lot ou un métier précis .* : note seulement les métiers de ce lot \(un lot de faux-plafonds en métal ou sans matériau précisé : 283 et 271, comme plus haut\)/);
  assert.match(SYSTEM_PROMPT, /La règle du carrelage des logements ne s'applique pas à un tel appel d'offres/);
});

const base = { kind: "enquete", canton: "VD", commune: null, title: null, nature: null, description: null, contracting_authority: null, raw: null };

test("description envoyée à l'IA : les lots CFC officiels d'un appel d'offres simap, libellé français", () => {
  const text = describeProject({
    ...base,
    kind: "appel_offres",
    commune: "Pully",
    title: "Collège principal de Pully - Lot 31 Faux-plafonds en bois",
    description: "Fourniture et pose de faux-plafonds en bois.",
    raw: {
      detail: {
        procurement: {
          bkpCodes: [{ code: "283.4", label: { de: "Deckenbekleidungen aus Holz", fr: "Faux-plafonds en bois, dérivés du bois" } }],
        },
      },
    },
  });
  assert.equal(
    text,
    [
      "Type : appel d'offres public",
      "Canton : VD",
      "Commune : Pully",
      "Titre : Collège principal de Pully - Lot 31 Faux-plafonds en bois",
      "Lots CFC officiels : 283.4 Faux-plafonds en bois, dérivés du bois",
      "Description : Fourniture et pose de faux-plafonds en bois.",
    ].join("\n"),
  );
});

test("description envoyée à l'IA : sans lots, rien de plus qu'avant", () => {
  assert.equal(describeProject({ ...base, title: "Villa", raw: { NO_FAO: "1" } }), "Type : mise à l'enquête / demande d'autorisation\nCanton : VD\nTitre : Villa");
  assert.equal(describeProject({ ...base, raw: { detail: { procurement: { bkpCodes: "?" } } } }), "Type : mise à l'enquête / demande d'autorisation\nCanton : VD");
});
