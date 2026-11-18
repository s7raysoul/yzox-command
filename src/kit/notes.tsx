import { Fragment } from "react";
import { cn } from "./cn";

// Les notes du lot 13 (« tout montrer, trié par note ») : rien n'est caché, chaque avis porte la note de chaque entreprise,
// le patron décide. Barème : 5 métier sûr ou lot officiel, 4 probable, 3 possible, 2 métier voisin, 1 bâtiment sans le
// métier ou appel d'offres pour un autre lot, 0 rien. La note se lit toujours en chiffres (« 4/5 »), jamais par la seule
// couleur ; la couleur ne fait que la souligner (4 et 5 en vert, 3 neutre, 2 et moins en gris).

export type NoteVue = { entreprise: string; nomCourt: string; note: number | null; raison: string | null };

/** Ton d'une note : forte (4, 5), possible (3), faible (0 à 2), absente. */
export function tonNote(note: number | null): "forte" | "possible" | "faible" | "absente" {
  if (note === null) return "absente";
  return note >= 4 ? "forte" : note === 3 ? "possible" : "faible";
}

const TONS: Record<ReturnType<typeof tonNote>, string> = {
  forte: "bg-action-douce text-action-texte",
  possible: "bg-carte-2 text-encre",
  faible: "bg-carte-2 text-encre-2",
  absente: "bg-carte-2 text-encre-2",
};

/** « 4/5 » dans une pastille ; « pas notée » si la note manque. */
export function NoteChiffre({ note, className }: { note: number | null; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-second font-bold tabular-nums whitespace-nowrap", TONS[tonNote(note)], className)}>
      {note === null ? "pas notée" : `${note}/5`}
      {note !== null && <span className="sr-only"> (note sur 5)</span>}
    </span>
  );
}

/** Les mieux notées d'abord (la note, puis l'ordre des noms), sans les entreprises absentes de la note. */
export function notesTriees<T extends NoteVue>(notes: readonly T[]): T[] {
  return [...notes].sort((a, b) => (b.note ?? -1) - (a.note ?? -1) || a.nomCourt.localeCompare(b.nomCourt, "fr"));
}

/**
 * « Toutes » : les entreprises notées 3 ou plus, au plus trois (« Chauffage 5 · Plâtrerie 4 »), puis « +N » pour les autres
 * notées 3 ou plus ; si aucune ne l'est, on le dit sobrement.
 */
export function resumeNotes(notes: readonly NoteVue[], max = 3): { montrees: NoteVue[]; autres: number; aucune: boolean; faibles: boolean } {
  const triees = notesTriees(notes);
  const retenues = triees.filter((n) => (n.note ?? -1) >= 3);
  // Aucune notée 3 ou plus : les meilleures notes quand même (« Menuiserie 2/5 · Plâtrerie 1/5 »), en gris ; jamais une ligne
  // sans note visible (seules celles pas encore notées se disent « Pas encore notées »).
  if (retenues.length === 0) {
    const notees = triees.filter((n) => n.note !== null);
    return { montrees: notees.slice(0, max), autres: Math.max(0, notees.length - max), aucune: notees.length === 0, faibles: notees.length > 0 };
  }
  return { montrees: retenues.slice(0, max), autres: Math.max(0, retenues.length - max), aucune: false, faibles: false };
}

const TONS_TEXTE: Record<ReturnType<typeof tonNote>, string> = {
  forte: "text-action-texte",
  possible: "text-encre",
  faible: "text-encre-2",
  absente: "text-encre-2",
};

/**
 * Le résumé des notes d'un avis pour toutes les entreprises, sur une ligne de liste. Pastilles (décision du patron du
 * 16.11.2026) : « Chauffage 5/5 » puis « +N », sur une seule ligne, jamais empilées : une pastille au téléphone (la place à
 * côté de ✕ ✓ n'en tient pas deux), deux dès 640 px.
 */
export function ResumeNotes({ notes, max, forme = RESUME_PAR_DEFAUT }: { notes: readonly NoteVue[]; max?: number; forme?: "texte" | "pastilles" }) {
  const plafond = max ?? (forme === "pastilles" ? 2 : 3);
  const { montrees, autres, aucune } = resumeNotes(notes, plafond);
  if (notes.length === 0) return null;
  if (aucune) return <span className="font-semibold text-encre-2">Pas encore notées</span>;
  if (forme === "pastilles") {
    const plusTelephone = autres + Math.max(0, montrees.length - 1);
    return (
      <span className="inline-flex max-w-full min-w-0 flex-nowrap items-center gap-x-2.5 overflow-hidden">
        {montrees.map((n, i) => (
          <span key={n.entreprise} className={cn("min-w-0 items-center gap-1 whitespace-nowrap", i === 0 ? "inline-flex" : "hidden sm:inline-flex")}>
            <span className="min-w-0 truncate">{n.nomCourt}</span>
            <NoteChiffre note={n.note} />
          </span>
        ))}
        {plusTelephone > 0 && <span className="shrink-0 whitespace-nowrap text-encre-2 sm:hidden">{`+${plusTelephone}`}</span>}
        {autres > 0 && <span className="hidden shrink-0 whitespace-nowrap text-encre-2 sm:inline">{`+${autres}`}</span>}
        {(plusTelephone > 0 || autres > 0) && <span className="sr-only">{` autres entreprises notées`}</span>}
      </span>
    );
  }
  // « Chauffage 5 · Plâtrerie 4 · +2 » : du texte qui passe à la ligne entre les entreprises, la note en gras et en couleur.
  return (
    <span>
      {montrees.map((n, i) => (
        <Fragment key={n.entreprise}>
          {i > 0 && <span className="text-encre-2">{" · "}</span>}
          <span className="whitespace-nowrap">
            {n.nomCourt} <b className={cn("font-extrabold tabular-nums", TONS_TEXTE[tonNote(n.note)])}>{n.note ?? "–"}</b>
            <span className="sr-only">{n.note === null ? " (pas notée)" : " sur 5"}</span>
          </span>
        </Fragment>
      ))}
      {autres > 0 && (
        <span className="whitespace-nowrap text-encre-2">
          {` · +${autres}`}
          <span className="sr-only">{` autre${autres > 1 ? "s" : ""}`}</span>
        </span>
      )}
    </span>
  );
}

/** La forme du résumé sur les lignes : « pastilles », choisie par le patron le 16.11.2026 (l'autre dessin, « texte », reste). */
export const RESUME_PAR_DEFAUT: "texte" | "pastilles" = "pastilles";

/** La note de l'entreprise choisie, à côté de ✕ ✓ (sa raison se lit sur toute la largeur, au-dessus : couperAuMot). */
export function NoteChoisie({ note }: { note: NoteVue | null }) {
  if (!note) return null;
  return <NoteChiffre note={note.note} />;
}

/** Longueur d'une raison sur une ligne de liste : deux lignes entières au téléphone (390 px). */
export const RAISON_MAX = 90;

/**
 * Un texte coupé entre deux mots, jamais au milieu d'un mot (« … en pierre… », pas « … en pierre naturell… ») : au plus max
 * caractères, ponctuation de fin ôtée avant les points de suite.
 */
export function couperAuMot(texte: string, max = RAISON_MAX): string {
  const t = texte.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const coupe = t.slice(0, max + 1);
  const espace = coupe.lastIndexOf(" ");
  const debut = (espace > max / 2 ? coupe.slice(0, espace) : t.slice(0, max)).replace(/[\s,;:.·-]+$/, "");
  return `${debut}…`;
}
