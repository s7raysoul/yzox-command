// Mesure SANS RÉSEAU de la règle des adresses devinées (adressesEvidentes) : combien de fiches reçoivent au moins une adresse,
// et combien de bons sites (trouvés par les sessions de travail) sont dans la liste devinée. Rien n'est lu sur internet,
// rien n'est écrit en base. Les fichiers viennent de hors-depot (jamais du dépôt).
//
//   pnpm tsx scripts/mesure-adresses-devinees.ts <localites.txt> <bureaux.tsv>... -- <sites.jsonl>...
//
// localites.txt : une localité par ligne (npa_localites) ; bureaux.tsv : id, nom, adresse, canton ; sites.jsonl : { fiche_id,
// rapport: { website } }.

import { readFileSync } from "node:fs";
import { adressesEvidentes } from "@/architects/adresse-evidente";
import { localityOf, searchKey } from "@/architects/normalize";
import { PRENOMS, formesDeLocalite } from "@/architects/page";

const args = process.argv.slice(2);
const coupe = args.indexOf("--");
const [fichierLocalites, ...bureaux] = args.slice(0, coupe);
const sites = args.slice(coupe + 1);

const localites = new Set<string>();
for (const l of readFileSync(fichierLocalites, "utf8").split("\n")) if (l.trim()) for (const f of formesDeLocalite(l.trim())) localites.add(f);

const fiches = new Map<string, { nom: string; adresse: string }>();
for (const f of bureaux) {
  for (const ligne of readFileSync(f, "utf8").split("\n")) {
    const [id, nom, adresse] = ligne.split("\t");
    if (id && nom) fiches.set(id, { nom, adresse: adresse ?? "" });
  }
}
const hote = (u: string) => {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};
const bons = new Map<string, string>();
for (const f of sites) {
  for (const ligne of readFileSync(f, "utf8").split("\n")) {
    if (!ligne.trim()) continue;
    const o = JSON.parse(ligne) as { fiche_id?: string; rapport?: { website?: string | null } };
    const h = o.rapport?.website ? hote(o.rapport.website) : null;
    if (o.fiche_id && h) bons.set(o.fiche_id, h);
  }
}

const lister = process.env.MESURE_LISTER === "1";
let avecAdresse = 0;
let bonsTrouves = 0;
let avecPrenom = 0;
const exemplesPrenom: string[] = [];
for (const [id, f] of fiches) {
  const a = adressesEvidentes(f.nom, { bureau: true, localites, localiteDeLaFiche: localityOf(f.adresse) });
  if (a.length) avecAdresse++;
  const b = bons.get(id);
  if (b && a.some((u) => hote(u) === b)) {
    bonsTrouves++;
    if (lister) console.error(`BON\t${f.nom}\t${b}`);
  }
  const mots = searchKey(f.nom).split(" ");
  if (a.length && mots.some((m) => PRENOMS.has(m))) {
    avecPrenom++;
    if (exemplesPrenom.length < 8) exemplesPrenom.push(`${f.nom} → ${a.slice(0, 2).map((u) => hote(u)).join(", ")}`);
  }
}
console.log(JSON.stringify({ fiches: fiches.size, bonsSitesConnus: bons.size, avecAdresse, bonsTrouves, avecPrenomEtAdresse: avecPrenom, exemplesPrenom }, null, 1));
