import { Scale } from "lucide-react";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import type { DevisDeLaListe, VerdictDeLaListe } from "./appels";
import { adresseDuDevis, chf, MOT_DU_SENS, pctSigne, type SensEcran } from "./ecran";

/** Les totaux du devis reçu en mots (jamais le code). */
export function totauxEnMots(t: string): { mot: string; ton: "action" | "presse" | "neutre" } {
  if (t === "juste") return { mot: "Totaux justes", ton: "action" };
  if (t === "écart") return { mot: "Un total ne tombe pas juste", ton: "presse" };
  return { mot: "Sans total à contrôler", ton: "neutre" };
}

/** Le verdict d'une comparaison en une pastille : « Plus cher, +13 % », « Pas encore de verdict », « Se compare… ». */
export function verdictEnPastille(v: VerdictDeLaListe | undefined, devisEfface = false): { mot: string; ton: "action" | "presse" | "neutre" } | null {
  if (devisEfface) return { mot: "Votre devis cible est effacé", ton: "neutre" };
  if (!v || !v.verdict) return null;
  if (v.enRapprochement) return { mot: "Se compare…", ton: "neutre" };
  // Sans verdict net : où il en est (relecture du 11.12.2026), d'après le résumé : la part du montant comparée et les lignes
  // sans prix (le même compte que la comparaison : toutes les lignes, « pour information » comprises).
  if (!v.verdict.net) return { mot: avancementEnMots(v.partComparee, v.sansPrix), ton: "neutre" };
  const sens = v.verdict.sens as SensEcran;
  const mot = `${MOT_DU_SENS[sens] ?? "Comparé"}, ${pctSigne(v.verdict.pct)}`;
  return { mot, ton: sens === "plus_cher" || sens === "beaucoup_plus_cher" ? "presse" : "action" };
}

/** L'avancement d'une comparaison sans verdict : « Comparé à 12 %, 3 lignes sans prix » ; jamais « 100 % » s'il en manque. */
export function avancementEnMots(part: number, sansPrix: number): string {
  const lignes = sansPrix === 1 ? "1 ligne sans prix" : `${sansPrix} lignes sans prix`;
  if (part > 0) {
    const pct = part >= 1 ? 100 : Math.min(99, Math.max(1, Math.round(part * 100)));
    return `Comparé à ${pct} %${sansPrix > 0 ? `, ${lignes}` : ""}`;
  }
  return sansPrix > 0 ? lignes : "Pas encore de verdict";
}

/**
 * La même règle partout (liste, fiche du chantier, fiche de l'architecte) : le verdict d'un devis est celui de sa première
 * comparaison (recalculé s'il vient de l'être, sinon le résumé gardé) ; aucun pour une comparaison dont le devis cible est
 * effacé (la pastille dit alors « Votre devis cible est effacé »).
 */
export function verdictDuDevis(d: DevisDeLaListe, recalcules: Readonly<Record<string, VerdictDeLaListe>> = {}): VerdictDeLaListe | undefined {
  const c = d.comparaisons[0];
  if (!c || c.devisEfface) return undefined;
  return recalcules[c.id] ?? c.resume ?? undefined;
}

/**
 * Un devis reçu dans la liste : son libellé en entier (entreprise, date, nature : composé par le code ; c'est la nature qui
 * distingue deux devis de la même entreprise, jamais coupée), puis son total hors TVA, ses lignes, quand il a été déposé, à
 * quels prix il est comparé, et ses pastilles (le verdict, arrivé après l'affichage ; les totaux). Un appui ouvre sa première
 * comparaison.
 */
export function LigneDevisRecu({ d, noms, quand, verdict }: { d: DevisDeLaListe; noms: ReadonlyMap<string, string>; quand: string; verdict?: VerdictDeLaListe }) {
  const totaux = totauxEnMots(d.totaux);
  const premiere = d.comparaisons[0];
  const v = premiere ? verdictEnPastille(verdict, premiere.devisEfface) : null;
  const comparaisons = d.comparaisons.map((c) => `${noms.get(c.companyId) ?? "Entreprise"}${c.cible === "devis" ? " (votre devis)" : ""}`);
  const detail = [d.totalHt === null ? null : `${d.monnaie} ${chf(d.totalHt)} HT`, d.elements === 1 ? "1 ligne" : `${d.elements} lignes`, `déposé ${quand}`].filter(Boolean).join(" · ");
  return (
    <Ligne
      href={adresseDuDevis(d.id, { c: premiere?.id ?? null })}
      pastille={<Scale />}
      titre={d.libelle}
      titreEntier
      sousTitreEntier
      sousTitre={
        <>
          <span className="block">{detail}</span>
          <span className="block">{comparaisons.length ? `Face à ${comparaisons.join(", ")}` : "Pas encore comparé"}</span>
          {d.architecte && <span className="block">Remis par {d.architecte.nom}</span>}
          <span className="mt-1 flex flex-wrap gap-1.5">
            {v && (
              <Pastille ton={v.ton} className="py-0.5">
                {v.mot}
              </Pastille>
            )}
            <Pastille ton={totaux.ton} className="py-0.5">
              {totaux.mot}
            </Pastille>
          </span>
        </>
      }
      fleche
    />
  );
}
