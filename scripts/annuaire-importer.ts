// L'import d'un coup des entreprises du registre du commerce dont le nom dit « archit… », dans les quatre cantons de
// l'application (src/architects/import-annuaire.ts). Aucune recherche payante, aucune tâche : seulement des fiches.
//
// Usage : pnpm annuaire:importer --sortie <dossier> [--a-blanc] [--canton VD] [--attendu <hôte de la base>]
//         pnpm annuaire:importer --defaire <journal.jsonl> [<journal.jsonl>…] [--a-blanc] [--attendu <hôte>] [--sortie <dossier>]
//   --sortie   le dossier des tableaux, HORS du dépôt (refusé dedans). Pour --defaire : par défaut, celui du premier journal ;
//   --a-blanc  lit le registre et la base, calcule le plan, n'écrit rien en base ; les mêmes tableaux (sans journal) ;
//   --canton   un seul canton (VD, FR, GE ou NE) ; sans lui, les quatre ;
//   --attendu  garde-fou contre une erreur de cible : le script refuse de tourner si l'hôte de la base n'est pas exactement
//              celui-ci (« <projet>.supabase.co »). Obligatoire pour toute base qui n'est pas la base locale ;
//   --defaire  défait un ou plusieurs lancements d'après leur journal : supprime les fiches créées encore intactes, remet à
//              vide les champs complétés qui portent encore ce que l'import y a écrit ; dit ce qu'il garde, et pourquoi.
// Fichier d'environnement : .env.local par défaut (package.json) ; pour une autre base :
//   pnpm exec tsx --env-file=<fichier> scripts/annuaire-importer.ts --sortie <dossier> --attendu <projet>.supabase.co
//
// Les tableaux (TSV) : bilan-<date>.tsv (nombres par canton et par sort), a-voir-<date>.tsv (n° IDE, canton, forme, raison,
// fiche du carnet concernée ; aucun nom), et, si l'import écrit, journal-<date>.jsonl (une ligne par fiche créée ou
// complétée, écrite au fil de l'eau : c'est lui qui sert à défaire). Relancé, l'import ne crée rien de plus ; coupé au
// milieu, il se reprend en le relançant (les fiches déjà créées sont reconnues par leur n° IDE).
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { sleep } from "@/collectors/http";
import { CANTONS_DE_L_APPLICATION, type SigleCanton } from "@/architects/cantons";
import {
  PHRASES_A_VOIR,
  SORTS,
  baseDefaireSupabase,
  baseSupabase,
  bilanDuPlan,
  defaireImport,
  estCantonDImport,
  executerPlan,
  succursalesCreees,
  lireCantonAuRegistre,
  lireJournal,
  planDImport,
  type LigneJournal,
  type RaisonAVoir,
} from "@/architects/import-annuaire";
import { uidLisible, type EntrepriseRegistre } from "@/architects/registre";
import { cibleAcceptee } from "@/architects/cible";
import { createAdminClient } from "@/lib/supabase/admin";

type Options = { aBlanc: boolean; cantons: SigleCanton[]; attendu: string | null; sortie: string | null; defaire: string[] };

function lireOptions(args: string[]): Options {
  const o: Options = { aBlanc: false, cantons: [...CANTONS_DE_L_APPLICATION], attendu: null, sortie: null, defaire: [] };
  let modeDefaire = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const valeur = (nom: string) => {
      const v = args[++i] ?? "";
      if (!v || v.startsWith("--")) throw new Error(`${nom} : il manque la valeur.`);
      return v;
    };
    if (a === "--a-blanc") o.aBlanc = true;
    else if (a === "--canton") {
      const c = valeur("--canton").toUpperCase();
      if (!estCantonDImport(c)) throw new Error(`--canton : VD, FR, GE ou NE, pas « ${c} ».`);
      o.cantons = [c];
    } else if (a === "--attendu") o.attendu = valeur("--attendu");
    else if (a === "--sortie") o.sortie = valeur("--sortie");
    else if (a === "--defaire") {
      modeDefaire = true;
      o.defaire.push(valeur("--defaire"));
    } else if (a.startsWith("--")) throw new Error(`Option inconnue : ${a}`);
    else if (modeDefaire) o.defaire.push(a);
    else throw new Error(`Argument inattendu : ${a}`);
  }
  if (!modeDefaire && !o.sortie) throw new Error("--sortie : donnez le dossier des tableaux (hors du dépôt).");
  return o;
}

/** Le chemin réel d'un dossier qui n'existe peut-être pas encore : celui de son premier parent qui existe, plus la suite. */
function cheminReel(p: string): string {
  let parent = resolve(p);
  while (!existsSync(parent) && dirname(parent) !== parent) parent = dirname(parent);
  return join(realpathSync(parent), relative(parent, resolve(p)));
}

/**
 * Le dossier des tableaux : créé s'il le faut, refusé s'il est dans le dépôt. Les chemins réels sont comparés (liens suivis),
 * sans tenir compte de la casse (le disque du Mac l'ignore).
 */
function dossierDeSortie(voulu: string): string {
  const d = resolve(voulu);
  let depot = process.cwd();
  try {
    depot = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  } catch {
    // Pas de git : le dossier courant tient lieu de dépôt.
  }
  const reelD = cheminReel(d).toLowerCase();
  const reelDepot = cheminReel(depot).toLowerCase();
  if (reelD === reelDepot || reelD.startsWith(reelDepot + sep)) throw new Error("--sortie : le dossier est dans le dépôt ; choisissez un dossier hors du dépôt.");
  mkdirSync(d, { recursive: true });
  return d;
}

const propre = (s: unknown) => String(s ?? "").replace(/[\t\r\n]+/g, " ").slice(0, 300);
const tsv = (lignes: unknown[][]) => lignes.map((l) => l.map(propre).join("\t")).join("\n") + "\n";
const horodatage = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

async function importer(o: Options, hote: string) {
  const sortie = dossierDeSortie(o.sortie!);
  const quand = horodatage();
  const suffixe = o.aBlanc ? "-a-blanc" : "";
  const fichiers = {
    bilan: join(sortie, `bilan-${quand}${suffixe}.tsv`),
    aVoir: join(sortie, `a-voir-${quand}${suffixe}.tsv`),
    journal: join(sortie, `journal-${quand}.jsonl`),
  };
  console.log(`Base : ${hote}. Cantons : ${o.cantons.join(", ")}. ${o.aBlanc ? "À BLANC : rien ne sera écrit en base." : "Les fiches seront écrites."}`);

  // 1. Le registre, un canton après l'autre ; un canton illisible arrête tout avant la moindre écriture.
  const entreprises: EntrepriseRegistre[] = [];
  const lues: Record<string, { lignes: number; entreprises: number; ms: number }> = {};
  for (const [i, c] of o.cantons.entries()) {
    if (i > 0) await sleep(1_000);
    const t0 = Date.now();
    let r = await lireCantonAuRegistre(c);
    // Une seconde chance après une pause quand le registre n'a pas répondu (une réponse tronquée ou illisible ne se réessaie pas).
    if (!r.ok && (r.raison === "delai" || r.raison === "reseau")) {
      console.log(`  ${c} : le registre n'a pas répondu (${r.raison}) ; seconde tentative dans 10 secondes.`);
      await sleep(10_000);
      r = await lireCantonAuRegistre(c);
    }
    if (!r.ok) throw new Error(`Le registre n'a pas pu être lu pour ${c} (${r.raison}) : rien n'a été écrit.`);
    lues[c] = { lignes: r.lignes, entreprises: r.entreprises.length, ms: Date.now() - t0 };
    console.log(`  ${c} : ${r.entreprises.length} entreprises lues (${r.lignes} lignes, ${lues[c].ms} ms).`);
    entreprises.push(...r.entreprises);
  }

  // 2. Le carnet (lecture légère de la table), puis le plan.
  const admin = createAdminClient();
  const base = baseSupabase(admin);
  const fiches = await base.lireFiches();
  const maintenant = new Date().toISOString();
  const plan = planDImport(entreprises, fiches, { maintenant, tousLesCantons: o.cantons.length === CANTONS_DE_L_APPLICATION.length });
  console.log(`  Carnet : ${fiches.length} fiches lues.`);

  // 3. L'exécution (sauf à blanc), avec le journal au fil de l'eau.
  let execution: Awaited<ReturnType<typeof executerPlan>> | null = null;
  if (!o.aBlanc) {
    const journal = (l: LigneJournal) => appendFileSync(fichiers.journal, JSON.stringify(l) + "\n");
    journal({ type: "debut", lu_le: maintenant, hote, cantons: o.cantons });
    console.log(`  Journal : ${fichiers.journal}`);
    execution = await executerPlan(base, plan, { maintenant, journal, pause: async () => void (await sleep(300)) });
  }

  // Les tableaux.
  const bilan = bilanDuPlan(plan);
  const cantons = [...o.cantons, "total"] as string[];
  // « succursales créées » : comprises dans « creer » ; leur siège n'est pas dans les cantons lus (fiche à part).
  const succursales = succursalesCreees(plan);
  const lignesBilan: unknown[][] = [["canton", "lues_au_registre", ...SORTS, "dont_succursales_creees"]];
  for (const c of cantons) lignesBilan.push([c, c === "total" ? entreprises.length : (lues[c]?.entreprises ?? 0), ...SORTS.map((s) => bilan[c]?.[s] ?? 0), succursales[c] ?? 0]);
  if (execution) {
    lignesBilan.push([]);
    lignesBilan.push(["écrit en base", "fiches créées", execution.creees, "fiches complétées", execution.completees, "échecs", execution.echecs.length]);
  }
  writeFileSync(fichiers.bilan, tsv(lignesBilan));

  const echecs = new Map((execution?.echecs ?? []).map((x) => [x.e.uid, x.raison] as const));
  const lignesAVoir: unknown[][] = [["canton", "numero_ide", "forme", "raison", "fiche_du_carnet"]];
  for (const d of plan) {
    const raison: RaisonAVoir | undefined = echecs.get(d.e.uid) ?? (d.sort === "a-voir" ? d.raison : undefined);
    if (!raison) continue;
    lignesAVoir.push([d.e.canton, uidLisible(d.e.uid), d.e.forme ?? "", PHRASES_A_VOIR[raison], "fiche" in d && d.fiche ? d.fiche.id : ""]);
  }
  writeFileSync(fichiers.aVoir, tsv(lignesAVoir));

  console.log("");
  console.log(["canton", ...SORTS, "dont succursales créées"].join("\t"));
  for (const c of cantons) console.log([c, ...SORTS.map((s) => bilan[c]?.[s] ?? 0), succursales[c] ?? 0].join("\t"));
  if (execution) console.log(`Écrit : ${execution.creees} fiches créées, ${execution.completees} complétées, ${execution.echecs.length} échecs.`);
  console.log(`Bilan : ${fichiers.bilan}`);
  console.log(`À voir à la main : ${fichiers.aVoir} (${lignesAVoir.length - 1} lignes)`);
}

async function defaire(o: Options, hote: string) {
  const sortie = dossierDeSortie(o.sortie ?? dirname(resolve(o.defaire[0])));
  const lignes: LigneJournal[] = [];
  let illisibles = 0;
  for (const f of o.defaire) {
    const r = lireJournal(readFileSync(resolve(f), "utf8"));
    for (const l of r.lignes) if (l.type === "debut" && l.hote !== hote) throw new Error(`Ce journal a été écrit pour la base « ${l.hote} », pas « ${hote} » : rien n'est fait.`);
    lignes.push(...r.lignes);
    illisibles += r.illisibles;
  }
  console.log(`Base : ${hote}. ${lignes.length} lignes de journal (${illisibles} illisibles). ${o.aBlanc ? "À BLANC : rien ne sera écrit." : "Les fiches seront défaites."}`);
  const r = await defaireImport(baseDefaireSupabase(createAdminClient()), lignes, { aBlanc: o.aBlanc });
  const fichier = join(sortie, `defaire-${horodatage()}${o.aBlanc ? "-a-blanc" : ""}.tsv`);
  writeFileSync(fichier, tsv([["fiches créées selon le journal", r.dansLeJournal], ["fiches de l'import à cette date de lecture, en base", r.enBaseALaDate], ["fiches supprimées", r.supprimees], ["fiches remises à vide", r.viderees], ["déjà défaites", r.dejaFait], [], ["fiche gardée", "raison"], ...r.gardees.map((g) => [g.id, g.raison])]));
  console.log(`Créées selon le journal : ${r.dansLeJournal}. En base à cette date de lecture : ${r.enBaseALaDate}.`);
  console.log(`Supprimées : ${r.supprimees}. Remises à vide : ${r.viderees}. Déjà défaites : ${r.dejaFait}. Gardées : ${r.gardees.length}.`);
  console.log(`Tableau : ${fichier}`);
}

async function main() {
  const o = lireOptions(process.argv.slice(2));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const refus = cibleAcceptee(url, o.attendu);
  if (refus) throw new Error(refus);
  const hote = new URL(url).host;
  if (o.defaire.length) await defaire(o, hote);
  else await importer(o, hote);
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
