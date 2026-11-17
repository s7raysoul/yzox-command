import assert from "node:assert/strict";
import { test } from "node:test";
import { inflateRawSync } from "node:zlib";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Tables } from "@/lib/database.types";
import { AVerifier } from "@/app/(app)/_lettres/a-verifier";
import { buildOfferDocx } from "@/offers/docx";
import type { OfferContent } from "@/offers/draft";
import { outgoingEmail } from "@/offers/emails";
import { vientDeLaCarte } from "./a-verifier";

// « À vérifier » sur la lettre et sur l'offre (ménage des anciens écrans) : les notes de l'analyse se voient, ne partent jamais.
// Données d'essai seulement (« [Essai] »), rien en base, rien envoyé.

const NOTE = "[Essai] Note de l'analyse : vérifier le lot 211";
const MANQUE = "[Essai] Le téléphone de l'entreprise manque";

const rendre = (el: ReturnType<typeof createElement>) => renderToString(el).replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

test("« À vérifier » : les notes, ce qu'elles sont, et « Compléter la carte » seulement pour une information de l'entreprise", () => {
  const carte = { href: "/carte-entreprise/c1?retour=%2Fchantiers%2Fp1%2Foffre%2Fc1", deNom: "de Charpente" };
  const avec = rendre(createElement(AVerifier, { notes: [NOTE, MANQUE, NOTE], carte }));
  assert.ok(avec.includes("À vérifier (2)"), "sans répétition");
  assert.ok(avec.includes("Notes de l'analyse, pour vous : elles ne partent pas."));
  assert.ok(avec.includes(NOTE) && avec.includes(MANQUE));
  assert.ok(avec.includes("Compléter la carte de Charpente"));
  assert.ok(avec.includes('href="/carte-entreprise/c1?retour=%2Fchantiers%2Fp1%2Foffre%2Fc1"'));
  // Une note sans rapport avec l'entreprise : pas de lien vers la carte.
  const sans = rendre(createElement(AVerifier, { notes: [NOTE], carte }));
  assert.ok(!sans.includes("Compléter la carte"));
  // Plus rien de vrai : pas de bloc.
  assert.equal(rendre(createElement(AVerifier, { notes: [], carte })), "");
});

test("une note vient de la carte quand elle demande une information de l'entreprise, pas du destinataire", () => {
  assert.equal(vientDeLaCarte("Le téléphone de l'entreprise manque"), true);
  assert.equal(vientDeLaCarte("Indiquer qui signe la lettre"), true);
  assert.equal(vientDeLaCarte("La raison sociale exacte est à confirmer"), true);
  assert.equal(vientDeLaCarte("L'e-mail de l'architecte n'est pas dans l'avis"), false);
  assert.equal(vientDeLaCarte("Le maître d'ouvrage n'a pas de téléphone connu"), false);
  assert.equal(vientDeLaCarte("Vérifier le lot 211 avant l'envoi"), false);
});

const contenu: OfferContent = {
  email_subject: "[Essai] Objet",
  email_body: "[Essai] Texte de l'e-mail",
  cover_letter: "[Essai] Lettre d'accompagnement",
  approach: "[Essai] Méthodologie",
  references_intro: "[Essai] Références",
  documents_checklist: [{ item: "[Essai] Attestation AVS", status: "a_preparer", note: "" }],
  questions: ["[Essai] Une question ?"],
  follow_up: "",
  internal_notes: [NOTE],
  missing_info: [MANQUE],
};
const entreprise = { id: "c1", name: "[Essai] Charpente", legal_name: null, address: null, phone: null, email: null, website: null, uid_number: null, contact_name: null, signatory_name: null, signatory_role: null, employees_count: null, founded_year: null, insurance_rc: null, certifications: null, base_locality: null, signature: null } as unknown as Tables<"companies">;
const projet = { title: "[Essai] Ventilation", description: null, contracting_authority: "[Essai] Commune", commune: "Fribourg", architect: null, architect_contact: null, address: null } as unknown as Tables<"projects">;

/** Le texte de word/document.xml d'un .docx (un zip), sans dépendance : l'entrée trouvée par son en-tête local. */
function texteDuWord(zip: Buffer): string {
  for (let i = 0; i + 30 < zip.length; i++) {
    if (zip.readUInt32LE(i) !== 0x04034b50) continue;
    const methode = zip.readUInt16LE(i + 8);
    const taille = zip.readUInt32LE(i + 18);
    const nom = zip.readUInt16LE(i + 26);
    const extra = zip.readUInt16LE(i + 28);
    const chemin = zip.toString("utf8", i + 30, i + 30 + nom);
    const debut = i + 30 + nom + extra;
    if (chemin !== "word/document.xml") continue;
    const brut = zip.subarray(debut, debut + taille);
    return (methode === 8 ? inflateRawSync(brut) : brut).toString("utf8");
  }
  throw new Error("word/document.xml introuvable");
}

test("les notes de l'analyse n'entrent ni dans le Word de l'offre ni dans un e-mail", async () => {
  const word = texteDuWord(Buffer.from(await buildOfferDocx({ kind: "offre", content: contenu, company: entreprise, project: projet, date: new Date("2026-11-17T09:00:00Z") })));
  // Le Word est bien lu (sa lettre y est) ; les notes n'y sont pas.
  assert.ok(word.includes("[Essai] Méthodologie") && word.includes("[Essai] Lettre d"), "le Word est lu : la lettre et la méthodologie y sont");
  assert.ok(!word.includes("Note de l") && !word.includes("vérifier le lot 211"), "pas de note interne");
  assert.ok(!word.includes("Le téléphone de l"), "pas d'information manquante");
  for (const kind of ["offre", "prise_de_contact"] as const) {
    const mail = outgoingEmail(kind, contenu, projet, entreprise);
    assert.ok(mail, kind);
    assert.ok(!`${mail.subject}\n${mail.text}`.includes("vérifier le lot 211") && !`${mail.subject}\n${mail.text}`.includes("Le téléphone de l"), kind);
  }
});
