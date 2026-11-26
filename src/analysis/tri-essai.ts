// Une fausse base et une fausse IA pour les tests du tri (jamais importées par l'application) : la base imite
// analyse_reserver et analyse_rendre (mêmes règles que supabase/tests/reservation_du_tri.sql : un avis, une tâche au plus ; une
// tâche ne reçoit jamais un avis qu'elle tient), la vue projects_to_analyze et l'écriture des analyses ; l'IA répond à la place
// du service. Aucun appel réel, aucune base.
import type { DependancesDuTri } from "./analyze";

type Ligne = Record<string, unknown>;
type Erreur = { code: string; message: string };

export const avis = (n: number, source = "vd-camac") =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${String(i).padStart(3, "0")}`,
    source,
    source_ref: `r${i}`,
    // Du plus récent au plus ancien : p000 d'abord.
    published_on: new Date(Date.UTC(2026, 10, 25) - i * 86_400_000).toISOString().slice(0, 10),
  }));

const ordre = (a: Ligne, b: Ligne) => String(b.published_on).localeCompare(String(a.published_on)) || String(a.id).localeCompare(String(b.id));

/**
 * La fausse base. reponses : pour le n-ième appel à analyse_reserver (à partir de 1), une erreur à rendre à la place ;
 * toutes : la même erreur à chaque appel. rendreEnErreur : analyse_rendre échoue. compteEnErreur : le compte de la vue échoue.
 */
export function fausseBase(
  projets: Ligne[],
  { reponses = {} as Record<number, Erreur | undefined>, toutes = undefined as Erreur | undefined, rendreEnErreur = false, compteEnErreur = false } = {},
) {
  const analyses = new Map<string, Ligne>();
  const reservations = new Map<string, string>();
  const appels: { nom: string; args: Ligne }[] = [];
  const lecturesDeLaVue: string[] = [];
  let reserver = 0;
  const sansAnalyse = (sources?: unknown) =>
    projets.filter((p) => !analyses.has(String(p.id)) && (!Array.isArray(sources) || sources.includes(p.source))).sort(ordre);

  const client = {
    rpc: async (nom: string, args: Ligne) => {
      appels.push({ nom, args });
      await new Promise((r) => setImmediate(r));
      if (nom === "analyse_reserver") {
        reserver++;
        const erreur = toutes ?? reponses[reserver];
        if (erreur) return { data: null, error: erreur };
        const pris = sansAnalyse(args.p_sources)
          .filter((p) => !reservations.has(String(p.id)))
          .slice(0, Number(args.p_limite));
        for (const p of pris) reservations.set(String(p.id), String(args.p_tache));
        return { data: pris.map((p) => ({ ...p })), error: null };
      }
      if (nom === "analyse_rendre") {
        if (rendreEnErreur) return { data: null, error: { code: "XX000", message: "panne" } };
        let n = 0;
        for (const [id, tache] of [...reservations]) {
          if (tache === args.p_tache && (!Array.isArray(args.p_projets) || args.p_projets.includes(id))) {
            reservations.delete(id);
            n++;
          }
        }
        return { data: n, error: null };
      }
      throw new Error(`fonction inconnue : ${nom}`);
    },
    from(table: string) {
      let sources: unknown;
      let sauf: string[] = [];
      let max = Infinity;
      let tete = false;
      let ligne: Ligne | null = null;
      const b = {
        select: (_c?: string, o?: { head?: boolean }) => ((tete = Boolean(o?.head)), b),
        order: () => b,
        limit: (n: number) => ((max = n), b),
        in: (_k: string, v: unknown[]) => ((sources = v), b),
        // « id not in (a,b) », comme PostgREST le reçoit.
        not: (k: string, op: string, v: string) => {
          if (k !== "id" || op !== "in") throw new Error(`filtre inconnu : ${k} not ${op}`);
          sauf = v.replace(/[()]/g, "").split(",");
          return b;
        },
        upsert: (v: Ligne) => ((ligne = v), b),
        then: (resoudre: (x: unknown) => unknown) => {
          if (table === "project_analyses") {
            analyses.set(String(ligne!.project_id), ligne!);
            return Promise.resolve({ data: null, error: null }).then(resoudre);
          }
          if (table !== "projects_to_analyze") throw new Error(`table inconnue : ${table}`);
          const lignes = sansAnalyse(sources).filter((p) => !sauf.includes(String(p.id)));
          if (tete && compteEnErreur) return Promise.resolve({ data: null, error: { code: "57014", message: "délai dépassé" }, count: null }).then(resoudre);
          if (tete) return Promise.resolve({ data: null, error: null, count: lignes.length }).then(resoudre);
          lecturesDeLaVue.push(String(max));
          return Promise.resolve({ data: lignes.slice(0, max).map((p) => ({ ...p })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return { client, analyses, reservations, appels, lecturesDeLaVue, reservees: () => appels.filter((a) => a.nom === "analyse_reserver").map((a) => a.args.p_limite) };
}

/**
 * La fausse IA : note chaque avis envoyé, répond une analyse après un tour de boucle. echoue : une panne pour cet avis (rien
 * d'enregistré) ; refuse : un refus du modèle (enregistré avec son erreur, comme analyzeOne).
 */
export function fausseIA({ echoue, refuse, avant = () => {} }: { echoue?: (id: string) => boolean; refuse?: (id: string) => boolean; avant?: () => void } = {}) {
  const envoyes: string[] = [];
  const analyser: NonNullable<DependancesDuTri["analyser"]> = async (p) => {
    envoyes.push(p.id);
    avant();
    await new Promise((r) => setImmediate(r));
    if (echoue?.(p.id)) throw new Error("service indisponible");
    if (refuse?.(p.id)) return { error: "Analyse refusée par le modèle", usage: { input: 10, cacheWrite: 0, cacheRead: 0, output: 1 }, model: "claude-opus-5-5" };
    return {
      analysis: { summary: "Villa", work_type: "neuf", size: "moyen", is_relevant_work: true, trades: [] } as never,
      usage: { input: 10, cacheWrite: 0, cacheRead: 0, output: 5 },
      model: "claude-opus-5-5",
    };
  };
  return { envoyes, analyser };
}
