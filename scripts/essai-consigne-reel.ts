// Essai RÉEL et PAYANT de la consigne à l'IA sur un devis (accord du patron du 25.11.2026 : quelques appels, moins de 2 $ en
// tout, un devis d'exemple en mémoire, rien d'écrit nulle part). Jamais dans `pnpm test`, jamais en CI : lancé à la main, un
// scénario par commande, sans relance automatique.
//
//   ESSAI_REEL=1 REGISTRE=<fichier.json> pnpm exec tsx --env-file=.env.local scripts/essai-consigne-reel.ts <1..7>
//
// Ce qui est lu : la bibliothèque de prix d'une entreprise de la BASE LOCALE (lecture seule, jamais écrite). Ce qui est écrit :
// seulement le REGISTRE (un fichier hors du dépôt : appels faits, jetons, coût cumulé). Aucun devis, aucune tâche, rien en
// ligne. Premier lot : 8 appels, 0,63 $. Finitions (les choix d'une question, la question d'une demande dite à l'oral) : 3
// appels, 0,23 $. Entrées (scénarios 8 et 9) : 2 appels, 0,17 $. Vérification de la règle « tout, partout » : 1 appel et
// 0,25 $ au plus. Avant chaque appel, son pire coût (jetons
// d'entrée comptés gratuitement, tous au prix de l'écriture du cache, plus le plafond de sortie entier) doit tenir dans ce qui
// reste : le plafond de sortie baisse pour cela (jamais sous 2 000 jetons), sinon rien ne part.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { loadPriceItems, type PriceItem } from "@/estimates/library";
import type { Database } from "@/lib/database.types";
import { articlesDeLaConsigne, calculerLaProposition, lireLaReponse, motsDuPatron, type Intention, type Portee } from "@/quotes/consigne";
import { demanderALIA } from "@/quotes/consigne-ia";
import { quoteLineTotal, type QuotePosition } from "@/quotes/positions";
import { QUOTE_MODEL } from "@/quotes/read";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const REGISTRE = process.env.REGISTRE ?? "";
if (process.env.ESSAI_REEL !== "1" || !REGISTRE) throw new Error("Essai payant : ESSAI_REEL=1 et REGISTRE=<fichier> obligatoires.");
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(URL)) throw new Error("Base locale seulement.");

/**
 * 8 appels au premier lot, 3 de plus pour les finitions, 2 pour les entrées (scénarios 8 et 9), 1 pour vérifier la règle
 * « tout, partout » (le scénario 8 rejoué, 25.11.2026).
 */
const MAX_APPELS = 14;

/**
 * Ce que le registre avait dépensé après les entrées (13 appels), plus les 0,25 $ accordés au dernier appel : jamais dépassé
 * (1,276 $ en tout, sous les 2 $ de l'accord).
 */
const PLAFOND_USD = 1.0257384 + 0.25;
/** Plafond de jetons écrits par un essai (réflexion comprise) : borne d'avance le coût d'un appel. */
const SORTIE_MAX = 5_000;
/** Sous ce plafond de sortie, l'appel ne part pas : la réponse serait coupée (max_tokens) et l'argent perdu. */
const SORTIE_MIN = 2_000;
/** Prix d'Opus 5.5 en $ par million de jetons : entrée, sortie, cache écrit (5 min, ×1,25), cache lu (0,20 $). */
const PRIX = { entree: 4, sortie: 20, cacheEcrit: 5, cacheLu: 0.2 };

/** La bibliothèque la plus fournie de la base locale : FS Plâtrerie et Peinture (229 articles). */
const ENTREPRISE = "be3a8bb3-fef1-4d9b-9c30-4a367cd466dd";

type Registre = { appels: { scenario: string; cout: number; quand: string }[]; total: number };
const registre: Registre = existsSync(REGISTRE) ? JSON.parse(readFileSync(REGISTRE, "utf8")) : { appels: [], total: 0 };
if (registre.appels.length >= MAX_APPELS) throw new Error(`Plafond atteint : ${registre.appels.length} appels.`);
if (registre.total >= PLAFOND_USD) throw new Error(`Plafond atteint : ${registre.total.toFixed(3)} $ dépensés.`);

/** Le devis d'exemple : [extrait unique de la désignation de l'article, quantité, désignation montrée (sinon celle de l'article)]. */
const INTERIEUR: [string, number, string?][] = [
  ["Cloison légère type 100 mm sur ossature CW 75 / UW 75, 1 plaque standard", 42],
  ["Cloison hydrofuge sur ossature CW 75 / UW 75, 1 plaque hydrofuge H2", 18],
  ["Contre-cloison (doublage) sur ossature métallique indépendante CW 50 / UW 50, 1 plaque standard", 26],
  ["Doublage collé en plaques de plâtre standard 12.5 mm", 35],
  ["Plafond suspendu en plaques de plâtre standard 12.5 mm, 1 couche", 64],
  ["Plafond suspendu en plaques de plâtre hydrofuges H2", 12],
  ["Plafond suspendu coupe-feu EI 30", 22],
  ["Trappe de visite coupe-feu EI 30 pour plafond en plaques de plâtre 2 x 12.5 mm, 300 x 300", 2],
  ["Trappe de visite coupe-feu EI 30 pour plafond en plaques de plâtre 2 x 12.5 mm, 600 x 600", 1],
  ["Isolation en laine minérale 60 mm posée sur plafond suspendu", 64],
  ["Caisson / habillage de gaine ou de conduites en plaques de plâtre standard", 9],
  ["Habillage de baignoire", 1],
  ["Trappe de visite pour plaques de plâtre 200 x 200", 2],
  ["Embrasure de fenêtre ou de porte en plaque de plâtre 12.5 mm collée", 24],
  ["Cornière de protection d'angle saillant sur plaques de plâtre", 30],
  ["Plus-value pour ouverture de porte dans cloison métallique", 4],
  ["Plus-value pour qualité de surface Q3 (SIA 242) sur cloisons et doublages", 121],
  ["Enduit plâtre monocouche (gypse projeté à la machine) sur murs", 48],
  ["Protection et couverture des sols, menuiseries et éléments", 95],
  ["Couche d'impression (fond pénétrant acrylique) sur murs", 180],
  ["Peinture dispersion mate blanche (classe 3, lavable) 2 couches sur murs", 180],
  ["Peinture dispersion mate blanche (classe 3) 2 couches sur plafonds", 98],
  ["Peinture dispersion fongicide", 30],
  ["Peinture latex satinée lavable", 22],
  ["Laquage porte intérieure en bois complète", 7],
  ["Laquage de plinthes en bois", 85],
  ["Laquage radiateur à panneaux de dimension standard", 6],
  ["Rebouchage de fissures et de trous au mastic", 40],
  ["Peinture dispersion mate 2 couches sur béton brut décoffré", 45],
];
const FACADE: [string, number, string?][] = [
  ["Protection et masquage des fenêtres, portes, tablettes et abords (ruban", 260],
  ["Petites réparations de crépi avant peinture", 260],
  ["Impression / couche de fond sur crépi ou support minéral extérieur", 260],
  ["Peinture de façade acrylique (dispersion) mate sur crépi", 260],
  ["Peinture de socle / soubassement de façade", 28],
  ["Peinture d'encadrement / tableau de fenêtre sur support minéral", 64],
  ["Peinture de sous-face d'avant-toit ou de dalle de balcon", 36],
  ["Peinture de surfaces en béton apparent extérieur", 18],
  ["Peinture couvrante sur lambris de sous-toit / avant-toit en bois", 40],
  ["Peinture de garde-corps en acier à barreaudage, hauteur env. 1.00 m", 24],
  ["Peinture de volet battant en bois", 16],
  ["Mise à la teinte des peintures", 1],
];

function poste(articles: PriceItem[], extrait: string, quantite: number, prefixe = ""): QuotePosition {
  const trouves = articles.filter((a) => a.designation.includes(extrait));
  if (trouves.length !== 1) throw new Error(`Article « ${extrait} » : ${trouves.length} trouvés.`);
  const a = trouves[0];
  const prix = Number(a.unit_price);
  return {
    cfc: a.cfc,
    designation: `${prefixe}${a.designation}`.slice(0, 500),
    quantity: quantite,
    unit: a.unit,
    matched_item_id: a.id,
    item_label: a.designation.slice(0, 200),
    unit_price: prix,
    total: quoteLineTotal(quantite, prix),
    confidence: "moyenne",
    source: null,
    note: null,
  };
}

const SCENARIOS: Record<string, { titre: string; consigne: string; portee: Portee; intention?: Intention; cent?: boolean }> = {
  // Le cas du patron (25.11.2026), transposé : ce qu'envoie maintenant « Ajouter avec l'IA » (tout le devis, intention « ajout »),
  // avec une demande de MODIFICATION.
  "8": { titre: "« Ajouter avec l'IA » : une demande de modification", consigne: "je veux tout en silicate et non en acrylique", portee: { sorte: "devis" }, intention: "ajout" },
  // Un poste de peinture (poste 21 : peinture dispersion des murs), une demande qui vise tout le devis.
  "9": { titre: "Un poste : demande trop large", consigne: "passe toutes les peintures du devis en silicate", portee: { sorte: "poste", rang: 20 } },
  "1": { titre: "Tout le devis : changement de matière", consigne: "Je ne veux pas de peinture acrylique ni de dispersion sur la façade et sur les murs : je veux de la peinture minérale au silicate partout où c'est possible.", portee: { sorte: "devis" } },
  "2": { titre: "Un poste : changement de dimension, postes liés", consigne: "Celui-là, je le veux en EI 60, avec des plaques de 15.", portee: { sorte: "poste", rang: 6 } },
  "3": { titre: "Ajout de postes manquants", consigne: "Il manque la couche d'impression sous la peinture des plafonds, le nettoyage haute pression de la façade avant les travaux, et le traitement des fissures dans le crépi.", portee: { sorte: "ajout" } },
  "4": { titre: "Consigne ambiguë", consigne: "Mets une meilleure qualité.", portee: { sorte: "devis" } },
  "5": { titre: "Consigne sans rapport", consigne: "Le carrelage de la salle de bain, je le veux en 60 x 60.", portee: { sorte: "devis" } },
  "6": { titre: "Consigne dite à l'oral", consigne: "euh non les machins là en haut je les veux pas comme ça, mets l'autre", portee: { sorte: "devis" } },
  "7": { titre: "Scénario 1 sur 100 postes", consigne: "Je ne veux pas de peinture acrylique ni de dispersion sur la façade et sur les murs : je veux de la peinture minérale au silicate partout où c'est possible.", portee: { sorte: "devis" }, cent: true },
};

async function main() {
  const numero = process.argv[2] ?? "";
  const s = SCENARIOS[numero];
  if (!s) throw new Error(`Scénario inconnu : ${numero}`);
  const admin = createClient<Database>(URL, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const { data: entreprise } = await admin.from("companies").select("name, cfc_codes, activity_description").eq("id", ENTREPRISE).maybeSingle();
  if (!entreprise) throw new Error("Entreprise introuvable.");
  const articles = articlesDeLaConsigne(await loadPriceItems(admin, ENTREPRISE));
  const positions = s.cent
    ? [
        ...[1, 2, 3].flatMap((n) => INTERIEUR.map(([e, q]) => poste(articles, e, q, `Appartement ${n} : `))),
        ...FACADE.map(([e, q]) => poste(articles, e, q)),
        poste(articles, "Isolation en laine minérale 40 mm (panneau de cloison)", 42, "Appartement 1 : "),
      ]
    : [...INTERIEUR, ...FACADE].map(([e, q]) => poste(articles, e, q));

  // Le compte des jetons d'entrée (count_tokens, gratuit) : le pire coût de l'appel, à comparer à ce qui reste.
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const { requeteDeLaConsigne } = await import("@/quotes/consigne-ia");
  const n = await new Anthropic().messages.countTokens(requeteDeLaConsigne({ entreprise, positions, articles, consigne: s.consigne, portee: s.portee, intention: s.intention ?? null }));
  // Le plafond de sortie de cet appel : 5 000 jetons, ou moins pour que le pire coût tienne dans ce qui reste (jamais sous
  // SORTIE_MIN : l'appel ne part pas).
  const reste = PLAFOND_USD - registre.total;
  const entreeAuPire = (n.input_tokens * PRIX.cacheEcrit) / 1_000_000;
  const sortie = Math.min(SORTIE_MAX, Math.floor(((reste - entreeAuPire) * 1_000_000) / PRIX.sortie));
  const pire = entreeAuPire + (Math.max(sortie, 0) * PRIX.sortie) / 1_000_000;
  // « --sec » : le devis composé et son compte de jetons, sans aucun appel payant.
  if (process.argv.includes("--sec")) {
    console.log(`${positions.length} postes, ${articles.length} articles, ${n.input_tokens} jetons en entrée ; plafond de sortie ${sortie} ; pire coût ${pire.toFixed(3)} $ ; reste ${reste.toFixed(3)} $ (aucun appel payant).`);
    return;
  }
  if (sortie < SORTIE_MIN || registre.total + pire > PLAFOND_USD) throw new Error(`Refusé : plafond de sortie ${sortie} jetons, pire coût ${pire.toFixed(3)} $, il reste ${reste.toFixed(3)} $.`);

  const debut = Date.now();
  let reponse;
  try {
    reponse = await demanderALIA({ entreprise, positions, articles, consigne: s.consigne, portee: s.portee, intention: s.intention ?? null, deadline: Date.now() + 10 * 60_000, maxTokens: sortie });
  } catch (e) {
    // Un appel échoué peut avoir coûté : il compte comme un appel (son coût n'est pas connu ici), jamais relancé.
    registre.appels.push({ scenario: numero, cout: 0, quand: new Date().toISOString() });
    writeFileSync(REGISTRE, JSON.stringify(registre, null, 2));
    throw e;
  }
  const duree = (Date.now() - debut) / 1000;
  const u = reponse.usage;
  const cout = (u.input * PRIX.entree + u.output * PRIX.sortie + u.cacheEcrit * PRIX.cacheEcrit + u.cacheLu * PRIX.cacheLu) / 1_000_000;
  registre.appels.push({ scenario: numero, cout, quand: new Date().toISOString() });
  registre.total += cout;
  writeFileSync(REGISTRE, JSON.stringify(registre, null, 2));

  const lue = lireLaReponse(reponse.brut, positions, articles, s.portee);
  // Ce que le filet des mots (motsDuPatron) a changé ou retiré dans les textes de l'IA : avant / après.
  const b = (reponse.brut ?? {}) as { resume?: unknown; question?: unknown; choix?: unknown; non_fait?: unknown; changements?: { raison?: unknown }[]; depasse_la_portee?: unknown };
  const textes: [string, unknown][] = [
    ["resume", b.resume],
    ["question", b.question],
    ...(Array.isArray(b.choix) ? b.choix.map((t, i): [string, unknown] => [`choix ${i + 1}`, t]) : []),
    ...(Array.isArray(b.non_fait) ? b.non_fait.map((t, i): [string, unknown] => [`non_fait ${i + 1}`, t]) : []),
    ...(Array.isArray(b.changements) ? b.changements.map((c, i): [string, unknown] => [`raison ${i + 1}`, c?.raison]) : []),
  ];
  const filet = textes
    .filter((x): x is [string, string] => typeof x[1] === "string" && x[1] !== "")
    .map(([champ, avant]) => ({ champ, avant, apres: motsDuPatron(avant.replace(/\s+/g, " ").trim()) }))
    .filter((x) => x.avant.replace(/\s+/g, " ").trim() !== x.apres);
  // Les mots qui ne devraient jamais être lus par le patron, cherchés dans les textes bruts de l'IA.
  const motsInterdits = textes.flatMap(([champ, t]) => (typeof t === "string" && /consigne|port[ée]e|\bP\d+\b|\bCFC\b/i.test(t) ? [{ champ, texte: t }] : []));
  const issue = "error" in lue ? null : calculerLaProposition({ positions, version: 1, empreinte: "essai", consigne: s.consigne, portee: s.portee }, lue);
  console.log(JSON.stringify(
    {
      scenario: `${numero}. ${s.titre}`,
      consigne: s.consigne,
      postes: positions.length,
      modele: reponse.model,
      modeleDemande: QUOTE_MODEL,
      stopReason: reponse.stopReason,
      duree_s: duree,
      jetons: u,
      cout_usd: Number(cout.toFixed(4)),
      total_usd: Number(registre.total.toFixed(4)),
      appels: registre.appels.length,
      brut: reponse.brut,
      pire_cout_usd: Number(pire.toFixed(4)),
      plafond_sortie: sortie,
      intention: s.intention ?? null,
      depasse_la_portee_brut: b.depasse_la_portee,
      depasseLaPortee: "error" in lue ? null : lue.depasseLaPortee,
      filet,
      motsInterdits,
      controle: "error" in lue ? lue : { resume: lue.resume, nonFait: lue.nonFait, question: lue.question, choix: lue.choix, changements: lue.changements.length },
      proposition:
        issue?.etat === "prete"
          ? {
              totaux: { avant: issue.proposition.totaux.avant.net, apres: issue.proposition.totaux.apres.net, sansPrix: issue.proposition.totaux.apres.missing },
              lignes: issue.proposition.changements.map((l) =>
                l.sorte === "modifie"
                  ? { n: l.rang + 1, lie: l.lie ?? false, avant: `${l.avant.designation.slice(0, 90)} | ${l.avant.quantite} ${l.avant.unite} | ${l.avant.prix}`, apres: `${l.apres.designation.slice(0, 90)} | ${l.apres.quantite} ${l.apres.unite} | ${l.apres.prix}`, prix: l.prix, quantite: l.quantite, raison: l.raison }
                  : l.sorte === "ajoute"
                    ? { apres: l.apres, ajoute: `${l.poste.designation.slice(0, 90)} | ${l.poste.quantite} ${l.poste.unite} | ${l.poste.prix}`, prix: l.prix, quantite: l.quantite, raison: l.raison }
                    : { n: l.rang + 1, retire: l.avant.designation.slice(0, 90), raison: l.raison },
              ),
            }
          : issue,
    },
    null,
    2,
  ));
}

main().catch((e) => {
  console.error("Échec :", (e as Error).message);
  process.exit(1);
});
