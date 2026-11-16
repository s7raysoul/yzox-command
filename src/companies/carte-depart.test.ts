import assert from "node:assert/strict";
import { test } from "node:test";
import type { FicheCarte } from "./carte";
import { refusCarteAuDepart } from "./carte-depart";

// Ce que la carte doit porter pour qu'une lettre parte (S3) : l'en-tête et la signature viennent d'elle. Cartes inventées.

const CARTE: FicheCarte = {
  name: "MS Charpente",
  legal_name: null,
  address: "Rue de l'Essai 1\n1630 Bulle",
  base_locality: "Bulle",
  phone: "026 000 00 00",
  email: "essai@example.invalid",
  signatory_name: "Jean Essai",
  signatory_role: "Directeur",
  signature: null,
  activity_description: null,
  cfc_codes: [],
  website: null,
};

test("par la poste : l'adresse (rue, numéro postal et localité), un téléphone ou un e-mail, le signataire et sa fonction", () => {
  assert.equal(refusCarteAuDepart(CARTE, "courrier"), null);
  assert.equal(refusCarteAuDepart({ ...CARTE, address: null }, "courrier"), "Il manque l'adresse de MS Charpente pour l'en-tête de la lettre : remplissez la carte de l'entreprise.");
  assert.equal(refusCarteAuDepart({ ...CARTE, email: null }, "courrier"), null, "le téléphone suffit");
  assert.equal(refusCarteAuDepart({ ...CARTE, phone: null, email: null }, "courrier"), "Il manque un téléphone ou un e-mail de MS Charpente pour l'en-tête de la lettre : remplissez la carte de l'entreprise.");
  assert.equal(refusCarteAuDepart({ ...CARTE, signatory_role: null }, "courrier"), "Il manque la fonction du signataire de MS Charpente pour la signature de la lettre : remplissez la carte de l'entreprise.");
});

test("par e-mail : le bloc de signature (signataire, fonction, téléphone, e-mail) ; l'adresse n'y est pas demandée", () => {
  assert.equal(refusCarteAuDepart({ ...CARTE, address: null }, "email"), null);
  assert.equal(refusCarteAuDepart({ ...CARTE, phone: null, signatory_name: null }, "email"), "Il manque le signataire et le téléphone de MS Charpente pour la signature de l'e-mail : remplissez la carte de l'entreprise.");
  const vide: FicheCarte = { ...CARTE, address: null, phone: null, email: null, signatory_name: null, signatory_role: null };
  assert.match(refusCarteAuDepart(vide, "email") ?? "", /^Il manque le signataire, la fonction du signataire, le téléphone et l'e-mail de MS Charpente/);
});

test("point 14 : l'élision devant une voyelle ou un h (« d'Essai Ergonome », « d'Uniform »), la même que celle des écrans", () => {
  assert.equal(
    refusCarteAuDepart({ ...CARTE, short_name: "Essai Ergonome", address: null }, "courrier"),
    "Il manque l'adresse d'Essai Ergonome pour l'en-tête de la lettre : remplissez la carte de l'entreprise.",
  );
  assert.match(refusCarteAuDepart({ ...CARTE, short_name: "Uniform", phone: null }, "email") ?? "", /le téléphone d'Uniform pour la signature de l'e-mail/);
  assert.match(refusCarteAuDepart({ ...CARTE, short_name: "Hélios", phone: null }, "email") ?? "", /d'Hélios/);
});
