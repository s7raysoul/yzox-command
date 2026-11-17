import { Sparkles } from "lucide-react";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";

// Écran 15 (lot 5) : les questions de l'IA, une par poste, chacune avec 2 à 4 réponses. Un toucher applique la quantité ou
// l'article ; « Je ne sais pas » écarte la question. Vue sans action du serveur : elle se rend aussi sans navigateur (test).

export type QuestionAffichee = { cle: string; rang: number; designation: string; texte: string; choix: string[] };

const PUCE = "min-h-12 rounded-full px-4 text-courant font-semibold disabled:opacity-50";

export function VueQuestions({ questions, enCours, onChoisir, onIgnorer }: { questions: QuestionAffichee[]; enCours: boolean; onChoisir: (cle: string, choix: number) => void; onIgnorer: (cle: string) => void }) {
  if (questions.length === 0) return null;
  return (
    <Carte titre={questions.length === 1 ? "L'IA a une question" : `L'IA a ${questions.length} questions`}>
      <ol className="flex flex-col">
        {questions.map((q, i) => (
          <li key={q.cle} className={cn("flex flex-col gap-2.5 px-[18px] py-3", i > 0 && "border-t border-filet")}>
            <p className="text-second text-encre-2">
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
    </Carte>
  );
}
