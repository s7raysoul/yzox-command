// Un faux client de la base pour les essais de la recherche des coordonnées (jamais importé par l'application) : des tables en
// mémoire, les filtres simples (eq, is, in, not.is, limit), insert et update notés, et les fonctions de la base simulées
// avec leurs règles (coordonnees_reserver, coordonnees_reserver_session, coordonnees_reserver_sans_ia, coordonnees_solder,
// coordonnees_budget, coordonnees_a_chercher), et l'insertion des propositions (20261213100000 : une même coordonnée une
// fois, rien pour une fiche « ne plus contacter » ni pour une sorte que la fiche a déjà). Aucun appel réseau.

type Ligne = Record<string, unknown>;

export type FauxClient = {
  client: never;
  tables: Record<string, Ligne[]>;
  /** Le plafond du mois (dollars) ; le dépensé est la somme du registre. */
  budget: { usd: number };
  /** Lectures du plafond faites. */
  lecturesDuBudget: () => number;
  /** Refus d'une écriture (table, valeurs) ; null : acceptée. */
  refuser: (table: string, valeurs: Ligne) => { code: string; message: string } | null;
  /** Refus d'une fonction de la base (nom, paramètres) ; null : elle répond normalement. */
  refuserRpc: (nom: string, args: Record<string, unknown>) => { code: string; message: string } | null;
};

export function fauxClient(tables: Record<string, Ligne[]>, { budgetUsd = 5, fileTotal }: { budgetUsd?: number; fileTotal?: number } = {}): FauxClient {
  let lectures = 0;
  const etat: FauxClient = {
    client: undefined as never,
    tables,
    budget: { usd: budgetUsd },
    lecturesDuBudget: () => lectures,
    refuser: () => null,
    refuserRpc: () => null,
  };
  tables.architectes_recherches ??= [];
  const client = {
    rpc: async (nom: string, args: Record<string, unknown> = {}) => {
      const registre = tables.architectes_recherches;
      // Au millionième, comme les montants numeric(10, 6) de la base (pas d'écart de calcul en virgule flottante).
      const depense = () => Math.round(registre.reduce((s, r) => s + Number(r.cout_usd ?? 0), 0) * 1e6) / 1e6;
      const enCours = () => registre.filter((r) => r.etat === "en_cours");
      if (nom === "coordonnees_budget") {
        lectures++;
        return {
          data: {
            budget_usd: etat.budget.usd,
            depense_usd: depense(),
            reste_usd: Math.max(0, etat.budget.usd - depense()),
            // 20261212100000 : les recherches « session » à part.
            recherches: registre.filter((r) => r.declenchee_par !== "session" && r.declenchee_par !== "sans_ia").length,
            recherches_session: registre.filter((r) => r.declenchee_par === "session").length,
            recherches_sans_ia: registre.filter((r) => r.declenchee_par === "sans_ia").length,
            en_cours: enCours().filter((r) => r.declenchee_par !== "session").length,
            en_cours_usd: enCours().filter((r) => r.declenchee_par !== "session").reduce((s, r) => s + Number(r.cout_usd), 0),
          },
          error: null,
        };
      }
      if (nom === "coordonnees_reserver") {
        // Les règles de la base (20261209100000), d'un seul tenant (le verrou de la base : ici, aucune attente au milieu).
        const refusForce = etat.refuserRpc(nom, args);
        if (refusForce) return { data: null, error: refusForce };
        const fiche = (tables.architects ?? []).find((a) => a.id === args.p_fiche);
        if (!fiche) return { data: null, error: { code: "P0002", message: "Fiche introuvable." } };
        const reste = Math.round(Math.max(0, etat.budget.usd - depense()) * 1e6) / 1e6;
        const cout = Number(args.p_cout_au_pire);
        const raison = fiche.ne_plus_contacter
          ? "ne_plus_contacter"
          : enCours().some((r) => r.architect_id === fiche.id)
            ? "deja_en_cours"
            : etat.budget.usd <= 0
              ? "plafond_a_zero"
              : reste < cout
                ? "plafond_atteint"
                : null;
        const messages: Record<string, string> = {
          ne_plus_contacter: "Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées.",
          deja_en_cours: "Une recherche est déjà en cours pour cette fiche.",
          plafond_a_zero: "Le plafond de la recherche des coordonnées est à 0 $ : rien ne part.",
          plafond_atteint: "Le plafond du mois ne couvre pas une recherche de plus.",
        };
        if (raison) return { data: { accorde: false, raison, message: messages[raison], recherche_id: null, budget_usd: etat.budget.usd, reste_usd: reste }, error: null };
        const id = `r${registre.length + 1}`;
        registre.push({
          id,
          architect_id: fiche.id,
          declenchee_par: args.p_declenchee_par,
          demande: args.p_demande,
          etat: "en_cours",
          resultat: null,
          cout_usd: cout,
          cout_reserve_usd: cout,
          modele: args.p_modele,
          cherche_le: new Date().toISOString(),
        });
        return { data: { accorde: true, raison: null, message: "Recherche réservée.", recherche_id: id, reste_usd: reste - cout }, error: null };
      }
      if (nom === "coordonnees_reserver_sans_ia") {
        // Les règles de la base (20261213100000) : coût 0, hors plafond ; « ne plus contacter » et « déjà en cours » gardés.
        const refusForce = etat.refuserRpc(nom, args);
        if (refusForce) return { data: null, error: refusForce };
        const fiche = (tables.architects ?? []).find((a) => a.id === args.p_fiche);
        if (!fiche) return { data: null, error: { code: "P0002", message: "Fiche introuvable." } };
        const raison = fiche.ne_plus_contacter ? "ne_plus_contacter" : enCours().some((r) => r.architect_id === fiche.id) ? "deja_en_cours" : null;
        if (raison)
          return {
            data: { accorde: false, raison, message: raison === "ne_plus_contacter" ? "Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées." : "Une recherche est déjà en cours pour cette fiche.", recherche_id: null },
            error: null,
          };
        const id = `r${registre.length + 1}`;
        registre.push({ id, architect_id: fiche.id, declenchee_par: "sans_ia", demande: args.p_demande, etat: "en_cours", resultat: null, cout_usd: 0, cout_reserve_usd: 0, modele: "adresse du site (sans IA)", cherche_le: new Date().toISOString() });
        return { data: { accorde: true, raison: null, message: "Recherche réservée (sans IA, sans coût).", recherche_id: id }, error: null };
      }
      if (nom === "coordonnees_reserver_session") {
        // Les règles de la base (20261212100000) : coût 0, hors plafond ; « ne plus contacter » et « déjà en cours » gardés.
        const refusForce = etat.refuserRpc(nom, args);
        if (refusForce) return { data: null, error: refusForce };
        const fiche = (tables.architects ?? []).find((a) => a.id === args.p_fiche);
        if (!fiche) return { data: null, error: { code: "P0002", message: "Fiche introuvable." } };
        const raison = fiche.ne_plus_contacter ? "ne_plus_contacter" : enCours().some((r) => r.architect_id === fiche.id) ? "deja_en_cours" : null;
        if (raison)
          return {
            data: { accorde: false, raison, message: raison === "ne_plus_contacter" ? "Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées." : "Une recherche est déjà en cours pour cette fiche.", recherche_id: null },
            error: null,
          };
        const id = `r${registre.length + 1}`;
        registre.push({ id, architect_id: fiche.id, declenchee_par: "session", demande: args.p_demande, etat: "en_cours", resultat: null, cout_usd: 0, cout_reserve_usd: 0, modele: "session de travail", cherche_le: new Date().toISOString() });
        return { data: { accorde: true, raison: null, message: "Recherche réservée (session de travail, sans coût).", recherche_id: id }, error: null };
      }
      if (nom === "coordonnees_solder") {
        const refusForce = etat.refuserRpc(nom, args);
        if (refusForce) return { data: null, error: refusForce };
        const ligne = registre.find((r) => r.id === args.p_recherche);
        if (!ligne) return { data: null, error: { code: "P0002", message: "Recherche introuvable." } };
        if (ligne.etat !== "en_cours") return { data: null, error: { code: "55000", message: "Cette recherche est déjà soldée." } };
        if ((args.p_resultat === "echec") !== Boolean(String(args.p_erreur ?? "").trim())) return { data: null, error: { code: "22023", message: "erreur" } };
        if ((ligne.declenchee_par === "session" || ligne.declenchee_par === "sans_ia") && (Number(args.p_cout_usd) !== 0 || Number(args.p_jetons_entree ?? 0) !== 0 || Number(args.p_jetons_sortie ?? 0) !== 0))
          return { data: null, error: { code: "22023", message: "Une recherche depuis la session de travail ne coûte rien : coût 0, aucun jeton." } };
        Object.assign(ligne, {
          etat: "solde",
          resultat: args.p_resultat,
          cout_usd: Number(args.p_cout_usd),
          jetons_entree: args.p_jetons_entree ?? 0,
          jetons_sortie: args.p_jetons_sortie ?? 0,
          recherches_web: args.p_recherches_web ?? 0,
          modele: args.p_modele ?? ligne.modele,
          erreur: args.p_erreur ?? null,
          email_trouve: args.p_email_trouve ?? false,
          telephone_trouve: args.p_telephone_trouve ?? false,
          site_trouve: args.p_site_trouve ?? false,
          motifs: args.p_motifs ?? null,
        });
        return { data: { solde: true }, error: null };
      }
      if (nom === "coordonnees_a_chercher") {
        const fiches = (tables.architects ?? [])
          .filter((a) => (a.email == null || a.phone == null) && !a.ne_plus_contacter && a.email_checked_at == null && !enCours().some((r) => r.architect_id === a.id))
          .map((a) => ({ id: a.id, name: a.name, nature: a.nature ?? null, manque: [a.email == null ? "email" : null, a.phone == null ? "telephone" : null].filter(Boolean), rang: "activite", lettres_en_attente: 0, origine: a.origine ?? "avis", chantiers: (tables.projects ?? []).filter((p) => p.architect_id === a.id).length }));
        return { data: { total: fileTotal ?? fiches.length, fiches: fiches.slice(0, Number(args.p_limite ?? 30)) }, error: null };
      }
      throw new Error(`fonction non simulée : ${nom}`);
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      let insertion: Ligne | null = null;
      let enPaquet: Ligne[] | null = null;
      let limite = Number.POSITIVE_INFINITY;
      const lignes = () => (tables[table] ??= []);
      const vises = () => lignes().filter((l) => filtres.every((f) => f(l))).slice(0, limite);
      const resultat = () => {
        if (enPaquet) {
          // L'insertion des propositions « on conflict do nothing » (20261213100000), avec le déclencheur de la base.
          const creees: Ligne[] = [];
          for (const v of enPaquet) {
            const refus = etat.refuser(table, v);
            if (refus) return { data: null, error: refus };
            const f = (tables.architects ?? []).find((a) => a.id === v.architect_id);
            const champ = v.sorte === "email" ? "email" : v.sorte === "telephone" ? "phone" : "website";
            if (!f || f.ne_plus_contacter || f[champ] != null) continue;
            const cle = String(v.sorte === "telephone" ? String(v.valeur).replace(/\D/g, "") : String(v.valeur).toLowerCase());
            if (lignes().some((l) => l.architect_id === v.architect_id && l.sorte === v.sorte && l.valeur_cle === cle)) continue;
            const l = { id: `p${lignes().length + 1}`, etat: "a_verifier", ...v, valeur_cle: cle };
            lignes().push(l);
            creees.push({ id: l.id });
          }
          return { data: creees, error: null };
        }
        if (insertion) {
          const refus = etat.refuser(table, insertion);
          if (refus) return { data: null, error: refus };
          lignes().push({ id: `r${lignes().length + 1}`, ...insertion });
          return { data: null, error: null };
        }
        if (valeurs) {
          const refus = etat.refuser(table, valeurs);
          if (refus) return { data: null, error: refus };
          const v = vises();
          for (const l of v) Object.assign(l, valeurs);
          return { data: v.map((l) => ({ ...l })), error: null };
        }
        return { data: vises().map((l) => ({ ...l })), error: null };
      };
      const b = {
        select: () => b,
        order: () => b,
        range: () => b,
        limit: (n: number) => ((limite = n), b),
        insert: (v: Ligne) => ((insertion = v), b),
        upsert: (v: Ligne | Ligne[]) => ((enPaquet = Array.isArray(v) ? v : [v]), b),
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        not: (k: string, op: string, v: unknown) => (filtres.push((l) => (op === "is" && v === null ? l[k] != null : true)), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) !== v), b),
        gt: () => b,
        gte: (k: string, v: unknown) => (filtres.push((l) => l[k] != null && String(l[k]) >= String(v)), b),
        lt: () => b,
        or: () => b,
        maybeSingle: async () => {
          const r = resultat();
          return { data: r.data?.[0] ?? null, error: r.error };
        },
        then: (ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(resultat()).then(ok, ko),
      };
      return b;
    },
  };
  etat.client = client as never;
  return etat;
}
