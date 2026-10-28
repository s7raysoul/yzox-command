// Lance les collecteurs de données.
// Usage : pnpm collect                  → toutes les sources autorisées
//         pnpm collect simap ge_sitg    → seulement ces sources
//         pnpm collect --dry-run ne_sitn → interroge la source sans rien enregistrer
import { ACTIVE_SOURCES, COLLECTORS } from "@/collectors";
import { runCollectors } from "@/collectors/run";
import type { SourceCode } from "@/collectors/types";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const requested = args.filter((a) => !a.startsWith("--"));

const unknown = requested.filter((s) => !(s in COLLECTORS));
if (unknown.length > 0) {
  console.error(`Source inconnue : ${unknown.join(", ")}. Disponibles : ${Object.keys(COLLECTORS).join(", ")}`);
  process.exit(1);
}

async function main() {
  const sources = (requested.length > 0 ? requested : ACTIVE_SOURCES) as SourceCode[];
  const summaries = await runCollectors(sources, { dryRun, log: console.log });

  console.log("");
  for (const s of summaries) {
    const detail = s.status === "success" ? `${s.fetched} projets, ${s.created} nouveaux` : s.error;
    console.log(`${s.status === "success" ? "✓" : "✗"} ${s.source} : ${detail}`);
    for (const record of s.sample ?? []) {
      console.log("   ", JSON.stringify({ ...record, raw: undefined }));
    }
  }
  process.exit(summaries.some((s) => s.status === "error") ? 1 : 0);
}

main();
