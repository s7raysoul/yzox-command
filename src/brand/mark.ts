// Sceau et couleur de l'entreprise sur l'espace client et le PDF : module pur (serveur, navigateur et tests).

/** Lettres permises dans le sceau (même règle que la contrainte SQL de companies.mark_letters). */
export const MARK_LETTERS_RE = /^[A-Z0-9ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ]{1,4}$/;

// Premier mot déjà en capitales (« MS », « APS ») : il sert tel quel, s'il contient au moins une lettre.
const UPPER_WORD_RE = /^(?=.*[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ])[A-Z0-9ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ]{2,4}$/;

// Articles, liaisons et formes juridiques : jamais une initiale du sceau.
const SKIPPED = new Set(["et", "de", "du", "des", "la", "le", "les", "&", "sàrl", "sarl", "sa", "ag", "gmbh"]);

/** Lettres saisies (« ms » devient « MS ») si elles sont valables, sinon null. */
export function cleanMarkLetters(value: string | null | undefined) {
  const letters = (value ?? "").trim().toUpperCase();
  return MARK_LETTERS_RE.test(letters) ? letters : null;
}

/**
 * Lettres du sceau : celles choisies par l'entreprise, sinon le premier mot s'il est déjà en capitales (« MS Charpente et
 * Couverture » : MS), sinon les initiales des deux premiers mots significatifs (« L'Atelier du Bois Sàrl » : AB).
 * Toujours de 1 à 4 caractères.
 */
export function markLetters(name: string, override?: string | null): string {
  const chosen = cleanMarkLetters(override);
  if (chosen) return chosen;

  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words[0] && UPPER_WORD_RE.test(words[0]) && !SKIPPED.has(words[0].toLowerCase())) return words[0];

  const initials = words
    // « L'Atelier » et « d'Art » comptent par le mot qui suit l'élision.
    .map((word) => word.replace(/^[ld]['’]/i, ""))
    .filter((word) => word && !SKIPPED.has(word.toLowerCase()))
    .map((word) => /[\p{L}\p{N}]/u.exec(word)?.[0].toUpperCase())
    .filter((letter): letter is string => Boolean(letter))
    .slice(0, 2)
    .join("");
  return initials || (/[\p{L}\p{N}]/u.exec(name)?.[0].toUpperCase() ?? "?");
}

/** Couleur saisie (« 1d6b64 », « #1D6B64 », « #abc ») en « #RRGGBB » majuscules, sinon null. */
export function normalizeHex(value: string | null | undefined): string | null {
  const hex = (value ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(hex)) return `#${[...hex].map((digit) => digit + digit).join("")}`.toUpperCase();
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex}`.toUpperCase() : null;
}

/** Luminance relative WCAG 2 d'une couleur « #RRGGBB ». */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Rapport de contraste WCAG 2 entre deux couleurs (1 à 21) ; NaN si l'une n'est pas une couleur lisible. */
export function contrastRatio(a: string, b: string): number {
  const first = normalizeHex(a);
  const second = normalizeHex(b);
  if (!first || !second) return NaN;
  const [light, dark] = [luminance(first), luminance(second)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Couleur des boutons du devis : le texte y est blanc, le contraste AA (4,5) est donc exigé. */
export function brandColorError(hex: string): string | null {
  const color = normalizeHex(hex);
  if (!color) return "Couleur non valable : écrivez-la comme #1D6B64.";
  return contrastRatio(color, "#FFFFFF") >= 4.5 ? null : "Cette couleur est trop claire pour un texte blanc : choisissez une teinte plus foncée.";
}
