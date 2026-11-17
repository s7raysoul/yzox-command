import { formatAmount } from "@/estimates/numbers";
import { pourcentEcrit } from "./positions";

// Fautes d'écriture corrigées à l'affichage chez le client (page du devis, aperçu, PDF, e-mails), module pur. Accord du
// patron du 17.11.2026, sur ces points seulement : « m2 » écrit « m² » (et « m3 » écrit « m³ », même faute), le tiret laissé après le nom du client, le point à
// la fin du titre (les montants s'écrivent déjà « 17.10 », formatAmount). Ce qui est enregistré ne change pas.

/**
 * Unité d'un poste telle que le client la lit : « m2 » devient « m² », « m3 » devient « m³ » (même faute, accord du patron) ;
 * toute autre unité reste telle quelle.
 */
export function uniteDuClient(unit: string | null | undefined): string {
  const texte = (unit ?? "").trim();
  return /^m2$/i.test(texte) ? "m²" : /^m3$/i.test(texte) ? "m³" : texte;
}

/** Texte de l'IA déjà enregistré, montré à l'équipe sans ses restes techniques (« ```Wait``` », accents graves), lignes gardées. */
export function sansRestesIA(texte: string | null | undefined): string {
  return (texte ?? "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`+/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ +\n/g, "\n")
    .trim();
}

/** Nom du client sans le tiret ou la virgule laissés en fin par la source (« Jean-Pierre Kuntzer - » → « Jean-Pierre Kuntzer »). */
export function nomDuClient(name: string | null | undefined): string {
  return (name ?? "").replace(/\s+/g, " ").replace(/[\s,;:–—-]+$/u, "").trim();
}

/** Titre du devis sans le point final d'une phrase d'avis ; « etc. » et les points de suspension restent. */
export function titreDuDevis(title: string): string {
  const texte = title.trim();
  if (!texte.endsWith(".") || texte.endsWith("..") || /\betc\.$/i.test(texte)) return texte;
  return texte.slice(0, -1).trimEnd();
}

/**
 * Prix unitaire dans le champ de saisie de l'éditeur (équipe) : « 17.10 » et non « 17.1 », comme sur la page du client et le
 * PDF ; un prix à plus de deux décimales (petite fourniture à 0.024 CHF/kg) reste écrit en entier, jamais arrondi.
 */
export function prixEcrit(value: number): string {
  return Math.abs(Math.round(value * 100) / 100 - value) < 1e-9 ? value.toFixed(2) : String(value);
}

/** « Rabais 5 % » (pour cent) ou « Rabais » (montant) : la ligne du rabais chez le client, sur le PDF et dans l'Excel. */
export function libelleRabais(rabais: { sorte: "pourcent" | "montant"; valeur: number }): string {
  return rabais.sorte === "pourcent" ? `Rabais ${pourcentEcrit(rabais.valeur)}` : "Rabais";
}

/** « Escompte 2 % si payé dans les 10 jours : CHF 2'222.95 » (maquette du 17.11.2026, écrans 24b et 34b). */
export function phraseEscompte(escompte: { pourcent: number; jours: number; apres: number }): string {
  return `Escompte ${pourcentEcrit(escompte.pourcent)} si payé dans les ${escompte.jours} jour${escompte.jours > 1 ? "s" : ""} : CHF ${formatAmount(escompte.apres)}`;
}
