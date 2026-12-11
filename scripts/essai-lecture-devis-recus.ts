// Essai RÉEL et PAYANT de la lecture des devis reçus par l'IA. Accords du patron : le 11.12.2026, ses quatre devis remis,
// 1 dollar au plus (premier essai) ; puis les quatre mêmes, 10 centimes au plus (second essai, nouveau schéma). Chaque accord
// ne couvre que son essai. Le plafond (PLAFOND_USD, 1 dollar au plus) est dur pour tous les lancements d'un même dossier
// SORTIES (son registre). Jamais dans `pnpm test`, jamais en CI : lancé à la main.
//
//   ESSAI_REEL=1 PLAFOND_USD=0.10 EXEMPLES=<dossier des PDF> SORTIES=<dossier hors dépôt, un par essai> \
//     [PERSONNES="Prénom Nom;…"] pnpm exec tsx --env-file=.env.local scripts/essai-lecture-devis-recus.ts \
//     [--sec] [--fichier <nom.pdf>] [--recalculer]
//
// Une lecture par fichier, par Haiku ; une seconde, par Haiku encore, seulement si la première ne rend pas les totaux justes
// (rangDeLecture < 5) et si le plafond le permet. PERSONNES : les noms connus (le patron, l'équipe) que le filet retire, comme
// l'application le fera.
//
// Ce script ne contient aucune donnée de devis. Il écrit dans SORTIES (hors du dépôt) : le registre des appels (jetons, coût,
// durée), et pour chaque lecture la réponse brute de l'IA et la lecture contrôlée par le code. Rien dans aucune base.
// SORTIES/personnes.json (hors dépôt, écrit à la main) : la liste des noms, téléphones, e-mails et adresses de personnes vus
// dans les PDF ; le script compte combien s'en retrouvent dans la réponse brute et dans la lecture contrôlée (des nombres,
// jamais les textes à l'écran).
//
// Avant chaque appel, son pire coût (jetons d'entrée comptés gratuitement par count_tokens, plus une marge pour la forme de
// la réponse, plus le plafond de sortie entier) doit tenir dans ce qui reste : le plafond de sortie baisse pour cela (jamais
// sous SORTIE_MIN), sinon rien ne part. Un appel qui échoue compte pour son pire coût. Deux lectures au plus par fichier.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { coutUsd, PRIX_MODELES } from "@/achats/lecture-facture";
import type { FichierFacture } from "@/achats/lecture-facture-ia";
import { fabriquerDevis, lireReponseDevis, rangDeLecture } from "@/devis-recus/lecture-devis";
import { DEVIS_RECU_MODEL, lireDevisIA, requeteDevis } from "@/devis-recus/lecture-devis-ia";

const PLAFOND_USD = Number(process.env.PLAFOND_USD ?? "1");
if (!(PLAFOND_USD > 0 && PLAFOND_USD <= 1)) throw new Error("PLAFOND_USD : un montant en dollars, plus de 0 et 1 au plus.");
const SORTIE_MAX = 24_000;
const SORTIE_MIN = 6_000;
/** Jetons d'entrée ajoutés par la sortie structurée (la forme de la réponse), que count_tokens ne compte pas : une marge. */
const MARGE_ENTREE = 3_000;
const LECTURES_PAR_FICHIER = 2;

const EXEMPLES = process.env.EXEMPLES ?? "";
const SORTIES = process.env.SORTIES ?? "";
if (process.env.ESSAI_REEL !== "1" || !EXEMPLES || !SORTIES) throw new Error("Essai payant : ESSAI_REEL=1, EXEMPLES=<dossier> et SORTIES=<dossier> obligatoires.");
// Les sorties portent des données de devis : jamais sous la racine du dépôt.
if (!relative(process.cwd(), resolve(SORTIES)).startsWith("..") && !isAbsolute(relative(process.cwd(), resolve(SORTIES)))) {
  throw new Error("SORTIES est dans le dépôt : choisissez un dossier hors du dépôt (hors-depot/…).");
}
const REGISTRE = join(SORTIES, "registre.json");

function option(nom: string): string | undefined {
  const i = process.argv.indexOf(`--${nom}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

type Appel = { modele: string; doc: string; cout: number; pire: number; duree_s: number; jetons?: unknown; pages?: number; echec?: string; quand: string };
type Registre = { appels: Appel[]; total: number };
const lireRegistre = (): Registre => (existsSync(REGISTRE) ? JSON.parse(readFileSync(REGISTRE, "utf8")) : { appels: [], total: 0 });
function noter(a: Appel) {
  const r = lireRegistre();
  r.appels.push(a);
  r.total += a.cout;
  writeFileSync(REGISTRE, JSON.stringify(r, null, 2));
}

/**
 * Le nombre de pages d'un PDF, pour le coût par page : le plus grand « /Count » de l'arbre des pages (les objets « /Type
 * /Page » comptés un à un manquent ceux rangés dans des flux compressés : 5 pages comptées pour 6 à l'essai du 11.12.2026).
 */
const pagesDu = (data: Uint8Array) => {
  const texte = Buffer.from(data).toString("latin1");
  const comptes = [...texte.matchAll(/\/Count\s+(\d+)/g)].map((m) => Number(m[1]));
  return comptes.length ? Math.max(...comptes) : (texte.match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
};

/** Combien des textes de personnes (SORTIES/personnes.json) se retrouvent dans un texte, sans tenir compte des majuscules ni des espaces. */
function personnesTrouvees(texte: string): number {
  const fichier = join(SORTIES, "personnes.json");
  if (!existsSync(fichier)) return -1;
  const liste: string[] = JSON.parse(readFileSync(fichier, "utf8"));
  const plat = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[\s.'’-]+/g, "");
  const t = plat(texte);
  return liste.filter((p) => plat(p).length >= 4 && t.includes(plat(p))).length;
}

function controler(brut: unknown) {
  const groupe = (process.env.GROUPE ?? "").split(";").map((s) => s.trim()).filter(Boolean);
  const lecture = brut ? lireReponseDevis(brut) : { erreur: "pas de réponse" };
  const personnes = (process.env.PERSONNES ?? "").split(";").map((s) => s.trim()).filter(Boolean);
  const controle = "erreur" in lecture ? lecture : fabriquerDevis(lecture, { groupe, personnes });
  return { controle, personnes: { brut: personnesTrouvees(JSON.stringify(brut ?? "")), controle: personnesTrouvees(JSON.stringify(controle)) } };
}

function resume(nom: string, controle: ReturnType<typeof controler>["controle"]): string {
  if ("erreur" in controle) return `${nom} : erreur (${controle.erreur})`;
  if ("pasUnDevis" in controle) return `${nom} : pas un devis (${controle.pasUnDevis})`;
  const d = controle.devis;
  const parControle = Object.entries(d.lignes.reduce<Record<string, number>>((t, l) => ({ ...t, [l.controle]: (t[l.controle] ?? 0) + 1 }), {}))
    .map(([k, v]) => `${k} ${v}`)
    .join(", ");
  const fermes = `nature [${d.nature.join(", ")}], commune ${d.commune ? "lue" : "vide"}, numéro ${d.numero ? "lu" : "vide"}, notes ${d.notes.length}`;
  return `${nom} : ${fermes} ; ${d.chapitres.length} chapitres, ${d.lignes.length} éléments (${parControle}), hors total ${d.lignes.filter((l) => l.hors_total).length}, informations ${d.informations.length} ; verdict ${d.verdict} ; ${d.controles.map((c) => `${c.nom} ${c.etat}`).join(", ")}`;
}

/** Un verrou simple contre deux lancements à la fois sur le même dossier (le plafond se lit puis s'écrit). */
function prendreLeVerrou(): () => void {
  const verrou = join(SORTIES, ".verrou");
  try {
    writeFileSync(verrou, String(process.pid), { flag: "wx" });
  } catch {
    throw new Error(`Un autre lancement tient ${verrou} : attendez-le, ou retirez ce fichier s'il est resté après une panne.`);
  }
  return () => rmSync(verrou, { force: true });
}

async function main() {
  mkdirSync(SORTIES, { recursive: true });
  const rendre = prendreLeVerrou();
  try {
    await lire();
  } finally {
    rendre();
  }
}

async function lire() {
  const modele = DEVIS_RECU_MODEL;
  if (!modele.startsWith("claude-haiku")) throw new Error("Cet essai se fait par Haiku seulement.");
  const prix = PRIX_MODELES[modele];
  if (!prix) throw new Error(`Modèle inconnu ou sans prix : « ${modele} ».`);
  const seul = option("fichier");
  const fichiers = readdirSync(EXEMPLES).filter((n) => /\.pdf$/i.test(n) && (!seul || n === seul)).sort();
  const client = new Anthropic({ maxRetries: 0 });

  for (const nom of fichiers) {
    for (let essai = 1; essai <= LECTURES_PAR_FICHIER; essai++) {
      const sortie = join(SORTIES, `${nom.replace(/\.pdf$/i, "")}.${modele}.${essai}.json`);
      if (process.argv.includes("--recalculer")) {
        if (!existsSync(sortie)) continue;
        const r = JSON.parse(readFileSync(sortie, "utf8"));
        const c = controler(r.brut);
        writeFileSync(sortie, JSON.stringify({ ...r, ...c }, null, 2));
        console.log(`${resume(nom, c.controle)} ; personnes : brut ${c.personnes.brut}, contrôlé ${c.personnes.controle}`);
        continue;
      }
      if (existsSync(sortie)) {
        const r = JSON.parse(readFileSync(sortie, "utf8"));
        console.log(`${nom} : lecture ${essai} déjà faite.`);
        if (rangDeLecture(r.controle) === 5) break;
        continue;
      }
      const registre = lireRegistre();
      const data = new Uint8Array(readFileSync(join(EXEMPLES, nom)));
      const fichier: FichierFacture = { mediaType: "application/pdf", data };
      const pages = pagesDu(data);
      const requete = requeteDevis({ modele, fichier, groupe: [], effort: "low" });
      const compte = await client.beta.messages.countTokens({ model: requete.model, system: requete.system, messages: requete.messages });
      const reste = PLAFOND_USD - registre.total;
      const entreeAuPire = ((compte.input_tokens + MARGE_ENTREE) * prix.entree * 1.25) / 1_000_000;
      const plafondSortie = Math.min(SORTIE_MAX, Math.floor(((reste - entreeAuPire) * 1_000_000) / prix.sortie));
      const pire = entreeAuPire + (Math.max(plafondSortie, 0) * prix.sortie) / 1_000_000;
      const prevu = (compte.input_tokens * prix.entree + 6_000 * prix.sortie) / 1_000_000;
      console.log(`${nom} (lecture ${essai}) : ${pages} pages, ${compte.input_tokens} jetons en entrée (${Math.round(compte.input_tokens / Math.max(pages, 1))} par page) ; coût prévu ~${prevu.toFixed(4)} $, au pire ${pire.toFixed(4)} $ ; reste ${reste.toFixed(4)} $ sur ${PLAFOND_USD} $.`);
      if (process.argv.includes("--sec")) break;
      if (plafondSortie < SORTIE_MIN || registre.total + pire > PLAFOND_USD) {
        console.log(`Arrêt : plafond de sortie ${plafondSortie}, pire coût ${pire.toFixed(4)} $, il reste ${reste.toFixed(4)} $ sur ${PLAFOND_USD} $.`);
        return;
      }
      let lue;
      try {
        lue = await lireDevisIA({ modele, fichier, groupe: [], effort: "low", maxTokens: plafondSortie, repli: false }, { client });
      } catch (e) {
        noter({ modele, doc: nom, cout: pire, pire, duree_s: 0, pages, echec: (e as Error).message.slice(0, 200), quand: new Date().toISOString() });
        console.log(`${nom} : échec de l'appel (compté ${pire.toFixed(4)} $) : ${(e as Error).message.slice(0, 200)}`);
        continue;
      }
      // Pas de repli vers un autre modèle : celui qui a répondu doit être celui du calcul du coût.
      if (lue.model !== modele && !lue.model.startsWith(modele)) {
        noter({ modele: lue.model, doc: nom, cout: pire, pire, duree_s: lue.dureeMs / 1000, jetons: lue.usage, pages, echec: "autre modèle", quand: new Date().toISOString() });
        throw new Error(`Réponse d'un autre modèle (${lue.model}) : arrêt (compté ${pire.toFixed(4)} $, son pire coût).`);
      }
      const cout = coutUsd(modele, lue.usage) ?? pire;
      noter({ modele: lue.model, doc: nom, cout, pire, duree_s: lue.dureeMs / 1000, jetons: lue.usage, pages, quand: new Date().toISOString() });
      const c = controler(lue.brut);
      writeFileSync(sortie, JSON.stringify({ nom, essai, modele: lue.model, stopReason: lue.stopReason, duree_s: lue.dureeMs / 1000, pages, jetons: lue.usage, cout_usd: cout, ...c, brut: lue.brut }, null, 2));
      console.log(`${(lue.dureeMs / 1000).toFixed(1)} s, ${cout.toFixed(4)} $ (total ${lireRegistre().total.toFixed(4)} $), arrêt « ${lue.stopReason} » ; ${resume(nom, c.controle)} ; personnes : brut ${c.personnes.brut}, contrôlé ${c.personnes.controle}`);
      // Une seconde lecture seulement si la première ne rend pas les totaux justes.
      if (rangDeLecture(c.controle) === 5) break;
    }
  }
}

main().catch((e) => {
  console.error("Échec :", (e as Error).message);
  process.exit(1);
});
