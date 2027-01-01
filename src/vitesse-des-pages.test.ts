import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Diagnostic de vitesse (18.11.2026) : des lectures indépendantes d'une même page partent en même temps, au lieu d'attendre
// l'une la fin de l'autre. Rien ne change à ce que l'écran montre une fois chargé : les mêmes lectures, les mêmes valeurs, au
// même endroit ; seulement plus tôt. Ce garde-fou empêche de les remettre en série sans le voir.

const lire = (chemin: string) => readFileSync(chemin, "utf8");

test("page d'un devis : le journal des envois et le rappel partent avec les autres lectures, la signature d'avance avec le journal", () => {
  const page = lire("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/page.tsx");
  const lancement = page.indexOf("const envoisLus = q.sent_at ? derniersEnvois(supabase, q.id) : Promise.resolve(null);");
  const rappel = page.indexOf("const rappelLance = q.sent_at ? lireLeRappel(supabase, { id: q.id, company_id: q.company_id }, todayZurich()) : Promise.resolve(null);");
  const lectures = page.indexOf("const [prix, mail, enSuspens,");
  assert.ok(lancement > 0 && rappel > 0 && lancement < lectures && rappel < lectures, "lancés avant le grand Promise.all");
  assert.match(page, /const \[signatureDAvance, envois\] = await Promise\.all\(\[\n\s*preuve\?\.accept_token_hash \? readSentPresign\(/);
  assert.match(page, /const rappelLu = await rappelLance;/);
  assert.doesNotMatch(page, /await derniersEnvois\(|await lireLeRappel\(/, "plus jamais attendus l'un après l'autre");
});

test("Chantiers : la lecture des devis (étape Devis) part avec les listes ; les envois en suspens et les entreprises des lettres ensemble", () => {
  const page = lire("src/app/(app)/(coque)/chantiers/page.tsx");
  assert.match(page, /const tableauParEtat = !type && !autre && !suiteEtape && etape === "devis";/);
  const devis = page.indexOf("const devisPromesse = tableauParEtat ? lireLesDevisParEtat(supabase, { companyId: idChoisi }) : Promise.resolve(null);");
  const listes = page.indexOf("const luBrut = await");
  assert.ok(devis > 0 && devis < listes, "lancée avant d'attendre les listes");
  assert.match(page, /devisPromesse\.catch\(\(\) => undefined\);/);
  // 18.11.2026 : l'écran arrive par morceaux ; les devis sont attendus avec le reste des étapes, par le bloc qui les montre.
  // 19.11.2026 : avec l'erreur des étapes (la même lecture, « La base est occupée » si la file commune l'a refusée).
  assert.match(page, /lecture=\{Promise\.all\(\[resteLu, devisPromesse, resteEtErreur\]\)\}/);
  assert.match(page, /const \[suspens, entreprisesDesLettres\] = await Promise\.all\(\[\n\s*aLire\.length > 0 \? lireEnvoisEnSuspens\(/);
  assert.doesNotMatch(page, /await lireLesDevisParEtat\(|await devisPromesse|await lireEnvoisEnSuspens\(|await lireEntreprisesDesLettres\(/);
});

test("page d'un chantier : réécritures, débuts des travaux et « Remettre à trier » lus en même temps", () => {
  const page = lire("src/app/(app)/(plein-ecran)/chantiers/[id]/page.tsx");
  assert.match(page, /const \[, , lectureReprise\] = await Promise\.all\(\[\n\s*Promise\.all\(\n\s*fiche\.brouillons/);
  assert.equal((page.match(/lireReecritureDeLaLettre\(b\.id\)/g) ?? []).length, 1);
  assert.equal((page.match(/lireDebutDeLEnvoi\(supabase, b\.id/g) ?? []).length, 1);
  assert.doesNotMatch(page, /await lireReprises\(/);
  // La décision est connue avant de lire « Remettre à trier » (elle décide si la lecture a lieu).
  assert.ok(page.indexOf("const decisionVue = choix ? fiche.decision : decisionDuChantier(ligne);") < page.indexOf("const [, , lectureReprise]"));
});

test("Chantiers, Gardé à Signé : Nouveau n'est lu que pour ses nombres (aucune ligne), Nouveau lui-même garde ses lignes", () => {
  const page = lire("src/app/(app)/(coque)/chantiers/page.tsx");
  // 22.11.2026 : par la lecture unique de l'écran (lancerEcranChantiers), avec les mêmes réglages.
  assert.match(page, /lancerEcranChantiers\(supabase, \{\n\s*entreprises: entreprisesLues,\n\s*limite: surNouveau \? Math\.min\(n, NOUVEAU_MAX\) : 0,/);
  // Les colonnes de l'ordinateur large n'affichent pas Nouveau sur ces étapes (sansNouveau), et le téléphone n'en montre qu'une.
  assert.match(page, /<ColonnesEtapes\n\s*className="hidden xl:block"\n\s*defile\n\s*egales\n\s*sansNouveau/);
  // Le tableau n'est rendu que hors de Nouveau : Nouveau a sa propre branche, qui n'attend que la première lecture.
  assert.ok(page.indexOf('etape === "nouveau" || !resteLu ? (') > 0 && page.indexOf('etape === "nouveau" || !resteLu ? (') < page.indexOf("<Tableau jour={jour} page={reste.page}"));
  assert.equal(page.match(/<Tableau jour=/g)?.length, 1);
  assert.match(page, /const surNouveau = !autre && \(etape === "nouveau" \|\| !etapeDemandee\);/);
});

test("décomptes du jour (la pastille, à chaque page) : day_counts seul, plus la lecture des décisions de l'ancien Tri", async () => {
  const { computeDayCounts } = await import("@/today/plan");
  const appels: string[] = [];
  const client = { rpc: async (nom: string) => (appels.push(nom), { data: { drafts_letters_ready: 2, toutes: { drafts_letters_ready: 5 } }, error: null }) } as never;
  const c = await computeDayCounts(client, new Date("2026-11-18T08:00:00Z"), "c1c1c1c1-0000-4000-8000-000000000001");
  assert.deepEqual(appels, ["day_counts"], "une seule lecture, même avec une entreprise choisie");
  assert.deepEqual([c.drafts_letters_ready, c.toutes?.drafts_letters_ready], [2, 5]);
});

// 19.11.2026 : chaque lecture lourde compte (la base de production les fait passer une par une).
test("Statistiques : les affaires gagnées d'une année ne sont lues qu'une fois, même quand on regarde une année passée", () => {
  const page = lire("src/app/(app)/(coque)/statistiques/page.tsx");
  // Un seul endroit appelle won_wall : le lecteur partagé par l'année affichée et par les années passées.
  assert.equal(page.match(/\.rpc\("won_wall"/g)?.length, 1);
  assert.match(page, /if \(!lue\) lues\.set\(annee, \(lue = lire\(annee\)\)\);/);
  assert.match(page, /lireGains\(supabase, annee, gagneesEn\),\n\s*entreprisesParAnnee\(passees, gagneesEn\),/);
});
