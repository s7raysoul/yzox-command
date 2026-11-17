import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DELAI_RETOUR_MS, EXPIRATION_RETOUR_MS, noterOuverture, oublierOuverture, QUESTION_AU_RETOUR, questionAuRetour } from "./relance-retour";
import { VueRelance } from "./relance-vue";

// La relance ouverte dans la messagerie : la question « est-elle partie ? » revient au retour, même après un rechargement,
// pour qu'elle ne parte pas deux fois sans le savoir. Le stockage peut être bloqué.

const memoire = () => {
  const m = new Map<string, string>();
  return () => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
};
const bloque = () => {
  throw new Error("stockage bloqué");
};

test("la messagerie ouverte pour une relance : la question revient au retour, pour cette relance seulement, pas trop tôt ni trop tard", () => {
  const acces = memoire();
  const t0 = 1_000_000;
  noterOuverture("f1", t0, acces);
  assert.equal(questionAuRetour("f1", t0 + 1000, acces), false, "le temps d'ouvrir la messagerie");
  assert.equal(questionAuRetour("f1", t0 + DELAI_RETOUR_MS + 1, acces), true);
  assert.equal(questionAuRetour("f2", t0 + DELAI_RETOUR_MS + 1, acces), false, "une autre relance");
  // Répondu : plus de question.
  oublierOuverture(acces);
  assert.equal(questionAuRetour("f1", t0 + DELAI_RETOUR_MS + 1, acces), false);
  // Une ouverture trop ancienne est oubliée.
  noterOuverture("f1", t0, acces);
  assert.equal(questionAuRetour("f1", t0 + EXPIRATION_RETOUR_MS + 1, acces), false);
  assert.equal(questionAuRetour("f1", t0 + DELAI_RETOUR_MS + 1, acces), false, "oubliée pour de bon");
  // Stockage bloqué ou illisible : rien ne casse, pas de question.
  assert.doesNotThrow(() => noterOuverture("f1", t0, bloque));
  assert.doesNotThrow(() => oublierOuverture(bloque));
  assert.equal(questionAuRetour("f1", t0, bloque), false);
  const abime = memoire();
  abime().setItem("devis:relance-messagerie", "pas du json");
  assert.equal(questionAuRetour("f1", t0, abime), false);
});

test("au retour : la question dite telle quelle ; le panneau note l'ouverture, l'oublie après une réponse, et la page la repose", () => {
  const rien = () => {};
  const html = renderToStaticMarkup(
    createElement(VueRelance, {
      relance: { id: "f1", objet: "o", message: "t", destinataire: "c@x.ch", enSuspens: false, signature: "", direct: null, messagerie: { href: "mailto:c@x.ch", copyText: null }, crochets: null, avecLienDuDevis: false },
      etape: "partie",
      retour: true,
      valeurs: { destinataire: "c@x.ch", objet: "o", texte: "t" },
      erreur: null,
      enCours: false,
      onValeurs: rien,
      onEtape: rien,
      onEnregistrer: rien,
      onEnvoyer: rien,
      onMessagerie: rien,
      onPartie: rien,
      onEcarter: rien,
      onConfirmerPartie: rien,
      onRenvoyer: rien,
    }),
  ).replace(/&#x27;/g, "'");
  assert.ok(html.includes(QUESTION_AU_RETOUR));
  assert.match(html, /Oui, elle est partie/);
  assert.match(html, /Pas encore/);

  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  const panneau = envoi.slice(envoi.indexOf("export function PanneauRelance("), envoi.indexOf("/** Ouvert d'office sur la manière du dernier envoi"));
  assert.match(panneau, /onMessagerie=\{\(\) => \{\n(?:\s*\/\/.*\n)*\s*noterOuverture\(relance\.id\);/);
  const fin = panneau.slice(panneau.indexOf("function fin("), panneau.indexOf("function enregistrer("));
  assert.ok(fin.indexOf("if (r?.error) return setErreur(r.error);") < fin.indexOf("oublierOuverture();"), "oubliée seulement après une réussite");
  assert.match(panneau, /const etape: EtapeRelance = retour && etapeLue === "lire" && !relance\.enSuspens \? "partie" : etapeLue;/);
  const ecran = readFileSync(fileURLToPath(new URL("./ecran-devis.tsx", import.meta.url)), "utf8");
  assert.match(ecran, /if \(!questionAuRetour\(r\.id\)\) return;\n\s*setRetourRelance\(true\);\n\s*setPanneau\("relance"\);/);
  assert.match(ecran, /document\.addEventListener\("visibilitychange", surChangement\);/);
});
