// Les rapports de coordonnées rendus par la session de travail (décision du patron, 4.12.2026), appliqués aux fiches avec
// EXACTEMENT les vérifications de la recherche payante (src/architects/session.ts), sans aucun appel payant, à 0 $, hors
// plafond. Chaque fichier .jsonl : une ligne par fiche, {"fiche_id", "rapport" (le schéma de report_contact), et facultatifs
// "recherches_web", "pages_ouvertes"} (TOUT.jsonl, le fichier rassemblé, ne les a pas : lu tel quel).
//
// Usage : pnpm coordonnees:session <fichiers.jsonl…> [--a-blanc] [--refaire] [--propositions] [--attendu <hôte de la base>]
//   --a-blanc  toutes les vérifications, lecture des pages comprise, sans réserver ni rien écrire ; le même tableau ;
//   --refaire  refait aussi les fiches qui ont déjà une ligne « session » au registre, et celles cherchées il y a moins de
//              90 jours (sinon : reprise, elles sont passées) ;
//   --propositions (v4.13) : repasse des rapports DÉJÀ appliqués pour créer seulement les propositions (« Trouvé, à
//              vérifier ») des coordonnées refusées pour un doute : rien n'est écrit sur les fiches, aucune ligne au registre,
//              la date de 90 jours n'est pas regardée ; repassé, il ne crée rien de plus. Avec --a-blanc : le compte seulement.
//              Reprise après une coupure : chaque fiche faite est notée au fil de l'eau dans un journal à côté du premier fichier
//              (propositions-journal.txt, ou propositions-journal-a-blanc.txt) ; relancé, le passage saute les fiches du journal
//              (effacer le journal pour tout refaire) ;
//   --attendu  garde-fou contre une erreur de cible : le script refuse de tourner si l'hôte de la base n'est pas exactement
//              celui-ci (« <projet>.supabase.co »). Obligatoire pour toute base qui n'est pas la base locale.
// Fichier d'environnement : .env.local par défaut (package.json) ; pour une autre base :
//   pnpm exec tsx --env-file=<fichier> scripts/coordonnees-session.ts <fichiers…> --attendu <projet>.supabase.co
//
// Une fiche à la fois ; une pause polie entre deux lectures de pages du même site. Le tableau des résultats est écrit À CÔTÉ
// du premier fichier d'entrée (hors du dépôt) : par fiche, l'e-mail et le téléphone gardés ou refusés avec leur motif, le
// site vérifié ou non ; puis le total. Aucun nom, aucune coordonnée n'y est écrite ni imprimée : l'identifiant de la fiche et
// les verdicts seulement.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { sleep } from "@/collectors/http";
import { DELAI_PAGE_MS, lirePageParDefaut, SoldeError } from "@/architects/coordonnees";
import { appliquerRapportSession, cibleAcceptee, fichesDejaTraitees, lireLigne, proposerDepuisLeRapport, type LigneSession, type ResultatSession, type Verdict } from "@/architects/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { enTacheDeFond } from "@/lib/supabase/base-occupee-reprise";

/** La pause entre deux lectures de pages du même site. */
const PAUSE_MEME_SITE_MS = 2_000;

type Options = { fichiers: string[]; aBlanc: boolean; refaire: boolean; propositions: boolean; attendu: string | null };

function lireOptions(args: string[]): Options {
  const o: Options = { fichiers: [], aBlanc: false, refaire: false, propositions: false, attendu: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--a-blanc") o.aBlanc = true;
    else if (a === "--refaire") o.refaire = true;
    else if (a === "--propositions") o.propositions = true;
    else if (a === "--attendu") {
      o.attendu = args[++i] ?? "";
      if (!o.attendu) throw new Error("--attendu : donnez l'hôte de la base (<projet>.supabase.co).");
    } else if (a.startsWith("--")) throw new Error(`Option inconnue : ${a}`);
    else o.fichiers.push(a);
  }
  if (o.fichiers.length === 0) throw new Error("Donnez au moins un fichier .jsonl.");
  if (o.propositions && o.refaire) throw new Error("--propositions ne se combine pas avec --refaire.");
  return o;
}

/** La lecture des pages : le lecteur prudent de la recherche, avec une pause entre deux lectures du même site. */
function lecteurPoli() {
  const derniere = new Map<string, number>();
  let file = Promise.resolve();
  return (url: string): Promise<string> => {
    const tour = file.then(async () => {
      let hote = "";
      try {
        hote = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
      } catch {
        // Adresse illisible : le lecteur prudent la refusera.
      }
      // La pause, jamais plus longue que le délai d'une page (la vérification abandonne une page au-delà).
      const attente = Math.min(DELAI_PAGE_MS - 1_000, (derniere.get(hote) ?? 0) + PAUSE_MEME_SITE_MS - Date.now());
      if (attente > 0) await sleep(attente);
      try {
        return await lirePageParDefaut(url);
      } finally {
        derniere.set(hote, Date.now());
      }
    });
    // Une lecture à la fois ; une erreur ne bloque pas la suivante, et une lecture qui traîne ne la retient pas plus que le
    // délai d'une page (la vérification l'a déjà abandonnée).
    const fini = tour.then(
      () => undefined,
      () => undefined,
    );
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    file = Promise.race([fini, new Promise<void>((r) => (minuterie = setTimeout(r, DELAI_PAGE_MS)))]).finally(() => clearTimeout(minuterie));
    return tour;
  };
}

const COLONNES = ["fichier", "ligne", "fiche_id", "etat", "email", "email_motif", "telephone", "telephone_motif", "site", "resultat", "ecrit", "remarque"];

function motDuVerdict(v: Verdict | undefined): [string, string] {
  if (!v) return ["", ""];
  if (v.etat === "gardee") return ["gardé", `${v.confiance} (${v.type})`];
  if (v.etat === "deja_connue") return ["déjà connu", ""];
  return [v.propose ? "refusé" : "pas proposé", v.propose ? v.motif : ""];
}

const propre = (s: string) => s.replace(/[\t\r\n]+/g, " ").slice(0, 300);

async function main() {
  const o = lireOptions(process.argv.slice(2));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const refus = cibleAcceptee(url, o.attendu);
  if (refus) throw new Error(refus);
  const admin = createAdminClient();

  // Les lignes de tous les fichiers, lues d'abord : une ligne illisible est dite et passée.
  type Entree = { fichier: string; n: number; ligne?: LigneSession; erreur?: string; ficheId?: string };
  const entrees: Entree[] = [];
  for (const f of o.fichiers) {
    const texte = readFileSync(resolve(f), "utf8");
    texte.split(/\r?\n/).forEach((brut, i) => {
      if (!brut.trim()) return;
      const l = lireLigne(brut);
      entrees.push("ligne" in l ? { fichier: basename(f), n: i + 1, ligne: l.ligne } : { fichier: basename(f), n: i + 1, erreur: l.erreur, ficheId: l.ficheId });
    });
  }
  if (o.propositions) return passagePropositions(o, entrees, admin, url);
  const ids = [...new Set(entrees.flatMap((e) => (e.ligne ? [e.ligne.ficheId] : [])))];
  const dejaFaites = o.refaire ? new Set<string>() : await fichesDejaTraitees(admin, ids);

  const horodatage = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const sortie = join(dirname(resolve(o.fichiers[0])), `resultats-session-${horodatage}${o.aBlanc ? "-a-blanc" : ""}.tsv`);
  writeFileSync(sortie, COLONNES.join("\t") + "\n");
  const ecrire = (cols: Record<string, string | number>) => appendFileSync(sortie, COLONNES.map((c) => propre(String(cols[c] ?? ""))).join("\t") + "\n");

  console.log(`${entrees.length} lignes lues dans ${o.fichiers.length} fichier(s) ; ${o.aBlanc ? "À BLANC : rien ne sera réservé ni écrit" : "les coordonnées vérifiées seront écrites"}.`);
  console.log(`Base : ${new URL(url).host}. Tableau : ${sortie}`);

  const lire = lecteurPoli();
  const total = {
    lignes: entrees.length,
    illisibles: 0,
    doublons: 0,
    dejaFaites: 0,
    sautees: 0,
    traitees: 0,
    echecs: 0,
    emailPropose: 0,
    emailGarde: 0,
    telPropose: 0,
    telGarde: 0,
    sitePropose: 0,
    siteVerifie: 0,
    emailEcrit: 0,
    telEcrit: 0,
    siteEcrit: 0,
    lettres: 0,
  };
  const motifs = new Map<string, number>();
  const raisons = new Map<string, number>();
  const compter = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  const vues = new Set<string>();

  for (const [i, e] of entrees.entries()) {
    const base = { fichier: e.fichier, ligne: e.n, fiche_id: e.ligne?.ficheId ?? e.ficheId ?? "" };
    if (!e.ligne) {
      total.illisibles++;
      console.warn(`  ${e.fichier}:${e.n} : ligne ignorée (${e.erreur})`);
      ecrire({ ...base, etat: "ligne refusée", remarque: e.erreur ?? "" });
      continue;
    }
    const id = e.ligne.ficheId;
    if (vues.has(id)) {
      total.doublons++;
      ecrire({ ...base, etat: "doublon", remarque: "fiche déjà vue plus haut : passée" });
      continue;
    }
    vues.add(id);
    if (dejaFaites.has(id)) {
      total.dejaFaites++;
      ecrire({ ...base, etat: "déjà faite", remarque: "une ligne « session » est au registre (--refaire pour la refaire)" });
      continue;
    }
    let r: ResultatSession;
    try {
      r = await appliquerRapportSession(admin, e.ligne, { force: o.refaire, aBlanc: o.aBlanc, deps: { lirePage: lire } });
    } catch (err) {
      if (err instanceof SoldeError) throw err;
      total.echecs++;
      ecrire({ ...base, etat: "échec", remarque: (err as Error).message });
      continue;
    }
    if (r.skipped) {
      total.sautees++;
      compter(raisons, r.skipped);
      ecrire({ ...base, etat: "passée", remarque: r.skipped });
      continue;
    }
    total.traitees++;
    if (r.resultat === "echec") total.echecs++;
    const [em, emm] = motDuVerdict(r.email);
    const [te, tem] = motDuVerdict(r.telephone);
    for (const [sorte, v] of [["email", r.email], ["telephone", r.telephone]] as const) {
      if (!v || v.etat === "deja_connue") continue;
      const propose = v.etat === "gardee" || v.propose;
      if (!propose) continue;
      if (sorte === "email") total.emailPropose++;
      else total.telPropose++;
      if (v.etat === "gardee") {
        if (sorte === "email") total.emailGarde++;
        else total.telGarde++;
      } else compter(motifs, `${sorte}:${v.motif}`);
    }
    if (r.site === "verifie" || r.site === "refuse") total.sitePropose++;
    if (r.site === "verifie") total.siteVerifie++;
    if (r.site === "refuse") compter(motifs, "site:non_verifie");
    if (r.ecrit?.email) total.emailEcrit++;
    if (r.ecrit?.telephone) total.telEcrit++;
    if (r.ecrit?.site) total.siteEcrit++;
    total.lettres += r.filled ?? 0;
    const ecrits = r.ecrit ? Object.entries(r.ecrit).filter(([, v]) => v).map(([k]) => k).join(", ") : "";
    ecrire({ ...base, etat: o.aBlanc ? "vérifiée (à blanc)" : "traitée", email: em, email_motif: emm, telephone: te, telephone_motif: tem, site: r.site ?? "", resultat: r.resultat ?? "", ecrit: ecrits, remarque: r.erreur ?? "" });
    if ((i + 1) % 10 === 0) console.log(`  ${i + 1}/${entrees.length}…`);
  }

  const lignesTotal = [
    "",
    `Total${o.aBlanc ? " (à blanc : rien n'a été réservé ni écrit)" : ""}`,
    `  lignes lues : ${total.lignes} ; illisibles ou mal formées : ${total.illisibles} ; doublons : ${total.doublons} ; déjà faites : ${total.dejaFaites}`,
    `  fiches passées sans vérification : ${total.sautees}${[...raisons].map(([k, n]) => `\n    ${n} × ${k}`).join("")}`,
    `  fiches vérifiées : ${total.traitees} (échecs : ${total.echecs})`,
    `  e-mails proposés : ${total.emailPropose}, gardés : ${total.emailGarde}${o.aBlanc ? "" : `, écrits : ${total.emailEcrit}`}`,
    `  téléphones proposés : ${total.telPropose}, gardés : ${total.telGarde}${o.aBlanc ? "" : `, écrits : ${total.telEcrit}`}`,
    `  sites proposés (fiche sans site) : ${total.sitePropose}, vérifiés : ${total.siteVerifie}${o.aBlanc ? "" : `, écrits : ${total.siteEcrit}`}`,
    ...(o.aBlanc ? [] : [`  lettres complétées : ${total.lettres}`]),
    "  motifs de refus :",
    ...[...motifs].sort((a, b) => b[1] - a[1]).map(([k, n]) => `    ${n} × ${k}`),
  ];
  for (const l of lignesTotal) appendFileSync(sortie, `# ${l}\n`);
  console.log(lignesTotal.join("\n"));
  console.log(`\nTableau écrit : ${sortie}`);
}

/**
 * Le passage --propositions : pour chaque fiche, les mêmes vérifications, puis seulement les propositions (proposerDepuisLeRapport).
 * Un tableau à côté du premier fichier : par fiche, les propositions par sorte et raison ; puis le total, par raison.
 */
async function passagePropositions(
  o: Options,
  entrees: { fichier: string; n: number; ligne?: LigneSession; erreur?: string; ficheId?: string }[],
  admin: ReturnType<typeof createAdminClient>,
  url: string,
) {
  const horodatage = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const sortie = join(dirname(resolve(o.fichiers[0])), `propositions-${horodatage}${o.aBlanc ? "-a-blanc" : ""}.tsv`);
  const colonnes = ["fichier", "ligne", "fiche_id", "etat", "propositions", "creees", "passeraient", "remarque"];
  writeFileSync(sortie, colonnes.join("\t") + "\n");
  const ecrire = (c: Record<string, string | number>) => appendFileSync(sortie, colonnes.map((k) => propre(String(c[k] ?? ""))).join("\t") + "\n");
  console.log(`${entrees.length} lignes ; ${o.aBlanc ? "À BLANC : aucune proposition ne sera créée" : "les propositions seront créées (rien n'est écrit sur les fiches)"}.`);
  console.log(`Base : ${new URL(url).host}. Tableau : ${sortie}`);
  const poli = lecteurPoli();
  let pagesLues = 0;
  const lire = (url: string) => {
    pagesLues++;
    return poli(url);
  };
  // Le journal de reprise : les fiches déjà faites (une par ligne), écrit au fil de l'eau.
  const journal = join(dirname(resolve(o.fichiers[0])), `propositions-journal${o.aBlanc ? "-a-blanc" : ""}.txt`);
  const faites = new Set(existsSync(journal) ? readFileSync(journal, "utf8").split(/\r?\n/).filter(Boolean) : []);
  if (faites.size > 0) console.log(`Reprise : ${faites.size} fiche(s) déjà faites d'après ${journal}, sautées.`);
  let reprises = 0;
  const parRaison = new Map<string, number>();
  const raisons = new Map<string, number>();
  const compter = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  const t = { fiches: 0, sautees: 0, illisibles: 0, avec: 0, propositions: 0, creees: 0, passeraient: 0, echecs: 0 };
  const vues = new Set<string>();
  for (const [i, e] of entrees.entries()) {
    const base = { fichier: e.fichier, ligne: e.n, fiche_id: e.ligne?.ficheId ?? e.ficheId ?? "" };
    if (!e.ligne) {
      t.illisibles++;
      ecrire({ ...base, etat: "ligne refusée", remarque: e.erreur ?? "" });
      continue;
    }
    if (vues.has(e.ligne.ficheId)) continue;
    vues.add(e.ligne.ficheId);
    if (faites.has(e.ligne.ficheId)) {
      reprises++;
      continue;
    }
    try {
      const r = await proposerDepuisLeRapport(admin, e.ligne, { aBlanc: o.aBlanc, deps: { lirePage: lire } });
      if (r.skipped) {
        t.sautees++;
        compter(raisons, r.skipped);
        ecrire({ ...base, etat: "passée", remarque: r.skipped });
        appendFileSync(journal, `${e.ligne.ficheId}\n`);
        continue;
      }
      t.fiches++;
      if (r.propositions.length) t.avec++;
      t.propositions += r.propositions.length;
      t.creees += r.creees;
      t.passeraient += r.passeraient.length;
      for (const x of r.propositions) compter(parRaison, `${x.sorte}:${x.motif}`);
      ecrire({ ...base, etat: o.aBlanc ? "vérifiée (à blanc)" : "traitée", propositions: r.propositions.map((x) => `${x.sorte}:${x.motif}`).join(", "), creees: r.creees, passeraient: r.passeraient.join(", ") });
      appendFileSync(journal, `${e.ligne.ficheId}\n`);
    } catch (err) {
      t.echecs++;
      ecrire({ ...base, etat: "échec", remarque: (err as Error).message });
    }
    if ((i + 1) % 25 === 0) console.log(`  ${i + 1}/${entrees.length}…`);
  }
  const lignes = [
    "",
    `Total des propositions${o.aBlanc ? " (à blanc : rien n'a été créé)" : ""}`,
    `  fiches vérifiées : ${t.fiches} ; passées : ${t.sautees} ; déjà faites (reprise) : ${reprises} ; lignes illisibles : ${t.illisibles} ; échecs : ${t.echecs}`,
    `  pages lues : ${pagesLues} (${(pagesLues / Math.max(1, t.fiches)).toFixed(1)} par fiche vérifiée)`,
    ...[...raisons].map(([k, n]) => `    ${n} × ${k}`),
    `  fiches avec au moins une proposition : ${t.avec}`,
    `  propositions : ${t.propositions}${o.aBlanc ? "" : ` ; créées : ${t.creees} (les autres existaient déjà)`}`,
    `  coordonnées qui passeraient la vérification aujourd'hui (non écrites ici) : ${t.passeraient}`,
    "  par raison :",
    ...[...parRaison].sort((a, b) => b[1] - a[1]).map(([k, n]) => `    ${n} × ${k}`),
  ];
  for (const l of lignes) appendFileSync(sortie, `# ${l}\n`);
  console.log(lignes.join("\n"));
  console.log(`\nTableau écrit : ${sortie}`);
}

enTacheDeFond(main).then(
  () => process.exit(0),
  (e) => {
    console.error(`Arrêt : ${(e as Error).message}`);
    process.exit(1);
  },
);
