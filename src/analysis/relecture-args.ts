// Options de pnpm reanalyze, lues strictement (module pur) : une option inconnue, mal écrite (« --ajoute »), collée à sa
// valeur (« --ajouter=281.6 »), donnée deux fois ou sans valeur arrête tout. Pour écrire, le mode est dit en toutes
// lettres (--complet ou --ajouter <codes>) et le dossier de sauvegarde est obligatoire : rien n'est choisi par défaut.

export type RelectureArgs =
  | { action: "restaurer"; fichier: string; forcer: boolean; confirmeLocal: boolean }
  | {
      action: "relire";
      sources: { ids: string[]; fichiers: string[] };
      mode: "complet" | "ajout";
      ajouter: string[] | null;
      ecrire: boolean;
      sauvegarde: string | null;
      fiches: string[];
      verifierFiches: boolean;
      confirmeLocal: boolean;
    };

const WITH_VALUE = new Set(["--ids", "--fichier", "--fiche", "--ajouter", "--sauvegarde", "--restaurer"]);
const REPEATABLE = new Set(["--ids", "--fichier", "--fiche"]);
const FLAGS = new Set(["--complet", "--ecrire", "--forcer", "--fiches-non-saisies", "--confirme-local"]);

export const USAGE = `Usage :
  pnpm reanalyze --fichier <liste.txt> --complet                         à blanc : relecture complète, rien n'est écrit
  pnpm reanalyze --fichier <liste.txt> --ajouter 281.6,282.4             à blanc : ajout de ces codes seulement
  … --fiche "Plâtrerie=271,285"                                         à blanc : essaie une fiche en mémoire
  … --ecrire --sauvegarde <dossier hors du dépôt>                        écrit (mode obligatoire, après confirmation)
  … --ecrire … --fiches-non-saisies                                     écrit même si les fiches ne sont pas à jour
  pnpm reanalyze --restaurer <sauvegarde.json> [--forcer]                remet l'ancienne analyse
  … --ecrire … --confirme-local  ou  --restaurer … --confirme-local      base locale seulement : remplace la pause « Entrée »
  (--ids <id,id…> peut remplacer ou compléter --fichier)`;

export function parseRelectureArgs(argv: readonly string[], cfcCodes: readonly string[]): { ok: true; args: RelectureArgs } | { ok: false; error: string } {
  const values = new Map<string, string[]>();
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.includes("=") && a.startsWith("-")) return { ok: false, error: `Écrivez « ${a.split("=")[0]} valeur », sans « = » : ${a}` };
    if (WITH_VALUE.has(a)) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-")) return { ok: false, error: `${a} attend une valeur.` };
      if (values.has(a) && !REPEATABLE.has(a)) return { ok: false, error: `${a} est donné deux fois.` };
      values.set(a, [...(values.get(a) ?? []), v]);
      i++;
    } else if (FLAGS.has(a)) {
      if (flags.has(a)) return { ok: false, error: `${a} est donné deux fois.` };
      flags.add(a);
    } else {
      return { ok: false, error: a.startsWith("-") ? `Option inconnue : ${a}` : `Argument inattendu : ${a}` };
    }
  }
  const one = (k: string) => values.get(k)?.[0] ?? null;

  if (values.has("--restaurer")) {
    const others = [...values.keys(), ...flags].filter((k) => !["--restaurer", "--forcer", "--confirme-local"].includes(k));
    if (others.length) return { ok: false, error: `--restaurer ne se combine qu'avec --forcer et --confirme-local (reçu : ${others.join(", ")}).` };
    return {
      ok: true,
      args: { action: "restaurer", fichier: one("--restaurer")!, forcer: flags.has("--forcer"), confirmeLocal: flags.has("--confirme-local") },
    };
  }
  if (flags.has("--forcer")) return { ok: false, error: "--forcer ne sert qu'avec --restaurer." };

  const ids = values.get("--ids") ?? [];
  const fichiers = values.get("--fichier") ?? [];
  if (ids.length === 0 && fichiers.length === 0) return { ok: false, error: "Donnez la liste des chantiers : --fichier <liste.txt> ou --ids <id,id…>." };

  const complet = flags.has("--complet");
  const ajouterText = one("--ajouter");
  if (complet && ajouterText !== null) return { ok: false, error: "Choisissez un seul mode : --complet ou --ajouter <codes>." };
  const ecrire = flags.has("--ecrire");
  if (ecrire && !complet && ajouterText === null) {
    return { ok: false, error: "Pour écrire, dites le mode en toutes lettres : --complet ou --ajouter <codes>." };
  }

  let ajouter: string[] | null = null;
  if (ajouterText !== null) {
    ajouter = [...new Set(ajouterText.split(/[\s,;]+/).filter(Boolean))];
    const inconnus = ajouter.filter((c) => !cfcCodes.includes(c));
    if (ajouter.length === 0 || inconnus.length > 0) {
      return { ok: false, error: `--ajouter attend des codes de la liste de l'IA (ex. 281.6,282.4)${inconnus.length ? ` ; inconnus : ${inconnus.join(", ")}` : ""}.` };
    }
  }

  const sauvegarde = one("--sauvegarde");
  if (ecrire && sauvegarde === null) return { ok: false, error: "--ecrire exige --sauvegarde <dossier hors du dépôt> : aucun dossier par défaut." };
  if (!ecrire && sauvegarde !== null) return { ok: false, error: "--sauvegarde ne sert qu'avec --ecrire." };
  if (flags.has("--confirme-local") && !ecrire) return { ok: false, error: "--confirme-local ne sert qu'avec --ecrire ou --restaurer." };
  const fichesNonSaisies = flags.has("--fiches-non-saisies");
  if (fichesNonSaisies && !ecrire) return { ok: false, error: "--fiches-non-saisies ne sert qu'avec --ecrire." };
  const fiches = values.get("--fiche") ?? [];
  if (ecrire && fiches.length) return { ok: false, error: "--fiche ne sert qu'à l'aperçu à blanc : en écriture, la pertinence est relue dans la base." };

  return {
    ok: true,
    args: {
      action: "relire",
      sources: { ids, fichiers },
      mode: ajouter ? "ajout" : "complet",
      ajouter,
      ecrire,
      sauvegarde,
      fiches,
      verifierFiches: !fichesNonSaisies,
      confirmeLocal: flags.has("--confirme-local"),
    },
  };
}

/** Base locale (Supabase en local) ou base distante, d'après l'adresse. */
export function isLocalBase(host: string): boolean {
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host);
}

/** Nom à retaper pour écrire sur une base distante : le premier mot de l'adresse (l'identifiant du projet Supabase). */
export function baseName(host: string): string {
  return host.split(".")[0];
}

/** --confirme-local sur cette base : null si c'est permis (base locale), sinon le message de refus. */
export function confirmeLocalProblem(host: string): string | null {
  if (isLocalBase(host)) return null;
  return `Refusé : --confirme-local ne vaut que pour une base locale (127.0.0.1 ou localhost), pas pour ${host}. Sur une base distante, la confirmation se fait au clavier en retapant le nom de la base. Rien n'est fait.`;
}

/**
 * Confirmation au terminal avant une écriture ou une remise : en local, « Entrée pour continuer » ; sur une base
 * distante, retaper son nom. Hors d'un terminal (entrée redirigée, tâche automatique) : toujours refusé.
 */
export async function confirmerAuTerminal(
  host: string,
  io: { isTTY: boolean; ask: (question: string) => Promise<string>; log: (m: string) => void },
  confirmeLocal = false,
): Promise<boolean> {
  // --confirme-local : la confirmation donnée d'avance remplace la pause « Entrée », sur une base locale seulement.
  if (confirmeLocal) {
    const probleme = confirmeLocalProblem(host);
    if (probleme) {
      io.log(probleme);
      return false;
    }
    io.log("Confirmé d'avance par --confirme-local (base locale).");
    return true;
  }
  if (!io.isTTY) {
    io.log("Refusé : la confirmation se fait au clavier, dans un terminal (pas d'entrée redirigée).");
    return false;
  }
  if (isLocalBase(host)) {
    const answer = await io.ask("Base locale. Entrée pour continuer, ou tapez « non » pour arrêter : ");
    return answer.trim() === "";
  }
  const answer = await io.ask(`Base distante. Pour continuer, retapez son nom (${baseName(host)}) : `);
  return answer.trim() === baseName(host);
}
