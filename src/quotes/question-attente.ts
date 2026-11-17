import { shortDate } from "@/lib/format";

// Une question du client qui attend sa réponse (module pur, pour les écrans v4) : tant qu'elle attend, le devis ne se dit
// pas « pas de réponse : à relancer » ; l'écran dit « Le client a posé une question le … : répondez-lui » et met « Répondre »
// en premier. La lecture par état rend la même chose pour les listes (LigneDevis.questionLe) ; etatDuDevis la prend en
// compte (questionEnAttente).

type Message = { kind: string; created_at: string; handled_at: string | null };

/** La plus ancienne question du client pas encore traitée, et combien attendent ; null s'il n'y en a aucune. */
export function questionQuiAttend(messages: readonly Message[] | null | undefined): { le: string; nombre: number } | null {
  const enAttente = (messages ?? []).filter((m) => m.kind === "question" && m.handled_at === null && m.created_at);
  if (enAttente.length === 0) return null;
  const le = enAttente.map((m) => m.created_at).sort()[0];
  return { le, nombre: enAttente.length };
}

/** « Le client a posé une question le 17 nov. : répondez-lui. » (plusieurs : « 2 questions du client attendent depuis le … »). */
export function phraseQuestionQuiAttend(q: { le: string; nombre: number }, jour: string): string {
  const quand = shortDate(q.le, jour) ?? "";
  return q.nombre > 1 ? `${q.nombre} questions du client attendent depuis le ${quand} : répondez-lui.` : `Le client a posé une question le ${quand} : répondez-lui.`;
}
