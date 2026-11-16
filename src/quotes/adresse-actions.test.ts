import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { ouvrirBaseSimulee, URL_SIMULEE, type BaseSimulee } from "@/test/base-simulee";
import { ADMIN_SEULEMENT, enregistrer, lire, verifier, type Contexte } from "./adresse-actions";

// Actions de l'adresse des devis, avec une base simulée (src/test/base-simulee.ts) : la « session » et la clé de service
// parlent à la même base en mémoire ; aucun appel réel, aucune vérification réseau (l'appel est remplacé).

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
let base: BaseSimulee;

function contexte(estAdmin: boolean): Contexte {
  return { supabase: createClient<Database>(URL_SIMULEE, "cle-de-session", { auth: { persistSession: false } }), estAdmin };
}

function devisOuvert(id: string, sentAt: string) {
  return { id, company_id: A, status: "done", sent_channel: "email", sent_at: sentAt, accepted_at: null, outcome: null, accept_until: "2099-12-31" };
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = URL_SIMULEE;
  process.env.SUPABASE_SECRET_KEY = "cle-simulee";
  process.env.APP_URL = "https://app.exemple.ch";
  base = ouvrirBaseSimulee({
    companies: [
      { id: A, name: "FS Carrelage", legal_name: null, quote_domain: "devis.a.ch", quote_domain_verified_at: "2026-11-10T10:00:00Z" },
      { id: B, name: "Menuiserie B", legal_name: null, quote_domain: null, quote_domain_verified_at: null },
    ],
    quotes: [devisOuvert("q1", "2026-11-12T08:00:00Z"), devisOuvert("q2", "2026-11-13T08:00:00Z"), devisOuvert("q0", "2026-11-01T08:00:00Z")],
  });
});

afterEach(() => base.fermer());

test("droits : un membre lit l'état avec la phrase qui dit pourquoi il ne peut pas le changer ; il n'écrit rien", async () => {
  const membre = contexte(false);
  const lu = await lire(membre, A);
  assert.equal(lu.adresse?.etat, "branche");
  assert.equal(lu.adresse?.peutModifier, false);
  assert.equal(lu.adresse?.phraseDroits, ADMIN_SEULEMENT);
  assert.equal((await enregistrer(membre, A, "devis.autre-a.ch", { confirme: true })).error, ADMIN_SEULEMENT);
  assert.equal((await enregistrer(membre, A, "")).error, ADMIN_SEULEMENT);
  assert.equal((await verifier(membre, A, async () => ({ echec: "dns" }))).error, ADMIN_SEULEMENT);
  assert.deepEqual(base.ecritures, []);
  const admin = await lire(contexte(true), A);
  assert.equal(admin.adresse?.peutModifier, true);
  assert.equal(admin.adresse?.phraseDroits, null);
});

test("G1 : changer ou retirer un domaine branché avec des devis ouverts rend d'abord un avertissement qui les compte", async () => {
  const admin = contexte(true);
  for (const saisie of ["devis.autre-a.ch", ""]) {
    const r = await enregistrer(admin, A, saisie);
    assert.equal(r.avertissement?.devisOuverts, 2, saisie);
    assert.match(r.avertissement!.phrase, /2 devis encore ouverts sont partis avec devis\.a\.ch/);
    assert.match(r.avertissement!.phrase, /ne retirez pas ce domaine de Netlify/);
    assert.equal(r.modifie, undefined);
  }
  assert.deepEqual(base.ecritures, []);
  // Confirmé : enregistré, et le message rappelle que les anciens liens marchent encore.
  const confirme = await enregistrer(admin, A, "devis.autre-a.ch", { confirme: true });
  assert.equal(confirme.modifie, true);
  assert.equal(confirme.adresse?.etat, "en-attente");
  assert.match(confirme.message!, /Les liens déjà partis avec devis\.a\.ch continuent de marcher/);
  assert.equal(base.ecritures.length, 2, "le domaine, puis la date remise à nul (la base simulée n'a pas de déclencheur)");
});

test("G1 : sans devis ouvert, ou pour un domaine pas encore branché, pas d'avertissement", async () => {
  base.tables.quotes = [devisOuvert("q0", "2026-11-01T08:00:00Z")];
  const admin = contexte(true);
  assert.equal((await enregistrer(admin, A, "devis.autre-a.ch")).modifie, true);
  // Domaine en attente (jamais vérifié) : aucun lien n'est parti avec lui.
  base.tables.quotes = [devisOuvert("q1", "2026-11-17T08:00:00Z")];
  assert.equal((await enregistrer(admin, A, "devis.encore-autre-a.ch")).modifie, true);
});

test("G1 : un ancien domaine d'une autre entreprise ne peut pas être pris", async () => {
  base.tables.company_quote_domains_anciens = [{ domaine: "devis.ancien-a.ch", company_id: A, verifie_le: "2026-10-01T10:00:00Z", retire_le: "2026-11-01T10:00:00Z", companies: { name: "FS Carrelage", legal_name: null } }];
  const r = await enregistrer(contexte(true), B, "devis.ancien-a.ch");
  assert.match(r.error!, /devis\.ancien-a\.ch a déjà servi aux devis de FS Carrelage/);
  assert.deepEqual(base.ecritures, []);
  // La même entreprise peut reprendre son ancien domaine.
  base.tables.quotes = [];
  assert.equal((await enregistrer(contexte(true), A, "devis.ancien-a.ch")).modifie, true);
});

test("M2 : les refus de la base sont traduits (23514 forme ou nom réservé, 23505 déjà pris) ; un nom à accents se confirme", async () => {
  base.tables.quotes = [];
  const admin = contexte(true);
  base.refuser = () => ({ code: "23514", message: "new row violates check constraint companies_quote_domain_reserve_check" });
  assert.match((await enregistrer(admin, B, "devis.b.ch")).error!, /La base refuse devis\.b\.ch : ce n'est pas un nom d'hôte valable, ou il est réservé/);
  base.refuser = () => ({ code: "23505", message: "duplicate key value violates unique constraint companies_quote_domain_key" });
  assert.match((await enregistrer(admin, B, "devis.b.ch")).error!, /déjà l'adresse des devis d'une autre entreprise/);
  base.refuser = () => null;
  // Nom à accents : la forme internet est montrée, rien n'est écrit avant la confirmation.
  const avant = base.ecritures.length;
  const r = await enregistrer(admin, B, "devis.bücher.ch");
  assert.match(r.avertissement!.phrase, /devis\.bücher\.ch s'écrit devis\.xn--bcher-kva\.ch sur internet/);
  assert.equal(base.ecritures.length, avant);
  assert.equal((await enregistrer(admin, B, "devis.bücher.ch", { confirme: true })).adresse?.domaine, "devis.xn--bcher-kva.ch");
  // Un nom réservé ne va même pas jusqu'à la base.
  assert.match((await enregistrer(admin, B, "devis.erigo.ch")).error!, /réservée à l'application/);
});

test("M3 : la vérification réussie nomme l'entreprise pour qui le domaine servira", async () => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  const { GET } = await import("@/app/verification-adresse-devis/route");
  const { NextRequest } = await import("next/server");
  base.tables.companies[1].quote_domain = "devis.b.ch";
  // Le domaine mène au site : l'appel arrive à la route de vérification, sous ce nom (aucun réseau).
  const r = await verifier(contexte(true), B, async (adresse) => {
    const reponse = await GET(new NextRequest(adresse, { headers: { host: adresse.host } }));
    return { statut: reponse.status, corps: await reponse.text() };
  });
  assert.equal(r.message, "Branché : devis.b.ch servira les devis de Menuiserie B. Vos liens partent avec cette adresse.");
  assert.equal(r.adresse?.etat, "branche");
});

test("M3 : un domaine saisi sans vérification par une autre entreprise est dit en clair, avec son nom, et peut être repris", async () => {
  base.tables.quotes = [];
  base.tables.companies[0].quote_domain_verified_at = null;
  const admin = contexte(true);
  const r = await enregistrer(admin, B, "devis.a.ch");
  assert.match(r.error!, /devis\.a\.ch est saisi sur la carte de FS Carrelage, sans avoir été vérifié/);
  assert.deepEqual(r.reprise, { entreprise: "FS Carrelage" });
  assert.deepEqual(base.ecritures, []);
  const repris = await enregistrer(admin, B, "devis.a.ch", { reprendre: true });
  assert.equal(repris.modifie, true);
  assert.equal(base.tables.companies[0].quote_domain, null);
  assert.equal(base.tables.companies[1].quote_domain, "devis.a.ch");
  // Vérifié chez l'autre : refus, avec son nom, jamais de reprise.
  base.tables.companies[1].quote_domain_verified_at = "2026-11-16T10:00:00Z";
  const refus = await enregistrer(admin, A, "devis.a.ch", { reprendre: true, confirme: true });
  assert.match(refus.error!, /devis\.a\.ch est déjà l'adresse des devis de Menuiserie B/);
  assert.equal(refus.reprise, undefined);
});

test("M4 : sans APP_URL, la vérification refuse sans aucun appel", async () => {
  base.tables.companies[1].quote_domain = "devis.b.ch";
  const avant = process.env.APP_URL;
  delete process.env.APP_URL;
  // Sans APP_URL, l'adresse de l'application se lit dans la requête : donnée ici.
  let appels = 0;
  try {
    const r = await verifier({ ...contexte(true), adresseDeLApplication: async () => "http://localhost:3101" }, B, async () => {
      appels += 1;
      return { echec: "dns" };
    });
    assert.match(r.error!, /La vérification est impossible : l'adresse de l'application \(APP_URL\) n'est pas réglée/);
  } finally {
    process.env.APP_URL = avant;
  }
  assert.equal(appels, 0);
  assert.equal(base.tables.companies[1].quote_domain_verified_at, null);
});
