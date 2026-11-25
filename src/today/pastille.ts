import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { pourLeJournal } from "@/lib/journal";
import {
  garderNombresDeLaPastille,
  lireNombresDeLaPastille,
  lireNombresDeLaPastilleEnCache,
  lirePastille,
  pastilleAbsente,
  pastilleDuJour,
  type NombresDeLaPastille,
} from "./nombres-du-matin";
import { dayCountsDe } from "./plan";
import type { DayCounts } from "./types";

// La pastille de l'icône en une lecture lourde (fonction SQL pastille, migration 20261125100000), sans Next ni React : la mise
// en page l'appelle (getPastille, src/today/request.ts) « en dernier » dans la file. Avant : day_counts, puis chantiers_chiffres,
// puis parfois des pages de chantiers_page, l'une après l'autre. La règle du nombre ne change pas (pastilleDuJour).
//
//   - Sur l'écran Aujourd'hui, les décomptes viennent de la lecture de l'accueil (déjà faite) : pastille(p_decomptes => false),
//     et seulement si les nombres des avis ne sont pas gardés depuis moins d'une minute (le cache d'avant).
//   - Ailleurs : pastille() seule, qui rend aussi les décomptes de toutes les entreprises ; ses nombres des avis remplissent le
//     cache. Le cache n'y est pas servi : il faudrait de toute façon lire day_counts (une lecture lourde aussi), autant lire
//     des nombres frais.
//   - Si la base ne connaît pas la fonction (PGRST202, 42883 : code mis en ligne avant la migration), les lectures d'avant, une
//     fois, avec une ligne au journal du serveur. Toute autre erreur lève : rien n'est relu derrière une base qui ne répond pas
//     (l'icône garde son nombre d'avant).

type Client = SupabaseClient<Database>;

export type SourcesDeLaPastille = {
  client: Client;
  /** Un membre de l'équipe (un profil) : seul son calcul remplit le cache et en est servi. */
  membre: boolean;
  /** La requête est-elle celle de l'écran Aujourd'hui (les décomptes y sont déjà lus par l'accueil) ? */
  surLAccueil: boolean;
  /** Les décomptes de la page (getDayCounts) : sur l'écran Aujourd'hui, ceux de l'accueil ; ailleurs, seulement dans le repli. */
  decomptes: () => Promise<DayCounts>;
  maintenant?: Date;
};

function direLeRepli(erreur: unknown) {
  console.error("Pastille de l'icône : la base ne connaît pas la fonction pastille, lectures d'avant", pourLeJournal(erreur));
}

/** Le nombre posé sur l'icône (pastilleDuJour), en une lecture lourde au plus quand la base a la fonction pastille. */
export async function calculerPastille({ client, membre, surLAccueil, decomptes, maintenant = new Date() }: SourcesDeLaPastille): Promise<number> {
  const jour = todayZurich(maintenant);

  if (surLAccueil) {
    // Les décomptes d'abord : s'ils manquent (l'accueil a échoué), les nombres des avis ne sont pas lus non plus.
    const counts = await decomptes();
    const nombres = await lireNombresDeLaPastilleEnCache(client, {
      membre,
      maintenant,
      lire: async (): Promise<NombresDeLaPastille> => {
        try {
          return (await lirePastille(client, { jour, decomptes: false })).nombres;
        } catch (erreur) {
          if (!pastilleAbsente(erreur)) throw erreur;
          direLeRepli(erreur);
          return lireNombresDeLaPastille(client, maintenant);
        }
      },
    });
    return pastilleDuJour(counts.toutes ?? counts, nombres);
  }

  try {
    const l = await lirePastille(client, { jour, decomptes: true });
    // Gardés seulement une fois lus : une lecture manquée n'entre jamais dans le cache (le repli ci-dessous le consulte).
    garderNombresDeLaPastille(Promise.resolve(l.nombres), { membre, maintenant });
    return pastilleDuJour(dayCountsDe(l.dayCounts, null), l.nombres);
  } catch (erreur) {
    if (!pastilleAbsente(erreur)) throw erreur;
    direLeRepli(erreur);
    const counts = await decomptes();
    const nombres = await lireNombresDeLaPastilleEnCache(client, { membre, maintenant });
    return pastilleDuJour(counts.toutes ?? counts, nombres);
  }
}
