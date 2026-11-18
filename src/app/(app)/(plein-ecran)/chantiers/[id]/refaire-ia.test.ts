import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { PanneauRefaire } from "./refaire-ia";

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

test("refaire avec l'IA : la confirmation, ce qui sera perdu, « Refaire avec l'IA » et « Garder la lettre »", () => {
  const page = renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: routeur as never },
      createElement(MessagesProvider, null, createElement(PanneauRefaire, { ouvert: false, onFermer: () => {}, projectId: "p", companyId: "c", kind: "prise_de_contact" })),
    ),
  ).replace(/&#x27;/g, "'");
  // Titre de panneau : le « ? » collé au mot d'avant par une espace insécable (kit/insecables.ts).
  assert.ok(page.includes("Refaire la lettre avec l'IA ?"));
  assert.ok(page.includes("Les corrections faites à la main seront perdues"));
  assert.ok(page.includes(">Refaire avec l'IA<") || page.includes("Refaire avec l'IA</button>"));
  assert.ok(page.includes("Garder la lettre"));
});

test("fin de « Refaire avec l'IA » : une rédaction sautée dit la phrase du serveur, jamais « Nouvelle version prête »", async () => {
  const { messageDeFin } = await import("./refaire-fin");
  const phrase = "Une rédaction est déjà en cours pour cette lettre : rien de nouveau n'a été lancé.";
  assert.equal(messageDeFin("prise_de_contact", { message: phrase, sautee: true }), phrase);
  assert.equal(messageDeFin("offre", { message: phrase, sautee: true }), phrase);
  // Sautée sans phrase lue : la phrase par défaut, toujours pas « prête ».
  assert.equal(messageDeFin("prise_de_contact", { sautee: true }), phrase);
  assert.doesNotMatch(messageDeFin("offre", { message: "  ", sautee: true }), /prête/);
  // Faite : la nouvelle version, avec le mot juste ; le message « Terminé » du suivi n'est pas repris.
  assert.equal(messageDeFin("prise_de_contact", { message: "Terminé", sautee: false }), "Nouvelle version de la lettre prête : relisez-la.");
  assert.equal(messageDeFin("offre", { message: "Terminé" }), "Nouvelle version de l'offre prête : relisez-la.");
  assert.equal(messageDeFin("offre", undefined), "Nouvelle version de l'offre prête : relisez-la.");
});
