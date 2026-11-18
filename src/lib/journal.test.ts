import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { masquerAdresses, pourLeJournal } from "./journal";

// Le journal du serveur ne reçoit jamais un objet d'erreur entier (relecture du 18.11.2026) : l'erreur d'un envoi porte les
// adresses refusées (nodemailer : rejected, rejectedErrors, response), celle de la base la ligne refusée (details). Seuls le
// message, adresses masquées, et le code passent (pourLeJournal).

test("pourLeJournal : le message masqué et le code, rien d'autre ; jamais une adresse", () => {
  const envoi = Object.assign(new Error("Can't send mail - all recipients were rejected: 550 <client@example.invalid> unknown"), {
    code: "EENVELOPE",
    rejected: ["client@example.invalid"],
    rejectedErrors: [{ recipient: "client@example.invalid", response: "550 client@example.invalid" }],
    response: "550 5.1.1 <client@example.invalid>",
  });
  const lu = pourLeJournal(envoi);
  assert.deepEqual(Object.keys(lu).sort(), ["code", "message"]);
  assert.equal(lu.code, "EENVELOPE");
  assert.equal(lu.message, "Can't send mail - all recipients were rejected: 550 <[adresse]> unknown");
  assert.doesNotMatch(JSON.stringify(lu), /@/);
  // Une erreur de la base : ses détails (la ligne refusée) ne passent pas.
  const base = { message: "new row violates check constraint", code: "23514", details: "Failing row contains (M. Rochat, rochat@example.invalid)" };
  assert.deepEqual(pourLeJournal(base), { message: "new row violates check constraint", code: "23514" });
  assert.deepEqual(pourLeJournal("texte bureau@example.invalid"), { message: "texte [adresse]", code: null });
  assert.deepEqual(pourLeJournal(null), { message: "(null sans message)", code: null });
  assert.equal(pourLeJournal(new Error("x".repeat(500))).message.length, 300);
  assert.equal(masquerAdresses("a <b.c@d.invalid>, e@f.invalid"), "a <[adresse]>, [adresse]");
});

// La règle, gardée sur tout le code du serveur : aucun appel au journal ne reçoit une erreur brute (e, error, err, erreur,
// trace, xxxError, x.error), ni seule ni dans un objet ; jamais le titre d'une alerte (il peut nommer un client). Les écrans
// d'erreur (error.tsx) écrivent dans la console du navigateur, pas dans le journal du serveur.
const ROOT = join(import.meta.dirname, "..", "..");
function fichiers(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return d.name === "node_modules" ? [] : fichiers(p);
    return /\.(ts|tsx|mts)$/.test(d.name) && !/\.test\.|-essai\./.test(d.name) && d.name !== "error.tsx" ? [relative(ROOT, join(ROOT, p)).split(sep).join("/")] : [];
  });
}

/** Les arguments d'un appel, à partir de la parenthèse ouvrante (chaînes et gabarits sautés). */
function argumentsDe(s: string, i: number): string[] {
  const out: string[] = [];
  let profondeur = 0;
  let cur = "";
  let guillemet: string | null = null;
  for (; i < s.length; i++) {
    const c = s[i];
    if (guillemet) {
      cur += c;
      if (c === "\\") cur += s[++i];
      else if (c === guillemet) guillemet = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      guillemet = c;
      cur += c;
      continue;
    }
    if ("([{".includes(c)) profondeur++;
    if (")]}".includes(c)) {
      if (profondeur === 0) return [...out, cur.trim()].filter(Boolean);
      profondeur--;
    }
    if (c === "," && profondeur === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  return out;
}

const ERREUR = String.raw`(?:e|err|error|erreur|trace|cause|[A-Za-z_$][\w$]*Error|[A-Za-z_$][\w$.?]*\.error)`;
const SEULE = new RegExp(`^${ERREUR}$`);
const DANS_UN_OBJET = new RegExp(`(?:[{,]\\s*${ERREUR}\\s*[,}])|(?::\\s*${ERREUR}\\s*[,}])`);

test("garde-fou : le journal ne reçoit jamais une erreur brute, seulement pourLeJournal (message masqué, code)", () => {
  const fautes: string[] = [];
  for (const f of [...fichiers("src"), ...fichiers("netlify")]) {
    const s = readFileSync(join(ROOT, f), "utf8");
    for (const m of s.matchAll(/console\.(?:error|warn|log|info)\(/g)) {
      const ligne = s.slice(0, m.index).split("\n").length;
      for (const a of argumentsDe(s, m.index! + m[0].length)) {
        if (SEULE.test(a) || (a.startsWith("{") && DANS_UN_OBJET.test(a)) || /message\.title/.test(a)) fautes.push(`${f}:${ligne} ${a}`);
      }
    }
  }
  assert.deepEqual(fautes, []);
});
