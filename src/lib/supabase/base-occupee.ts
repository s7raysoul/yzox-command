// « La base est occupée » (file commune des lectures lourdes, migration 20261119300000). La base fait passer ses lectures
// lourdes une par une, pour tous les serveurs ; une lecture qui a attendu son tour plus de 7 secondes renonce, sans avoir rien
// lu : HTTP 503, code YZ503, message sans accents (« Base occupee : … », une contrainte de PostgREST). Ici, l'application le
// reconnaît et le dit en français. Sans la migration, YZ503 n'arrive jamais : rien ne change.
//
// À ne pas confondre :
//   - PGRST002 (HTTP 503 aussi) : PostgREST relit la liste des tables et fonctions, l'API ne répond pas encore ;
//   - 57014 : la lecture est partie et la base l'a coupée à 8 secondes.
// Ni l'un ni l'autre n'est « la base est occupée » : leurs messages restent ceux d'aujourd'hui.
//
// Aucun import de next/… : ce module sert aussi aux tâches de fond (src/jobs/fonctions-sans-next.test.ts). Aucun import de
// Node non plus : il est lu par les écrans d'erreur (error.tsx), dans le navigateur. La seconde chance des tâches de fond est
// à part (base-occupee-reprise.ts).

/** Le code que la file commune rend quand une lecture a trop attendu son tour. */
export const CODE_BASE_OCCUPEE = "YZ503";

/** Ce que l'écran dit, à la place du texte d'erreur habituel, quand la base est occupée. */
export const TEXTE_BASE_OCCUPEE = "La base est occupée. Réessayez dans un instant.";

/** Le début du message de la base (sans accents, tel que PostgREST le rend). */
const MESSAGE_DE_LA_BASE = "Base occupee";

/** Marque d'une erreur levée par une lecture refusée par la file : le début de sa référence (digest), lue par error.tsx. */
export const MARQUE_BASE_OCCUPEE = `${CODE_BASE_OCCUPEE}-`;

function champ(objet: unknown, cle: string): unknown {
  return objet !== null && typeof objet === "object" ? (objet as Record<string, unknown>)[cle] : undefined;
}

/**
 * La lecture a-t-elle été refusée par la file commune ? Reconnaît l'erreur de PostgREST (code YZ503), une erreur de
 * l'application qui en porte le code ou en recopie le message (« Lecture des chantiers impossible : Base occupee : … »),
 * et une erreur dont la cause l'est (cause, jusqu'à trois niveaux). Jamais PGRST002 ni 57014.
 */
export function estBaseOccupee(erreur: unknown, profondeur = 0): boolean {
  if (erreur === null || erreur === undefined || profondeur > 3) return false;
  if (champ(erreur, "code") === CODE_BASE_OCCUPEE) return true;
  const digest = champ(erreur, "digest");
  if (typeof digest === "string" && digest.startsWith(MARQUE_BASE_OCCUPEE)) return true;
  const message = typeof erreur === "string" ? erreur : champ(erreur, "message");
  if (typeof message === "string" && (message.includes(MESSAGE_DE_LA_BASE) || message.includes(CODE_BASE_OCCUPEE))) return true;
  return estBaseOccupee(champ(erreur, "cause"), profondeur + 1);
}

/** Le texte de l'écran : « La base est occupée… » si la lecture a été refusée par la file, sinon le texte habituel. */
export function texteDeLecture(erreur: unknown, texteHabituel: string): string {
  return estBaseOccupee(erreur) ? TEXTE_BASE_OCCUPEE : texteHabituel;
}

/** Une erreur rendue par supabase-js (PostgrestError) : son message et son code. */
type ErreurDeLaBase = { message: string; code?: string | null };

let compteur = 0;

/**
 * L'erreur levée par une lecture qui a échoué : « <quoi> : <message de la base> », avec le code de la base (code) et l'erreur
 * d'origine (cause). Refusée par la file commune, elle porte en plus une référence (digest) qui commence par « YZ503- » : Next
 * la garde telle quelle jusqu'à l'écran d'erreur de la page (error.tsx), qui peut alors dire « La base est occupée ».
 */
export function erreurDeLecture(quoi: string, erreur: ErreurDeLaBase, enPlus: Record<string, unknown> = {}): Error {
  const e = Object.assign(new Error(`${quoi} : ${erreur.message}`, { cause: erreur }), { code: erreur.code ?? null }, enPlus);
  if (estBaseOccupee(erreur)) Object.assign(e, { digest: `${MARQUE_BASE_OCCUPEE}${Date.now().toString(36)}${(compteur++).toString(36)}` });
  return e;
}

/** Une référence d'erreur (digest) arrivée à l'écran d'erreur d'une page : vient-elle d'une lecture refusée par la file ? */
export function digestBaseOccupee(digest: unknown): boolean {
  return typeof digest === "string" && digest.startsWith(MARQUE_BASE_OCCUPEE);
}
