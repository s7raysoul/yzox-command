import Link from "next/link";
import { notes } from "@/chantiers/aujourdhui";
import { NOTES, type ChiffresDuJour, type NoteCle } from "@/chantiers/rail";
import { cn } from "@/kit/cn";
import { EcarterSousNote, type EntrepriseDuGeste } from "./ecarter-sous-note";

// En-tête de Nouveau (lot 13, « tout montrer, trié par note ») : combien d'avis à chaque note, chaque groupe menant à sa part
// de la liste (sa position dans la liste triée), et le filtre que le patron choisit lui-même (« Tout » par défaut, « 4 et
// 5 », « 3 et plus »), retenu dans l'adresse. Un filtre actif se dit, avec le nombre d'avis qu'il cache et « Tout voir ».

/** Avis lus d'abord dans Nouveau, puis à chaque « Voir la suite ». */
export const PAR_PAGE = 50;

/** L'adresse de Nouveau avec son filtre, sa position et son nombre de lignes, l'entreprise du lien gardée. */
export function lienNouveau(
  { note, a = 0, apres = null, n = PAR_PAGE, pour = null }: { note: number | null; a?: number; apres?: string | null; n?: number; pour?: string | null },
  entreprise: string | null,
) {
  const p = new URLSearchParams({ etape: "nouveau" });
  if (note) p.set("note", String(note));
  // Une clé de place (suite_cle) prime sur une position chiffrée : les deux ne vont pas ensemble.
  if (apres) p.set("apres", apres);
  else if (a > 0) p.set("a", String(a));
  if (n > PAR_PAGE) p.set("n", String(n));
  // Une position (a, n, apres) ne vaut que pour la liste où elle a été prise : l'adresse dit laquelle (pourDe).
  if (pour && (apres || a > 0 || n > PAR_PAGE)) p.set("pour", pour);
  if (entreprise) p.set("entreprise", entreprise);
  return `/chantiers?${p.toString()}`;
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
    { cle: "5", texte: notes(par["5"], 5), libelle: note(par["5"], 5), n: par["5"], noteMin: 5, depart: 0 },
    { cle: "4", texte: notes(par["4"], 4), libelle: note(par["4"], 4), n: par["4"], noteMin: 4, depart: par["5"] },
    { cle: "3", texte: notes(par["3"], 3), libelle: note(par["3"], 3), n: par["3"], noteMin: 3, depart: par["5"] + par["4"] },
    { cle: "dessous", texte: `${dessous} en dessous`, libelle: "en dessous", n: dessous, noteMin: 0, depart: par["5"] + par["4"] + par["3"] },
  ];
  if (sansNote > 0) {
    groupes.push({
      cle: "sans",
      texte: `${sansNote} pas encore noté${sansNote > 1 ? "s" : ""}`,
      libelle: `pas noté${sansNote > 1 ? "s" : ""}`,
      n: sansNote,
      noteMin: -1,
      depart: par["5"] + par["4"] + par["3"] + dessous,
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
  pour,
}: {
  chiffres: ChiffresDuJour;
  noteMin: 3 | 4 | null;
  depart: number;
  /** La liste reprend après une clé de place (« Voir la suite » au-delà de 500) : sa position n'est pas un nombre. */
  reprise?: boolean;
  /** Pour quelle liste valent les positions de ses liens (pourDe). */
  pour: string;
  entreprise: string | null;
  /** L'entreprise affichée (null : toutes) : « Écarter les avis notés 2 ou moins… » ne vaut que pour une entreprise. */
  choisie: EntrepriseDuGeste | null;
}) {
  const par = chiffres.nouveauParNote;
  if (!par) return null;
  const groupes = groupesParNote(par, chiffres.nouveauSansNote);
  const caches = cachesParFiltre(par, noteMin);
  return (
    <section aria-label="Nouveau par note" className="flex flex-col gap-2.5 px-1 lg:max-w-[760px] lg:px-0 xl:max-w-none">
      {/* Une rangée de cases (le nombre, puis « notés 5 ») : une seule ligne au téléphone, chaque case mène à sa part de la
          liste ; un groupe que le filtre cache est plus pâle et mène à la liste entière, à sa place. */}
      <ul className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${groupes.length}, minmax(0, 1fr))` }}>
        {groupes.map((g) => {
          const visible = !noteMin || g.noteMin >= noteMin || g.noteMin === -1;
          // Avec un filtre, les avis sans note suivent directement les notes gardées.
          const a = g.cle === "sans" && noteMin ? NOTES.filter((n) => Number(n) >= noteMin).reduce((t, n) => t + par[n], 0) : g.depart;
          const contenu = (
            <>
              <span className={cn("text-[17px] leading-tight font-bold tabular-nums", visible ? "text-encre" : "text-encre-2")}>{g.n}</span>
              <span className="text-second leading-tight text-encre-2">{g.libelle}</span>
            </>
          );
          const forme = "flex min-h-14 flex-col items-center justify-center rounded-tuile px-1 py-1.5 text-center";
          return (
            <li key={g.cle} className="min-w-0">
              {g.n > 0 ? (
                <Link
                  href={lienNouveau({ note: visible ? noteMin : null, a, pour: visible ? pour : pour.replace(/~\d+$/, "~0") }, entreprise)}
                  aria-label={`${g.texte}${visible ? "" : " (cachés par le filtre)"}`}
                  className={cn(forme, visible ? "bg-carte shadow-carte hover:bg-carte-2" : "shadow-[inset_0_0_0_1.5px_var(--filet)]")}
                >
                  {contenu}
                </Link>
              ) : (
                <span aria-label={g.texte} className={cn(forme, "shadow-[inset_0_0_0_1.5px_var(--filet)]")}>
                  {contenu}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <nav aria-label="Filtre de note" className="flex flex-wrap items-center gap-2">
        {FILTRES.map((f) => {
          const pris = f.note === noteMin;
          return (
            <Link
              key={f.texte}
              href={lienNouveau({ note: f.note }, entreprise)}
              aria-current={pris ? "page" : undefined}
              className={cn(
                "inline-flex min-h-12 items-center rounded-full px-4 text-[15px] font-semibold whitespace-nowrap",
                pris ? "bg-encre text-fond" : "text-encre shadow-[inset_0_0_0_1.5px_var(--filet-fort)] hover:bg-carte",
              )}
            >
              {f.texte}
            </Link>
          );
        })}
      </nav>
      {/* Étape 2 : discret, sous le filtre. En « Toutes », le panneau demande de choisir une entreprise. */}
      {chiffres.etapes.nouveau > 0 && <EcarterSousNote key={choisie?.id ?? "toutes"} choisie={choisie} />}
      {noteMin && caches > 0 && (
        // Un filtre n'a rien d'urgent : ton neutre, et « Tout voir » à côté (ou dessous au téléphone), sans point qui traîne.
        <p role="status" className="flex flex-wrap items-center justify-between gap-x-3 rounded-tuile bg-carte px-3.5 py-1 text-courant font-semibold text-encre shadow-carte">
          <span className="py-2">{`${caches} avis sous la note ${noteMin} ne sont pas affichés`}</span>
          <Link href={lienNouveau({ note: null }, entreprise)} className="inline-flex min-h-12 items-center font-bold text-action-texte underline underline-offset-4">
            Tout voir
          </Link>
        </p>
      )}
      {(depart > 0 || reprise) && (
        <p className="flex flex-wrap items-center gap-x-3 text-courant text-encre-2">
          <span>{reprise ? "La liste reprend après les avis déjà vus" : `La liste commence au ${depart + 1}e avis`}</span>
          <Link href={lienNouveau({ note: noteMin }, entreprise)} className="inline-flex min-h-12 items-center font-bold text-action-texte underline-offset-4 hover:underline">
            Revenir au début
          </Link>
        </p>
      )}
    </section>
  );
}
