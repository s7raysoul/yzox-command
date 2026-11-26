// Analyse par l'IA les projets pas encore analysés.
// Usage : pnpm analyze              → jusqu'à 200 projets
//         pnpm analyze --limit 20   → seulement les 20 plus récents
// Chaque avis se réserve avant l'appel à l'IA, sous un identifiant propre à ce passage (analyse_reserver) : un passage lancé
// pendant une collecte ne trie jamais les mêmes avis qu'elle. Sans la réservation en base, l'ancien chemin (la vue).
import { randomUUID } from "node:crypto";
import { analyzePending } from "@/analysis/analyze";

const limitArg = process.argv.indexOf("--limit");
const limit = limitArg >= 0 ? Number(process.argv[limitArg + 1]) : 200;

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY manque dans .env.local");
    process.exit(1);
  }
  const s = await analyzePending({ limit, log: console.log, tache: randomUUID() });
  console.log("");
  const pourquoi = { temps: "l'heure", base: "la base ne répondait pas", ia: "le service d'IA ne répondait pas", autre: "avis tenus par une autre collecte" };
  console.log(`✓ ${s.analyzed} analysés, ${s.failed} en échec${s.arrete ? ` (arrêté : ${pourquoi[s.arrete]} ; ${s.restants ?? 0} restants)` : ""}`);
  console.log(`  Tokens : ${s.inputTokens} en entrée, ${s.outputTokens} en sortie`);
  if (s.estimatedCostUsd != null) console.log(`  Coût estimé : ${s.estimatedCostUsd.toFixed(3)} USD`);
  process.exit(s.failed > 0 && s.analyzed === 0 ? 1 : 0);
}

main();
