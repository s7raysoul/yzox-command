import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EnvoiPanel } from "./envoi-panel";

// Boîte d'envoi réservée aux administrateurs (17.11.2026) : rendu du panneau « Envoi des e-mails » pour les deux rôles.
// Aucune action n'est appelée, aucune connexion.

const REGLEE = {
  smtp_host: "smtp.serveur-essai.invalid",
  smtp_port: 2525,
  smtp_user: "offres@entreprise-essai.invalid",
  from_name: "Entreprise Essai",
  verified_at: "2026-11-17T08:00:00Z",
};

function rendu(admin: boolean, summary: typeof REGLEE | null) {
  return renderToStaticMarkup(
    createElement(EnvoiPanel, { admin, summary, defaultEmail: "contact@entreprise-essai.invalid", defaultName: "Entreprise Essai", action: async () => null }),
  );
}

const texte = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();

test("envoi des e-mails : un membre voit l'adresse d'expédition et la phrase, sans formulaire ni bouton", () => {
  const html = rendu(false, REGLEE);
  assert.equal(
    texte(html),
    "Envoi des e-mails Les offres validées partent de offres@entreprise-essai.invalid (Infomaniak), avec une copie dans votre boîte. Connexion vérifiée Seul un administrateur peut régler la boîte d'envoi.",
  );
  for (const balise of ["<form", "<input", "<button", "<select", "<textarea"]) assert.ok(!html.includes(balise), `aucun ${balise}`);
  assert.ok(!html.includes("smtp.serveur-essai.invalid"), "pas le serveur");
  assert.ok(!html.includes("2525"), "pas le port");
});

test("envoi des e-mails : un membre, boîte pas encore réglée", () => {
  const html = rendu(false, null);
  assert.equal(texte(html), "Envoi des e-mails Pas encore configuré. Non configuré Seul un administrateur peut régler la boîte d'envoi.");
  assert.ok(!html.includes("<form") && !html.includes("<input") && !html.includes("<button"));
});

test("envoi des e-mails : un administrateur a le formulaire (adresse, mot de passe, serveur, port, « Enregistrer et vérifier »)", () => {
  const html = rendu(true, REGLEE);
  assert.ok(html.includes("<form"));
  for (const champ of ["smtp_user", "from_name", "smtp_password", "smtp_host", "smtp_port"]) assert.ok(html.includes(`name="${champ}"`), champ);
  assert.ok(html.includes("Enregistrer et vérifier"));
  assert.ok(!texte(html).includes("Seul un administrateur"));
  const vide = rendu(true, null);
  assert.ok(vide.includes("<form") && texte(vide).includes("l'adresse Infomaniak ci-dessous"));
});
