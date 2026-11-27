"use client";

import { Link2Off } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PosteDeLArticle } from "@/achats/poste-materiel";
import { defaireLeLien, refaireLeLien } from "@/achats/poste-materiel-actions";
import { NOM_APPLICATION } from "@/brand/nom";
import { Carte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { useMessage } from "@/kit/message";
import { fois, uniteEnMots } from "./pieces";

// La fiche d'un article des prix d'achat (lot « poste-materiel ») : les postes des bibliothèques qui l'utilisent. Le rond
// défait le lien, « Annuler » dans le message le refait ; aucun prix ne change, ni le prix posé ni le prix d'achat. Un poste
// modifié depuis le lien, ou qui n'est plus dans les prix posés, le dit. Aucune lecture ici : la liste vient de la page.

const court = (t: string) => (t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t);

export function PostesDeLArticle({ postes, uniteArticle }: { postes: readonly PosteDeLArticle[]; uniteArticle: string | null }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, setEnCours] = useState<string | null>(null);

  async function defaire(p: PosteDeLArticle) {
    setEnCours(p.lienId);
    const r = await defaireLeLien(p.lienId).catch(() => ({ error: "Pas de réseau : le lien n'est pas défait. Réessayez." }));
    setEnCours(null);
    if ("error" in r) return montrer(r.error);
    router.refresh();
    const refaire = r.refaire;
    montrer(
      `Lien défait : « ${court(p.designation)} » n'a plus de matériel. Aucun prix ne change.`,
      refaire
        ? {
            annuler: async () => {
              const a = await refaireLeLien(refaire);
              router.refresh();
              return a;
            },
          }
        : undefined,
    );
  }

  return (
    <Carte titre="Utilisé par ces postes" compteur={postes.length}>
      {postes.length > 0 ? (
        <>
          <p className="px-[18px] pb-1 text-second text-encre-2">
            Ces postes de vos prix posés utilisent cet article : {NOM_APPLICATION} s&apos;en sert pour proposer un prix voisin. Défaire le lien ne change aucun prix.
          </p>
          {postes.map((p) => (
            <Ligne
              key={`${p.lienId}-${p.posteId ?? "absent"}`}
              titre={p.designation}
              titreSurDeuxLignes
              sousTitre={[
                p.entreprise,
                `${fois(p.quantite)}${uniteEnMots(uniteArticle)} par ${uniteEnMots(p.unite)}`,
                p.etat === "a_confirmer" ? "le poste a changé depuis : à reconfirmer" : p.etat === "absent" ? "n'est plus dans vos prix posés" : null,
              ]
                .filter(Boolean)
                .join(", ")}
              actionRonde={
                enCours === p.lienId
                  ? undefined
                  : {
                      icone: Link2Off,
                      label: `Défaire le lien avec « ${court(p.designation)} »`,
                      onClick: () => void defaire(p),
                    }
              }
            />
          ))}
        </>
      ) : (
        <p className="px-[18px] pt-1 pb-3 text-second text-encre-2">Aucun poste de vos prix posés n&apos;utilise cet article. Le lien se fait depuis un devis, avec « Proposer un prix », ou depuis un prix posé.</p>
      )}
    </Carte>
  );
}
