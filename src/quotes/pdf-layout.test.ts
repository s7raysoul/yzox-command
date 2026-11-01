import assert from "node:assert/strict";
import { test } from "node:test";
import { ADDRESS_WINDOW, mm } from "@/lib/envelope";
import { CLIENT_BLOCK, PAGE_PADDING_TOP, PAGE_PADDING_X, PAGE_WIDTH } from "./pdf-layout";

// Interligne des lignes d'adresse du PDF : 9 pt × 1,35.
const LINE = 12.15;
const EPSILON = 1e-6;

test("adresse du client : 4 lignes entièrement dans la fenêtre C5/6 réduite de 4 mm de chaque côté", () => {
  const right = PAGE_WIDTH - PAGE_PADDING_X;
  const block = {
    left: right - CLIENT_BLOCK.width,
    right,
    top: PAGE_PADDING_TOP + CLIENT_BLOCK.marginTop,
    bottom: PAGE_PADDING_TOP + CLIENT_BLOCK.marginTop + Math.max(CLIENT_BLOCK.minHeight, 4 * LINE),
  };
  const frame = {
    left: mm(ADDRESS_WINDOW.left + 4),
    right: mm(ADDRESS_WINDOW.left + ADDRESS_WINDOW.width - 4),
    top: mm(ADDRESS_WINDOW.top + 4),
    bottom: mm(ADDRESS_WINDOW.top + ADDRESS_WINDOW.height - 4),
  };
  assert.ok(block.left >= frame.left - EPSILON, `bord gauche ${block.left} < ${frame.left}`);
  assert.ok(block.right <= frame.right + EPSILON, `bord droit ${block.right} > ${frame.right}`);
  assert.ok(block.top >= frame.top - EPSILON, `haut ${block.top} < ${frame.top}`);
  assert.ok(block.bottom <= frame.bottom + EPSILON, `bas ${block.bottom} > ${frame.bottom}`);
});

test("adresse du client : le texte qui suit repart sous la fenêtre", () => {
  const bottom = PAGE_PADDING_TOP + CLIENT_BLOCK.marginTop + CLIENT_BLOCK.minHeight;
  assert.ok(Math.abs(bottom - mm(ADDRESS_WINDOW.top + ADDRESS_WINDOW.height - 4)) < EPSILON);
  assert.ok(CLIENT_BLOCK.width > 200, "assez large pour une adresse sur une ligne");
});
