import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { AdresseDesDevis } from "@/quotes/adresse-actions";
import { AvertissementAdresse, BlocAdresseDevis, RepriseAdresse } from "./bloc-adresse-devis";
import { cibleNetlify } from "./cible-netlify";

// Rendu du bloc « Adresse des devis » de la carte de l'entreprise, sans navigateur. Aucune action n'est appelée : ni
// « Enregistrer », ni « Vérifier » (aucun appel sortant), ni écriture en base.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (el: ReactElement) => renderToString(createElement(AppRouterContext.Provider, { value: routeur as never }, el)).replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const ID = "5b1c7d2e-0a4f-4c3b-9e8d-1f2a3b4c5d6e";
const EXEMPLE = "devis.mon-entreprise.ch";
const DROITS = "Seul un administrateur peut changer l'adresse des devis : c'est l'adresse que voient vos clients.";

const adresse = (a: Partial<AdresseDesDevis>): AdresseDesDevis => ({
  etat: "sans-domaine",
  domaine: null,
  phrase: "Pas de domaine : vos liens partent avec l'adresse de l'application.",
  adresseDesLiens: "https://yzox-command.netlify.app",
  verifieeLe: null,
  peutModifier: true,
  phraseDroits: null,
  ...a,
});
const bloc = (a: AdresseDesDevis | null, extra: { erreurDeLecture?: string } = {}) =>
  rendre(createElement(BlocAdresseDevis, { companyId: ID, adresse: a, exemple: EXEMPLE, cibleNetlify: "yzox-command.netlify.app", ...extra }));

test("adresse des devis, pas de domaine : la phrase de l'action, le champ et « Enregistrer », pas encore « Vérifier »", () => {
  const page = bloc(adresse({}));
  assert.ok(page.includes("Pas de domaine : vos liens partent avec l'adresse de l'application."));
  assert.ok(page.includes(">Pas de domaine<"));
  assert.match(page, /name="quote_domain"/);
  assert.match(page, /placeholder="devis\.mon-entreprise\.ch"/);
  assert.ok(page.includes(">Enregistrer<"));
  assert.ok(!page.includes(">Vérifier<"));
  assert.ok(page.includes("https://yzox-command.netlify.app"));
});

test("adresse des devis, en attente : « Vérifier » et « Retirer l'adresse » apparaissent, l'état est dit", () => {
  const page = bloc(
    adresse({ etat: "en-attente", domaine: "devis.fs-carrelage.ch", phrase: "En attente : devis.fs-carrelage.ch n'est pas encore vérifié. Vos liens partent avec l'adresse de l'application." }),
  );
  assert.ok(page.includes(">En attente<"));
  assert.ok(page.includes("devis.fs-carrelage.ch n'est pas encore vérifié"));
  assert.ok(page.includes("Vérifier"));
  assert.ok(page.includes("Retirer l'adresse"));
  assert.match(page, /value="devis\.fs-carrelage\.ch"/);
});

test("adresse des devis, branché : l'état et le début des liens du client", () => {
  const page = bloc(
    adresse({ etat: "branche", domaine: "devis.fs-carrelage.ch", phrase: "Branché : vos liens partent avec devis.fs-carrelage.ch.", adresseDesLiens: "https://devis.fs-carrelage.ch", verifieeLe: "2026-11-17T08:00:00Z" }),
  );
  assert.ok(page.includes(">Branché<"));
  assert.ok(page.includes("Branché : vos liens partent avec devis.fs-carrelage.ch."));
  assert.ok(page.includes("https://devis.fs-carrelage.ch"));
});

test("adresse des devis, vue d'un membre : l'état et pourquoi, sans champ, sans bouton, sans mode d'emploi", () => {
  const page = bloc(adresse({ etat: "en-attente", domaine: "devis.fs-carrelage.ch", phrase: "En attente : …", peutModifier: false, phraseDroits: DROITS }));
  assert.ok(page.includes("En attente : …"));
  assert.ok(page.includes(DROITS));
  assert.ok(!page.includes("<input"));
  assert.ok(!page.includes("<button"));
  assert.ok(!page.includes("Comment brancher"));
});

test("adresse des devis : une lecture impossible se dit avec la phrase de l'action", () => {
  const page = bloc(null, { erreurDeLecture: "L'adresse des devis n'a pas pu être lue. Réessayez." });
  assert.ok(page.includes("L'adresse des devis n'a pas pu être lue. Réessayez."));
  assert.ok(!page.includes("<input"));
});

test("adresse des devis : le mode d'emploi dit les quatre gestes, ce qu'est un CNAME, et de ne jamais retirer un ancien domaine", () => {
  const page = bloc(adresse({}));
  assert.ok(page.includes("Comment brancher votre adresse"));
  assert.ok(page.includes("une ligne qui dit « ce nom-là mène à telle adresse »"));
  assert.ok(page.includes(">devis<"));
  assert.ok(page.includes("yzox-command.netlify.app"));
  assert.ok(page.includes("Sur Netlify"));
  assert.ok(page.includes("cadenas"));
  assert.ok(page.includes("« Vérifier »"));
  assert.ok(page.includes("Ne retirez jamais un ancien domaine de Netlify : les liens déjà envoyés à vos clients s'en servent."));
  assert.equal((page.match(/<li>/g) ?? []).length, 4);
});

test("adresse des devis, avertissement : la phrase telle quelle, les devis ouverts, « Confirmer » et « Ne rien changer »", () => {
  const phrase = "2 devis encore ouverts sont partis avec devis.a.ch. Leurs liens continueront de marcher tant que devis.a.ch reste branché sur Netlify : ne retirez pas ce domaine de Netlify. Confirmez pour enregistrer devis.b.ch.";
  const page = rendre(createElement(AvertissementAdresse, { avertissement: { phrase, devisOuverts: 2 }, enCours: false, onConfirmer: () => {}, onAnnuler: () => {} }));
  assert.ok(page.includes(phrase));
  assert.ok(page.includes("2 devis encore ouverts"));
  assert.ok(page.includes(">Confirmer<"));
  assert.ok(page.includes(">Ne rien changer<"));
  // Nom à accents : la forme convertie vient de l'action, montrée avant d'enregistrer ; pas de nombre de devis s'il n'y en a pas.
  const accents = "devis.bücher.ch s'écrit devis.xn--bcher-kva.ch sur internet : c'est cette forme qui sera enregistrée, et c'est elle qu'il faut ajouter chez l'hébergeur du domaine et sur Netlify. Confirmez pour enregistrer devis.xn--bcher-kva.ch.";
  const conversion = rendre(createElement(AvertissementAdresse, { avertissement: { phrase: accents, devisOuverts: 0 }, enCours: false, onConfirmer: () => {}, onAnnuler: () => {} }));
  assert.ok(conversion.includes("devis.xn--bcher-kva.ch"));
  assert.ok(!conversion.includes("devis encore ouvert"));
});

test("adresse des devis, reprise : « Reprendre » avec le nom de l'autre entreprise", () => {
  const page = rendre(createElement(RepriseAdresse, { entreprise: "FS Plâtrerie et Peinture", enCours: false, onReprendre: () => {} }));
  assert.ok(page.includes("Reprendre ici l'adresse saisie pour FS Plâtrerie et Peinture"));
});

test("adresse Netlify du site pour le mode d'emploi : SITE_NAME, sinon APP_URL en .netlify.app, sinon inconnue", () => {
  assert.equal(cibleNetlify({ SITE_NAME: "yzox-command" }), "yzox-command.netlify.app");
  assert.equal(cibleNetlify({ APP_URL: "https://yzox-command.netlify.app" }), "yzox-command.netlify.app");
  assert.equal(cibleNetlify({ APP_URL: "https://app.erigo.ch" }), null);
  assert.equal(cibleNetlify({}), null);
});

test("page d'une entreprise, « Ce que voient vos clients » : un renvoi vers l'adresse des devis de la carte, avec son état", async () => {
  const { VitrineSection } = await import("../(plein-ecran)/entreprises/[id]/vitrine-section");
  const checklist = { signatory: true, phone: true, email: true, uid: false, logo: false, signature: false, mail: false };
  const page = rendre(
    createElement(VitrineSection, {
      companyId: ID,
      name: "Carrelage",
      displayName: "FS Carrelage Sàrl",
      letters: "FS",
      appLetters: "FSC",
      savedLetters: null,
      defaultLetters: "FSC",
      material: "carreau",
      brandColor: null,
      logoUrl: null,
      hasLogo: false,
      checklist,
      progres: { done: 3, total: 7 },
      carteHref: `/carte-entreprise/${ID}`,
      adresseDevis: adresse({ etat: "branche", domaine: "devis.fs-carrelage.ch", phrase: "Branché : vos liens partent avec devis.fs-carrelage.ch." }),
      signature: { companyId: ID, signatory: null, canEdit: false, carteHref: `/carte-entreprise/${ID}`, signature: null, others: [] },
    }),
  );
  const lien = page.match(/<a [^>]*data-renvoi-adresse-devis[^>]*>/)?.[0] ?? "";
  assert.match(lien, new RegExp(`href="/carte-entreprise/${ID}#adresse-des-devis"`));
  assert.ok(page.includes("Branché : vos liens partent avec devis.fs-carrelage.ch."));
});

test("« Voir comme le client » : la bande de l'équipe dit par quoi commencera le lien, l'espace du client ne change pas", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync("src/app/apercu/devis/[quoteId]/page.tsx", "utf8");
  assert.match(page, /const debutDuLien = await debutDesLiensClient\(companyId\);/);
  const bande = page.slice(page.indexOf("Aperçu : votre client verra cette page"), page.indexOf("<ClientSpace"));
  assert.ok(bande.includes("Son lien commencera par"));
  assert.ok(bande.includes("{debutDuLien}"));
  // L'espace du client reçoit exactement les mêmes choses qu'avant.
  assert.match(page, /<ClientSpace view=\{view\} token=\{`apercu-\$\{quoteId\}`\} mode="apercu" pdfHref=\{`\/api\/devis\/\$\{quoteId\}\/pdf\?apercu=1`\} \/>/);
});
