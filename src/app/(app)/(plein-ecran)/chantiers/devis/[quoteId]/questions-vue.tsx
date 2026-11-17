import { ChevronRight, Sparkles } from "lucide-react";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";

// Écran 15 (lot 5) : les questions de l'IA, une par poste, chacune avec 2 à 4 réponses. Un toucher applique la quantité ou
// l'article ; « Je ne sais pas » écarte la question. Vue sans action du serveur : elle se rend aussi sans navigateur (test).
// Sur la page du devis (écran 14), une carte courte après les postes (CarteQuestions) ; les questions s'ouvrent en panneau
// (VueQuestions sansCarte), pour que les postes restent la première chose lue.

export type QuestionAffichee = { cle: string; rang: number; designation: string; texte: string; choix: string[] };

const PUCE = "min-h-12 rounded-full px-4 text-courant font-semibold disabled:opacity-50";

export const titreQuestions = (n: number) => (n === 1 ? "L'IA a une question" : `L'IA a ${n} questions`);

export function VueQuestions({
  questions,
  enCours,
  onChoisir,
  onIgnorer,
  sansCarte = false,
}: {
  questions: QuestionAffichee[];
  enCours: boolean;
  onChoisir: (cle: string, choix: number) => void;
  onIgnorer: (cle: string) => void;
  /** Dans le panneau « Ce que l'IA a compris » : la liste seule, le panneau porte le titre. */
  sansCarte?: boolean;
}) {
  if (questions.length === 0) return null;
  const liste = (
    <ol className="flex flex-col">
      {questions.map((q, i) => (
        <li key={q.cle} className={cn("flex flex-col gap-2.5 py-3", !sansCarte && "px-[18px]", i > 0 && "border-t border-filet")}>
          <p className="line-clamp-2 text-second text-encre-2">
            Poste {q.rang} : <span className="font-semibold text-encre">{q.designation}</span>
          </p>
          <p className="flex items-start gap-2 text-courant font-semibold">
            <Sparkles aria-hidden className="mt-0.5 size-4 shrink-0 stroke-2" />
            {q.texte}
          </p>
          <div className="flex flex-wrap gap-2">
            {q.choix.slice(0, 4).map((c, j) => (
              <button key={j} type="button" disabled={enCours} onClick={() => onChoisir(q.cle, j)} className={cn(PUCE, "bg-action-douce text-action-texte hover:brightness-95")}>
                {c}
              </button>
            ))}
            <button type="button" disabled={enCours} onClick={() => onIgnorer(q.cle)} className={cn(PUCE, "bg-carte-2 text-encre-2 hover:text-encre")}>
              Je ne sais pas
            </button>
          </div>
        </li>
      ))}
    </ol>
  );
  if (sansCarte) return liste;
  return <Carte titre={titreQuestions(questions.length)}>{liste}</Carte>;
}

/** La carte courte de la page (écran 14) : combien de questions, ce qu'elles changent, et le geste pour y répondre. */
export function CarteQuestions({ nombre, plans, onOuvrir }: { nombre: number; plans: string[]; onOuvrir: () => void }) {
  if (nombre === 0) return null;
  const lu = plans.length === 1 ? `Elle a lu « ${plans[0]} ».` : plans.length > 1 ? `Elle a lu ${plans.length} plans.` : null;
  return (
    <Carte as="div" className="py-0">
      <button type="button" onClick={onOuvrir} className="flex min-h-16 w-full items-center gap-3.5 rounded-carte px-[18px] py-3.5 text-left hover:bg-carte-2/60">
        <Sparkles aria-hidden className="size-[22px] shrink-0 stroke-2 text-encre-2" />
        <span className="min-w-0 flex-1">
          <span className="block text-titre-carte font-bold">{titreQuestions(nombre)}</span>
          <span className="mt-0.5 block text-second text-encre-2">
            {lu ? `${lu} ` : ""}
            {nombre === 1 ? "Une réponse de vous, et le poste est juste." : "Une réponse de vous à chacune, et les postes sont justes."}
          </span>
        </span>
        <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-full bg-presse-fond text-second font-bold text-presse">
          {nombre}
        </span>
        <ChevronRight aria-hidden className="size-5 shrink-0 stroke-2 text-encre-2" />
      </button>
    </Carte>
  );
}
