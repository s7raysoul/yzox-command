import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { ouvrirBaseSimulee, URL_SIMULEE, type BaseSimulee } from "@/test/base-simulee";
import { encryptSecret } from "@/lib/crypto";
import { hashAcceptToken } from "./accept";
import { redonnerLien } from "./redonner-lien";

// « Redonner le lien au client » : base simulée en mémoire (rien ne sort, rien n'est écrit), clé de chiffrement d'essai.

const A = "00000000-0000-4000-8000-00000000000a";
const Q = "00000000-0000-4000-8000-0000000000aa";
const JETON = "J".repeat(43);

const entreprise = {
  name: "Entreprise A (Essai)", legal_name: null, logo_path: null, cfc_codes: [], phone: null, email: null, website: null, address: null, signatory_name: null,
  signatory_role: null, contact_name: null, presentation: null, reference_projects: null, certifications: null, insurance_rc: null,
  founded_year: null, employees_count: null, uid_number: null, quote_payment_terms: null, signature: null, mark_letters: null, brand_color: null,
};
const devis = (plus: Record<string, unknown> = {}) => ({
  id: Q, company_id: A, status: "done", number: "2026-001", title: "Balcons (Essai)", version: 2, sent_at: "2026-11-17T08:00:00Z", sent_version: 2, sent_channel: "email",
  positions: [], total: 0, outcome: "devis", outcome_amount: null, replied_at: null, quoted_at: null, accept_until: "2099-12-31", accepted_at: null, accepted_name: null,
  accepted_version: null, accepted_title: null, accepted_net: null, accepted_gross: null, client_name: null, client_address: null, sent_to: null, project_id: null,
  site_lat: null, site_lon: null, site_label: null, show_site: false, projects: null, accept_token_hash: hashAcceptToken(JETON), companies: entreprise, ...plus,
});

let base: BaseSimulee;
const ouvrir = (plus: Record<string, unknown> = {}, jetonGarde = JETON) => {
  base = ouvrirBaseSimulee({
    quotes: [devis(plus)],
    quote_accept_tokens: [{ quote_id: Q, accept_token_hash: hashAcceptToken(jetonGarde), token_encrypted: encryptSecret(jetonGarde) }],
    companies: [{ id: A, quote_domain: "devis.entreprise-a.ch", quote_domain_verified_at: "2026-11-16T10:00:00Z" }],
  });
  return createClient(URL_SIMULEE, "cle-simulee");
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_SIMULEE;
  process.env.SUPABASE_SECRET_KEY = "cle-simulee";
  process.env.APP_URL = "https://app.exemple.ch";
  process.env.ENCRYPTION_KEY ??= randomBytes(32).toString("base64");
});
afterEach(() => base?.fermer());

test("redonner le lien : le même que celui déjà reçu, par l'adresse des devis de l'entreprise ; rien n'est écrit", async () => {
  const session = ouvrir();
  const r = await redonnerLien(session as never, Q);
  assert.deepEqual(r, { url: `https://devis.entreprise-a.ch/devis/accepter/${JETON}`, signe: false });
  assert.deepEqual(base.ecritures, []);
});

test("redonner le lien : refus en clair (pas parti, main propre, corrigé depuis l'envoi, jeton non gardé, délai passé)", async () => {
  const refus = async (plus: Record<string, unknown>, jeton = JETON) => {
    const r = await redonnerLien(ouvrir(plus, jeton) as never, Q);
    base.fermer();
    return "error" in r ? r.error : "";
  };
  assert.match(await refus({ sent_at: null }), /pas encore parti/);
  assert.match(await refus({ sent_channel: "main_propre" }), /remis en main propre/);
  assert.match(await refus({ version: 3 }), /corrigé depuis l'envoi/);
  assert.match(await refus({}, "K".repeat(43)), /n'a pas été gardé/);
  assert.match(await refus({ accept_until: "2020-01-01" }), /délai de validité/);
});
