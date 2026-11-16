import { readFileSync } from "node:fs";

/**
 * Pour les tests : le corps d'une fonction exportée d'un fichier source (de sa déclaration à la suivante). Sert à vérifier
 * qu'un contrôle d'accès vient avant le premier appel à la clé de service, les actions serveur ne pouvant pas être importées
 * par les tests.
 */
export function corpsDeLaFonction(fichier: string, nom: string): string {
  const source = readFileSync(fichier, "utf8");
  const debut = source.search(new RegExp(`(export )?async function ${nom}\\(`));
  if (debut < 0) throw new Error(`${nom} introuvable dans ${fichier}`);
  const suite = source.slice(debut + 1).search(/\n(export )?(async )?function /);
  return suite < 0 ? source.slice(debut) : source.slice(debut, debut + 1 + suite);
}

/** Position du premier `avant` et du premier `apres` dans le corps ; `avant` doit exister et précéder `apres` (s'il existe). */
export function vientAvant(corps: string, avant: string, apres: string): boolean {
  const a = corps.indexOf(avant);
  const b = corps.indexOf(apres);
  return a >= 0 && (b < 0 || a < b);
}
