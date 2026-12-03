import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { champDuRefus, lireReponseAjout, validerAjout, type ChampAjout } from "./ajout";
import { CANTONS, cantonsPourChoisir, nomDuCanton } from "./cantons";
import { adresseDuCarnet, argumentsDeRecherche, lireFiltres, lireReponseChercher, pastillesDesCantons, phraseDeLaSuite, phraseDuCarnet, SANS_FILTRE, sousTitreBureau } from "./carnet";

// ——— Les cantons ———

test("cantons : la liste du code est celle de la base (public.cantons_suisses, dernière migration qui la définit)", () => {
  const migrations = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
  const derniere = migrations.filter((f) => /create (or replace )?function public\.cantons_suisses\(/.test(readFileSync(`supabase/migrations/${f}`, "utf8"))).pop();
  assert.ok(derniere, "une migration définit cantons_suisses");
  const sql = readFileSync(`supabase/migrations/${derniere}`, "utf8");
  const corps = /function public\.cantons_suisses\(\)[\s\S]*?array\[([\s\S]*?)\]/.exec(sql)?.[1] ?? "";
  const sigles = [...corps.matchAll(/'([A-Z]{2})'/g)].map((m) => m[1]);
  assert.deepEqual(sigles, CANTONS.map((c) => c.sigle));
});

test("cantons : les quatre de l'application d'abord, puis les autres par nom", () => {
  const liste = cantonsPourChoisir();
  assert.deepEqual(liste.slice(0, 4).map((c) => c.sigle), ["VD", "FR", "GE", "NE"]);
  assert.equal(liste.length, 26);
  assert.equal(liste[4].nom, "Appenzell Rhodes-Extérieures");
  assert.equal(nomDuCanton("GE"), "Genève");
  assert.equal(nomDuCanton("XX"), "XX");
});

// ——— L'adresse de la page et l'appel ———

test("filtres : lus dans l'adresse, une valeur inconnue est ignorée", () => {
  assert.deepEqual(lireFiltres({}), SANS_FILTRE);
  assert.deepEqual(lireFiltres({ canton: "vd", q: "  Dupont ", origine: "main", tri: "nom" }), { canton: "VD", q: "Dupont", aLaMain: true, tri: "nom" });
  assert.equal(lireFiltres({ canton: "sans" }).canton, "sans");
  assert.equal(lireFiltres({ canton: "XX" }).canton, null);
  assert.equal(lireFiltres({ canton: ["FR", "VD"] }).canton, "FR");
  assert.equal(lireFiltres({ origine: "avis", tri: "autre" }).aLaMain, false);
  assert.equal(lireFiltres({ q: "a".repeat(300) }).q.length, 100);
});

test("adresse : les valeurs par défaut ne s'écrivent pas, l'aller-retour garde tout", () => {
  assert.equal(adresseDuCarnet(SANS_FILTRE), "/architectes");
  const f = { canton: "GE" as const, q: "Müller & fils", aLaMain: true, tri: "nom" as const };
  const href = adresseDuCarnet(f);
  assert.equal(href, "/architectes?canton=GE&q=M%C3%BCller+%26+fils&origine=main&tri=nom");
  assert.deepEqual(lireFiltres(Object.fromEntries(new URL(href, "http://x").searchParams)), f);
  assert.equal(adresseDuCarnet(f, { canton: null }), "/architectes?q=M%C3%BCller+%26+fils&origine=main&tri=nom");
});

test("appel : le canton, la clé de recherche (searchKey), l'origine, l'ordre et la page", () => {
  assert.deepEqual(argumentsDeRecherche(SANS_FILTRE), { p_canton: undefined, p_cle: undefined, p_origine: undefined, p_tri: "activite", p_limite: 50, p_apres: 0 });
  assert.deepEqual(argumentsDeRecherche({ canton: "sans", q: "Müller SA", aLaMain: true, tri: "nom" }, 50), {
    p_canton: "inconnu",
    p_cle: "muller",
    p_origine: "main",
    p_tri: "nom",
    p_limite: 50,
    p_apres: 50,
  });
  // Une recherche qui ne garde rien (« SA ») ne filtre pas ; les limites de la base sont tenues.
  assert.equal(argumentsDeRecherche({ ...SANS_FILTRE, q: "SA" }).p_cle, undefined);
  assert.equal(argumentsDeRecherche(SANS_FILTRE, -3, 900).p_limite, 200);
  assert.equal(argumentsDeRecherche(SANS_FILTRE, -3).p_apres, 0);
});

// ——— La réponse et les pastilles ———

test("réponse : lue sans confiance aveugle", () => {
  assert.deepEqual(lireReponseChercher(null), { total: 0, avecEmail: 0, parCanton: [], bureaux: [] });
  const r = lireReponseChercher({
    total: 2,
    avec_email: 1,
    par_canton: [{ canton: "FR", n: 1 }, { canton: null, n: 1 }],
    bureaux: [{ id: "a", name: "Atelier", canton: "FR", origine: "main", projects_total: 3, relevant_90d: 1, cantons_chantiers: ["FR", 4] }, { name: "sans id" }],
  });
  assert.equal(r.bureaux.length, 1);
  assert.deepEqual(r.bureaux[0].cantons_chantiers, ["FR"]);
  assert.equal(r.bureaux[0].email, null);
  assert.deepEqual(r.parCanton, [{ canton: "FR", n: 1 }, { canton: null, n: 1 }]);
});

test("pastilles : Tous, les quatre cantons même à zéro, les autres présents, puis Sans canton", () => {
  // Aujourd'hui : tout est sans canton.
  assert.deepEqual(
    pastillesDesCantons([{ canton: null, n: 416 }], null).map((p) => `${p.label} ${p.n}${p.pris ? " *" : ""}`),
    ["Tous 416 *", "Vaud 0", "Fribourg 0", "Genève 0", "Neuchâtel 0", "Sans canton 416"],
  );
  // Demain : presque tout rangé ; Berne a des bureaux, Sans canton reste pour les autres.
  const p = pastillesDesCantons([{ canton: "BE", n: 4 }, { canton: "FR", n: 220 }, { canton: "NE", n: 180 }, { canton: null, n: 12 }], "FR");
  assert.deepEqual(p.map((x) => x.label), ["Tous", "Vaud", "Fribourg", "Genève", "Neuchâtel", "Berne", "Sans canton"]);
  assert.equal(p[0].n, 416);
  assert.deepEqual(p.filter((x) => x.pris).map((x) => x.cle), ["FR"]);
  // Plus aucun bureau sans canton : la pastille s'en va, sauf si elle est prise (le lien partagé reste lisible).
  assert.equal(pastillesDesCantons([{ canton: "FR", n: 3 }], null).some((x) => x.cle === "sans"), false);
  assert.equal(pastillesDesCantons([{ canton: "FR", n: 3 }], "sans").at(-1)?.pris, true);
  assert.equal(pastillesDesCantons([], "ZH").at(-1)?.label, "Zurich");
});

test("phrases : le choix se lit en mots", () => {
  assert.equal(phraseDuCarnet({ total: 416, avecEmail: 2 }, SANS_FILTRE), "416 bureaux, dont 2 avec e-mail.");
  assert.equal(phraseDuCarnet({ total: 1, avecEmail: 0 }, { ...SANS_FILTRE, canton: "VS" }), "1 bureau dans le canton du Valais, dont 0 avec e-mail.");
  assert.equal(phraseDuCarnet({ total: 3, avecEmail: 1 }, { ...SANS_FILTRE, canton: "GE", q: "dupont" }), "3 bureaux dans le canton de Genève pour «\u00a0dupont\u00a0», dont 1 avec e-mail.");
  assert.equal(phraseDuCarnet({ total: 0, avecEmail: 0 }, { ...SANS_FILTRE, canton: "sans", aLaMain: true }), "Aucun bureau ajouté à la main sans canton.");
  assert.equal(phraseDuCarnet({ total: 0, avecEmail: 0 }, SANS_FILTRE), "Aucun bureau pour l'instant.");
  assert.equal(phraseDeLaSuite(50, 416), "50 sur 416 montrés.");
  assert.equal(phraseDeLaSuite(16, 16), null);
});

// ——— Ajouter un architecte ———

const vide: Record<ChampAjout, string> = { nom: "", canton: "", adresse: "", email: "", telephone: "", site: "", note: "" };

test("ajout : le nom est obligatoire et doit désigner un bureau (architectNameKey)", () => {
  const r1 = validerAjout(vide);
  assert.equal(r1.ok, false);
  assert.match(!r1.ok ? (r1.erreurs.nom ?? "") : "", /nom du bureau/);
  const r2 = validerAjout({ ...vide, nom: "SA" });
  assert.match(!r2.ok ? (r2.erreurs.nom ?? "") : "", /nom complet/);
  const r3 = validerAjout({ ...vide, nom: "  Atelier   Dupont Sàrl " });
  assert.ok(r3.ok);
  assert.deepEqual(r3.ok && r3.args, {
    p_nom: "Atelier Dupont Sàrl",
    p_cle: "atelier dupont",
    p_canton: undefined,
    p_adresse: undefined,
    p_email: undefined,
    p_telephone: undefined,
    p_site: undefined,
    p_notes: undefined,
  });
});

test("ajout : chaque champ faux a son message, rien ne part", () => {
  const r = validerAjout({ ...vide, nom: "Atelier Dupont", canton: "XX", email: "dupont@", telephone: "abc", site: "http://localhost", note: "x".repeat(5001) });
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(!r.ok ? r.erreurs : {}).sort(), ["canton", "email", "note", "site", "telephone"]);
});

test("ajout : les valeurs sont nettoyées (canton en sigle, e-mail en minuscules, https:// devant le site)", () => {
  const r = validerAjout({ ...vide, nom: "Atelier Dupont", canton: "vd", adresse: " Rue du Lac 3,  1003 Lausanne ", email: " Info@Dupont.CH ", telephone: "021 312 45 67", site: "www.dupont.ch", note: " Ami " });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.args.p_canton, "VD");
  assert.equal(r.args.p_adresse, "Rue du Lac 3, 1003 Lausanne");
  assert.equal(r.args.p_email, "info@dupont.ch");
  assert.equal(r.args.p_site, "https://www.dupont.ch");
  assert.equal(r.args.p_notes, "Ami");
});

test("ajout : la réponse de la base (cree, existe, refus 22023, autre erreur)", () => {
  assert.deepEqual(lireReponseAjout({ action: "cree", message: "Bureau ajouté.", bureau: { id: "u1" } }, null), { etat: "cree", id: "u1", message: "Bureau ajouté." });
  assert.deepEqual(lireReponseAjout({ action: "existe", message: "Ce bureau est déjà dans le carnet.", bureau: { id: "u2" } }, null), {
    etat: "existe",
    id: "u2",
    message: "Ce bureau est déjà dans le carnet.",
  });
  assert.deepEqual(lireReponseAjout(null, { code: "22023", message: "L'adresse e-mail n'est pas valide." }), { etat: "refus", champ: "email", message: "L'adresse e-mail n'est pas valide." });
  assert.equal(lireReponseAjout(null, { code: "57014", message: "canceling statement" }).etat, "echec");
  assert.equal(lireReponseAjout({ action: "cree" }, null).etat, "echec");
});

test("ajout : chaque refus de la base va près de son champ", () => {
  // Les messages de architecte_ajouter (migration 20261204100000), mot pour mot.
  const attendus: [string, ChampAjout | null][] = [
    ["Le nom du bureau est obligatoire.", "nom"],
    ["Le nom du bureau est trop long (200 caractères au maximum).", "nom"],
    ["Ce nom ne désigne pas un bureau : donnez son nom complet (au moins trois lettres hors forme juridique).", "nom"],
    ["Canton inconnu : choisissez un canton suisse (sigle de deux lettres, par exemple VD).", "canton"],
    ["L'adresse est trop longue (300 caractères au maximum).", "adresse"],
    ["L'adresse e-mail n'est pas valide.", "email"],
    ["Le numéro de téléphone est trop long (40 caractères au maximum).", "telephone"],
    ["Le site web doit être une adresse internet valide (https://…).", "site"],
    ["Les notes sont trop longues (5000 caractères au maximum).", "note"],
    ["Réservé à l'équipe.", null],
  ];
  for (const [message, champ] of attendus) assert.equal(champDuRefus(message), champ, message);
  const sql = readFileSync("supabase/migrations/20261204100000_architectes_canton.sql", "utf8");
  for (const [message] of attendus) assert.ok(sql.includes(message.replace(/'/g, "''")), `message de la base : ${message}`);
});

test("ligne d'un bureau : la localité, ses chantiers pour vous, ajouté à la main", () => {
  assert.equal(sousTitreBureau({ address: "Rue du Lac 3, 1630 Bulle", relevant_90d: 6, origine: "avis" }), "Bulle · 6 chantiers pour vous en 3 mois");
  assert.equal(sousTitreBureau({ address: null, relevant_90d: 1, origine: "main" }), "1 chantier pour vous en 3 mois · ajouté à la main");
  assert.equal(sousTitreBureau({ address: null, relevant_90d: 0, origine: "avis" }), null);
});
