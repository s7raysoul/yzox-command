import assert from "node:assert/strict";
import { test } from "node:test";
import { buttonClass } from "./button";

const HEIGHT_RE = /(?:^|\s)(?:[\w-]+:)*h-/g;
const heights = (classes: string) => classes.split(/\s+/).filter((name) => /^(?:[\w-]+:)*h-/.test(name));

test("bouton principal : à l'encre, hauteur du bouton principal (48 px au doigt)", () => {
  const classes = buttonClass({ variant: "primary" });
  assert.ok(classes.includes("bg-ink"));
  assert.ok(classes.includes("text-on-ink"));
  assert.deepEqual(heights(classes), ["h-(--control-h-primary)"]);
});

test("autres variantes et tailles : hauteur des commandes, 32 px sur ordinateur pour la petite taille", () => {
  assert.deepEqual(heights(buttonClass()), ["h-(--control-h)"]);
  assert.deepEqual(heights(buttonClass({ variant: "danger" })), ["h-(--control-h)"]);
  assert.deepEqual(heights(buttonClass({ variant: "primary", size: "sm" })), ["h-(--control-h)", "pointer-fine:lg:h-8"]);
  assert.deepEqual(heights(buttonClass({ size: "lg" })), ["h-12"]);
  assert.deepEqual(heights(buttonClass({ variant: "primary", size: "lg" })), ["h-12"]);
});

test("hauteur fixée par l'appelant : aucune autre classe de hauteur", () => {
  assert.deepEqual(heights(buttonClass({ variant: "primary", className: "h-12 w-full" })), ["h-12"]);
  assert.deepEqual(heights(buttonClass({ variant: "primary", className: "max-sm:h-12" })), ["max-sm:h-12"]);
  assert.deepEqual(heights(buttonClass({ className: "h-11 w-full px-3" })), ["h-11"]);
  assert.deepEqual(heights(buttonClass({ size: "sm", className: "h-full" })), ["h-full"]);
  assert.equal(buttonClass({ variant: "primary", className: "h-12 w-full text-body" }).match(HEIGHT_RE)?.length, 1);
});

test("min-h n'est pas une hauteur fixée : la hauteur de la taille reste", () => {
  assert.deepEqual(heights(buttonClass({ variant: "primary", className: "min-h-11" })), ["h-(--control-h-primary)"]);
  assert.deepEqual(heights(buttonClass({ className: "min-h-11 w-full" })), ["h-(--control-h)"]);
});

test("bouton danger : contour d'encre, jamais de rouge plein ; bord au trait des champs", () => {
  const classes = buttonClass({ variant: "danger" });
  assert.ok(classes.includes("border-fg"));
  assert.ok(classes.includes("border-[length:var(--trait-champ)]"));
  // Expression qui ne se trouve pas elle-même : le garde-fou du rouge permis lit aussi ce fichier.
  assert.doesNotMatch(classes, /bg-dange[r]|text-on-soli[d]/);
  assert.ok(buttonClass({ variant: "secondary" }).includes("border-[length:var(--trait-champ)] border-line-strong"));
});
