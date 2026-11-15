import assert from "node:assert/strict";
import { test } from "node:test";
import { baseName, confirmeLocalProblem, confirmerAuTerminal, isLocalBase, parseRelectureArgs } from "./relecture-args";

const CODES = ["271", "281", "281.6", "282.4", "283.4"];
const parse = (s: string) => parseRelectureArgs(s.split(" ").filter(Boolean), CODES);
const error = (s: string) => {
  const r = parse(s);
  assert.equal(r.ok, false, s);
  return r.ok ? "" : r.error;
};

test("options : l'incident du contrôle (--ecrire sans --sauvegarde) est refusé", () => {
  assert.match(error("--fichier b.txt --complet --ecrire"), /--ecrire exige --sauvegarde/);
});

test("options : une option inconnue, mal écrite ou collée à sa valeur arrête tout", () => {
  assert.match(error("--fichier a.txt --ajouter=281.6,282.4 --ecrire --sauvegarde /s"), /sans « = »/);
  assert.match(error("--fichier a.txt --ajoute 281.6 --ecrire --sauvegarde /s"), /Option inconnue : --ajoute/);
  assert.match(error("--fichier a.txt --complet extra"), /Argument inattendu : extra/);
  assert.match(error("--fichier a.txt --ajouter --ecrire"), /--ajouter attend une valeur/);
  assert.match(error("--fichier a.txt --complet --complet"), /deux fois/);
  assert.match(error("--fichier a.txt --sauvegarde /a --sauvegarde /b --complet --ecrire"), /deux fois/);
  assert.match(error("--fichier a.txt --ajouter 281.6,999"), /inconnus : 999/);
});

test("options : pour écrire, le mode est dit en toutes lettres, un seul", () => {
  assert.match(error("--fichier a.txt --ecrire --sauvegarde /s"), /dites le mode en toutes lettres/);
  assert.match(error("--fichier a.txt --complet --ajouter 281.6 --ecrire --sauvegarde /s"), /un seul mode/);
  assert.match(error("--fichier a.txt --complet --ecrire --sauvegarde /s --fiche Charpente=214"), /--fiche ne sert qu'à l'aperçu/);
  assert.match(error("--fichier a.txt --complet --sauvegarde /s"), /--sauvegarde ne sert qu'avec --ecrire/);
  assert.match(error("--complet"), /Donnez la liste des chantiers/);
});

test("options : formes acceptées", () => {
  assert.deepEqual(parse("--fichier a.txt --ajouter 281.6,282.4 --ecrire --sauvegarde /s"), {
    ok: true,
    args: { action: "relire", sources: { ids: [], fichiers: ["a.txt"] }, mode: "ajout", ajouter: ["281.6", "282.4"], ecrire: true, sauvegarde: "/s", fiches: [], verifierFiches: true, confirmeLocal: false },
  });
  const blanc = parse("--fichier b.txt --fiche Plâtrerie=271,283.2 --fiche Charpente=214");
  assert.ok(blanc.ok && blanc.args.action === "relire" && blanc.args.mode === "complet" && !blanc.args.ecrire && blanc.args.fiches.length === 2);
  assert.deepEqual(parse("--restaurer /s/x.json --forcer"), { ok: true, args: { action: "restaurer", fichier: "/s/x.json", forcer: true, confirmeLocal: false } });
  assert.match(error("--restaurer /s/x.json --complet"), /ne se combine qu'avec --forcer et --confirme-local/);
  assert.match(error("--fichier a.txt --forcer"), /--forcer ne sert qu'avec --restaurer/);
});

test("base locale ou distante, et nom à retaper", () => {
  assert.equal(isLocalBase("127.0.0.1:56321"), true);
  assert.equal(isLocalBase("localhost:54321"), true);
  assert.equal(isLocalBase("rfpyxplthdvhybsecnfl.supabase.co"), false);
  assert.equal(baseName("rfpyxplthdvhybsecnfl.supabase.co"), "rfpyxplthdvhybsecnfl");
});

test("confirmation : refusée hors d'un terminal ; Entrée en local ; nom de la base à retaper en distant", async () => {
  const io = (isTTY: boolean, answer: string) => {
    const asked: string[] = [];
    return { asked, io: { isTTY, ask: async (q: string) => (asked.push(q), answer), log: () => {} } };
  };
  const hors = io(false, "");
  assert.equal(await confirmerAuTerminal("127.0.0.1:54321", hors.io), false);
  assert.equal(await confirmerAuTerminal("rfpyxplthdvhybsecnfl.supabase.co", io(false, "rfpyxplthdvhybsecnfl").io), false);
  assert.deepEqual(hors.asked, [], "rien n'est demandé hors d'un terminal");
  assert.equal(await confirmerAuTerminal("127.0.0.1:54321", io(true, "").io), true);
  assert.equal(await confirmerAuTerminal("127.0.0.1:54321", io(true, "non").io), false);
  assert.equal(await confirmerAuTerminal("rfpyxplthdvhybsecnfl.supabase.co", io(true, "").io), false);
  assert.equal(await confirmerAuTerminal("rfpyxplthdvhybsecnfl.supabase.co", io(true, "rfpyxplthdvhybsecnfl").io), true);
});

test("options : --fiches-non-saisies seulement en écriture, dans les deux modes", () => {
  assert.match(error("--fichier a.txt --complet --fiches-non-saisies"), /ne sert qu'avec --ecrire/);
  const ajout = parse("--fichier a.txt --ajouter 283.4 --ecrire --sauvegarde /s --fiches-non-saisies");
  assert.ok(ajout.ok && ajout.args.action === "relire" && ajout.args.verifierFiches === false);
  const r = parse("--fichier a.txt --complet --ecrire --sauvegarde /s --fiches-non-saisies");
  assert.ok(r.ok && r.args.action === "relire" && r.args.verifierFiches === false);
});

test("--confirme-local : accepté avec --ecrire ou --restaurer, refusé sans eux", () => {
  const ecrire = parse("--fichier b.txt --complet --ecrire --sauvegarde /s --confirme-local");
  assert.ok(ecrire.ok && ecrire.args.action === "relire" && ecrire.args.confirmeLocal === true);
  const remise = parse("--restaurer /s/x.json --confirme-local");
  assert.deepEqual(remise, { ok: true, args: { action: "restaurer", fichier: "/s/x.json", forcer: false, confirmeLocal: true } });
  assert.match(error("--fichier b.txt --complet --confirme-local"), /--confirme-local ne sert qu'avec --ecrire ou --restaurer/);
  assert.match(error("--fichier b.txt --ajouter 281.6 --confirme-local"), /--confirme-local ne sert qu'avec --ecrire ou --restaurer/);
  assert.match(error("--fichier b.txt --complet --ecrire --sauvegarde /s --confirme-local --confirme-local"), /deux fois/);
});

test("--confirme-local : remplace la pause en local, même hors terminal ; refusé sur une base distante, rien n'est demandé", async () => {
  const io = (isTTY: boolean) => {
    const asked: string[] = [];
    const logs: string[] = [];
    return { asked, logs, io: { isTTY, ask: async (q: string) => (asked.push(q), "rfpyxplthdvhybsecnfl"), log: (m: string) => logs.push(m) } };
  };
  const local = io(false);
  assert.equal(await confirmerAuTerminal("127.0.0.1:54321", local.io, true), true);
  assert.equal(await confirmerAuTerminal("localhost:54321", io(false).io, true), true);
  assert.deepEqual(local.asked, [], "pas de pause");
  assert.match(local.logs[0], /Confirmé d'avance par --confirme-local/);
  for (const isTTY of [false, true]) {
    const distant = io(isTTY);
    assert.equal(await confirmerAuTerminal("rfpyxplthdvhybsecnfl.supabase.co", distant.io, true), false, `distant, terminal ${isTTY}`);
    assert.deepEqual(distant.asked, [], "rien n'est demandé : l'option est refusée, pas contournée");
    assert.match(distant.logs[0], /ne vaut que pour une base locale/);
  }
  assert.equal(confirmeLocalProblem("127.0.0.1:56321"), null);
  assert.match(confirmeLocalProblem("rfpyxplthdvhybsecnfl.supabase.co")!, /Rien n'est fait/);
  assert.match(confirmeLocalProblem("127.0.0.1.evil.example")!, /ne vaut que pour une base locale/, "un faux 127.0.0.1 n'est pas local");
});
