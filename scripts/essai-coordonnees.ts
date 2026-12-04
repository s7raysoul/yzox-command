// L'essai payant de la recherche des coordonnées des architectes (accordé par le patron le 4.12.2026 : 30 fiches, 5 dollars au
// plus), sur la BASE LOCALE seulement. Lancé par l'orchestrateur, jamais par un essai automatique.
//
// Usage : pnpm essai:coordonnees --a-blanc          → les fiches qui seraient cherchées et le coût au pire, sans rien appeler
//         pnpm essai:coordonnees                    → 30 fiches de la file, « essai » au registre
//         pnpm essai:coordonnees --nombre 10        → 10 fiches
//
// Le plafond est celui de la base locale (coordonnees_budget) : à 0, l'essai refuse de partir. Pour l'essai accordé, le régler
// d'abord à 5 dollars dans les Réglages locaux (administrateur), ou : select public.regler_budget_coordonnees(5, '<id admin>');
// avec la clé de service. Chaque recherche est réservée sur le plafond avant de partir (src/architects/plafond.ts) : l'essai
// s'arrête au plafond sans le dépasser.
//
// La fin imprime un tableau SANS NOM de bureau ni de personne : cherchées, e-mails, téléphones, rien, échecs, coût, part
// trouvée, niveaux de confiance, types de page source.
import { chercherLaFile, fileDesCoordonnees, sansCollectivites } from "@/architects/job";
import { MODELE, coutAuPire, type ResultatRecherche } from "@/architects/coordonnees";
import { lireBudget } from "@/architects/plafond";
import { createAdminClient } from "@/lib/supabase/admin";
import { enTacheDeFond } from "@/lib/supabase/base-occupee-reprise";

const args = process.argv.slice(2);
const aBlanc = args.includes("--a-blanc");
const iNombre = args.indexOf("--nombre");
const nombre = iNombre >= 0 ? Number(args[iNombre + 1]) : 30;

const usd = (n: number) => `${n.toFixed(4)} $`;
/** Le plafond de l'essai accordé par le patron (4.12.2026) : l'essai refuse un plafond local plus haut. */
const PLAFOND_ACCORDE_USD = 5;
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
async function solderLesRestes(admin: Admin, debutEssai: string): Promise<number> {
  const { data } = await admin
    .from("architectes_recherches")
    .select("id, cout_reserve_usd")
    .eq("declenchee_par", "essai")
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

async function main() {
  if (!Number.isInteger(nombre) || nombre < 1 || nombre > 200) throw new Error("--nombre : de 1 à 200.");
  // La base locale seulement : jamais la production (CLAUDE.md, règle 3).
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url)) throw new Error("Cet essai ne tourne que sur la base locale (NEXT_PUBLIC_SUPABASE_URL doit être 127.0.0.1 ou localhost).");
  const admin = createAdminClient();

  const budget = await lireBudget(admin);
  if (!budget) throw new Error("Le plafond local n'a pas pu être lu (migration 20261208100000 appliquée ?).");
  const pire = coutAuPire();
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
    if (budget.budget_usd <= 0) console.log("Plafond local à 0 $ : l'essai réel refuserait de partir. Réglez-le d'abord (5 $ pour l'essai accordé).");
    else if (budget.budget_usd > PLAFOND_ACCORDE_USD) console.log(`Plafond local au-dessus des ${PLAFOND_ACCORDE_USD} $ accordés : l'essai réel refuserait de partir.`);
    else if (auPire > budget.reste_usd) {
      console.log(
        `Le reste du plafond (${usd(budget.reste_usd)}) ne couvre pas tout au pire : chaque recherche ne part que si le reste couvre encore ${usd(pire)} ; ` +
          `au pire ${Math.floor(budget.reste_usd / pire)} recherches, davantage si elles coûtent moins (leur coût réel est retiré du reste).`,
      );
    }
    return;
  }

  if (budget.budget_usd <= 0) throw new Error("Le plafond local est à 0 $ : l'essai ne part pas. Réglez-le d'abord (5 $ pour l'essai accordé).");
  if (budget.budget_usd > PLAFOND_ACCORDE_USD) throw new Error(`Le plafond local (${usd(budget.budget_usd)}) dépasse les ${PLAFOND_ACCORDE_USD} $ accordés pour l'essai : l'essai ne part pas.`);
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY manque dans .env.local.");

  const debutEssai = new Date().toISOString();
  // Ctrl-C : les réservations de l'essai restées en cours sont soldées au coût réservé avant de quitter.
  process.once("SIGINT", () => {
    console.log("\nInterruption : les réservations restées en cours sont soldées au coût réservé…");
    solderLesRestes(admin, debutEssai)
      .then((n) => console.log(`${n} réservation${n > 1 ? "s" : ""} soldée${n > 1 ? "s" : ""} au coût réservé.`))
      .finally(() => process.exit(130));
  });
  const resultats: (ResultatRecherche | { erreur: string; coutUsd: number })[] = [];
  const bilan = await chercherLaFile(
    admin,
    choisies.map((f) => f.id),
    {
      declencheePar: "essai",
      // Pas de coupure d'hébergeur ici : le plafond seul arrête l'essai (une heure au plus).
      dernierDepart: Date.now() + 60 * 60_000,
      surResultat: (_id, r) => {
        resultats.push(r);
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
    .select("jetons_entree, cout_usd, modele, etat")
    .eq("declenchee_par", "essai")
    .gte("cherche_le", debutEssai);
  const registre = lignes ?? [];
  const jetons = registre.map((l) => Number(l.jetons_entree));

  const abouties = resultats.filter((r): r is ResultatRecherche => !("erreur" in r) && !r.skipped);
  const compte = (pred: (r: ResultatRecherche) => boolean) => abouties.filter(pred).length;
  const confiance: Record<string, number> = {};
  const types: Record<string, number> = {};
  for (const r of abouties) {
    for (const s of [r.sources?.email, r.sources?.telephone]) {
      if (!s) continue;
      confiance[s.confiance] = (confiance[s.confiance] ?? 0) + 1;
      const t = { site_du_bureau: "site du bureau", annuaire_professionnel: "annuaire professionnel", autre: "autre" }[s.type] ?? s.type;
      types[t] = (types[t] ?? 0) + 1;
    }
  }
  const apres = await lireBudget(admin);
  console.log("\nBilan de l'essai (aucun nom) :");
  console.table({
    "fiches cherchées": bilan.searched,
    "e-mails trouvés": bilan.found,
    "téléphones trouvés": bilan.foundPhone,
    "rien trouvé": bilan.nothing,
    "échecs": bilan.failed,
    "recherches web": bilan.searches,
    "coût total": usd(bilan.spentUsd),
    "coût moyen par fiche": bilan.searched > 0 ? usd(bilan.spentUsd / bilan.searched) : "—",
    "part avec au moins une coordonnée": pct(compte((r) => r.found || r.foundPhone), bilan.searched),
    "part avec l'e-mail": pct(bilan.found, bilan.searched),
    "part avec le téléphone": pct(bilan.foundPhone, bilan.searched),
    "jetons d'entrée par recherche (maximum)": Math.max(0, ...jetons),
    "jetons d'entrée par recherche (médiane)": mediane(jetons),
    "coût maximal d'une recherche": usd(Math.max(0, ...registre.map((l) => Number(l.cout_usd)))),
    "coût au pire réservé par recherche": usd(pire),
    "recherches servies par un autre modèle (repli)": registre.filter((l) => l.modele && l.modele !== MODELE).length,
    "réservations restées en cours": registre.filter((l) => l.etat === "en_cours").length,
    "reste du plafond local": apres ? usd(apres.reste_usd) : "—",
  });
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
