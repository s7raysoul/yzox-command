import type { SupabaseClient } from "@supabase/supabase-js";
import { decouperAdresse, metiersEnMots, type FicheCarte } from "@/companies/carte";
import { ficheVide } from "@/companies/fiche";
import type { Database, Json } from "@/lib/database.types";
import type { OfferContent } from "./draft";
import { lireTrou, remplirTrou, texteApresLeTrou, texteAvantLeTrou, type Trou } from "./holes";
import { ENVOI_EN_COURS } from "./texte-envoi";
import { gardePourEntreprise } from "./create";
import { jamaisTouchee, reecritureEnFile } from "./reecriture";
import { deNom } from "@/lettres/mots";

// Les coordonnées de l'entreprise ne sont plus des trous (lot 4) : pour chaque « [à compléter] » relié à la carte de
// l'entreprise, la valeur de la fiche est écrite dans le texte ENREGISTRÉ de la lettre (ce qui part est ce qui est enregistré :
// aucun remplacement caché au moment de l'envoi). Seuls ces jetons changent : aucun autre mot de la lettre. Jamais sur une
// lettre partie, postée, en cours d'envoi ou au courrier à poster.

type Client = SupabaseClient<Database>;

/** Ce qu'un trou demande de la carte de l'entreprise. */
export type ChampLettre =
  | "raison_sociale"
  | "adresse"
  | "npa_localite"
  | "localite"
  | "telephone"
  | "email"
  | "signataire"
  | "fonction"
  | "activites"
  | "metier"
  | "site"
  | "signature";

export const LIBELLES_CHAMP_LETTRE: Record<ChampLettre, string> = {
  raison_sociale: "raison sociale",
  adresse: "adresse",
  npa_localite: "numéro postal et localité",
  localite: "localité",
  telephone: "téléphone",
  email: "e-mail",
  signataire: "signataire",
  fonction: "fonction du signataire",
  activites: "activités",
  metier: "corps de métier",
  site: "site web",
  signature: "signature",
};


// Le lien à la carte dans le corps d'une lettre : la règle fermée de la base (content_holes, migration 20261116220000), recopiée
// telle quelle, et rien de plus. Un libellé qui nomme l'entreprise (« [raison sociale] », « [nom du signataire] »,
// « [téléphone de l'entreprise] »…) ; sinon un libellé nu (« [localité] », « [téléphone] ») ou aucun, seulement après une
// tournure collée juste avant le crochet : « nous sommes [une/un <nom> <complément court>] basé(e)s / établi(e)s / installé(e)s
// à », « notre entreprise / société est (ou « , ») basée à », « nous joindre / contacter / appeler au », « nous écrire à »,
// « notre téléphone : », « notre e-mail : », « notre adresse : » ; en début de phrase, « Entreprise / Société / PME basée à »,
// « Entreprise / Société / PME de <métier> basée à » (le métier : un seul mot, collé à « basée », qui est un mot du nom de
// l'entreprise ; aucun autre nom propre dans la suite de la phrase), ou « <nom de l'entreprise>[,] basée à ». Rien dans une
// phrase entre guillemets ouverts, ni après un deux-points qui rapporte une parole (« Le client nous a écrit : … nous »). Une
// phrase commence après « . ! ? » suivis d'un blanc et d'une majuscule. Tout le reste reste à compléter à la main.

/** Comme translate(…) de la base : les accents de la liste ôtés, l'apostrophe courbe droite, puis en minuscules (même longueur). */
const ACCENTS_DE = "ÉÈÊËÀÂÄÎÏÔÖÛÜÇéèêëàâäîïôöûüç’";
const ACCENTS_EN = "eeeeaaaiioouuceeeeaaaiioouuc'";
const norm = (t: string) =>
  [...t]
    .map((c) => {
      const i = ACCENTS_DE.indexOf(c);
      return i >= 0 ? ACCENTS_EN[i] : c;
    })
    .join("")
    .toLowerCase();

/** Le libellé comparable (comme la base : sans accents ni majuscules, apostrophe droite). */
const libelleSimple = (l: string) => norm(l.trim());

// Les libellés qui nomment l'entreprise : liés partout hors de l'objet.
const LIBELLES_DE_L_ENTREPRISE: [ChampLettre, readonly string[]][] = [
  ["raison_sociale", ["raison sociale", "raison sociale de l'entreprise", "nom de l'entreprise"]],
  ["signataire", ["nom du signataire", "signataire"]],
  ["fonction", ["fonction du signataire", "titre du signataire"]],
  ["telephone", ["telephone de l'entreprise"]],
  ["email", ["e-mail de l'entreprise", "email de l'entreprise"]],
  ["localite", ["localite de l'entreprise"]],
  ["adresse", ["adresse de l'entreprise", "adresse postale de l'entreprise", "localite et adresse de l'entreprise"]],
  [
    "npa_localite",
    ["npa de l'entreprise", "code postal de l'entreprise", "numero postal de l'entreprise", "npa et localite de l'entreprise", "code postal et localite de l'entreprise", "numero postal et localite de l'entreprise"],
  ],
];
// Les libellés nus de chaque famille, après sa tournure.
const LIBELLES_NUS: Partial<Record<ChampLettre, readonly string[]>> = {
  localite: ["localite", "localite de base", "ville"],
  telephone: ["telephone", "tel", "tel.", "numero de telephone"],
  email: ["e-mail", "email", "adresse e-mail", "adresse email", "courriel"],
  adresse: ["adresse", "adresse postale"],
};

// \m et \M de la base (début et fin de mot ; une lettre accentuée est une lettre).
const M = "(?<![\\p{L}\\p{N}_])";
const MF = "(?![\\p{L}\\p{N}_])";
const r = (source: string, drapeaux = "u") => new RegExp(source, drapeaux);
// Les tournures, sur les mots collés au crochet sans accents ni majuscules, dans l'ordre de la base.
const NOUS_SOMMES = r(`${M}nous\\s+sommes\\s+(.{0,60})(basee?s?|etablie?s?|installee?s?)\\s+a\\s*$`, "du");
const TOURNURES: [ChampLettre, RegExp][] = [
  ["localite", r(`${M}notre\\s+(entreprise|societe)(\\s*,|\\s+est)\\s+(basee|etablie|installee)\\s+a\\s*$`)],
  ["telephone", r(`${M}nous\\s+(joindre|contacter|appeler)\\s+au\\s*$`)],
  ["telephone", r(`${M}notre\\s+(numero\\s+de\\s+)?telephone\\s*:\\s*$`)],
  ["email", r(`${M}nous\\s+ecrire\\s+a\\s*$`)],
  ["email", r(`${M}notre\\s+(adresse\\s+)?(e-?mail|courriel)\\s*:\\s*$`)],
  ["adresse", r(`${M}notre\\s+adresse\\s*:\\s*$`)],
];
const MOTS_INTERDITS = r(`${M}(qui|que|dont|par|avec|des|du|un|une|pas|ne|n|est|sont|chez|pour|selon|comme|clients?|voisins?|concurrente?s?|partenaires?)${MF}`);
const BASEE_FIN = /(\s*,?\s*(basee?s?|etablie?s?|installee?s?)\s+a\s*)$/u;
const EN_DEBUT = /(^\s*|[.!?]\s+)([A-ZÀ-ÝÉ][^\s,]*)(\s+(?:de|d['’])\s*([^\s,]+))?$/u;
const DEBUT_DE_PHRASE = /^[\s\S]*[.!?]\s+(?=[A-ZÀ-ÝÉ])/u;

/** Les mots collés juste avant le crochet : la fin du texte, depuis le dernier saut de ligne ou crochet (120 caractères). */
const colle = (avant: string) => avant.slice(-120).replace(/^[\s\S]*[\n[\]]/, "").replace(/[  ]/g, " ");

/** La suite de la phrase après le crochet (jusqu'à « . ! ? » suivi d'un blanc, ou la fin de la ligne ; 160 caractères). */
export const suiteDeLaPhrase = (apres: string) => apres.slice(0, 160).replace(/([.!?]\s|\n)[\s\S]*$/, "");

/**
 * Ce qu'annonce la tournure collée au crochet ; null : rien. c : les mots collés au crochet ; apres : la suite de la phrase
 * (null : inconnue, alors « Entreprise de <métier> basée à » ne se juge pas) ; noms : ceux de l'entreprise ; metier : son nom
 * entier (nom, raison sociale, nom court), où le métier doit être un mot.
 */
function annonce(c: string, apres: string | null, noms: readonly string[], metier: string): ChampLettre | null {
  const n = norm(c);
  // Ni entre guillemets ouverts, ni une parole rapportée après un deux-points, dans la phrase du crochet.
  const phrase = c.replace(DEBUT_DE_PHRASE, "");
  if (/[«“„‘‹"][^»”’›"]*$/u.test(phrase) || r(`:[^:]*${M}(nous|notre)${MF}`).test(norm(phrase))) return null;
  // « nous sommes [une/un <nom> <complément court>] basé(e)s à ».
  const ns = NOUS_SOMMES.exec(n);
  if (ns) {
    const grp = ns[1].trim();
    const [debut] = ns.indices![1];
    const original = c.slice(debut, debut + ns[1].length);
    const ok =
      grp === "" ||
      (/^une?\s+[a-z-]+(\s+[a-z-]+){0,3}$/u.test(grp) && !MOTS_INTERDITS.test(grp.replace(/^une?\s+/u, "")) && !/\s[A-ZÀ-Ý]/u.test(original.replace(r(`${M}PME${MF}`, "gu"), "pme")));
    if (ok) return "localite";
  }
  const tournure = TOURNURES.find(([, re]) => re.test(n))?.[0];
  if (tournure) return tournure;
  // Ce qui précède « [,] basée à » sur la ligne.
  const sx = BASEE_FIN.exec(n);
  if (!sx) return null;
  const pre = c.slice(0, c.length - sx[1].length);
  const preN = n.slice(0, n.length - sx[1].length);
  // En début de phrase, « Entreprise / Société / PME [de <métier>] basée à », sans autre nom propre dans la suite.
  const m3 = EN_DEBUT.exec(pre);
  if (m3 && ["entreprise", "societe", "pme"].includes(norm(m3[2])) && apres !== null) {
    const mots = ` ${norm(metier).replace(/[^a-z0-9-]+/gu, " ")} `;
    const metierOk = m3[4] === undefined || ([...m3[4]].length >= 4 && mots.includes(` ${norm(m3[4])} `));
    const autreNom = apres.split(/\s+/u).some((mot) => {
      const w = mot.replace(/[^\p{L}\p{N}À-ÿ-]/gu, "");
      return /^[A-ZÀ-Ý]/u.test(w) && !noms.some((nom) => norm(nom).includes(norm(w)));
    });
    if (metierOk && !autreNom) return "localite";
  }
  // En début de phrase, « <nom de l'entreprise>[,] basée à ».
  const nomme = noms.some((nom) => {
    const t = nom.trim();
    return [...t].length >= 3 && preN.endsWith(norm(t)) && /(^\s*|[.!?]\s+)$/u.test(pre.slice(0, pre.length - t.length));
  });
  return nomme ? "localite" : null;
}

/**
 * Le champ de la carte que demande un trou ; null dans le doute (le trou reste à compléter à la main). La base est la seule
 * autorité sur le lien (content_holes.champ_fiche) : sans lui, jamais, et il doit être celui que dit la règle. Dans la zone
 * « objet » : jamais. Dans la signature : le lien suffit. Dans le corps : la règle fermée de la base (ci-dessus). avant : le
 * texte qui précède le trou (texteAvantLeTrou) ; absent, le contexte de la base (sans la règle du début de phrase).
 */
export function champCarteDuTrou(
  trou: Pick<Trou, "champ_fiche"> & Partial<Pick<Trou, "contexte" | "zone" | "libelle">>,
  avant?: string | null,
  /** Les noms de l'entreprise (nom, nom court, raison sociale) : « <nom>, basée à » en début de phrase, et son métier. */
  noms: readonly string[] = [],
  /** Le texte qui suit le trou (texteApresLeTrou) ; absent : « Entreprise de <métier> basée à » ne se juge pas. */
  apres?: string | null,
): ChampLettre | null {
  const champ = trou.champ_fiche;
  if (!champ) return null;
  if (champ === "signature") return champ;
  if (trou.zone === "objet") return null;
  if (trou.zone === "signature") return champ;
  const lab = trou.libelle?.trim() ? libelleSimple(trou.libelle) : null;
  const nommeLEntreprise = lab ? LIBELLES_DE_L_ENTREPRISE.find(([, libelles]) => libelles.includes(lab))?.[0] : undefined;
  if (nommeLEntreprise) return nommeLEntreprise === champ ? champ : null;
  const dit = annonce(colle(avant ?? trou.contexte ?? ""), typeof apres === "string" ? suiteDeLaPhrase(apres) : null, noms.filter(Boolean), noms.filter(Boolean).join(" "));
  if (!dit || dit !== champ) return null;
  return lab === null || (LIBELLES_NUS[dit] ?? []).includes(lab) ? champ : null;
}

/**
 * Ce que le report remplace (accord du patron du 16.11.2026, « Oui, dans les lettres pas parties ») : seuls les trous qui
 * concernent l'entreprise elle-même : raison sociale, adresse (et numéro postal), localité, téléphone, e-mail, signataire et sa
 * fonction. Activités, corps de métier, site web et signature restent à compléter à la main (hors de cet accord).
 */
export const CHAMPS_REPRIS: readonly ChampLettre[] = ["raison_sociale", "adresse", "npa_localite", "localite", "telephone", "email", "signataire", "fonction"];

/** La valeur de la carte pour ce champ ; null si la fiche ne l'a pas. La signature n'a pas de valeur : son trou est retiré. */
export function valeurPourLettre(champ: ChampLettre, fiche: FicheCarte): string | null {
  const net = (v: string | null | undefined) => (ficheVide(v) ? null : v!.trim());
  switch (champ) {
    case "raison_sociale":
      return net(fiche.legal_name) ?? net(fiche.name);
    case "adresse": {
      const { rue, npaLocalite } = decouperAdresse(fiche.address);
      return [rue, npaLocalite].filter(Boolean).join(", ") || null;
    }
    case "npa_localite":
      return decouperAdresse(fiche.address).npaLocalite;
    case "localite":
      return net(fiche.base_locality) ?? decouperAdresse(fiche.address).npaLocalite?.replace(/^(CH-)?\d{4}\s+/i, "") ?? null;
    case "telephone":
      return net(fiche.phone);
    case "email":
      return net(fiche.email);
    case "signataire":
      return net(fiche.signatory_name);
    case "fonction":
      return net(fiche.signatory_role);
    case "activites":
      return net(fiche.activity_description);
    case "metier":
      return metiersEnMots(fiche.cfc_codes);
    case "site":
      return net(fiche.website);
    case "signature":
      return null;
  }
}

export type Repris = { champ: ChampLettre; libelle: string; valeur: string };

/**
 * Le report (module pur) : chaque trou relié à la carte (CHAMPS_REPRIS), dont la fiche a la valeur, est remplacé par elle ;
 * rien d'autre ne bouge. Les trous d'un même texte sont remplis du dernier au premier (le rang des précédents ne bouge pas).
 * Rend le contenu (inchangé si rien n'est repris) et ce qui a été repris, avec la valeur écrite.
 */
export function reporterCarte(content: OfferContent, trous: readonly Trou[], fiche: FicheCarte): { content: OfferContent; repris: Repris[] } {
  const parTexte = [...trous].sort((a, b) => a.champ.localeCompare(b.champ) || (a.indice ?? -1) - (b.indice ?? -1) || b.rang - a.rang);
  let courant = content;
  const repris: Repris[] = [];
  for (const trou of parTexte) {
    const champ = champCarteDuTrou(trou, texteAvantLeTrou(courant, trou), [fiche.name, fiche.short_name ?? "", fiche.legal_name ?? ""], texteApresLeTrou(courant, trou));
    if (!champ || !CHAMPS_REPRIS.includes(champ)) continue;
    const valeur = valeurPourLettre(champ, fiche);
    if (!valeur) continue;
    const suivant = remplirTrou(courant, trou, valeur);
    if (!suivant) continue;
    courant = suivant;
    repris.push({ champ, libelle: LIBELLES_CHAMP_LETTRE[champ], valeur });
  }
  return { content: courant, repris: repris.reverse() };
}

/** « 6 informations reprises de la carte de l'entreprise » ; null si rien n'a été repris. */
export function texteRepris(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? "1 information reprise de la carte de l'entreprise" : `${n} informations reprises de la carte de l'entreprise`;
}

/** « Repris de la carte de MS Charpente : raison sociale, téléphone et e-mail. » ; null si rien n'a été repris. */
export function texteReprisDe(nomCourt: string, repris: readonly Repris[]): string | null {
  const libelles = [...new Set(repris.map((r) => r.libelle))];
  if (libelles.length === 0) return null;
  const liste = libelles.length === 1 ? libelles[0] : `${libelles.slice(0, -1).join(", ")} et ${libelles[libelles.length - 1]}`;
  return `Repris de la carte ${deNom(nomCourt)} : ${liste}.`;
}

/**
 * Après l'enregistrement de la fiche (redirigé vers la liste des entreprises avec ?reprises=N&lettres=K, ou ?reprises=erreur) :
 * « 6 informations reprises dans 2 lettres en préparation. » ; null si rien (ou des paramètres qui ne disent rien).
 */
export function texteLettresCompletees(reprises: unknown, lettres: unknown): { tone: "success" | "warning"; texte: string } | null {
  const un = (v: unknown) => (Array.isArray(v) ? v[0] : v);
  const r = un(reprises);
  if (r === "erreur") return { tone: "warning", texte: "Fiche enregistrée, mais ses coordonnées n'ont pas pu être reprises dans les lettres en préparation : rouvrez une lettre pour réessayer." };
  const n = Number(r);
  const k = Number(un(lettres));
  if (!Number.isInteger(n) || n <= 0 || n > 10000 || !Number.isInteger(k) || k <= 0 || k > n) return null;
  const infos = n === 1 ? "1 information reprise" : `${n} informations reprises`;
  return { tone: "success", texte: `Fiche enregistrée. ${infos} dans ${k === 1 ? "1 lettre" : `${k} lettres`} en préparation.` };
}

/** Une lettre qu'on peut encore compléter : en préparation, jamais partie, ni en cours d'envoi, ni au courrier à poster. */
export function lettreACompleter(d: { status: string; sent_at: string | null; send_error: string | null; channel: string | null; kind: string }) {
  if (d.status !== "brouillon" && d.status !== "pret") return false;
  if (d.sent_at || d.send_error === ENVOI_EN_COURS) return false;
  return !(d.kind === "prise_de_contact" && d.channel === "courrier" && d.status === "pret");
}

/** Ce qui a été repris de la carte dans une lettre, gardé avec elle (offer_drafts.repris_de_la_carte) : le champ, son libellé,
 * la valeur écrite et le moment du report. */
export type TraceReprise = Repris & { le: string };

const CHAMPS_LETTRE = new Set(Object.keys(LIBELLES_CHAMP_LETTRE));

/** La trace enregistrée, lue sans confiance (une entrée mal formée est ignorée). */
export function lireTrace(json: unknown): TraceReprise[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((e) => {
    if (!e || typeof e !== "object") return [];
    const { champ, libelle, valeur, le } = e as Record<string, unknown>;
    if (typeof champ !== "string" || !CHAMPS_LETTRE.has(champ) || typeof valeur !== "string" || typeof le !== "string") return [];
    return [{ champ: champ as ChampLettre, libelle: typeof libelle === "string" ? libelle : LIBELLES_CHAMP_LETTRE[champ as ChampLettre], valeur, le }];
  });
}

/** La trace après un report : l'ancienne, puis ce qui vient d'être repris, sans doublon (même champ et même valeur). */
export function ajouterTrace(trace: readonly TraceReprise[], repris: readonly Repris[], le: string): TraceReprise[] {
  const vus = new Set(trace.map((t) => `${t.champ}\u0000${t.valeur}`));
  const sortie = [...trace];
  for (const r of repris) {
    const cle = `${r.champ}\u0000${r.valeur}`;
    if (vus.has(cle)) continue;
    vus.add(cle);
    sortie.push({ champ: r.champ, libelle: r.libelle, valeur: r.valeur, le });
  }
  return sortie;
}

// La colonne repris_de_la_carte arrive par une migration de l'agent de la base : tant qu'elle manque (base pas encore à jour),
// le report se fait sans garder la trace plutôt que d'échouer.
const colonneAbsente = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42703" || e.code === "PGRST204" || /repris_de_la_carte/.test(e.message ?? ""));

const COLONNES_FICHE = "name, short_name, legal_name, address, base_locality, phone, email, signatory_name, signatory_role, signature, activity_description, cfc_codes, website";

export type ReportDansLettres = {
  lettres: { draftId: string; companyId: string; repris: Repris[]; trace: TraceReprise[] }[];
  total: number;
  /** Les lettres jamais touchées laissées telles quelles : réécrites au « Garder » (ou pendant leur réécriture), avec la carte. */
  enAttente?: { draftId: string; raison: "a_reecrire_au_garder" | "reecriture_en_cours" }[];
  error?: string;
};

/** Ce que l'écran dit d'une lettre laissée telle quelle par le report. */
export const TEXTE_EN_ATTENTE: Record<NonNullable<ReportDansLettres["enAttente"]>[number]["raison"], string> = {
  a_reecrire_au_garder: "Cette lettre sera réécrite quand vous garderez le chantier, avec la carte de l'entreprise.",
  reecriture_en_cours: "La lettre est en cours de réécriture : la carte y sera reportée ensuite.",
};

export type LettreEnAttente = NonNullable<ReportDansLettres["enAttente"]>[number];

/**
 * Ce que l'écran dit, après l'enregistrement de la carte, des lettres laissées telles quelles (sauf celle ouverte à l'écran,
 * qui a sa phrase à elle : TEXTE_EN_ATTENTE) : « 3 lettres plus anciennes seront réécrites quand vous garderez leur
 * chantier. », « 1 lettre est en cours de réécriture : la carte y sera reportée ensuite. » ; null : aucune.
 */
export function phraseEnAttente(enAttente: readonly LettreEnAttente[] | undefined, sauf?: string): string | null {
  const autres = (enAttente ?? []).filter((a) => a.draftId !== sauf);
  const auGarder = autres.filter((a) => a.raison === "a_reecrire_au_garder").length;
  const enCours = autres.filter((a) => a.raison === "reecriture_en_cours").length;
  const phrases = [
    auGarder === 0 ? null : auGarder === 1 ? "1 lettre plus ancienne sera réécrite quand vous garderez son chantier." : `${auGarder} lettres plus anciennes seront réécrites quand vous garderez leur chantier.`,
    enCours === 0 ? null : enCours === 1 ? "1 lettre est en cours de réécriture : la carte y sera reportée ensuite." : `${enCours} lettres sont en cours de réécriture : la carte y sera reportée ensuite.`,
  ].filter(Boolean);
  return phrases.length > 0 ? phrases.join(" ") : null;
}

/**
 * Le report attend-il pour cette lettre ? Une lettre jamais touchée (jamaisTouchee) d'un chantier qui n'est pas gardé pour
 * cette entreprise sera réécrite au « Garder » : le report ne la touche pas (elle resterait sinon « touchée », jamais réécrite) ;
 * d'un chantier gardé dont la réécriture est en file ou en cours : le report attend sa fin. Sinon : null, le report se fait.
 */
async function reportEnAttente(supabase: Client, d: { project_id: string; company_id: string } & Parameters<typeof jamaisTouchee>[0], maintenant = Date.now()) {
  if (!jamaisTouchee(d)) return null;
  if (!(await gardePourEntreprise(supabase, d.project_id, d.company_id))) return "a_reecrire_au_garder" as const;
  return (await reecritureEnFile(supabase, d.project_id, d.company_id, maintenant)) ? ("reecriture_en_cours" as const) : null;
}

const COLONNES_LETTRE = "id, company_id, kind, status, channel, sent_at, send_error, content, updated_at";

/**
 * Reporte la carte de l'entreprise dans ses lettres en préparation (companyId), ou dans une seule (draftId). Chaque lettre est
 * écrite seulement si elle est encore telle qu'elle a été lue (même date de modification, toujours à compléter) : une retouche
 * ou un envoi entre-temps la laisse intacte. Ce qui est repris s'ajoute à la trace de la lettre (repris_de_la_carte, sans
 * doublon), dans la même écriture. Rend, par lettre, ce qui vient d'être repris et toute la trace.
 */
export async function reporterCarteDansLettres(supabase: Client, cible: { companyId: string } | { draftId: string }, maintenant = new Date()): Promise<ReportDansLettres> {
  const lire = (colonnes: string) => {
    const q = supabase.from("offer_drafts").select(colonnes).in("status", ["brouillon", "pret"]).is("sent_at", null);
    return "companyId" in cible ? q.eq("company_id", cible.companyId) : q.eq("id", cible.draftId);
  };
  type Lue = {
    id: string;
    project_id: string;
    company_id: string;
    kind: string;
    status: string;
    channel: string | null;
    sent_at: string | null;
    send_error: string | null;
    content: Json;
    created_at: string;
    updated_at: string;
    repris_de_la_carte?: Json;
  };
  let avecTrace = true;
  // Toute la ligne : la règle « jamais touchée » lit aussi l'envoi, le dépôt, l'attribution et le suivi.
  let lu = await lire("*");
  // Sans la colonne de la trace (base pas encore à jour), la ligne entière ne la porte pas : le report se fait sans trace.
  if (!lu.error && (lu.data ?? []).some((l) => (l as { repris_de_la_carte?: unknown }).repris_de_la_carte === undefined)) avecTrace = false;
  if (colonneAbsente(lu.error)) {
    avecTrace = false;
    lu = await lire(COLONNES_LETTRE);
  }
  if (lu.error) return { lettres: [], total: 0, error: "Lecture des lettres impossible : réessayez." };
  const ouvertes = ((lu.data ?? []) as unknown as Lue[]).filter(lettreACompleter);
  if (ouvertes.length === 0) return { lettres: [], total: 0 };
  const ids = [...new Set(ouvertes.map((d) => d.company_id))];
  const { data: fiches, error: ficheError } = await supabase.from("companies").select(`id, ${COLONNES_FICHE}`).in("id", ids);
  if (ficheError) return { lettres: [], total: 0, error: "Lecture de la carte impossible : réessayez." };
  const ficheDe = new Map((fiches ?? []).map((f) => [f.id, f as unknown as FicheCarte]));
  const le = maintenant.toISOString();
  const lettres: ReportDansLettres["lettres"] = [];
  const enAttente: NonNullable<ReportDansLettres["enAttente"]> = [];
  for (const d of ouvertes) {
    const fiche = ficheDe.get(d.company_id);
    if (!fiche) continue;
    // Une lettre jamais touchée qui sera réécrite (au « Garder », ou en ce moment) : le report attend.
    const attente = d.project_id && d.created_at ? await reportEnAttente(supabase, d as never) : null;
    if (attente) {
      enAttente.push({ draftId: d.id, raison: attente });
      continue;
    }
    const { data: lignes, error: trousError } = await supabase.rpc("draft_holes", { p_draft: d.id });
    if (trousError) continue;
    const trous = (lignes ?? []).flatMap((l) => {
      const t = lireTrou(l);
      return t ? [t] : [];
    });
    if (trous.length === 0) continue;
    const { content, repris } = reporterCarte(d.content as unknown as OfferContent, trous, fiche);
    if (repris.length === 0) continue;
    const trace = ajouterTrace(lireTrace(d.repris_de_la_carte), repris, le);
    const { data: ecrit, error: ecritError } = await supabase
      .from("offer_drafts")
      .update({ content: content as unknown as NonNullable<Json>, ...(avecTrace ? { repris_de_la_carte: trace as unknown as NonNullable<Json> } : {}) })
      .eq("id", d.id)
      .eq("updated_at", d.updated_at)
      .in("status", ["brouillon", "pret"])
      .is("sent_at", null)
      .or(`send_error.is.null,send_error.neq."${ENVOI_EN_COURS}"`)
      .select("id");
    if (ecritError || !ecrit?.length) continue;
    lettres.push({ draftId: d.id, companyId: d.company_id, repris, trace: avecTrace ? trace : [] });
  }
  return { lettres, total: lettres.reduce((n, l) => n + l.repris.length, 0), ...(enAttente.length > 0 ? { enAttente } : {}) };
}

/** Ce qui a été repris de la carte dans cette lettre, pour l'écran (le plus ancien d'abord) ; vide tant que rien ne l'a été. */
export async function lireReprisDeLaCarte(supabase: Client, draftId: string): Promise<{ trace: TraceReprise[] } | { error: string }> {
  const { data, error } = await supabase.from("offer_drafts").select("id, repris_de_la_carte").eq("id", draftId).maybeSingle();
  if (colonneAbsente(error)) return { trace: [] };
  if (error) return { error: "Lecture de la lettre impossible : réessayez." };
  if (!data) return { error: "Lettre introuvable." };
  return { trace: lireTrace(data.repris_de_la_carte) };
}
