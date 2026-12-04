// La mesure de l'étape sans IA (v4.13) : sur N bureaux de la base sans e-mail ni téléphone, combien de sites sont trouvés
// par l'adresse évidente, combien d'e-mails et de téléphones sont vérifiés, combien de propositions seraient faites, SANS
// aucun appel payant et SANS RIEN ÉCRIRE en base (lecture des fiches seulement). Les pages sont lues pour de vrai, un site à
// la fois, avec les bornes et les pauses de l'étape (src/architects/adresse-evidente.ts).
//
// Usage : pnpm exec tsx --env-file=.env.local scripts/mesure-sans-ia.ts --sortie <dossier hors du dépôt> [--nombre 100]
// La base locale seulement. Le tableau (sans nom ni coordonnée : l'identifiant de la fiche et les verdicts) va dans le
// dossier donné ; le total s'imprime.
import { appendFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chercherSansIA } from "@/architects/adresse-evidente";
import { cibleAcceptee } from "@/architects/cible";
import { lirePageAvecAdresseParDefaut, localitesSuisses, nomDeCollectivite, type Fiche } from "@/architects/coordonnees";
import { createAdminClient } from "@/lib/supabase/admin";
import { enTacheDeFond } from "@/lib/supabase/base-occupee-reprise";

function option(nom: string): string | null {
  const i = process.argv.indexOf(nom);
  return i >= 0 ? (process.argv[i + 1] ?? null) : null;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const refus = cibleAcceptee(url, null);
  if (refus) throw new Error(refus);
  const sortie = option("--sortie");
  if (!sortie) throw new Error("--sortie : un dossier hors du dépôt.");
  const nombre = Number(option("--nombre") ?? 100);
  if (!Number.isInteger(nombre) || nombre < 1 || nombre > 500) throw new Error("--nombre : de 1 à 500.");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("architects")
    .select("id, name, nature, bureau_id, address, canton, email, phone, website, website_provenance, email_checked_at, ne_plus_contacter")
    .eq("nature", "bureau")
    .is("email", null)
    .is("phone", null)
    .eq("ne_plus_contacter", false)
    .order("id")
    .limit(nombre + 20);
  if (error) throw new Error(error.message);
  const fiches = ((data ?? []) as Fiche[]).filter((f) => !nomDeCollectivite(f.name)).slice(0, nombre);
  const localites = await localitesSuisses(admin);
  const fichier = join(resolve(sortie), `mesure-sans-ia-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.tsv`);
  const colonnes = ["fiche_id", "site_connu", "adresses_essayees", "site", "devine", "site_a_verifier", "pages", "email", "telephone", "propositions", "secondes"];
  writeFileSync(fichier, colonnes.join("\t") + "\n");
  const t = { fiches: 0, sitesConnus: 0, sites: 0, devines: 0, aVerifier: 0, emailsAVerifier: 0, telsAVerifier: 0, sansEssaiNom: 0, emails: 0, telephones: 0, lesDeux: 0, auMoinsUn: 0, propositions: 0, pages: 0, essais: 0, secondes: 0 };
  const raisons = new Map<string, number>();
  console.log(`${fiches.length} bureaux sans e-mail ni téléphone ; base ${new URL(url).host} ; rien n'est écrit en base. Tableau : ${fichier}`);
  for (const [i, f] of fiches.entries()) {
    const debut = Date.now();
    const r = await chercherSansIA({ f, manque: ["email", "telephone"], demande: ["email", "telephone"], emailDuBureau: null, localites, consigne: null }, { lire: lirePageAvecAdresseParDefaut });
    const s = (Date.now() - debut) / 1000;
    t.fiches++;
    if (f.website) t.sitesConnus++;
    if (r.site) t.sites++;
    if (r.siteDevine) t.devines++;
    if (r.siteAVerifier) t.aVerifier++;
    if (r.refusees.some((x) => x.sorte === "email" && x.motif === "devine_a_verifier")) t.emailsAVerifier++;
    if (r.refusees.some((x) => x.sorte === "telephone" && x.motif === "devine_a_verifier")) t.telsAVerifier++;
    if (r.sansEssai === "nom") t.sansEssaiNom++;
    if (r.email) t.emails++;
    if (r.phone) t.telephones++;
    if (r.email && r.phone) t.lesDeux++;
    if (r.email || r.phone) t.auMoinsUn++;
    t.propositions += r.refusees.length;
    t.pages += r.pagesLues.length;
    t.essais += r.essayes.length;
    t.secondes += s;
    for (const x of r.refusees) raisons.set(`${x.sorte}:${x.motif}`, (raisons.get(`${x.sorte}:${x.motif}`) ?? 0) + 1);
    appendFileSync(
      fichier,
      [f.id, f.website ? "oui" : "non", r.essayes.length, r.site ? "oui" : "non", r.siteDevine ? "oui" : "non", r.siteAVerifier ? "oui" : "non", r.pagesLues.length, r.email ? r.email.confiance : "", r.phone ? r.phone.confiance : "", r.refusees.map((x) => `${x.sorte}:${x.motif}`).join(", "), s.toFixed(1)].join("\t") + "\n",
    );
    if ((i + 1) % 10 === 0) console.log(`  ${i + 1}/${fiches.length}…`);
  }
  const lignes = [
    "",
    `Mesure de l'étape sans IA (${new Date().toISOString().slice(0, 10)}, aucun appel payant, rien écrit en base)`,
    `  bureaux : ${t.fiches} (dont ${t.sitesConnus} avec un site déjà sur la fiche)`,
    `  adresses évidentes essayées : ${t.essais} (${(t.essais / Math.max(1, t.fiches)).toFixed(1)} par fiche)`,
    `  noms qui ne donnent aucune adresse : ${t.sansEssaiNom}`,
    `  sites ÉCRITS (preuve forte : la rue de la fiche sur une page) : ${t.sites} (dont ${t.devines} trouvés par l'adresse évidente)`,
    `  sites trouvés d'après le nom SANS la rue : ${t.aVerifier}, proposés seulement (e-mail proposé : ${t.emailsAVerifier} ; téléphone proposé : ${t.telsAVerifier})`,
    `  pages lues : ${t.pages}`,
    `  e-mails écrits : ${t.emails} ; téléphones écrits : ${t.telephones} ; les deux : ${t.lesDeux} ; au moins un : ${t.auMoinsUn}`,
    `  bureaux pour qui l'IA ne partirait pas (les deux trouvés) : ${t.lesDeux}`,
    `  propositions (vues, pas vérifiées) : ${t.propositions}${[...raisons].map(([k, n]) => `\n    ${n} × ${k}`).join("")}`,
    `  temps : ${Math.round(t.secondes)} s en tout, ${(t.secondes / Math.max(1, t.fiches)).toFixed(1)} s par fiche en moyenne`,
  ];
  for (const l of lignes) appendFileSync(fichier, `# ${l}\n`);
  console.log(lignes.join("\n"));
}

enTacheDeFond(main).then(
  () => process.exit(0),
  (e) => {
    console.error(`Arrêt : ${(e as Error).message}`);
    process.exit(1);
  },
);
