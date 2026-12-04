import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { champDuRefus, lireReponseAjout, validerAjout, type ChampAjout } from "./ajout";
import { CANTONS, cantonsPourChoisir, nomDuCanton } from "./cantons";
import {
  adresseAvecNombre,
  adresseDuCarnet,
  ajoutPropose,
  argumentsDeRecherche,
  lireNombreMontre,
  lireFiltres,
  lireReponseChercher,
  pastillesDesCantons,
  phraseDeLaSuite,
  phraseDuCarnet,
  SANS_FILTRE,
  sousTitreFiche,
  titreDeLaListe,
} from "./carnet";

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
  assert.deepEqual(lireFiltres({ canton: "vd", q: "  Dupont ", origine: "main", tri: "nom", nature: "personnes", contacter: "non" }), {
    canton: "VD",
    q: "Dupont",
    nature: "personne",
    aLaMain: true,
    duRegistre: false,
    nePlusContacter: true,
    tri: "nom",
  });
  assert.equal(lireFiltres({ origine: "registre" }).duRegistre, true);
  assert.equal(lireFiltres({ origine: "registre" }).aLaMain, false);
  assert.equal(lireFiltres({ origine: "annuaire" }).duRegistre, false);
  assert.equal(lireFiltres({ canton: "sans" }).canton, "sans");
  assert.equal(lireFiltres({ canton: "XX" }).canton, null);
  assert.equal(lireFiltres({ canton: ["FR", "VD"] }).canton, "FR");
  assert.equal(lireFiltres({ origine: "avis", tri: "autre" }).aLaMain, false);
  assert.equal(lireFiltres({ q: "a".repeat(300) }).q.length, 100);
  assert.equal(lireFiltres({ nature: "a-classer" }).nature, "inconnue");
  assert.equal(lireFiltres({ nature: "bureaux" }).nature, "bureau");
  assert.equal(lireFiltres({ nature: "inconnue" }).nature, null);
  assert.equal(lireFiltres({ contacter: "oui" }).nePlusContacter, false);
});

test("adresse : les valeurs par défaut ne s'écrivent pas, l'aller-retour garde tout", () => {
  assert.equal(adresseDuCarnet(SANS_FILTRE), "/architectes");
  const f = { canton: "GE" as const, q: "Müller & fils", nature: "inconnue" as const, aLaMain: true, duRegistre: false, nePlusContacter: true, tri: "nom" as const };
  const href = adresseDuCarnet(f);
  assert.equal(href, "/architectes?canton=GE&q=M%C3%BCller+%26+fils&nature=a-classer&origine=main&contacter=non&tri=nom");
  assert.deepEqual(lireFiltres(Object.fromEntries(new URL(href, "http://x").searchParams)), f);
  assert.equal(adresseDuCarnet(f, { canton: null, nature: null, nePlusContacter: false }), "/architectes?q=M%C3%BCller+%26+fils&origine=main&tri=nom");
  // « Du registre du commerce » : une origine à la fois.
  assert.equal(adresseDuCarnet(SANS_FILTRE, { duRegistre: true }), "/architectes?origine=registre");
  assert.deepEqual(lireFiltres({ origine: "registre" }), { ...SANS_FILTRE, duRegistre: true });
});

test("appel : le canton, la clé de recherche (searchKey), la nature, l'origine, la marque, l'ordre et la page", () => {
  assert.deepEqual(argumentsDeRecherche(SANS_FILTRE), {
    p_canton: undefined,
    p_cle: undefined,
    p_origine: undefined,
    p_tri: "activite",
    p_limite: 50,
    p_apres: 0,
    p_nature: undefined,
    p_ne_plus_contacter: undefined,
  });
  assert.deepEqual(argumentsDeRecherche({ canton: "sans", q: "Müller SA", nature: "personne", aLaMain: true, duRegistre: false, nePlusContacter: true, tri: "nom" }, 50), {
    p_canton: "inconnu",
    p_cle: "muller",
    p_origine: "main",
    p_tri: "nom",
    p_limite: 50,
    p_apres: 50,
    p_nature: "personne",
    p_ne_plus_contacter: true,
  });
  assert.equal(argumentsDeRecherche({ ...SANS_FILTRE, nature: "inconnue" }).p_nature, "inconnue");
  assert.equal(argumentsDeRecherche({ ...SANS_FILTRE, duRegistre: true }).p_origine, "annuaire");
  // Une recherche qui ne garde rien (« SA ») ne filtre pas ; les limites de la base sont tenues.
  assert.equal(argumentsDeRecherche({ ...SANS_FILTRE, q: "SA" }).p_cle, undefined);
  assert.equal(argumentsDeRecherche(SANS_FILTRE, -3, 900).p_limite, 200);
  assert.equal(argumentsDeRecherche(SANS_FILTRE, -3).p_apres, 0);
});

// ——— La réponse et les pastilles ———

test("réponse : lue sans confiance aveugle", () => {
  assert.deepEqual(lireReponseChercher(null), { total: 0, avecEmail: 0, parCanton: [], fiches: [] });
  const r = lireReponseChercher({
    total: 2,
    avec_email: 1,
    par_canton: [{ canton: "FR", n: 1 }, { canton: null, n: 1 }],
    bureaux: [
      { id: "a", name: "Atelier", canton: "FR", origine: "main", projects_total: 3, relevant_90d: 1, cantons_chantiers: ["FR", 4], nature: "bureau", personnes: 2 },
      { id: "b", name: "Marie Dupont", nature: "personne", bureau_id: "a", bureau_nom: "Atelier", ne_plus_contacter: true, ne_plus_contacter_le: "2026-12-04T10:00:00Z" },
      { id: "c", name: "?", nature: "chose" },
      { name: "sans id" },
    ],
  });
  assert.equal(r.fiches.length, 3);
  assert.deepEqual(r.fiches[0].cantons_chantiers, ["FR"]);
  assert.equal(r.fiches[0].email, null);
  assert.equal(r.fiches[0].personnes, 2);
  assert.equal(r.fiches[1].ne_plus_contacter, true);
  assert.equal(r.fiches[1].bureau_nom, "Atelier");
  assert.equal(r.fiches[2].nature, null, "une nature inconnue n'est jamais devinée");
  assert.deepEqual(r.parCanton, [{ canton: "FR", n: 1 }, { canton: null, n: 1 }]);
});

test("pastilles : Tous, les quatre cantons même à zéro, les autres présents, puis Sans canton", () => {
  assert.deepEqual(
    pastillesDesCantons([{ canton: null, n: 416 }], null).map((p) => `${p.label} ${p.n}${p.pris ? " *" : ""}`),
    ["Tous 416 *", "Vaud 0", "Fribourg 0", "Genève 0", "Neuchâtel 0", "Sans canton 416"],
  );
  const p = pastillesDesCantons([{ canton: "BE", n: 4 }, { canton: "FR", n: 220 }, { canton: "NE", n: 180 }, { canton: null, n: 12 }], "FR");
  assert.deepEqual(p.map((x) => x.label), ["Tous", "Vaud", "Fribourg", "Genève", "Neuchâtel", "Berne", "Sans canton"]);
  assert.equal(p[0].n, 416);
  assert.deepEqual(p.filter((x) => x.pris).map((x) => x.cle), ["FR"]);
  assert.equal(pastillesDesCantons([{ canton: "FR", n: 3 }], null).some((x) => x.cle === "sans"), false);
  assert.equal(pastillesDesCantons([{ canton: "FR", n: 3 }], "sans").at(-1)?.pris, true);
  assert.equal(pastillesDesCantons([], "ZH").at(-1)?.label, "Zurich");
});

test("phrases : le choix se lit en mots, sans dire « bureaux » d'une liste qui contient des personnes", () => {
  assert.equal(phraseDuCarnet({ total: 416, avecEmail: 2 }, SANS_FILTRE), "416 architectes, dont 2 avec e-mail.");
  assert.equal(phraseDuCarnet({ total: 287, avecEmail: 2 }, { ...SANS_FILTRE, nature: "bureau" }), "287 bureaux, dont 2 avec e-mail.");
  assert.equal(phraseDuCarnet({ total: 1, avecEmail: 0 }, { ...SANS_FILTRE, nature: "personne", aLaMain: true }), "1 personne ajoutée à la main, dont 0 avec e-mail.");
  assert.equal(phraseDuCarnet({ total: 129, avecEmail: 0 }, { ...SANS_FILTRE, nature: "inconnue" }), "129 fiches à classer, dont 0 avec e-mail.");
  assert.equal(phraseDuCarnet({ total: 1, avecEmail: 0 }, { ...SANS_FILTRE, canton: "VS" }), "1 architecte dans le canton du Valais, dont 0 avec e-mail.");
  assert.equal(
    phraseDuCarnet({ total: 3, avecEmail: 1 }, { ...SANS_FILTRE, canton: "GE", q: "dupont" }),
    "3 architectes dans le canton de Genève pour « dupont », dont 1 avec e-mail.",
  );
  assert.equal(phraseDuCarnet({ total: 0, avecEmail: 0 }, { ...SANS_FILTRE, canton: "sans", aLaMain: true }), "Aucun architecte ajouté à la main sans canton.");
  assert.equal(phraseDuCarnet({ total: 0, avecEmail: 0 }, { ...SANS_FILTRE, nature: "personne" }), "Aucune personne.");
  assert.equal(phraseDuCarnet({ total: 0, avecEmail: 0 }, { ...SANS_FILTRE, nePlusContacter: true }), "Aucun architecte à ne plus contacter.");
  assert.equal(phraseDuCarnet({ total: 0, avecEmail: 0 }, SANS_FILTRE), "Aucun architecte pour l'instant.");
  assert.equal(phraseDuCarnet({ total: 690, avecEmail: 0 }, { ...SANS_FILTRE, duRegistre: true, canton: "VD" }), "690 architectes du registre du commerce dans le canton de Vaud, dont 0 avec e-mail.");
  assert.equal(phraseDeLaSuite(50, 416), "50 sur 416 montrés.");
  assert.equal(phraseDeLaSuite(16, 16), null);
  assert.equal(titreDeLaListe(SANS_FILTRE), "Architectes");
  assert.equal(titreDeLaListe({ ...SANS_FILTRE, nature: "inconnue" }), "À classer");
  assert.equal(titreDeLaListe({ ...SANS_FILTRE, nature: "personne", canton: "FR" }), "Fribourg");
});

test("ligne d'une fiche : le bureau d'une personne, le lieu, les personnes d'un bureau, les chantiers, ajouté à la main", () => {
  const base = { address: "Rue du Lac 3, 1630 Bulle", canton: "FR", relevant_90d: 6, origine: "avis", nature: "bureau" as const, bureau_nom: null, personnes: 2 };
  assert.equal(sousTitreFiche(base), "Bulle, FR · 2 personnes · 6 chantiers pour vous en 3 mois");
  assert.equal(
    sousTitreFiche({ ...base, nature: "personne", bureau_nom: "Atelier Dupont", address: null, relevant_90d: 1, origine: "main", personnes: 0 }),
    "Atelier Dupont · FR · 1 chantier pour vous en 3 mois · ajoutée à la main",
  );
  assert.equal(sousTitreFiche({ ...base, nature: null, address: null, canton: null, relevant_90d: 0, personnes: 3 }), null);
});

// ——— Ajouter un architecte ———

const vide: Record<ChampAjout, string> = { nature: "", nom: "", bureau: "", canton: "", adresse: "", email: "", telephone: "", site: "", note: "" };

test("ajout : le nom est obligatoire et doit désigner quelqu'un (architectNameKey) ; les mots suivent la nature", () => {
  const r1 = validerAjout(vide);
  assert.match(!r1.ok ? (r1.erreurs.nom ?? "") : "", /nom du bureau ou de la personne/);
  const r1b = validerAjout({ ...vide, nature: "personne" });
  assert.match(!r1b.ok ? (r1b.erreurs.nom ?? "") : "", /prénom et le nom/);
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
    p_nature: undefined,
    p_bureau_id: undefined,
  });
});

test("ajout : une personne et son bureau ; un bureau n'a pas de bureau", () => {
  const id = "0b9f2c1e-1d2a-4c3b-9e8f-123456789abc";
  const p = validerAjout({ ...vide, nature: "personne", nom: "Marie Dupont", bureau: id });
  assert.ok(p.ok && p.args.p_nature === "personne" && p.args.p_bureau_id === id);
  const b = validerAjout({ ...vide, nature: "bureau", nom: "Atelier Dupont", bureau: id });
  assert.ok(b.ok && b.args.p_nature === "bureau" && b.args.p_bureau_id === undefined);
  const faux = validerAjout({ ...vide, nature: "personne", nom: "Marie Dupont", bureau: "Atelier X" });
  assert.equal(!faux.ok && faux.erreurs.bureau !== undefined, true);
  const nature = validerAjout({ ...vide, nature: "chose", nom: "Marie Dupont" });
  assert.equal(!nature.ok && nature.erreurs.nature !== undefined, true);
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
  assert.deepEqual(lireReponseAjout({ action: "cree", message: "Personne ajoutée.", bureau: { id: "u1" } }, null), { etat: "cree", id: "u1", message: "Personne ajoutée." });
  assert.equal(lireReponseAjout({ action: "existe", message: "Une personne porte déjà ce nom.", bureau: { id: "u2" } }, null).etat, "existe");
  assert.deepEqual(lireReponseAjout(null, { code: "22023", message: "L'adresse e-mail n'est pas valide." }), { etat: "refus", champ: "email", message: "L'adresse e-mail n'est pas valide." });
  assert.equal(lireReponseAjout(null, { code: "57014", message: "canceling statement" }).etat, "echec");
  assert.equal(lireReponseAjout({ action: "cree" }, null).etat, "echec");
});

test("ajout : chaque refus de la base va près de son champ", () => {
  // Les messages de architecte_ajouter (dernière version : migration 20261207100000), mot pour mot.
  const attendus: [string, ChampAjout | null][] = [
    ["Le nom est obligatoire.", "nom"],
    ["Le nom est trop long (200 caractères au maximum).", "nom"],
    ["Le nom contient des caractères illisibles.", "nom"],
    ["Ce nom ne désigne personne : donnez le nom complet (au moins trois lettres hors forme juridique).", "nom"],
    ["Canton inconnu : choisissez un canton suisse (sigle de deux lettres, par exemple VD).", "canton"],
    ["L'adresse est trop longue (300 caractères au maximum).", "adresse"],
    ["L'adresse e-mail n'est pas valide.", "email"],
    ["Le numéro de téléphone est trop long (40 caractères au maximum).", "telephone"],
    ["Le site web doit être une adresse internet valide (https://…).", "site"],
    ["Les notes sont trop longues (5000 caractères au maximum).", "note"],
    ["Nature inconnue : « bureau » ou « personne ».", "nature"],
    ["Seule une personne se rattache à un bureau.", "bureau"],
    ["Le bureau de rattachement doit être une fiche « bureau ».", "bureau"],
    ["Réservé à l'équipe.", null],
  ];
  for (const [message, champ] of attendus) assert.equal(champDuRefus(message), champ, message);
  const sql = readFileSync("supabase/migrations/20261207100000_architectes_personnes.sql", "utf8");
  for (const [message] of attendus) assert.ok(sql.includes(message.replace(/'/g, "''")), `message de la base : ${message}`);
});

test("retour à l'endroit quitté : le nombre montré dans l'adresse, plafonné à 200", () => {
  assert.equal(lireNombreMontre({}), 50);
  assert.equal(lireNombreMontre({ n: "150" }), 150);
  assert.equal(lireNombreMontre({ n: "900" }), 200);
  assert.equal(lireNombreMontre({ n: "-3" }), 50);
  assert.equal(lireNombreMontre({ n: "abc" }), 50);
  assert.equal(adresseAvecNombre(SANS_FILTRE, 50), "/architectes");
  assert.equal(adresseAvecNombre(SANS_FILTRE, 100), "/architectes?n=100");
  assert.equal(adresseAvecNombre({ ...SANS_FILTRE, canton: "FR" }, 250), "/architectes?canton=FR&n=200");
  // Changer de filtre repart du début (adresseDuCarnet n'écrit jamais n).
  assert.equal(adresseDuCarnet({ ...SANS_FILTRE, canton: "FR" }), "/architectes?canton=FR");
});

test("phrases : l'ordre se dit, et « montrées » au féminin pour des personnes", () => {
  assert.equal(phraseDuCarnet({ total: 3, avecEmail: 0 }, { ...SANS_FILTRE, tri: "nom" }), "3 architectes, dont 0 avec e-mail. De\u00a0A\u00a0à\u00a0Z.");
  assert.equal(phraseDeLaSuite(50, 120, "personne"), "50 sur 120 montrées.");
  assert.equal(phraseDeLaSuite(50, 120, "bureau"), "50 sur 120 montrés.");
});

test("liste vide : l'ajout n'est proposé que quand il a du sens", () => {
  assert.equal(ajoutPropose({ ...SANS_FILTRE, nePlusContacter: true, q: "Marie Dupont" }), null);
  assert.equal(ajoutPropose({ ...SANS_FILTRE, nature: "inconnue" }), null);
  assert.deepEqual(ajoutPropose({ ...SANS_FILTRE, q: "dup" }), { nom: null });
  assert.deepEqual(ajoutPropose({ ...SANS_FILTRE, q: "dupont" }), { nom: null });
  assert.deepEqual(ajoutPropose({ ...SANS_FILTRE, q: "Marie Dupont" }), { nom: "Marie Dupont" });
  assert.deepEqual(ajoutPropose(SANS_FILTRE), { nom: null });
});

test("ajout : le doublon dit ce qu'est la fiche existante, avec le conseil de la base", () => {
  const r = lireReponseAjout(
    {
      action: "existe",
      message: "Un bureau porte déjà ce nom.",
      conseil: "S'il s'agit de quelqu'un d'autre, ajoutez une précision au nom (par exemple la localité).",
      bureau: { id: "u9" },
      existante: { id: "u9", name: "Atelier Lumière", nature: "bureau", canton: "VD", localite: "Lausanne" },
    },
    null,
  );
  assert.deepEqual(r, {
    etat: "existe",
    id: "u9",
    message: "Un bureau porte déjà ce nom.",
    existante: { id: "u9", nom: "Atelier Lumière", nature: "bureau", canton: "VD", localite: "Lausanne" },
    conseil: "S'il s'agit de quelqu'un d'autre, ajoutez une précision au nom (par exemple la localité).",
  });
  // Une ancienne réponse sans « existante » : la fiche de « bureau », rien d'inventé, et jamais « Ce bureau ».
  const ancienne = lireReponseAjout({ action: "existe", bureau: { id: "u3", name: "X" } }, null);
  assert.ok(ancienne.etat === "existe" && ancienne.message === "Une fiche porte déjà ce nom." && ancienne.existante.nom === "X" && ancienne.conseil === null);
  const sql = readFileSync("supabase/migrations/20261209100000_plafond_reserve.sql", "utf8");
  for (const m of ["Un bureau porte déjà ce nom.", "Une personne porte déjà ce nom.", "Une fiche porte déjà ce nom."]) assert.ok(sql.includes(m), m);
});

test("ficheDepuisLaListe et retourVersLaListe : la recherche d'où l'on vient suit la fiche, relue comme une adresse du carnet", async () => {
  const { ficheDepuisLaListe, retourVersLaListe, requeteDeLaListe, lireFiltres } = await import("./carnet");
  const id = "0b0e2a54-3d2f-4c1e-9a7b-1c2d3e4f5a6b";
  const liste = requeteDeLaListe(lireFiltres({ q: "zorglub", canton: "FR" }));
  const adresse = ficheDepuisLaListe(id, liste);
  assert.equal(adresse, `/architectes/${id}?liste=${encodeURIComponent("canton=FR&q=zorglub")}`);
  assert.equal(retourVersLaListe(new URL(adresse, "http://x").searchParams.get("liste")), "/architectes?canton=FR&q=zorglub");
  // Avec une adresse qui en a déjà une partie (« ?recherche=… »).
  assert.equal(ficheDepuisLaListe(id, "q=zorglub", `/architectes/${id}?recherche=pas-un-bureau`), `/architectes/${id}?recherche=pas-un-bureau&liste=q%3Dzorglub`);
  // La liste entière, ou n'importe quoi : rien n'est ajouté, et jamais une adresse libre.
  assert.equal(ficheDepuisLaListe(id, ""), `/architectes/${id}`);
  assert.equal(retourVersLaListe("https://exemple.invalid"), null);
  assert.equal(retourVersLaListe("canton=XX&pirate=1"), null);
});

test("phraseDuCarnet : un nom cherché sans fiche ne dit pas « aucun » tout court, il renvoie au registre", async () => {
  const { phraseDuCarnet, lireFiltres } = await import("./carnet");
  assert.match(phraseDuCarnet({ total: 0, avecEmail: 0 }, lireFiltres({ q: "zorglub" })), /^Rien dans votre carnet pour .{1,2}zorglub.{1,2}\. Regardez dans le registre du commerce, plus bas\.$/);
});
