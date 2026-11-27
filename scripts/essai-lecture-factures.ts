// Essai RÉEL et PAYANT de la lecture des factures par l'IA (accord du patron du 26.11.2026 : une vingtaine de ses factures
// déjà vérifiées, 5 dollars au plus ; plafond dur ici : 4,50 dollars, tous lancements confondus). Jamais dans `pnpm test`,
// jamais en CI : lancé à la main.
//
//   ESSAI_REEL=1 REGISTRE=<registre.json> RESULTATS=<dossier> pnpm exec tsx --env-file=.env.local \
//     scripts/essai-lecture-factures.ts --liste <liste.json> --reference <reference.json> --modele claude-sonnet-5-5 \
//     [--groupe A] [--max 1] [--effort medium] [--essai v2] [--sec]
//
// Ce script ne contient aucune donnée de facture : la liste des fichiers (chemin, empreinte md5, groupe) et la référence
// vérifiée (par empreinte md5 : le document et ses lignes) sont des fichiers hors du dépôt. Ce qui est écrit : le REGISTRE
// (appels faits, jetons, coût cumulé) et, dans RESULTATS, la réponse brute de l'IA, l'entrée fabriquée et la comparaison
// ligne à ligne, par document et par modèle (des données de factures : hors du dépôt). Rien dans aucune base.
//
// Avant chaque appel, son pire coût (jetons d'entrée comptés gratuitement par count_tokens, plus une marge pour la forme de
// la réponse, plus le plafond de sortie entier) doit tenir dans ce qui reste : le plafond de sortie baisse pour cela (jamais
// sous SORTIE_MIN), sinon rien ne part. Un appel qui échoue compte pour son pire coût.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { coutUsd, fabriquerEntree, lireReponseIA, PRIX_MODELES, type Entree } from "@/achats/lecture-facture";
import { lireFactureIA, requeteLecture, type Effort, type FichierFacture } from "@/achats/lecture-facture-ia";

const PLAFOND_USD = 4.5;
const SORTIE_MAX = 24_000;
const SORTIE_MIN = 6_000;
/** Jetons d'entrée ajoutés par la sortie structurée (la forme de la réponse), que count_tokens ne compte pas : une marge. */
const MARGE_ENTREE = 3_000;

const REGISTRE = process.env.REGISTRE ?? "";
const RESULTATS = process.env.RESULTATS ?? "";
if (process.env.ESSAI_REEL !== "1" || !REGISTRE || !RESULTATS) throw new Error("Essai payant : ESSAI_REEL=1, REGISTRE=<fichier> et RESULTATS=<dossier> obligatoires.");

function option(nom: string): string | undefined {
  const i = process.argv.indexOf(`--${nom}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type Registre = { appels: { modele: string; doc: string; cout: number; pire: number; duree_s: number; echec?: string; quand: string }[]; total: number };
const lireRegistre = (): Registre => (existsSync(REGISTRE) ? JSON.parse(readFileSync(REGISTRE, "utf8")) : { appels: [], total: 0 });
function noter(r: Registre, a: Registre["appels"][number]) {
  r.appels.push(a);
  r.total += a.cout;
  writeFileSync(REGISTRE, JSON.stringify(r, null, 2));
}

// ---------------------------------------------------------------------------------------------------------------------------
// La comparaison avec la référence vérifiée.

type LigneRef = { quantite: number; prix_net_unitaire: number; montant: number; prix_pour: number; article: string | null; designation: string | null; nature: string; hors_total: boolean; controle_ligne: string };
type DocRef = { document: { fournisseur: string; type_document: string; numero_document: string | null; date_document: string | null; total_ht_imprime: number | null; verdict: string }; lignes: LigneRef[]; non_lues: { texte: string }[] };

const proche = (a: number, b: number, tol = 0.005) => Math.abs(a - b) <= tol;

function comparer(ref: DocRef, e: Entree | { erreur: string } | null) {
  const lignes = e && !("erreur" in e) ? e.lignes.map((l, i) => ({ ...l, controle: e.controles[i] })) : [];
  const libres = new Set(lignes.map((_, i) => i));
  const exactes: string[] = [];
  const fausses: { ref: string; lue: string; champs: string[] }[] = [];
  const manquantes: { ref: string; misDeCote: boolean }[] = [];
  const natureDiff: string[] = [];
  const articleDiff: string[] = [];
  const dire = (l: { quantite: number; prix_net_unitaire: number; montant: number; prix_pour?: number; article?: string | null; designation?: string | null; nature?: string }) =>
    `${l.article ?? ""} ${(l.designation ?? "").slice(0, 40)} | q ${l.quantite} | pnu ${l.prix_net_unitaire} | pour ${l.prix_pour ?? 1} | m ${l.montant} | ${l.nature ?? ""}`;
  for (const r of ref.lignes) {
    const essais = [
      (l: (typeof lignes)[number]) => proche(l.montant, r.montant) && proche(l.quantite, r.quantite, 1e-9),
      (l: (typeof lignes)[number]) => proche(l.montant, r.montant),
      (l: (typeof lignes)[number]) => !!r.article && l.article === r.article && proche(l.quantite, r.quantite, 1e-9),
    ];
    let trouve = -1;
    for (const essai of essais) {
      trouve = [...libres].find((i) => essai(lignes[i])) ?? -1;
      if (trouve >= 0) break;
    }
    if (trouve < 0) {
      const montant = Math.abs(r.montant).toFixed(2);
      const misDeCote = !!e && !("erreur" in e) && e.misesDeCote.some((m) => m.texte.replace(/['’]/g, "").includes(montant));
      manquantes.push({ ref: dire(r), misDeCote });
      continue;
    }
    libres.delete(trouve);
    const l = lignes[trouve];
    const champs: string[] = [];
    if (!proche(l.quantite, r.quantite, 1e-9)) champs.push("quantité");
    if (!proche(l.montant, r.montant)) champs.push("montant");
    const dp = Math.abs(l.prix_net_unitaire - r.prix_net_unitaire);
    if (!(dp <= 0.00011 || dp * Math.max(1, Math.abs(r.quantite)) <= 0.01)) champs.push("prix par unité");
    if (l.hors_total !== r.hors_total) champs.push("hors total");
    // Le numéro d'article n'est pas un prix : compté à part (il compte pour regrouper les achats d'un article).
    if ((r.article ?? "") && (l.article ?? "") !== r.article) articleDiff.push(`${l.article ?? "(aucun)"} au lieu de ${r.article}`);
    if (champs.length > 0) fausses.push({ ref: dire(r), lue: dire(l), champs });
    else exactes.push(dire(l));
    if (l.nature !== r.nature) natureDiff.push(`${dire(l)} : ${l.nature} au lieu de ${r.nature}`);
  }
  const enTrop = [...libres].map((i) => dire(lignes[i]));
  const d = e && !("erreur" in e) ? e.document : null;
  const docDiff: string[] = [];
  if (d) {
    if (d.type_document !== ref.document.type_document) docDiff.push(`type ${d.type_document} au lieu de ${ref.document.type_document}`);
    if ((d.numero_document ?? null) !== (ref.document.numero_document ?? null) && ref.document.type_document !== "autre") docDiff.push(`numéro ${d.numero_document} au lieu de ${ref.document.numero_document}`);
    if ((d.date_document ?? null) !== (ref.document.date_document ?? null)) docDiff.push(`date ${d.date_document} au lieu de ${ref.document.date_document}`);
    if (ref.document.total_ht_imprime !== null && !proche(d.total_ht_imprime ?? NaN, ref.document.total_ht_imprime)) docDiff.push(`total ${d.total_ht_imprime} au lieu de ${ref.document.total_ht_imprime}`);
  }
  const verdict = e && !("erreur" in e) ? e.verdict : "erreur";
  return {
    verdict,
    verdictRef: ref.document.verdict,
    juste: verdict === ref.document.verdict && fausses.length === 0 && manquantes.length === 0 && enTrop.length === 0 && docDiff.length === 0,
    exactes: exactes.length,
    fausses,
    manquantes,
    enTrop,
    natureDiff,
    articleDiff,
    docDiff,
    misesDeCote: e && !("erreur" in e) ? e.misesDeCote : [],
    sansPrix: e && !("erreur" in e) ? e.sansPrix.length : 0,
    lignesRef: ref.lignes.length,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------

const MEDIA: Record<string, FichierFacture["mediaType"]> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

async function main() {
  const modele = option("modele") ?? "";
  if (!PRIX_MODELES[modele]) throw new Error(`Modèle inconnu ou sans prix : « ${modele} ».`);
  const effort = (option("effort") ?? "medium") as Effort;
  const liste: { groupe: string; chemin: string; md5: string }[] = JSON.parse(readFileSync(option("liste") ?? "", "utf8"));
  const reference: Record<string, DocRef> = JSON.parse(readFileSync(option("reference") ?? "", "utf8"));
  const groupe = option("groupe");
  const max = Number(option("max") ?? Infinity);
  const acheteurs = (process.env.ACHETEURS ?? "").split(";").map((s) => s.trim()).filter(Boolean);
  // --essai : un nom pour une nouvelle série (après un changement de la consigne), sinon les documents déjà lus sont passés.
  const dossier = join(RESULTATS, `${modele}-${effort}${option("essai") ? `-${option("essai")}` : ""}`);
  mkdirSync(dossier, { recursive: true });
  const client = new Anthropic({ maxRetries: 0 });
  const prix = PRIX_MODELES[modele];

  const choisis = liste.filter((d) => !groupe || groupe.split(",").includes(d.groupe)).slice(0, max);

  // --recalculer : les réponses déjà rendues sont recontrôlées avec le code d'aujourd'hui, sans aucun appel payant.
  if (process.argv.includes("--recalculer")) {
    for (const doc of choisis) {
      const sortieFichier = join(dossier, `${doc.md5}.json`);
      if (!existsSync(sortieFichier)) continue;
      const r = JSON.parse(readFileSync(sortieFichier, "utf8"));
      const lecture = r.brut ? lireReponseIA(r.brut) : { erreur: `pas de réponse (${r.stopReason})` };
      const entree = "erreur" in lecture ? lecture : fabriquerEntree(lecture, { empreinte: doc.md5, chemin: `${doc.md5}.${doc.chemin.split(".").pop()!.toLowerCase()}` }, { acheteurs });
      const ref = reference[doc.md5];
      const comparaison = ref ? comparer(ref, entree) : null;
      writeFileSync(sortieFichier, JSON.stringify({ ...r, comparaison, entree }, null, 2));
      console.log(`${doc.md5.slice(0, 8)} recalculé : ${comparaison ? `verdict ${comparaison.verdict}/${comparaison.verdictRef}${comparaison.juste ? " JUSTE" : ""} ; exactes ${comparaison.exactes}/${comparaison.lignesRef}, fausses ${comparaison.fausses.length}, manquantes ${comparaison.manquantes.length}, en trop ${comparaison.enTrop.length}` : "sans référence"}`);
    }
    return;
  }

  for (const doc of choisis) {
    const sortieFichier = join(dossier, `${doc.md5}.json`);
    if (existsSync(sortieFichier)) {
      console.log(`${doc.md5.slice(0, 8)} : déjà lu par ${modele} (${effort}), passé.`);
      continue;
    }
    const data = new Uint8Array(readFileSync(doc.chemin));
    const md5 = createHash("md5").update(data).digest("hex");
    if (md5 !== doc.md5) throw new Error(`${doc.md5.slice(0, 8)} : le fichier a changé (empreinte ${md5.slice(0, 8)}).`);
    const mediaType = MEDIA[doc.chemin.split(".").pop()!.toLowerCase()];
    if (!mediaType) throw new Error(`${md5.slice(0, 8)} : format non lu.`);
    const fichier: FichierFacture = { mediaType, data };

    const registre = lireRegistre();
    const requete = requeteLecture({ modele, fichier, acheteurs, effort });
    const compte = await client.beta.messages.countTokens({ model: requete.model, system: requete.system, messages: requete.messages });
    const reste = PLAFOND_USD - registre.total;
    const entreeAuPire = ((compte.input_tokens + MARGE_ENTREE) * prix.entree * 1.25) / 1_000_000;
    const sortie = Math.min(SORTIE_MAX, Math.floor(((reste - entreeAuPire) * 1_000_000) / prix.sortie));
    const pire = entreeAuPire + (Math.max(sortie, 0) * prix.sortie) / 1_000_000;
    if (process.argv.includes("--sec")) {
      console.log(`${md5.slice(0, 8)} : ${compte.input_tokens} jetons en entrée ; plafond de sortie ${sortie} ; pire coût ${pire.toFixed(3)} $ ; reste ${reste.toFixed(3)} $ (aucun appel payant).`);
      continue;
    }
    if (sortie < SORTIE_MIN || registre.total + pire > PLAFOND_USD) {
      console.log(`Arrêt : plafond de sortie ${sortie}, pire coût ${pire.toFixed(3)} $, il reste ${reste.toFixed(3)} $ sur ${PLAFOND_USD} $.`);
      break;
    }

    let lue;
    try {
      lue = await lireFactureIA({ modele, fichier, acheteurs, effort, maxTokens: sortie, repli: false }, { client });
    } catch (e) {
      noter(registre, { modele, doc: md5.slice(0, 8), cout: pire, pire, duree_s: 0, echec: (e as Error).message.slice(0, 200), quand: new Date().toISOString() });
      console.log(`${md5.slice(0, 8)} : échec de l'appel (compté ${pire.toFixed(3)} $) : ${(e as Error).message.slice(0, 200)}`);
      continue;
    }
    const cout = coutUsd(lue.model, lue.usage) ?? pire;
    noter(registre, { modele: lue.model, doc: md5.slice(0, 8), cout, pire, duree_s: lue.dureeMs / 1000, quand: new Date().toISOString() });

    const lecture = lue.brut ? lireReponseIA(lue.brut) : { erreur: `pas de réponse (${lue.stopReason})` };
    const entree = "erreur" in lecture ? lecture : fabriquerEntree(lecture, { empreinte: md5, chemin: `${md5}.${doc.chemin.split(".").pop()!.toLowerCase()}` }, { acheteurs });
    const ref = reference[md5];
    const comparaison = ref ? comparer(ref, entree) : null;
    writeFileSync(sortieFichier, JSON.stringify({ md5, groupe: doc.groupe, modele: lue.model, effort, stopReason: lue.stopReason, duree_s: lue.dureeMs / 1000, jetons: lue.usage, cout_usd: cout, comparaison, entree, brut: lue.brut }, null, 2));
    const c = comparaison;
    console.log(
      `${md5.slice(0, 8)} [${doc.groupe}] ${lue.model} ${(lue.dureeMs / 1000).toFixed(1)} s ${cout.toFixed(4)} $ (total ${lireRegistre().total.toFixed(3)} $) : ` +
        (c ? `verdict ${c.verdict}/${c.verdictRef}${c.juste ? " JUSTE" : ""} ; exactes ${c.exactes}/${c.lignesRef}, fausses ${c.fausses.length}, n° d'article ${c.articleDiff.length}, manquantes ${c.manquantes.length}, en trop ${c.enTrop.length}, de côté ${c.misesDeCote.length}${c.docDiff.length ? ` ; document : ${c.docDiff.join(", ")}` : ""}` : "sans référence"),
    );
  }
}

main().catch((e) => {
  console.error("Échec :", (e as Error).message);
  process.exit(1);
});
