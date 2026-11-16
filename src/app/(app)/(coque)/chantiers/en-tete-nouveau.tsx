import Link from "next/link";
import { notes } from "@/chantiers/aujourdhui";
import { NOTES, type ChiffresDuJour, type NoteCle } from "@/chantiers/rail";
import { cn } from "@/kit/cn";

// En-tête de Nouveau (lot 13, « tout montrer, trié par note ») : combien d'avis à chaque note, chaque groupe menant à sa part
// de la liste (sa position dans la liste triée), et le filtre que le patron choisit lui-même (« Tout » par défaut, « 4 et
// 5 », « 3 et plus »), retenu dans l'adresse. Un filtre actif se dit, avec le nombre d'avis qu'il cache et « Tout voir ».

/** Avis lus d'abord dans Nouveau, puis à chaque « Voir la suite ». */
export const PAR_PAGE = 50;

/** L'adresse de Nouveau avec son filtre, sa position et son nombre de lignes, l'entreprise du lien gardée. */
export function lienNouveau({ note, a = 0, n = PAR_PAGE }: { note: number | null; a?: number; n?: number }, entreprise: string | null) {
  const p = new URLSearchParams({ etape: "nouveau" });
  if (note) p.set("note", String(note));
  if (a > 0) p.set("a", String(a));
  if (n > PAR_PAGE) p.set("n", String(n));
  if (entreprise) p.set("entreprise", entreprise);
  return `/chantiers?${p.toString()}`;
}

/** Les groupes de l'en-tête, dans l'ordre de la liste : 5, 4, 3, puis tout ce qui est en dessous, puis les avis sans note. */
export function groupesParNote(par: Record<NoteCle, number>, sansNote: number) {
  const dessous = par["2"] + par["1"] + par["0"];
  const groupes = [
    { cle: "5", texte: notes(par["5"], 5), n: par["5"], noteMin: 5, depart: 0 },
    { cle: "4", texte: notes(par["4"], 4), n: par["4"], noteMin: 4, depart: par["5"] },
    { cle: "3", texte: notes(par["3"], 3), n: par["3"], noteMin: 3, depart: par["5"] + par["4"] },
    { cle: "dessous", texte: `${dessous} en dessous`, n: dessous, noteMin: 0, depart: par["5"] + par["4"] + par["3"] },
  ];
  if (sansNote > 0) groupes.push({ cle: "sans", texte: `${sansNote} pas encore noté${sansNote > 1 ? "s" : ""}`, n: sansNote, noteMin: -1, depart: par["5"] + par["4"] + par["3"] + dessous });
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

export function EnTeteNouveau({ chiffres, noteMin, depart, entreprise }: { chiffres: ChiffresDuJour; noteMin: 3 | 4 | null; depart: number; entreprise: string | null }) {
  const par = chiffres.nouveauParNote;
  if (!par) return null;
  const groupes = groupesParNote(par, chiffres.nouveauSansNote);
  const caches = cachesParFiltre(par, noteMin);
  return (
    <section aria-label="Nouveau par note" className="flex flex-col gap-2.5 px-1 lg:max-w-[760px] lg:px-0 xl:max-w-none">
      {/* Les groupes passent à la ligne entre eux, jamais au milieu (aucun défilement de côté au téléphone). */}
      <ul className="flex flex-wrap items-center gap-x-1 text-courant text-encre-2">
        {groupes.map((g, i) => {
          // Un groupe que le filtre cache mène à la liste entière, à sa place.
          const visible = !noteMin || g.noteMin >= noteMin || g.noteMin === -1;
          // Avec un filtre, les avis sans note suivent directement les notes gardées.
          const a = g.cle === "sans" && noteMin ? NOTES.filter((n) => Number(n) >= noteMin).reduce((t, n) => t + par[n], 0) : g.depart;
          return (
            <li key={g.cle} className="flex items-center gap-x-1 whitespace-nowrap">
              {g.n > 0 ? (
                <Link href={lienNouveau({ note: visible ? noteMin : null, a }, entreprise)} className="inline-flex min-h-12 items-center px-1 font-bold text-encre underline-offset-4 hover:underline">
                  {g.texte}
                </Link>
              ) : (
                <span className="inline-flex min-h-12 items-center px-1 font-semibold">{g.texte}</span>
              )}
              {/* Le point suit le groupe : au passage à la ligne, il reste en fin de ligne. */}
              {i < groupes.length - 1 && <span aria-hidden>·</span>}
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
      {noteMin && caches > 0 && (
        // Un filtre n'a rien d'urgent : ton neutre, et « Tout voir » à côté (ou dessous au téléphone), sans point qui traîne.
        <p role="status" className="flex flex-wrap items-center justify-between gap-x-3 rounded-tuile bg-carte px-3.5 py-1 text-courant font-semibold text-encre shadow-carte">
          <span className="py-2">{`${caches} avis sous la note ${noteMin} ne sont pas affichés`}</span>
          <Link href={lienNouveau({ note: null }, entreprise)} className="inline-flex min-h-12 items-center font-bold text-action-texte underline underline-offset-4">
            Tout voir
          </Link>
        </p>
      )}
      {depart > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 text-courant text-encre-2">
          <span>{`La liste commence au ${depart + 1}e avis`}</span>
          <Link href={lienNouveau({ note: noteMin }, entreprise)} className="inline-flex min-h-12 items-center font-bold text-action-texte underline-offset-4 hover:underline">
            Revenir au début
          </Link>
        </p>
      )}
    </section>
  );
}
