// Les mots de la fiche d'un architecte (4.12.2026) : chaque phrase suit la nature de la fiche (un bureau, une personne, ou
// pas encore classée), la source de son canton, et l'historique de « ne plus contacter ». Fonctions pures (fiche.test.ts),
// sans lecture ; le navigateur s'en sert aussi.

import { longDate } from "@/lib/format";
import { SOURCE_COURTE } from "./cantons";
import type { Nature } from "./carnet";

/** « le bureau », « la personne », « la fiche » : de qui parle la phrase. */
export function quiEst(nature: Nature | null): { le: string; ce: string } {
  if (nature === "bureau") return { le: "le bureau", ce: "ce bureau" };
  if (nature === "personne") return { le: "la personne", ce: "cette personne" };
  return { le: "la fiche", ce: "cette fiche" };
}

/** Ce que dit la tuile du canton sous « Canton : … », selon d'où il vient et ce qu'est la fiche. */
export function phraseDuCanton(canton: string | null, source: string | null, nature: Nature | null): string {
  if (!canton) return `Choisissez-le : ${quiEst(nature).le} se retrouvera dans son canton.`;
  if (source === "main") return "Choisi à la main : il ne change plus avec l'adresse.";
  if (source === "annuaire") return "D'après le registre du commerce.";
  if (source === "adresse") return `Déduit de l'adresse (${SOURCE_COURTE}).`;
  return "D'où il vient : pas connu.";
}

/** La phrase d'introduction du choix du canton (panneau de la fiche, formulaire). */
export function introDuCanton(nature: Nature | null): string {
  if (nature === "bureau") return "Celui où se trouve le bureau.";
  if (nature === "personne") return "Celui où elle travaille.";
  return "Celui de son adresse.";
}

/**
 * D'où vient un e-mail ou un téléphone (la confiance notée par la recherche), en mots qui suivent la fiche : « sur le site du
 * bureau » ne se dit que d'un bureau. null : rien à dire.
 */
export function provenance(confiance: string | null | undefined, nature: Nature | null): string | null {
  switch (confiance) {
    case "haute":
      return nature === "bureau" ? "trouvé sur le site du bureau" : "trouvé sur un site officiel";
    case "moyenne":
      return "trouvé dans un annuaire professionnel";
    case "faible":
      return "trouvé, à vérifier";
    case "manuel":
      return "saisi à la main";
    case "gardee":
      return "trouvé par la recherche, gardé par l'équipe";
    default:
      return null;
  }
}

/** Le détail sous « Une personne » dans le choix de la nature d'un bureau qui a des personnes rattachées. */
export function detacherAvant(personnes: number): string | undefined {
  if (personnes <= 0) return undefined;
  return personnes === 1 ? "D'abord détacher la personne rattachée" : `D'abord détacher ses ${personnes} personnes`;
}

/**
 * Un lien `mailto:` qui ne porte que l'adresse, ou null. Une adresse importée telle que « info@x.ch?cc=y » ne doit jamais
 * préremplir une copie, un objet ou un texte : seule une adresse simple (pas de ? & # % , ; espace ni guillemet) fait un lien.
 */
export function mailtoSur(email: string | null | undefined): string | null {
  const e = email?.trim() ?? "";
  if (!/^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(e)) return null;
  return `mailto:${e}`;
}

/** Un lien `tel:` avec les seuls chiffres et le « + » de tête, ou null quand il n'y a pas assez de chiffres. */
export function telSur(telephone: string | null | undefined): string | null {
  const t = (telephone ?? "").trim();
  const chiffres = t.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  return chiffres.replace(/\D/g, "").length >= 3 ? `tel:${chiffres}` : null;
}

export type LigneJournal = { n: number; action: string; le: string; par: string | null; raison: string | null };

/**
 * L'historique de « ne plus contacter », en une phrase (du plus ancien au plus récent) : « Marquée le 1er décembre 2026 par
 * Fabrice, retirée le 3 décembre 2026 par Marc. » « Marquée » s'accorde avec « la fiche ». null sans historique.
 */
export function phraseDuJournal(lignes: LigneJournal[], nomDe: (id: string | null) => string | null): string | null {
  const morceaux = [...lignes]
    .sort((a, b) => a.n - b.n)
    .map((l) => {
      const quand = longDate(l.le);
      const qui = nomDe(l.par);
      const fin = `le ${quand}${qui ? ` par ${qui}` : ""}`;
      if (l.action === "pose") return `marquée ${fin}`;
      if (l.action === "retrait") return `retirée ${fin}`;
      if (l.action === "raison") return `raison changée ${fin}`;
      return null;
    })
    .filter((m): m is string => Boolean(m));
  if (morceaux.length === 0) return null;
  const phrase = morceaux.join(", ");
  return `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}.`;
}

/**
 * Un chantier dont l'enquête n'est pas close : sa fin d'enquête (inquiry_end) est aujourd'hui ou plus tard ; sans date
 * d'enquête (un appel d'offres), le délai de l'offre (offer_deadline). Sans aucune de ces dates : pas « en cours ».
 */
export function enqueteEnCours(p: { inquiry_end: string | null; offer_deadline?: string | null }, aujourdhui: string): boolean {
  if (p.inquiry_end) return jourAZurich(p.inquiry_end) >= aujourdhui;
  return Boolean(p.offer_deadline && jourAZurich(p.offer_deadline) >= aujourdhui);
}

const JOUR_ZURICH = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Europe/Zurich" });

/**
 * Le jour (AAAA-MM-JJ) d'une date de la base, lu à Zurich : une date seule telle quelle ; une heure (« 2026-12-04T23:30:00Z »,
 * soit le 5 à 0 h 30 à Zurich) ramenée au jour de Zurich, pas à celui de Greenwich.
 */
export function jourAZurich(valeur: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return valeur;
  const d = new Date(valeur);
  return Number.isNaN(d.getTime()) ? valeur.slice(0, 10) : JOUR_ZURICH.format(d);
}

/**
 * La fiche n'a aucune mise à l'enquête en cours : le dire, avec la raison la plus fréquente (les avis de Vaud et de Genève ne
 * nomment pas l'architecte : seuls ceux de Fribourg et de Neuchâtel relient un chantier à sa fiche).
 */
export function phraseSansEnqueteEnCours(aDesChantiers: boolean): string {
  const debut = aDesChantiers ? "Aucune mise à l'enquête en cours pour l'instant." : "Aucune mise à l'enquête connue pour l'instant.";
  return `${debut} Seuls les avis de Fribourg et de Neuchâtel nomment l'architecte : ceux de Vaud et de Genève ne s'y retrouvent pas.`;
}

/**
 * La fiche n'a aucun chantier relié : une seule phrase. Pour un bureau de Vaud ou de Genève, la vraie raison (les avis de ces
 * cantons ne donnent pas le nom de l'architecte) ; sinon, ce qui arrivera.
 */
export function phraseSansChantier(canton: string | null, ceci: string): string {
  if (canton === "VD" || canton === "GE") {
    return "Pour un bureau de Vaud ou de Genève, l'application ne peut pas encore montrer ses mises à l'enquête : les avis de ces cantons ne donnent pas le nom de l'architecte.";
  }
  return `Pas encore de chantier relié. Les avis de Fribourg et de Neuchâtel qui citent ${ceci} s'ajoutent ici à chaque collecte ; ceux de Vaud et de Genève ne donnent pas le nom de l'architecte.`;
}

/**
 * « Voir sur Google » (v4.13) : une recherche Google du nom de la fiche et de sa localité, ouverte dans le navigateur de
 * l'utilisateur. L'application n'interroge jamais Google elle-même (ses conditions l'interdisent) : c'est un simple lien.
 */
export function lienGoogle(nom: string, localite: string | null | undefined): string {
  const q = [`"${nom.replace(/"/g, "").trim()}"`, (localite ?? "").replace(/"/g, "").trim()].filter((x) => x && x !== '""').join(" ");
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}
