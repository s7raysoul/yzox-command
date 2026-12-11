// Essai RÉEL et PAYANT de toute la chaîne des devis à comparer, sur la base LOCALE (accord du patron du 11.12.2026 : ses
// quatre devis, 50 centimes au plus, cet essai seulement ; rien en production). Jamais dans `pnpm test`, jamais en CI.
//
//   ESSAI_REEL=1 PLAFOND_USD=0.50 EXEMPLES=<dossier des PDF> SORTIES=<dossier hors dépôt> ENTREPRISE=<uuid> AUTEUR=<uuid d'un
//     administrateur> pnpm exec tsx --env-file=.env.local scripts/essai-chaine-devis-recus.ts [--sec]
//
// Pour chaque PDF, comme en ligne : le fichier va au seau privé « devis-recus » sous « <md5>.pdf » (le navigateur le fait en
// ligne, avec la session de l'administrateur ; ici la clé de service), la tâche « devis_recu » est créée comme par
// lancerLaLecture (créée par l'administrateur), puis exécutée par executeJob (src/jobs/run.ts), la fonction même que la
// fonction de fond jobs-background appelle en ligne : réservation du plafond, lecture, contrôles, enregistrement, solde,
// dépenses reliées, comparaison, rapprochement payant.
//
// Le plafond de l'essai est dur : avant chaque lecture, ses jetons sont comptés (count_tokens, gratuit) et son coût au pire
// ajouté à ce que la base a déjà compté depuis le début de l'essai (devis_recus_depenses, coûts réels une fois soldés) ; au-delà,
// l'appel ne part pas. Avant chaque devis, il doit rester de quoi le lire et le rapprocher au pire. La base locale doit être
// visée (NEXT_PUBLIC_SUPABASE_URL sur 127.0.0.1) : sinon rien ne part.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { coutAuPire } from "@/devis-recus/tache";
import { executeJob } from "@/jobs/run";
import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";

const PLAFOND_USD = Number(process.env.PLAFOND_USD ?? "0.5");
const EXEMPLES = process.env.EXEMPLES ?? "";
const SORTIES = process.env.SORTIES ?? "";
const ENTREPRISE = process.env.ENTREPRISE ?? "";
const AUTEUR = process.env.AUTEUR ?? "";
if (process.env.ESSAI_REEL !== "1" || !EXEMPLES || !SORTIES || !ENTREPRISE || !AUTEUR) throw new Error("ESSAI_REEL=1, EXEMPLES, SORTIES, ENTREPRISE et AUTEUR obligatoires.");
if (!(PLAFOND_USD > 0 && PLAFOND_USD <= 0.5)) throw new Error("PLAFOND_USD : plus de 0, 0,50 au plus.");
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")) throw new Error("La base visée n'est pas la base locale : rien ne part.");
if (!relative(process.cwd(), resolve(SORTIES)).startsWith("..") && !isAbsolute(relative(process.cwd(), resolve(SORTIES)))) throw new Error("SORTIES est dans le dépôt.");

const SORTIE_PAR_MODELE: Record<string, number> = { "claude-haiku-5-5": 32_000, "claude-sonnet-5-5": 24_000 };
/** Ce qu'il faut au pire pour un devis : une lecture par Haiku et un rapprochement (la relecture par Sonnet est gardée à part). */
const RESERVE_PAR_DEVIS = 0.05;

async function main() {
  mkdirSync(SORTIES, { recursive: true });
  const verrou = join(SORTIES, ".verrou");
  writeFileSync(verrou, String(process.pid), { flag: "wx" });
  try {
    await lancer();
  } finally {
    rmSync(verrou, { force: true });
  }
}

async function depenseDepuis(admin: ReturnType<typeof createAdminClient>, debut: string): Promise<number> {
  const { data, error } = await admin.from("devis_recus_depenses").select("cout_usd").gte("reserve_le", debut);
  if (error) throw new Error(`Dépenses illisibles : ${error.message}`);
  return (data ?? []).reduce((t, d) => t + Number(d.cout_usd ?? 0), 0);
}

async function lancer() {
  const admin = createAdminClient();
  const registre = join(SORTIES, "registre.json");
  const r0 = existsSync(registre) ? JSON.parse(readFileSync(registre, "utf8")) : { debut: new Date().toISOString(), taches: [] as unknown[] };
  writeFileSync(registre, JSON.stringify(r0, null, 2));
  const client = new Anthropic({ maxRetries: 2 });
  // La garde : comptée avant chaque lecture, avant la réservation du plafond de l'application.
  const compter = async (requete: { model: string; system: unknown; messages: unknown }) => {
    const r = await client.beta.messages.countTokens(requete as Parameters<typeof client.beta.messages.countTokens>[0]);
    const pire = coutAuPire(requete.model, r.input_tokens, SORTIE_PAR_MODELE[requete.model] ?? 32_000);
    const deja = await depenseDepuis(admin, r0.debut);
    console.log(`  appel ${requete.model} : ${r.input_tokens} jetons, au pire ${pire.toFixed(4)} $, déjà ${deja.toFixed(4)} $ sur ${PLAFOND_USD} $`);
    if (deja + pire > PLAFOND_USD) throw new Error("Plafond de l'essai : cet appel pourrait le dépasser, il ne part pas.");
    return r.input_tokens;
  };

  for (const nom of readdirSync(EXEMPLES).filter((n) => /\.pdf$/i.test(n)).sort()) {
    const data = new Uint8Array(readFileSync(join(EXEMPLES, nom)));
    const md5 = createHash("md5").update(data).digest("hex");
    const deja = await admin.from("devis_recus").select("id").eq("empreinte_fichier", md5).maybeSingle();
    if (deja.data) {
      console.log(`${nom} : déjà lu (${deja.data.id}), passé.`);
      continue;
    }
    const depense = await depenseDepuis(admin, r0.debut);
    if (depense + RESERVE_PAR_DEVIS > PLAFOND_USD) {
      console.log(`Arrêt : ${depense.toFixed(4)} $ dépensés, il ne reste pas de quoi lire et rapprocher ${nom} au pire.`);
      break;
    }
    if (process.argv.includes("--sec")) {
      console.log(`${nom} : ${md5.slice(0, 8)}, ${data.length} octets (aucun appel).`);
      continue;
    }
    // 1. Le fichier au seau privé, sous son empreinte (jamais son nom).
    const chemin = `${md5}.pdf`;
    const envoi = await admin.storage.from("devis-recus").upload(chemin, data, { contentType: "application/pdf", upsert: false });
    if (envoi.error && !/exists|duplicate/i.test(envoi.error.message)) throw new Error(`Seau : ${envoi.error.message}`);
    // 2. La tâche, comme lancerLaLecture.
    const charge = { sorte: "lire", md5, ext: "pdf", nom, companyId: ENTREPRISE, cible: "prix_poses", quoteId: null, projectId: null };
    const { data: job, error } = await admin.from("jobs").insert({ type: "devis_recu", payload: charge as unknown as NonNullable<Json>, created_by: AUTEUR }).select("id").single();
    if (error || !job) throw new Error(`Tâche : ${error?.message}`);
    // 3. L'exécution, par la fonction de la fonction de fond.
    const t0 = Date.now();
    await executeJob(job.id, { devisRecus: { compter } });
    const duree = (Date.now() - t0) / 1000;
    const { data: fin } = await admin.from("jobs").select("status, error, result, started_at, finished_at").eq("id", job.id).single();
    const apres = await depenseDepuis(admin, r0.debut);
    const ligne = { nom, md5: md5.slice(0, 8), jobId: job.id, statut: fin?.status, erreur: fin?.error ?? null, duree_s: duree, cout_cumule_usd: Math.round(apres * 1e6) / 1e6, resultat: fin?.result };
    r0.taches.push(ligne);
    writeFileSync(registre, JSON.stringify(r0, null, 2));
    const res = (fin?.result ?? {}) as Record<string, unknown>;
    console.log(`${nom} : ${fin?.status} en ${duree.toFixed(1)} s ; issue ${String(res.issue)} ; dépensé depuis le début ${apres.toFixed(4)} $${fin?.error ? ` ; erreur : ${fin.error}` : ""}`);
  }
}

main().catch((e) => {
  console.error("Échec :", (e as Error).message);
  process.exit(1);
});
