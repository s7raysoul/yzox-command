// Le garde-fou contre une erreur de cible des scripts qui écrivent en base (coordonnees-session, annuaire-importer) :
// la base locale sans option, toute autre base seulement si --attendu donne son hôte entier. Sans Next.

/**
 * La cible du script : la base locale, ou celle que --attendu annonce (garde-fou contre une erreur de cible). Rend le refus,
 * ou null si la cible est acceptée.
 */
export function cibleAcceptee(url: string, attendu: string | null): string | null {
  const locale = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url);
  if (attendu === null) return locale ? null : "Ce n'est pas la base locale : relancez avec --attendu <hôte de la base> pour confirmer la cible.";
  // L'hôte entier, jamais un début d'adresse (« https:// » ne suffit pas) : « rfpyxplthdvhybsecnfl.supabase.co », avec ou sans
  // « https:// » devant.
  const hoteDe = (t: string) => {
    try {
      return new URL(/^[a-z]+:\/\//i.test(t) ? t : `https://${t}`).hostname.toLowerCase();
    } catch {
      return "";
    }
  };
  const voulu = hoteDe(attendu.trim());
  if (!voulu || !voulu.includes(".") && voulu !== "localhost") return `--attendu : donnez l'hôte entier de la base (par exemple <projet>.supabase.co), pas « ${attendu} ».`;
  if (hoteDe(url) !== voulu) return `L'hôte de la base n'est pas « ${voulu} » : rien n'est fait.`;
  return null;
}
