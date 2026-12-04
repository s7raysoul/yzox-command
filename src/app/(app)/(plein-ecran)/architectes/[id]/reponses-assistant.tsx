import { morceauxAvecLiens } from "@/architects/reponse-assistant";
import { longDate } from "@/lib/format";

export type ReponseAssistant = { id: string; texte: string; colle_le: string; par: string | null };

/**
 * Les réponses d'assistant collées sur la fiche (v4.13) : en texte brut (jamais du HTML), les adresses http(s) en liens qui
 * s'ouvrent à côté sans transmettre la page d'origine. La plus récente ouverte, les autres repliées.
 */
export function ReponsesAssistant({ reponses }: { reponses: ReponseAssistant[] }) {
  if (reponses.length === 0) return null;
  return (
    <div className="space-y-2 px-[18px] pb-3">
      {reponses.map((r, i) => (
        <details key={r.id} open={i === 0} className="rounded-tuile bg-carte-2 px-3 py-2">
          <summary className="cursor-pointer text-second font-semibold text-encre-2">
            Réponse de l&apos;assistant, collée le {longDate(r.colle_le)}
            {r.par ? ` par ${r.par}` : ""}
          </summary>
          <p className="mt-2 text-second whitespace-pre-wrap text-encre [overflow-wrap:anywhere]">
            {morceauxAvecLiens(r.texte).map((m, j) =>
              "lien" in m ? (
                <a key={j} href={m.lien} target="_blank" rel="noopener noreferrer" className="text-action-texte underline">
                  {m.lien}
                </a>
              ) : (
                <span key={j}>{m.texte}</span>
              ),
            )}
          </p>
        </details>
      ))}
    </div>
  );
}
