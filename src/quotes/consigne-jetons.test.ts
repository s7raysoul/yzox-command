import { test } from "node:test";
import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@supabase/supabase-js";
import { loadPriceItems, type PriceItem } from "@/estimates/library";
import type { Database } from "@/lib/database.types";
import { articlesDeLaConsigne } from "./consigne";
import { requeteDeLaConsigne } from "./consigne-ia";
import { readPositions, type QuotePosition } from "./positions";

// La taille d'une consigne pour l'IA, mesurée par le compte de jetons du service (count_tokens : gratuit, aucune réponse
// écrite, rien de payé), sur le devis réel de la BASE LOCALE (lu seulement, jamais écrit) et sur un devis de 100 postes
// fabriqué en mémoire (jamais enregistré). Lancé seulement sur demande :
//   MESURE_JETONS=1 pnpm exec tsx --env-file=.env.local --test src/quotes/consigne-jetons.test.ts

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const ACTIF = process.env.MESURE_JETONS === "1" && /^http:\/\/(127\.0\.0\.1|localhost):/.test(URL) && Boolean(process.env.ANTHROPIC_API_KEY);

const CONSIGNE = "Je ne veux pas les descentes ni les chéneaux en inox, je les veux en zinc.";

function devisDeCentPostes(articles: PriceItem[]): QuotePosition[] {
  return Array.from({ length: 100 }, (_, i) => {
    const a = articles[i % articles.length];
    const quantity = 5 + (i % 17) * 3.5;
    return {
      cfc: a.cfc,
      designation: `${a.designation} (niveau ${1 + (i % 3)})`,
      quantity,
      unit: a.unit,
      matched_item_id: a.id,
      item_label: a.designation,
      unit_price: Number(a.unit_price),
      total: null,
      confidence: "moyenne",
      source: "Plan du rez : 12.40 + 8.15 m",
      note: null,
    };
  });
}

/** Une réponse plausible de `n` changements, pour estimer les jetons écrits par l'IA (comptée comme un texte). */
function reponseDe(n: number) {
  return JSON.stringify({
    resume: "Les descentes et les chéneaux passent de l'inox au zinc, avec les articles en zinc de votre bibliothèque.",
    question: "",
    non_fait: ["Pas de naissance en zinc dans votre bibliothèque : son prix est à donner."],
    changements: Array.from({ length: n }, (_, i) => ({
      action: "modifier",
      poste: i + 1,
      designation: "Descente d'eaux pluviales en zinc-titane, diamètre 100 mm, y compris colliers et coudes",
      quantite: 0,
      quantite_vient_de: "aucune",
      unite: "",
      cfc: "",
      article: `P${i + 3}`,
      option: "inchange",
      raison: "La consigne demande du zinc au lieu de l'inox.",
    })),
  });
}

test("taille d'une consigne en jetons (count_tokens)", { skip: !ACTIF && "MESURE_JETONS=1 et la base locale" }, async () => {
  const admin = createClient<Database>(URL, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const client = new Anthropic();
  const compter = async (r: ReturnType<typeof requeteDeLaConsigne>) => (await client.messages.countTokens(r)).input_tokens;
  const texte = async (t: string) => (await client.messages.countTokens({ model: "claude-opus-5-5", messages: [{ role: "user", content: t }] })).input_tokens;

  const { data: devis } = await admin.from("quotes").select("positions, company_id, companies(name, cfc_codes, activity_description)").limit(1).maybeSingle();
  if (devis?.companies) {
    const articles = articlesDeLaConsigne(await loadPriceItems(admin, devis.company_id));
    const positions = readPositions(devis.positions);
    const n = await compter(requeteDeLaConsigne({ entreprise: devis.companies, positions, articles, consigne: CONSIGNE }));
    console.log(`Devis réel : ${positions.length} postes, bibliothèque de ${articles.length} articles → ${n} jetons en entrée`);
  }
  // La plus grande bibliothèque de la base locale, pour le devis de 100 postes.
  const { data: entreprises } = await admin.from("companies").select("id, name, cfc_codes, activity_description");
  let plus: { e: NonNullable<typeof entreprises>[number]; articles: PriceItem[] } | null = null;
  for (const e of entreprises ?? []) {
    const articles = articlesDeLaConsigne(await loadPriceItems(admin, e.id));
    if (!plus || articles.length > plus.articles.length) plus = { e, articles };
  }
  if (plus && plus.articles.length > 0) {
    const positions = devisDeCentPostes(plus.articles);
    const n = await compter(requeteDeLaConsigne({ entreprise: plus.e, positions, articles: plus.articles, consigne: CONSIGNE }));
    const sansBibliotheque = await compter(requeteDeLaConsigne({ entreprise: plus.e, positions, articles: [], consigne: CONSIGNE }));
    console.log(`Devis fabriqué : 100 postes, bibliothèque de ${plus.articles.length} articles → ${n} jetons en entrée (dont bibliothèque ≈ ${n - sansBibliotheque})`);
  }
  const base = await texte("x");
  for (const k of [5, 20, 100]) console.log(`Réponse de ${k} changements ≈ ${(await texte(reponseDe(k))) - base} jetons écrits (sans la réflexion)`);
});
