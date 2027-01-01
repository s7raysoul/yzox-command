import Link from "next/link";
import { notes } from "@/chantiers/aujourdhui";
import type { AutreListe } from "@/chantiers/chantiers";
import type { PageChantiers } from "@/chantiers/lecture";
import { NOTES, type ChiffresDuJour, type NoteCle } from "@/chantiers/rail";
import { parametresFiltres, type FiltresChantiers, type TypeChantier } from "@/chantiers/type-chantier";
import { cn } from "@/kit/cn";
import { EcarterSousNote, type EntrepriseDuGeste, type EntrepriseProposee } from "./ecarter-sous-note";

// Nouveau : chaque filtre de note indique le nombre d'avis du type choisi qu'il montre. Les anciennes adresses
// (?dn=) mènent toujours au premier avis de la note demandée.

/** Avis lus d'abord dans Nouveau et les autres listes, puis à chaque « Voir la suite ». */
export const PAR_PAGE = 50;

type PageDemandee = Partial<FiltresChantiers> & {
  a?: number;
  apres?: string | null;
  n?: number;
  pour?: string | null;
  dn?: NoteDeDepart | null;
  position?: number | null;
};

/** Une page de Nouveau ou d'une autre liste, avec les mêmes filtres et la même entreprise. */
function lienPage(
  liste: AutreListe | null,
  {
    type,
    note,
    a = 0,
    apres = null,
    n = PAR_PAGE,
    pour = null,
    dn = null,
    position = null,
  }: PageDemandee,
  entreprise: string | null,
) {
  const p = new URLSearchParams({ ...(liste ? { liste } : { etape: "nouveau" }), ...parametresFiltres({ type, note }) });
  // Une clé de place (suite_cle) prime sur une position chiffrée : les deux ne vont pas ensemble. Une note de départ (dn) est
  // une place dite par la note : le serveur la change en position au moment de la lecture.
  if (apres) {
    p.set("apres", apres);
    // Après une clé, la place du premier avis montré (« Avis 501 à 550 sur 1 317 ») : un repère d'affichage, rien de plus.
    if (position && position > 0) p.set("p", String(position));
  } else if (dn !== null) p.set("dn", String(dn));
  else if (a > 0) p.set("a", String(a));
  if (n > PAR_PAGE) p.set("n", String(n));
  // Une position (a, n, apres) ne vaut que pour la liste où elle a été prise : l'adresse dit laquelle (pourDe).
  if (pour && (apres || a > 0 || n > PAR_PAGE)) p.set("pour", pour);
  if (entreprise) p.set("entreprise", entreprise);
  return `/chantiers?${p.toString()}`;
}

export function lienNouveau(page: PageDemandee, entreprise: string | null) {
  return lienPage(null, page, entreprise);
}

/** La clé donne le bon départ même si la liste a bougé. Sur la dernière page, le total donne le rang exact. */
export function placeApresCle(position: number | null, lues: number, total: number, suite: boolean) {
  if (lues === 0) return null;
  if (!suite) return total - lues + 1;
  return position && position + lues - 1 < total ? position : null;
}

/** « Avis 501 à 550 sur 1 317 » ; un seul avis : « Avis 501 sur 1 317 ». */
export function textePlage({ de, a, total }: { de: number; a: number; total: number }) {
  const nb = (x: number) => x.toLocaleString("fr-FR");
  if (de < 1 || a < de || a > total) return `Liste actualisée · ${nb(total)} avis`;
  return a > de ? `Avis ${nb(de)} à ${nb(a)} sur ${nb(total)}` : `Avis ${nb(de)} sur ${nb(total)}`;
}

/** Où commencer Nouveau, dit par la note : aux notés 4, 3, à ceux « en dessous » (2), ou aux avis pas encore notés. */
export type NoteDeDepart = 4 | 3 | 2 | "sans";

export function noteDeDepart(valeur: string | undefined): NoteDeDepart | null {
  return valeur === "4" ? 4 : valeur === "3" ? 3 : valeur === "2" ? 2 : valeur === "sans" ? "sans" : null;
}

/**
 * La position de départ d'une note de départ, d'après les nombres du jour lus au moment du clic (et non ceux de la page
 * d'avant) : les avis mieux notés avant elle, dans la liste montrée (avec un filtre, seulement les notes qu'il garde).
 */
export function departDepuisNote(par: Record<NoteCle, number>, dn: NoteDeDepart, noteMin: number | null): number {
  const gardee = (k: NoteCle) => !noteMin || Number(k) >= noteMin;
  return NOTES.filter((k) => gardee(k) && (dn === "sans" || Number(k) > dn)).reduce((t, k) => t + par[k], 0);
}

/**
 * Une position ne vaut que pour la liste affichée. Les anciennes clés de Nouveau dans « Tout » restent valables.
 * Hors de Nouveau, la note reste dans l'adresse, sans effet sur la position.
 */
export function pourDe(entreprise: string | null, noteMin: number | null, type: TypeChantier = null, liste: AutreListe | null = null): string {
  const base = `${entreprise ?? "toutes"}~${liste ?? noteMin ?? 0}`;
  return type ? `${base}~${type}` : base;
}

/** La position de l'adresse vaut-elle pour la liste montrée ? Sans position, toujours. */
export function positionValable(position: { a: number; apres: string | null; n: number }, pourLu: string | null | undefined, pourActuel: string): boolean {
  const avecPosition = Boolean(position.apres) || position.a > 0 || position.n > PAR_PAGE;
  return !avecPosition || pourLu === pourActuel;
}

/** Une clé de place lue dans l'adresse : celle que la base rend (base64), sinon rien (jamais envoyée telle quelle). */
export function cleDemandee(valeur: string | undefined): string | null {
  return valeur && /^[A-Za-z0-9+/=_-]{8,400}$/.test(valeur) ? valeur : null;
}

/** Avis lus d'un coup dans Nouveau, au plus (la page s'allonge de 50 en 50 jusque-là, puis repart de la place atteinte). */
export const NOUVEAU_MAX = 500;

/**
 * La page suivante de Nouveau (lot 13, suite par clé de la migration 270000). Sous 500 lignes, la page s'allonge depuis le
 * même départ (même position ou même clé) : la base relit la liste telle qu'elle est. Au-delà, la suite repart après la
 * dernière ligne lue (suite_cle), même si la liste a changé entre-temps, ici ou ailleurs. Pour une entreprise, ni avis sauté ni
 * avis revu. En « Toutes », la note de tri d'un avis est la meilleure parmi les entreprises encore à trier : si elle baisse
 * (une entreprise a décidé), l'avis peut revenir plus bas ; si elle monte, il ne se retrouve qu'en repartant du début de la
 * liste. Une même ligne n'est jamais montrée deux fois à l'écran (placerLignes fusionne par clé). Sans clé rendue (ancienne
 * base), la suite repart de la position atteinte.
 */
export function suiteNouveau({ a, apres, n, lues, suiteCle }: { a: number; apres: string | null; n: number; lues: number; suiteCle: string | null }): {
  a: number;
  apres: string | null;
  n: number;
} {
  const lu = Math.min(n, NOUVEAU_MAX);
  if (lu + PAR_PAGE <= NOUVEAU_MAX) return { a: apres ? 0 : a, apres, n: lu + PAR_PAGE };
  if (suiteCle) return { a: 0, apres: suiteCle, n: PAR_PAGE };
  return { a: (apres ? 0 : a) + lues, apres: null, n: PAR_PAGE };
}

/** Le départ réel vient de la lecture, y compris pour les anciennes adresses qui commencent à une note (?dn=). */
export function paginationListe(
  page: Pick<PageChantiers, "total" | "apres" | "lignes" | "suite" | "suiteCle" | "premierRang">,
  { liste, entreprise, filtres, pour, n, apresCle, positionCle }: {
    liste: AutreListe | null;
    entreprise: string | null;
    filtres: FiltresChantiers;
    pour: string;
    n: number;
    apresCle: string | null;
    positionCle: number | null;
  },
) {
  const lues = page.lignes.length;
  const debut = apresCle ? placeApresCle(page.premierRang ?? positionCle, lues, page.total, page.suite) : page.apres + 1;
  const plage = lues > 0 && debut !== null && (apresCle || page.apres > 0) ? { de: debut, a: debut + lues - 1, total: page.total } : null;
  if (!page.suite) return { plage, suite: null };

  const suivante = suiteNouveau({ a: page.apres, apres: apresCle, n, lues, suiteCle: page.suiteCle ?? null });
  const repli = Boolean(suivante.apres) && suivante.apres !== apresCle;
  const position = debut === null ? null : repli ? debut + lues : apresCle ? debut : null;
  return {
    plage,
    suite: {
      href: lienPage(liste, { ...filtres, pour, ...suivante, position }, entreprise),
      // Après une clé, la liste peut avoir changé entre deux clics. La position n'est qu'un repère.
      reste: apresCle ? null : Math.max(0, page.total - page.apres - lues),
      repli,
    },
  };
}

/** Les groupes de l'en-tête, dans l'ordre de la liste : 5, 4, 3, puis tout ce qui est en dessous, puis les avis sans note. */
export function groupesParNote(par: Record<NoteCle, number>, sansNote: number) {
  const dessous = par["2"] + par["1"] + par["0"];
  const note = (n: number, k: number) => `noté${n > 1 ? "s" : ""} ${k}`;
  const groupes = [
    { cle: "5", texte: notes(par["5"], 5), libelle: note(par["5"], 5), n: par["5"], noteMin: 5, depart: 0, dn: null as NoteDeDepart | null },
    { cle: "4", texte: notes(par["4"], 4), libelle: note(par["4"], 4), n: par["4"], noteMin: 4, depart: par["5"], dn: 4 as NoteDeDepart | null },
    { cle: "3", texte: notes(par["3"], 3), libelle: note(par["3"], 3), n: par["3"], noteMin: 3, depart: par["5"] + par["4"], dn: 3 as NoteDeDepart | null },
    { cle: "dessous", texte: `${dessous} en dessous`, libelle: "en dessous", n: dessous, noteMin: 0, depart: par["5"] + par["4"] + par["3"], dn: 2 as NoteDeDepart | null },
  ];
  if (sansNote > 0) {
    groupes.push({
      cle: "sans",
      texte: `${sansNote} pas encore noté${sansNote > 1 ? "s" : ""}`,
      libelle: `pas noté${sansNote > 1 ? "s" : ""}`,
      n: sansNote,
      noteMin: -1,
      depart: par["5"] + par["4"] + par["3"] + dessous,
      dn: "sans",
    });
  }
  return groupes;
}

/** Combien d'avis un filtre de note cache (ceux notés en dessous ; un avis sans note reste montré). */
export function cachesParFiltre(par: Record<NoteCle, number>, noteMin: number | null) {
  if (!noteMin) return 0;
  return NOTES.filter((n) => Number(n) < noteMin).reduce((t, n) => t + par[n], 0);
}

const FILTRES: { note: 3 | 4 | null; texte: string }[] = [
  { note: null, texte: "Toutes les notes" },
  { note: 4, texte: "4 et 5" },
  { note: 3, texte: "3 et plus" },
];

export function EnTeteNouveau({
  chiffres,
  type,
  noteMin,
  depart,
  entreprise,
  choisie,
  reprise = false,
  plage = null,
  proposees = [],
}: {
  chiffres: ChiffresDuJour;
  type: TypeChantier;
  noteMin: 3 | 4 | null;
  depart: number;
  /** La liste reprend après une clé de place (« Voir la suite » au-delà de 500) : sa position n'est pas un nombre. */
  reprise?: boolean;
  /** Les avis montrés, dans la liste entière : « Avis 501 à 550 sur 1 317 » (null : la place n'est pas connue). */
  plage?: { de: number; a: number; total: number } | null;
  entreprise: string | null;
  /** L'entreprise affichée (null : toutes) : « Écarter les avis notés 2 ou moins… » ne vaut que pour une entreprise. */
  choisie: EntrepriseDuGeste | null;
  /** En « Toutes » : les entreprises que le panneau du geste en bloc propose, avec leurs avis notés 2 ou moins. */
  proposees?: readonly EntrepriseProposee[];
}) {
  const par = chiffres.nouveauParNote;
  if (!par && depart === 0 && !reprise) return null;
  return (
    <section aria-label="Nouveau par note" className="flex flex-col gap-1.5 px-1 lg:max-w-[760px] lg:px-0 xl:max-w-none">
      {/* « Toutes les notes » se distingue de « Tout » en haut des étapes. Au téléphone, les nombres passent dessous. */}
      {par && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <nav aria-label="Filtre de note" className="grid min-w-0 flex-1 basis-[224px] grid-cols-[1.6fr_0.8fr_1fr] gap-1 sm:flex sm:flex-none sm:flex-wrap sm:items-center sm:gap-2">
            {FILTRES.map((f) => {
              const pris = f.note === noteMin;
              const montres = Math.max(0, chiffres.etapes.nouveau - cachesParFiltre(par, f.note));
              return (
                <Link
                  key={f.texte}
                  href={lienNouveau({ type, note: f.note }, entreprise)}
                  prefetch={false}
                  aria-current={pris ? "page" : undefined}
                  aria-label={`${f.texte} : ${montres} avis`}
                  className={cn(
                    "inline-flex min-h-12 min-w-0 flex-col items-center justify-center rounded-full px-1 py-1 text-center text-second leading-tight font-semibold text-balance sm:flex-row sm:gap-1.5 sm:px-4 sm:text-[15px]",
                    pris ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte",
                  )}
                >
                  {f.texte}
                  <span aria-hidden className={cn("font-bold tabular-nums", pris ? "text-fond" : "text-encre-2")}>
                    {montres}
                  </span>
                </Link>
              );
            })}
          </nav>
          {/* Le geste en bloc concerne les deux types d'avis. */}
          {!type && chiffres.etapes.nouveau > 0 && <EcarterSousNote key={choisie?.id ?? "toutes"} choisie={choisie} proposees={proposees} note={noteMin} />}
        </div>
      )}
      {(depart > 0 || reprise) && (
        // id : l'écran s'y pose après un « Voir la suite » qui replie le début (useArriveeApresRepli) ; on lit d'abord où l'on est.
        <p id="nouveau-plage" className="flex scroll-mt-3 flex-wrap items-center gap-x-3 text-courant text-encre-2">
          <span>{plage ? <b className="font-bold text-encre">{textePlage(plage)}</b> : reprise ? "Début de la liste replié" : `La liste commence au ${depart + 1}e avis`}</span>
          <Link href={lienNouveau({ type, note: noteMin }, entreprise)} prefetch={false} className="inline-flex min-h-12 items-center font-bold text-action-texte underline-offset-4 hover:underline">
            Revenir au début
          </Link>
        </p>
      )}
    </section>
  );
}
