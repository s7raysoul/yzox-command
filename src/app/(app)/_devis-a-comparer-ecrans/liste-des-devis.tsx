"use client";

import { useEffect, useState } from "react";
import { Carte } from "@/kit/carte";
import { verdictsDesComparaisons, type GroupeDeLaListe, type VerdictDeLaListe } from "./appels";
import { LigneDevisRecu, verdictDuDevis } from "./ligne-devis-recu";

// La liste des devis reçus, par chantier. Le verdict de chaque devis (sa première comparaison) vient du résumé gardé par la
// base (`resume`, lu avec la liste). Seules les comparaisons sans résumé sont recalculées APRÈS l'affichage
// (verdictsDesComparaisons, aucune lecture lourde, par paquets de 20), qui pose leur résumé pour la fois suivante.

const PAQUET = 20;

export function ListeDesDevis({ groupes, noms, quand }: { groupes: GroupeDeLaListe[]; noms: [string, string][]; quand: Record<string, string> }) {
  const [verdicts, setVerdicts] = useState<Record<string, VerdictDeLaListe>>({});
  const premieres = groupes.flatMap((g) => g.devis.map((d) => d.comparaisons[0])).filter((c) => c && !c.devisEfface);
  const ids = premieres.filter((c) => !c.resume).map((c) => c.id);
  const cle = ids.join(",");

  useEffect(() => {
    if (!cle) return;
    let arrete = false;
    void (async () => {
      const tous = cle.split(",");
      for (let i = 0; i < tous.length && !arrete; i += PAQUET) {
        const r = await verdictsDesComparaisons(tous.slice(i, i + PAQUET)).catch(() => null);
        if (arrete || !r || "error" in r) return;
        setVerdicts((avant) => ({ ...avant, ...Object.fromEntries(r.map((v) => [v.comparaisonId, v])) }));
      }
    })();
    return () => {
      arrete = true;
    };
  }, [cle]);

  const lesNoms = new Map(noms);
  return groupes.map((g) => (
    <Carte key={g.chantier?.id ?? "sans-chantier"} id={g.chantier ? `chantier-${g.chantier.id}` : "sans-chantier"} titre={g.chantier?.titre ?? "Sans chantier"} compteur={g.devis.length} className="scroll-mt-20">
      {g.devis.map((d) => (
        <LigneDevisRecu key={d.id} d={d} noms={lesNoms} quand={quand[d.id] ?? "récemment"} verdict={verdictDuDevis(d, verdicts)} />
      ))}
    </Carte>
  ));
}
