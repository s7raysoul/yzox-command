// Relecture ciblée : relance l'analyse de l'IA sur une liste précise de projets (src/analysis/relecture.ts).
// Les options sont lues strictement (src/analysis/relecture-args.ts) : voir USAGE. Pour écrire, le mode (--complet ou
// --ajouter <codes>) et --sauvegarde sont obligatoires ; une base distante (pnpm reanalyze:prod) demande en plus de
// retaper son nom.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { CFC_CODES } from "@/analysis/prompt";
import { parseFicheOverride, parseIds, relire, restaurer } from "@/analysis/relecture";
import { USAGE, baseName, isLocalBase, parseRelectureArgs } from "@/analysis/relecture-args";

async function confirmer(): Promise<boolean> {
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host;
  if (isLocalBase(host)) return true;
  if (!process.stdin.isTTY) {
    console.error("Base distante : la confirmation se tape au clavier (terminal interactif seulement).");
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Base distante. Pour écrire, retapez son nom (${baseName(host)}) : `);
  rl.close();
  return answer.trim() === baseName(host);
}

async function main() {
  const parsed = parseRelectureArgs(process.argv.slice(2), CFC_CODES);
  if (!parsed.ok) {
    console.error(parsed.error);
    console.error("");
    console.error(USAGE);
    return 1;
  }
  const args = parsed.args;
  if (args.action === "restaurer") return restaurer({ path: args.fichier, forcer: args.forcer });

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY manque dans le fichier d'environnement");
    return 1;
  }
  let text = args.sources.ids.join("\n");
  for (const f of args.sources.fichiers) {
    try {
      text += `\n${readFileSync(f, "utf8")}`;
    } catch {
      console.error(`Liste introuvable ou illisible : ${f}`);
      return 1;
    }
  }
  const { ids, invalid } = parseIds(text);
  if (invalid.length > 0) {
    console.error(`Identifiants illisibles (rien n'est fait) : ${invalid.join(", ")}`);
    return 1;
  }
  const fiches = args.fiches.map(parseFicheOverride);
  if (fiches.some((f) => f === null)) {
    console.error("--fiche s'écrit « Nom court=code,code » (ex. « Charpente=214,224,283.4 »)");
    return 1;
  }
  return relire({
    ids,
    ecrire: args.ecrire,
    sauvegardeDir: args.sauvegarde,
    repoRoot: process.cwd(),
    ajouter: args.ajouter,
    fiches: fiches.filter((f) => f !== null),
    confirmer,
  });
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
