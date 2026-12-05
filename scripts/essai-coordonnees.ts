// L'essai payant de la recherche des coordonnées des architectes (accordé par le patron le 4.12.2026 : 30 fiches, 5 dollars au
// plus), sur la BASE LOCALE seulement. Lancé par l'orchestrateur, jamais par un essai automatique.
//
// v4.13 : À BLANC PAR DÉFAUT ; l'essai payant ne part qu'avec --pour-de-vrai, sous un plafond local de 3 $ au plus. Chaque
// fiche passe d'abord par l'étape sans IA (adresse évidente du site, gratuite) : celles trouvées ainsi ne coûtent rien et sont
// comptées à part (« sans_ia » au registre).
// Usage : pnpm essai:coordonnees                    → à blanc : les fiches qui seraient cherchées et le coût au pire, sans rien appeler
//         pnpm essai:coordonnees --pour-de-vrai     → 30 fiches de la file, « essai » au registre (payant)
//         pnpm essai:coordonnees --pour-de-vrai --nombre 10 → 10 fiches
//         pnpm essai:coordonnees --complete [--pour-de-vrai] [--nombre 2] → la recherche complète (« Tout chercher sur ce bureau »)
//                                                    sur 2 bureaux (3 au plus), une à la fois ; le vrai coût de chacune, lu au registre
//
// Le plafond est celui de la base locale (coordonnees_budget) : à 0, l'essai refuse de partir. Pour l'essai accordé, le régler
// d'abord à 3 dollars au plus (v4.13) dans les Réglages locaux (administrateur), ou : select public.regler_budget_coordonnees(3, '<id admin>');
// avec la clé de service. Le plafond de l'essai est contrôlé AVANT chaque recherche : chacune réserve son coût au pire sur
// le plafond (coordonnees_reserver) et ne part que s'il reste de quoi la couvrir ; son coût réel est une RÉSERVE, pas une
// borne dure (la taille de ce que rendent la recherche web et les pages n'est pas bornée par le service) : la dernière
// recherche peut dépasser sa réserve, et le registre dit alors le vrai coût. La recherche complète (--complete) relit le
// reste avant chaque bureau et s'arrête s'il ne couvre pas une réserve entière.
//
// La fin imprime un tableau SANS NOM de bureau ni de personne : cherchées, e-mails, téléphones, rien, échecs, coût, part
// trouvée, niveaux de confiance, types de page source.
import { chercherLaFile, fileDesCoordonnees, sansCollectivites } from "@/architects/job";
import { EchecPaye, MODELE, coutAuPire, type ResultatRecherche } from "@/architects/coordonnees";
import { chercherToutSurLeBureau, coutAuPireComplet } from "@/architects/dossier";
import { phraseRechercheUneFiche } from "@/architects/phrases";
import { lireBudget } from "@/architects/plafond";
import { createAdminClient } from "@/lib/supabase/admin";
import { enTacheDeFond } from "@/lib/supabase/base-occupee-reprise";

const args = process.argv.slice(2);
// À blanc sauf --pour-de-vrai (--a-blanc reste accepté).
const aBlanc = !args.includes("--pour-de-vrai") || args.includes("--a-blanc");
const iNombre = args.indexOf("--nombre");
const complete = args.includes("--complete");
const nombre = iNombre >= 0 ? Number(args[iNombre + 1]) : complete ? 2 : 30;

const usd = (n: number) => `${n.toFixed(4)} $`;
/** Le plafond dur de l'essai (v4.13, à faire accorder par le patron) : l'essai refuse un plafond local plus haut. */
const PLAFOND_ACCORDE_USD = 3;
const mediane = (v: number[]) => {
  if (v.length === 0) return 0;
  const t = [...v].sort((a, b) => a - b);
  return t.length % 2 ? t[(t.length - 1) / 2] : (t[t.length / 2 - 1] + t[t.length / 2]) / 2;
};
const pct = (n: number, sur: number) => (sur > 0 ? `${Math.round((100 * n) / sur)} %` : "—");

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Les réservations de cet essai restées « en cours » (une coupure, un solde impossible) : soldées en « echec » à leur coût
 * réservé (le coût au pire : prudent). Une recherche encore en vol qui soldera ensuite reçoit « déjà soldée », un succès.
 * Rend combien ont été soldées ainsi.
 */
async function solderLesRestes(admin: Admin, debutEssai: string, declencheur: "essai" | "complete" = "essai"): Promise<number> {
  const { data } = await admin
    .from("architectes_recherches")
    .select("id, cout_reserve_usd")
    .eq("declenchee_par", declencheur)
    .eq("etat", "en_cours")
    .gte("cherche_le", debutEssai);
  let n = 0;
  for (const l of data ?? []) {
    const { error } = await admin.rpc("coordonnees_solder", {
      p_recherche: l.id,
      p_resultat: "echec",
      p_cout_usd: Number(l.cout_reserve_usd ?? 0),
      p_erreur: "Essai interrompu : soldé au coût réservé.",
    });
    if (!error) n++;
  }
  return n;
}

/** Les pages ouvertes par l'IA (outil de lecture de page), d'après les résultats. */
function abouties0(resultats: (ResultatRecherche | { erreur: string; coutUsd: number })[]): number {
  return resultats.reduce((t, r) => t + ("erreur" in r ? 0 : (r.essais?.ia?.pages ?? 0)), 0);
}

async function main() {
  if (!Number.isInteger(nombre) || nombre < 1 || nombre > 200) throw new Error("--nombre : de 1 à 200.");
  if (complete && nombre > 3) throw new Error("--complete : 3 bureaux au plus.");
  // La base locale seulement : jamais la production (CLAUDE.md, règle 3).
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url)) throw new Error("Cet essai ne tourne que sur la base locale (NEXT_PUBLIC_SUPABASE_URL doit être 127.0.0.1 ou localhost).");
  const admin = createAdminClient();

  const budget = await lireBudget(admin);
  if (!budget) throw new Error("Le plafond local n'a pas pu être lu (migration 20261208100000 appliquée ?).");
  const pire = complete ? coutAuPireComplet() : coutAuPire();
  const { total, fiches } = await fileDesCoordonnees(admin, Math.min(500, nombre + 100));
  const { gardees, ecartees } = sansCollectivites(fiches);
  const choisies = gardees.slice(0, nombre);

  console.log(`Modèle : ${MODELE} ; coût au pire d'une recherche : ${usd(pire)}`);
  console.log(`Plafond local : ${usd(budget.budget_usd)} ; dépensé ce mois : ${usd(budget.depense_usd)} ; reste : ${usd(budget.reste_usd)}`);
  console.log(`File : ${total} fiches en attente ; ${ecartees} collectivités écartées dans les ${fiches.length} lues ; ${choisies.length} choisies.`);

  if (aBlanc) {
    console.log("\nÀ blanc : rien n'est appelé. Les fiches qui seraient cherchées (le nom seulement pour un bureau) :");
    console.table(
      choisies.map((f, i) => ({
        "#": i + 1,
        nature: f.nature ?? "inconnue",
        fiche: f.nature === "bureau" ? f.name : "(nom masqué)",
        manque: f.manque.join(" + "),
        rang: f.rang,
        lettres: f.lettres_en_attente,
      })),
    );
    const auPire = choisies.length * pire;
    console.log(`Coût au pire de ces ${choisies.length} recherches : ${usd(auPire)}.`);
    if (budget.budget_usd <= 0) console.log("Plafond local à 0 $ : l'essai réel refuserait de partir. Réglez-le d'abord (3 $ au plus pour cet essai).");
    else if (budget.reste_usd > PLAFOND_ACCORDE_USD) console.log(`Reste du plafond local au-dessus des ${PLAFOND_ACCORDE_USD} $ accordés : l'essai réel refuserait de partir.`);
    else if (auPire > budget.reste_usd) {
      console.log(
        `Le reste du plafond (${usd(budget.reste_usd)}) ne couvre pas tout au pire : chaque recherche ne part que si le reste couvre encore ${usd(pire)} ; ` +
          `au pire ${Math.floor(budget.reste_usd / pire)} recherches, davantage si elles coûtent moins (leur coût réel est retiré du reste).`,
      );
    }
    return;
  }

  if (budget.budget_usd <= 0) throw new Error("Le plafond local est à 0 $ : l'essai ne part pas. Réglez-le d'abord (3 $ au plus pour cet essai).");
  // Ce qui compte est ce qui peut encore être dépensé : le RESTE du plafond (la base locale peut déjà porter la dépense d'un essai du même mois).
  if (budget.reste_usd > PLAFOND_ACCORDE_USD) throw new Error(`Le reste du plafond local (${usd(budget.reste_usd)}) dépasse les ${PLAFOND_ACCORDE_USD} $ accordés pour l'essai : l'essai ne part pas.`);
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY manque dans .env.local.");

  const debutEssai = new Date().toISOString();
  // Ctrl-C, arrêt demandé (SIGTERM) ou terminal fermé (SIGHUP) : les réservations de l'essai restées en cours sont soldées
  // au coût réservé avant de quitter (une seule fois, même si plusieurs signaux arrivent).
  let interrompu = false;
  const interrompre = (signal: NodeJS.Signals, code: number) => () => {
    if (interrompu) return;
    interrompu = true;
    console.log(`\nInterruption (${signal}) : les réservations restées en cours sont soldées au coût réservé…`);
    solderLesRestes(admin, debutEssai, complete ? "complete" : "essai")
      .then((n) => console.log(`${n} réservation${n > 1 ? "s" : ""} soldée${n > 1 ? "s" : ""} au coût réservé.`))
      .finally(() => process.exit(code));
  };
  process.once("SIGINT", interrompre("SIGINT", 130));
  process.once("SIGTERM", interrompre("SIGTERM", 143));
  process.once("SIGHUP", interrompre("SIGHUP", 129));
  if (complete) return essaiComplet(admin, choisies.filter((f) => f.nature === "bureau").map((f) => f.id), debutEssai, pire);

  const natureDe = new Map(choisies.map((f) => [f.id, f.nature ?? "inconnue"]));
  const coordonneesGardees: { nature: string; sorte: string; confiance: string; type: string; domaine: string }[] = [];
  const resultats: (ResultatRecherche | { erreur: string; coutUsd: number })[] = [];
  const bilan = await chercherLaFile(
    admin,
    choisies.map((f) => f.id),
    {
      declencheePar: "essai",
      // Pas de coupure d'hébergeur ici : le plafond seul arrête l'essai (une heure au plus).
      dernierDepart: Date.now() + 60 * 60_000,
      surResultat: (id, r) => {
        resultats.push(r);
        if (!("erreur" in r) && !r.skipped) {
          for (const [sorte, src] of [["e-mail", r.sources?.email], ["téléphone", r.sources?.telephone]] as const) {
            if (src) coordonneesGardees.push({ nature: natureDe.get(id) ?? "inconnue", sorte, confiance: src.confiance, type: src.type, domaine: src.domaine ?? "?" });
          }
        }
        const n = resultats.length;
        const quoi = "erreur" in r ? `échec (${r.erreur}) — ${usd(r.coutUsd)}` : r.skipped ? `pas cherchée : ${r.skipped}` : `${r.resultat} — ${usd(r.coutUsd)}`;
        console.log(`  ${n}. ${quoi}`);
      },
    },
  );
  const restes = await solderLesRestes(admin, debutEssai);
  console.log(`Réservations restées en cours, soldées au coût réservé : ${restes}.`);
  // Le registre de cet essai (échecs compris) : jetons, coûts, modèle servi.
  const { data: lignes } = await admin
    .from("architectes_recherches")
    .select("jetons_entree, cout_usd, modele, etat, resultat, email_trouve, telephone_trouve, recherches_web")
    .eq("declenchee_par", "essai")
    .gte("cherche_le", debutEssai);
  const registre = lignes ?? [];
  // Les fiches trouvées sans IA (étape gratuite) pendant l'essai : comptées à part, à 0 $.
  const { count: sansIA } = await admin.from("architectes_recherches").select("id", { count: "exact", head: true }).eq("declenchee_par", "sans_ia").gte("cherche_le", debutEssai);
  const pagesIA = abouties0(resultats);
  const jetons = registre.map((l) => Number(l.jetons_entree));

  const abouties = resultats.filter((r): r is ResultatRecherche => !("erreur" in r) && !r.skipped);
  const confiance: Record<string, number> = {};
  const types: Record<string, number> = {};
  for (const r of abouties) {
    for (const s of [r.sources?.email, r.sources?.telephone]) {
      if (!s) continue;
      confiance[s.confiance] = (confiance[s.confiance] ?? 0) + 1;
      const t = ({ site_du_bureau: "site du bureau", site_non_confirme: "site du bureau non confirmé", annuaire_professionnel: "annuaire professionnel", autre: "autre" } as Record<string, string>)[s.type] ?? s.type;
      types[t] = (types[t] ?? 0) + 1;
    }
  }
  const apres = await lireBudget(admin);
  // Le bilan est CELUI DU REGISTRE (relu ici) : un solde « déjà soldée » (d'office par la base) garde le coût réservé, que
  // le registre dit et que le résultat de la recherche ne sait pas.
  const n = registre.length;
  const coutRegistre = registre.reduce((t, l) => t + Number(l.cout_usd), 0);
  const avec = (pred: (l: (typeof registre)[number]) => boolean) => registre.filter(pred).length;
  // Un autre modèle : pas le nom demandé, ni ce nom suivi d'une date (« claude-sonnet-5-5-20261101 » est le même modèle).
  const autreModele = (m: string | null) => Boolean(m) && m !== MODELE && !m!.startsWith(`${MODELE}-`);
  console.log("\nBilan de l'essai, lu au registre (aucun nom) :");
  console.table({
    "fiches cherchées": n,
    "e-mails trouvés": avec((l) => l.email_trouve),
    "téléphones trouvés": avec((l) => l.telephone_trouve),
    "rien trouvé": avec((l) => l.resultat === "rien"),
    "échecs": avec((l) => l.resultat === "echec"),
    "recherches web": registre.reduce((t, l) => t + Number(l.recherches_web), 0),
    "pages ouvertes par l'IA": pagesIA,
    "fiches trouvées sans IA (0 $)": sansIA ?? 0,
    "coût total": usd(coutRegistre),
    "coût moyen par fiche": n > 0 ? usd(coutRegistre / n) : "—",
    "part avec au moins une coordonnée": pct(avec((l) => l.email_trouve || l.telephone_trouve), n),
    "part avec l'e-mail": pct(avec((l) => l.email_trouve), n),
    "part avec le téléphone": pct(avec((l) => l.telephone_trouve), n),
    "jetons d'entrée par recherche (maximum)": Math.max(0, ...jetons),
    "jetons d'entrée par recherche (médiane)": mediane(jetons),
    "coût maximal d'une recherche": usd(Math.max(0, ...registre.map((l) => Number(l.cout_usd)))),
    "coût au pire réservé par recherche": usd(pire),
    "recherches servies par un autre modèle (repli)": avec((l) => autreModele(l.modele)),
    "réservations restées en cours": avec((l) => l.etat === "en_cours"),
    "reste du plafond local": apres ? usd(apres.reste_usd) : "—",
  });
  if (Math.abs(coutRegistre - bilan.spentUsd) > 1e-6) console.log(`(Le passage avait compté ${usd(bilan.spentUsd)} ; le registre fait foi.)`);
  console.log("Chaque coordonnée gardée (sans nom : la nature de la fiche, la sorte, la confiance, le domaine de la page source) :");
  console.table(coordonneesGardees.map((g, i) => ({ "#": i + 1, nature: g.nature, sorte: g.sorte, confiance: g.confiance, page: g.type, domaine: g.domaine })));
  console.log("Coordonnées gardées par niveau de confiance :");
  console.table(confiance);
  console.log("Coordonnées gardées par type de page source :");
  console.table(types);
  if (bilan.arret) console.log(`Arrêt : ${bilan.arret}`);
  if (bilan.errors.length > 0) console.log(`Erreurs (5 au plus) :\n- ${bilan.errors.join("\n- ")}`);
}

// Une tâche de fond : un appel refusé par la file commune de la base (« base occupée ») a sa seconde chance, comme le reste.
enTacheDeFond(main).then(
  () => process.exit(0),
  (e) => {
    console.error((e as Error).message);
    process.exit(1);
  },
);

/** L'essai de la recherche complète : une fiche à la fois, sous le plafond local ; le vrai coût de chacune, lu au registre. */
async function essaiComplet(admin: Admin, ids: string[], debutEssai: string, pire: number) {
  console.log(`Recherche complète sur ${ids.length} bureau(x), une à la fois ; coût au pire réservé : ${usd(pire)} chacune.`);
  for (const [i, id] of ids.entries()) {
    // Avant chaque bureau : le reste du plafond local doit couvrir une réserve entière, sinon l'essai s'arrête.
    const avant = await lireBudget(admin);
    if (!avant || avant.reste_usd < pire) {
      console.log(`  Arrêt : le reste du plafond (${avant ? usd(avant.reste_usd) : "illisible"}) ne couvre pas une réserve de ${usd(pire)}.`);
      break;
    }
    try {
      const r = await chercherToutSurLeBureau(admin, id);
      console.log(`  ${i + 1}. ${r.refus ? `pas partie (${r.refus})` : `${usd(r.coutUsd)}`} — ${phraseRechercheUneFiche(r).replace(/[^ ]+@[^ ]+|0\d{2} \d{3} \d{2} \d{2}/g, "…")}`);
      if (r.refus === "plafond_atteint" || r.refus === "plafond_a_zero") break;
    } catch (e) {
      console.log(`  ${i + 1}. échec — ${(e as Error).message}${e instanceof EchecPaye ? ` (${usd(e.coutUsd)})` : ""}`);
    }
  }
  const restes = await solderLesRestes(admin, debutEssai, "complete");
  if (restes) console.log(`Réservations restées en cours, soldées au coût réservé : ${restes}.`);
  const { data } = await admin.from("architectes_recherches").select("cout_usd, cout_reserve_usd, jetons_entree, recherches_web, etat").eq("declenchee_par", "complete").gte("cherche_le", debutEssai);
  const lignes = data ?? [];
  const couts = lignes.map((l) => Number(l.cout_usd));
  console.table({
    "recherches complètes": lignes.length,
    "coût total": usd(couts.reduce((a, b) => a + b, 0)),
    "coût moyen": lignes.length ? usd(couts.reduce((a, b) => a + b, 0) / lignes.length) : "—",
    "coût maximal": usd(Math.max(0, ...couts)),
    "réserve par recherche": usd(pire),
    "écart au pire (maximal / réserve)": lignes.length ? pct(Math.max(0, ...couts), pire) : "—",
    "jetons d'entrée au plus haut par recherche": Math.max(0, ...lignes.map((l) => Number(l.jetons_entree))),
    "restées en cours": lignes.filter((l) => l.etat === "en_cours").length,
  });
}
