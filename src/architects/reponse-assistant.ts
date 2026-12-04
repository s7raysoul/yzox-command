// « Coller la réponse » de l'assistant du patron (ChatGPT, Claude…) sur la fiche d'un architecte (module pur, sans IA).
// Le texte collé est une donnée possiblement hostile : il est validé, borné, gardé comme note datée (texte brut, jamais du
// HTML), et les e-mails, numéros suisses et sites qu'il cite deviennent des PROPOSITIONS (« Trouvé, à vérifier », raison
// « assistant ») : jamais écrits seuls sur la fiche. Aucun autre effet.
//
// Règles des propositions tirées d'un texte collé :
//   - une fiche qui n'est pas un bureau : aucune (la note seule est gardée) ;
//   - la page source : l'adresse http(s) citée sur la même ligne, sinon sur la ligne suivante si elle ne porte que des
//     sources ; sinon aucune ;
//   - jamais une coordonnée dont la source citée est un site interdit (local.ch, search.ch, architectes.ch, relais) ;
//   - un site n'est proposé que si son domaine passe la règle du site du bureau (jamais un annuaire, un journal, le
//     registre, un réseau ; un mot distinctif du nom) ;
//   - au plus PROPOSITIONS_MAX par texte collé.

import { isEmail } from "@/lib/validation";
import { coordonneesDeLaPage } from "./adresse-evidente";
import type { Refusee } from "./coordonnees";
import { estLeSiteDuBureau, jamaisLeSite, type OptionsSite } from "./page";
import { isSafePublicUrl } from "./safe-url";
import { sourceInterdite } from "./sites-interdits";

/** Le texte collé, au plus (caractères). */
export const REPONSE_MAX = 20_000;
/** Propositions au plus tirées d'un texte collé. */
export const PROPOSITIONS_MAX = 10;
/** Le motif des propositions tirées d'un texte collé (motifs.ts, DOUTES). */
export const MOTIF_ASSISTANT = "assistant";

/** Le texte collé, nettoyé : sans caractère de contrôle (retours à la ligne et tabulations gardés), borné ; vide : null. */
export function texteColle(brut: unknown): string | null {
  if (typeof brut !== "string") return null;
  const t = brut
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
  if (!t) return null;
  return t.slice(0, REPONSE_MAX);
}

/** Les adresses http(s) d'un texte, sans la ponctuation qui les suit (« … (https://exemple.ch/contact). »). */
const ADRESSE = /https?:\/\/[^\s<>"'`)\]}»]+/gi;
export function adressesDuTexte(t: string): string[] {
  return [...t.matchAll(ADRESSE)].map((m) => m[0].replace(/[.,;:!?]+$/, "")).filter((u) => isSafePublicUrl(u));
}

/** Une ligne lue comme du texte (jamais comme du HTML) par coordonneesDeLaPage. */
const enTexte = (ligne: string) => ligne.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Les propositions tirées d'un texte collé pour une fiche (voir l'en-tête). Une fiche qui n'est pas un bureau : aucune.
 */
export function propositionsDuTexte(texte: string, fiche: { name: string; nature: string | null; address: string | null }, o: Omit<OptionsSite, "bureau"> = {}): Refusee[] {
  if (fiche.nature !== "bureau") return [];
  const options: OptionsSite = { ...o, bureau: true, adresse: fiche.address };
  const lignes = texte.split("\n");
  const r: Refusee[] = [];
  const ajouter = (x: Refusee) => {
    if (r.length >= PROPOSITIONS_MAX) return;
    if (r.some((y) => y.sorte === x.sorte && y.valeur === x.valeur)) return;
    r.push(x);
  };
  lignes.forEach((ligne, i) => {
    const sources = adressesDuTexte(ligne);
    const suivante = lignes[i + 1] ?? "";
    // La ligne suivante ne sert de source que si elle ne porte rien d'autre que des sources (« Source : https://… »).
    const sourcesSuivantes = adressesDuTexte(suivante);
    const seulementSource = sourcesSuivantes.length > 0 && coordonneesDeLaPage(enTexte(suivante.replace(ADRESSE, " "))).emails.length === 0 && coordonneesDeLaPage(enTexte(suivante.replace(ADRESSE, " "))).telephones.length === 0;
    const source = sources[0] ?? (seulementSource ? sourcesSuivantes[0] : null) ?? null;
    // Une source interdite : rien de cette ligne n'est proposé.
    if (source && sourceInterdite(source)) return;
    const { emails, telephones } = coordonneesDeLaPage(enTexte(ligne.replace(ADRESSE, " ")));
    for (const e of emails) if (isEmail(e)) ajouter({ sorte: "email", valeur: e, url: source, motif: MOTIF_ASSISTANT });
    for (const t of telephones) ajouter({ sorte: "telephone", valeur: t, url: source, motif: MOTIF_ASSISTANT });
    for (const u of sources) {
      if (sourceInterdite(u) || jamaisLeSite(u, options) || !estLeSiteDuBureau(u, fiche.name, null, options)) continue;
      ajouter({ sorte: "site", valeur: new URL(u).origin + "/", url: u, motif: MOTIF_ASSISTANT });
    }
  });
  return r;
}

/**
 * Le texte collé, découpé pour l'affichage : du texte brut, et des liens seulement pour les adresses http(s) publiques (rendues
 * avec rel="noopener noreferrer" par l'écran). Rien n'est jamais interprété comme du HTML.
 */
export function morceauxAvecLiens(texte: string): ({ texte: string } | { lien: string })[] {
  const morceaux: ({ texte: string } | { lien: string })[] = [];
  let depuis = 0;
  for (const m of texte.matchAll(ADRESSE)) {
    const brut = m[0];
    const lien = brut.replace(/[.,;:!?]+$/, "");
    const debut = m.index;
    if (debut > depuis) morceaux.push({ texte: texte.slice(depuis, debut) });
    if (isSafePublicUrl(lien)) morceaux.push({ lien });
    else morceaux.push({ texte: lien });
    depuis = debut + lien.length;
  }
  if (depuis < texte.length) morceaux.push({ texte: texte.slice(depuis) });
  return morceaux;
}
