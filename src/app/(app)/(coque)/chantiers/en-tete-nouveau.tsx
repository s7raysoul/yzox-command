import Link from "next/link";
import { notes } from "@/chantiers/aujourdhui";
import { NOTES, type ChiffresDuJour, type NoteCle } from "@/chantiers/rail";
import { cn } from "@/kit/cn";
import { EcarterSousNote, type EntrepriseDuGeste, type EntrepriseProposee } from "./ecarter-sous-note";

// En-tête de Nouveau (lot 13, « tout montrer, trié par note ») : le filtre que le patron choisit lui-même (« Tout » par
// défaut, « 4 et 5 », « 3 et plus »), chacun avec le nombre d'avis qu'il montre, retenu dans l'adresse. Les places par note
// (groupesParNote, ?dn=) restent lues par l'adresse : un ancien lien « notés 4 » mène toujours à sa place.

/** Avis lus d'abord dans Nouveau, puis à chaque « Voir la suite ». */
export const PAR_PAGE = 50;

/** L'adresse de Nouveau avec son filtre, sa position et son nombre de lignes, l'entreprise du lien gardée. */
export function lienNouveau(
  {
    note,
    a = 0,
    apres = null,
    n = PAR_PAGE,
    pour = null,
    dn = null,
    position = null,
  }: { note: number | null; a?: number; apres?: string | null; n?: number; pour?: string | null; dn?: NoteDeDepart | null; position?: number | null },
  entreprise: string | null,
) {
  const p = new URLSearchParams({ etape: "nouveau" });
  if (note) p.set("note", String(note));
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

/** « Avis 501 à 550 sur 1 317 » ; un seul avis : « Avis 501 sur 1 317 ». */
export function textePlage({ de, a, total }: { de: number; a: number; total: number }) {
  const nb = (x: number) => x.toLocaleString("fr-FR");
  const fin = Math.max(a, de);
  return fin > de ? `Avis ${nb(de)} à ${nb(fin)} sur ${nb(Math.max(total, fin))}` : `Avis ${nb(de)} sur ${nb(Math.max(total, de))}`;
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
 * Pour quelle liste vaut une position de Nouveau : l'entreprise montrée (ou toutes) et le filtre de note. Une clé de suite
 * d'une autre liste n'y a pas de sens (des avis ne s'afficheraient pas) : la page repart alors du début.
 */
export function pourDe(entreprise: string | null, noteMin: number | null): string {
  return `${entreprise ?? "toutes"}~${noteMin ?? 0}`;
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
  { note: null, texte: "Tout" },
  { note: 4, texte: "4 et 5" },
  { note: 3, texte: "3 et plus" },
];

export function EnTeteNouveau({
  chiffres,
  noteMin,
  depart,
  entreprise,
  choisie,
  reprise = false,
  plage = null,
  proposees = [],
}: {
  chiffres: ChiffresDuJour;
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
  if (!par) return null;
  return (
    <section aria-label="Nouveau par note" className="flex flex-col gap-1.5 px-1 lg:max-w-[760px] lg:px-0 xl:max-w-none">
      {/* Une seule façon de filtrer par note (contrôle d'ensemble, G3) : « Tout », « 4 et 5 », « 3 et plus », chacune avec le
          nombre d'avis qu'elle montre (un avis sans note reste montré). L'ancienne rangée « 440 notés 5 › / 420 notés 4 › … »
          faisait la même chose et prenait une rangée de plus au-dessus du premier chantier. La liste dit déjà ses groupes par
          note (« 440 avis notés 5 »). */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <nav aria-label="Filtre de note" className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {FILTRES.map((f) => {
          const pris = f.note === noteMin;
          const montres = Math.max(0, chiffres.etapes.nouveau - cachesParFiltre(par, f.note));
          return (
            <Link
              key={f.texte}
              href={lienNouveau({ note: f.note }, entreprise)}
              aria-current={pris ? "page" : undefined}
              aria-label={`${f.texte} : ${montres} avis`}
              className={cn(
                // Au téléphone, plus serrées : les trois filtres tiennent sur une ligne à 375 px.
                "inline-flex min-h-12 items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold whitespace-nowrap sm:px-4",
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
      {/* Étape 2 : discret, à côté du filtre. En « Toutes », le panneau demande de choisir une entreprise. */}
      {chiffres.etapes.nouveau > 0 && <EcarterSousNote key={choisie?.id ?? "toutes"} choisie={choisie} proposees={proposees} />}
      </div>
      {(depart > 0 || reprise) && (
        // id : l'écran s'y pose après un « Voir la suite » qui replie le début (useArriveeApresRepli) ; on lit d'abord où l'on est.
        <p id="nouveau-plage" className="flex scroll-mt-3 flex-wrap items-center gap-x-3 text-courant text-encre-2">
          <span>{plage ? <b className="font-bold text-encre">{textePlage(plage)}</b> : reprise ? "Début de la liste replié" : `La liste commence au ${depart + 1}e avis`}</span>
          <Link href={lienNouveau({ note: noteMin }, entreprise)} className="inline-flex min-h-12 items-center font-bold text-action-texte underline-offset-4 hover:underline">
            Revenir au début
          </Link>
        </p>
      )}
    </section>
  );
}
