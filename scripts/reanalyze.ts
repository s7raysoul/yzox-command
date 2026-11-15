// Relecture ciblée : relance l'analyse de l'IA sur une liste précise de projets (src/analysis/relecture.ts).
// Usage : pnpm reanalyze --ids <id,id…> [--fichier liste.txt]          → à blanc : avant → après, rien n'est écrit
//         pnpm reanalyze … --ajouter 281.6,282.4                       → ne retient que ces codes, ajoutés aux métiers notés
//         pnpm reanalyze … --fiche "Plâtrerie=271,285,283.2"            → à blanc, en essayant une fiche (pas en base)
//         pnpm reanalyze … --ecrire [--sauvegarde <dossier>]            → écrit, après avoir sauvegardé l'ancienne analyse
//         pnpm reanalyze --restaurer <sauvegarde.json> [--forcer]        → remet l'ancienne analyse
// La sauvegarde va par défaut dans le dossier temporaire du système, jamais dans le dépôt.
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CFC_CODES } from "@/analysis/prompt";
import { parseFicheOverride, parseIds, relire, restaurer } from "@/analysis/relecture";

const args = process.argv.slice(2);
const values = (flag: string) => args.flatMap((a, i) => (a === flag && args[i + 1] ? [args[i + 1]] : []));
const has = (flag: string) => args.includes(flag);

async function main() {
  const restore = values("--restaurer")[0];
  if (restore) return restaurer({ path: restore, forcer: has("--forcer") });

  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY manque dans le fichier d'environnement");
    return 1;
  }
  const text = [...values("--ids"), ...values("--fichier").map((f) => readFileSync(f, "utf8"))].join("\n");
  const { ids, invalid } = parseIds(text);
  if (invalid.length > 0) {
    console.error(`Identifiants illisibles (rien n'est fait) : ${invalid.join(", ")}`);
    return 1;
  }
  const fiches = values("--fiche").map(parseFicheOverride);
  if (fiches.some((f) => f === null)) {
    console.error("--fiche s'écrit « Nom court=code,code » (ex. « Charpente=214,224,283.4 »)");
    return 1;
  }
  let ajouter: string[] | undefined;
  if (has("--ajouter")) {
    ajouter = (values("--ajouter")[0] ?? "").split(/[\s,;]+/).filter(Boolean);
    const inconnus = ajouter.filter((c) => !CFC_CODES.includes(c));
    if (ajouter.length === 0 || inconnus.length > 0) {
      console.error(`--ajouter attend des codes de la liste de l'IA (ex. --ajouter 281.6,282.4)${inconnus.length ? ` ; inconnus : ${inconnus.join(", ")}` : ""}`);
      return 1;
    }
  }
  return relire({
    ajouter,
    ids,
    ecrire: has("--ecrire"),
    sauvegardeDir: values("--sauvegarde")[0] ?? join(tmpdir(), "erigo-relectures"),
    repoRoot: process.cwd(),
    fiches: fiches.filter((f) => f !== null),
  });
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
