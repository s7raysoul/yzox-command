// Lecture des devis à comparer comme les écrans la feront, sur la base LOCALE, avec la session de l'utilisateur de développement
// (DEV_USER_EMAIL, un administrateur) : la liste, chaque comparaison, le brouillon (jamais enregistré), « les prix des autres », le
// plafond, et le compte des appels de fonctions lourds. Aucun appel à l'IA, aucune écriture.
//   pnpm exec tsx --env-file=.env.local scripts/essai-lecture-devis-recus-ecrans.ts
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { lireUneComparaison } from "@/app/(app)/_devis-a-comparer/lire";
import { preparerBrouillon } from "@/devis-recus/brouillon";
import { sansInterne } from "@/devis-recus/comparaison";
import { FONCTIONS_QUI_LISENT } from "@/lib/supabase/file-lectures";

const rpcs: string[] = [];
const f: typeof fetch = (input, init) => {
  const m = /\/rpc\/([a-z_0-9]+)/.exec(String(input));
  if (m) rpcs.push(m[1]);
  return fetch(input, init);
};
async function main() {
  const s = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { global: { fetch: f }, auth: { persistSession: false } });
  const { error } = await s.auth.signInWithPassword({ email: process.env.DEV_USER_EMAIL!, password: process.env.DEV_USER_PASSWORD! });
  if (error) throw new Error("connexion");
  const { data: admin } = await s.rpc("is_admin");
  console.log("administrateur :", admin);
  rpcs.length = 0;
  const lourdes = () => rpcs.filter((r) => FONCTIONS_QUI_LISENT.has(r) && r !== "is_admin");
  // La liste (les lectures de listeDesDevis).
  const { data: devis } = await s.from("devis_recus").select("id, entreprise, date_devis, nature, verdict_totaux, nombre_elements, monnaie, total_ht, depose_le, project_id").order("depose_le");
  const { data: comps } = await s.from("devis_recus_comparaisons").select("id, devis_id, company_id, cible, quote_id, devis_efface_le").in("devis_id", (devis ?? []).map((d) => d.id));
  console.log(`liste : ${devis?.length} devis, ${comps?.length} comparaisons ; appels de fonctions : ${rpcs.length} (lourdes ${lourdes().length})`);
  for (const d of devis ?? []) {
    const c = comps!.find((x) => x.devis_id === d.id)!;
    rpcs.length = 0;
    const lu = (await lireUneComparaison(s, c.id))!;
    const k = lu.ouverte.comparaison;
    const etats = k.lignes.reduce<Record<string, number>>((t, l) => ({ ...t, [l.etat]: (t[l.etat] ?? 0) + 1 }), {});
    const b = preparerBrouillon(k.lignes.map(sansInterne), lu.connus);
    const leurs = lu.devisComplet.lignes.map((l) => l.designation);
    const brouillonFuit = b.positions.some((p) => leurs.includes(p.designation)) || b.positions.some((p) => lu.devisComplet.lignes.some((l) => l.prix_unitaire !== null && l.prix_unitaire === p.unit_price));
    console.log(`\n${d.id.slice(0, 8)} [${lu.ouverte.libelle.split(",").slice(1).join(",").trim()}] : ${k.lignes.length} éléments ; états ${JSON.stringify(etats)} ; en alerte ${k.enAlerte.lignes} ; part comparée ${Math.round(k.comparees.part * 100)} % ; enRapprochement ${lu.ouverte.enRapprochement} ; lectures lourdes ${lourdes().length}`);
    console.log(`  verdict : ${k.verdict.net ? "net" : "pas net"} — ${k.verdict.phrase}`);
    console.log(`  signaux : ${k.signaux.join(" | ")}`);
    console.log(`  brouillon : ${b.positions.length} postes, ${b.aCompleter.length} à compléter ; leur texte ou leur prix dans le brouillon : ${brouillonFuit}`);
    console.log(`  rapprochés « haute » : ${k.lignes.filter((l) => l.vous && l.vous.par !== "patron").map((l) => `${l.leur.designation.slice(0, 40)} → ${l.vous!.poste?.designation.slice(0, 40)}`).join(" ; ") || "aucun"}`);
  }
  rpcs.length = 0;
  const { data: autres, error: e2 } = await s.rpc("devis_recus_prix_par_travail", { p_company: "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631", p_limite: 50, p_decalage: 0 });
  console.log(`\nles prix des autres : ${e2 ? e2.message : `${autres?.length} travaux (total ${autres?.[0]?.total ?? 0})`} ; appels lourds ${lourdes().length}`);
  rpcs.length = 0;
  const { data: budget } = await s.rpc("devis_recus_budget");
  console.log("plafond :", JSON.stringify(budget), "; lourdes", lourdes().length);
}
main().catch((e) => { console.error(e); process.exit(1); });
