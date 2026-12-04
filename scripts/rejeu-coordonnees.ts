// Le rejeu des règles de vérification sur les coordonnées réellement gardées (base LOCALE seulement), SANS appeler l'IA et
// SANS RIEN ÉCRIRE : pour chaque fiche qui a reçu une coordonnée de la recherche, la page source est relue (une requête par
// page, espacée, avec le même lecteur prudent que la recherche), puis les règles actuelles (src/architects/page.ts) disent si
// la coordonnée serait encore gardée, avec quelle confiance, et si une coordonnée d'un tiers écrite sur la même page
// passerait pour cette fiche. Aucun nom n'est imprimé : la nature, la sorte, les confiances, le domaine de la page.
//
// Usage : pnpm rejeu:coordonnees
import { fetchCheckedText, sleep } from "@/collectors/http";
import { localitesSuisses, sourceInterdite } from "@/architects/coordonnees";
import { localityOf } from "@/architects/normalize";
import { adresseDuDomaineDuBureau, estLeSiteDuBureau, examinerLaPage, texteDeLaPage } from "@/architects/page";
import { isSafeToFetch } from "@/architects/safe-url";
import { telephoneEnregistre, telephoneSuisse } from "@/architects/telephone";
import { createAdminClient } from "@/lib/supabase/admin";

const PAUSE_MS = 1_500;

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url)) throw new Error("Ce rejeu ne tourne que sur la base locale.");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("architects")
    .select("id, name, nature, address, website, website_provenance, email, email_source_url, email_confidence, phone, phone_source_url, phone_confidence")
    .or("email_source_url.not.is.null,phone_source_url.not.is.null");
  if (error) throw new Error(error.message);
  const fiches = (data ?? []).filter((f) => (f.email && f.email_source_url && f.email_confidence !== "manuel") || (f.phone && f.phone_source_url && f.phone_confidence !== "manuel"));
  const localites = await localitesSuisses(admin);
  const pages = new Map<string, string | null>();
  const lire = async (adresse: string) => {
    if (!pages.has(adresse)) {
      await sleep(PAUSE_MS);
      pages.set(adresse, await fetchCheckedText(adresse, async (u) => !sourceInterdite(u.href) && (await isSafeToFetch(u))).catch(() => null));
    }
    return pages.get(adresse)!;
  };

  const lignes: Record<string, string | number>[] = [];
  let encore = 0;
  let total = 0;
  let tiersAcceptes = 0;
  for (const [i, f] of fiches.entries()) {
    const optionsSite = { bureau: f.nature === "bureau", localites, localiteDeLaFiche: localityOf(f.address), adresse: f.address };
    const siteCru = f.website && (f.website_provenance === "manuel" || f.website_provenance === "verifie") ? f.website : null;
    for (const sorte of ["email", "telephone"] as const) {
      const valeur = sorte === "email" ? f.email : f.phone;
      const source = sorte === "email" ? f.email_source_url : f.phone_source_url;
      const avant = sorte === "email" ? f.email_confidence : f.phone_confidence;
      if (!valeur || !source || avant === "manuel") continue;
      total++;
      const html = await lire(source);
      const domaine = new URL(source).hostname.replace(/^www\./, "");
      if (!html) {
        lignes.push({ "#": i + 1, nature: f.nature ?? "inconnue", sorte, avant: avant ?? "?", maintenant: "page illisible", domaine, "tiers acceptés": "—" });
        continue;
      }
      const site = estLeSiteDuBureau(source, f.name, siteCru, optionsSite);
      const duBureau = (e: string) => sorte === "email" && adresseDuDomaineDuBureau(e, f.name, optionsSite);
      const r = examinerLaPage({ html, nom: f.name, sorte, valeur, siteDuBureau: site, adresse: f.address, adresseDuDomaineDuBureau: duBureau(valeur), bureau: f.nature === "bureau" });
      const maintenant = "confiance" in r ? r.confiance : `refusée (${r.refus})`;
      if ("confiance" in r) encore++;
      // Les autres coordonnées de la même sorte écrites sur la page : passeraient-elles pour cette fiche ?
      const texte = texteDeLaPage(html);
      const autres =
        sorte === "email"
          ? [...new Set([...texte.matchAll(/(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/g)].map((m) => m[0].replace(/\.$/, "")))].filter((e) => e !== valeur.toLowerCase())
          : [...new Set([...texte.matchAll(/(?:\+|00)?\d[\d\s.\-/()]*\d/g)].map((m) => telephoneSuisse(m[0])).filter((n): n is string => Boolean(n)))].filter((n) => n !== telephoneSuisse(valeur));
      // Un « tiers » : une autre coordonnée acceptée qui n'est pas une adresse du même domaine que celle gardée (une adresse
      // d'un collaborateur du même bureau, sur son site, n'est pas un tiers).
      let acceptes = 0;
      let memeBureau = 0;
      const domaineGarde = sorte === "email" ? valeur.toLowerCase().split("@")[1] : null;
      for (const autre of autres) {
        const v = sorte === "email" ? autre : (telephoneEnregistre(autre) ?? autre);
        const ra = examinerLaPage({ html, nom: f.name, sorte, valeur: v, siteDuBureau: site, adresse: f.address, adresseDuDomaineDuBureau: duBureau(v), bureau: f.nature === "bureau" });
        if (!("confiance" in ra)) continue;
        if (domaineGarde && autre.split("@")[1] === domaineGarde) memeBureau++;
        else acceptes++;
      }
      tiersAcceptes += acceptes;
      lignes.push({ "#": i + 1, nature: f.nature ?? "inconnue", sorte, avant: avant ?? "?", maintenant, domaine, "autres sur la page": autres.length, "même bureau acceptées": memeBureau, "tiers acceptés": acceptes });
    }
  }
  console.log(`Rejeu des règles sur ${fiches.length} fiches (${total} coordonnées gardées par la recherche), sans IA, sans écriture.`);
  console.table(lignes);
  console.log(`Encore gardées : ${encore} sur ${total}. Autres coordonnées de la page qui passeraient pour la fiche : ${tiersAcceptes}.`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error((e as Error).message);
    process.exit(1);
  },
);
