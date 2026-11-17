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
  assert.ok(page.includes("Refaire la lettre avec l'IA ?"));
  assert.ok(page.includes("Les corrections faites à la main seront perdues"));
  assert.ok(page.includes(">Refaire avec l'IA<") || page.includes("Refaire avec l'IA</button>"));
  assert.ok(page.includes("Garder la lettre"));
});
