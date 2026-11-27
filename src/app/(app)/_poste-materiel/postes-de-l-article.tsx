"use client";

import { ChevronRight, CircleAlert, Link2Off } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { PosteDeLArticle } from "@/achats/poste-materiel";
import { defaireLeLien, refaireLeLien } from "@/achats/poste-materiel-actions";
import { NOM_APPLICATION } from "@/brand/nom";
import { Carte } from "@/kit/carte";
import { useMessage } from "@/kit/message";
import { coupe, quantiteParUnite } from "./pieces";

// La fiche d'un article des prix d'achat (lot « poste-materiel ») : les postes des bibliothèques qui l'utilisent. Chacun mène
// à son prix posé ; « Défaire le lien » (le mot, avec l'icône) le retire, « Annuler » dans le message le refait ; aucun prix ne
// change, ni le prix posé ni le prix d'achat. Un poste modifié depuis le lien, ou qui n'est plus dans les prix posés, le dit.
// Un échec se dit sous le poste, là où l'on a appuyé. Aucune lecture ici : la liste vient de la page.

/** L'adresse du prix posé d'un poste : la liste des prix de son entreprise, cherchée sur le début de sa désignation. */
export function adresseDuPrixPose(companyId: string, designation: string): string {
  // La recherche de la page retire ces signes : on cherche sur ce qui les précède.
  const debut = designation.split(/[%_,()*"\\]/)[0].trim().slice(0, 60);
  return `/entreprises/${companyId}/prix${debut ? `?q=${encodeURIComponent(debut)}` : ""}`;
}

export function PostesDeLArticle({ postes, uniteArticle }: { postes: readonly PosteDeLArticle[]; uniteArticle: string | null }) {
  const router = useRouter();
  const montrer = useMessage();
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<{ lien: string; texte: string } | null>(null);

  async function defaire(p: PosteDeLArticle) {
    setEnCours(p.lienId);
    setErreur(null);
    const r = await defaireLeLien(p.lienId).catch(() => ({ error: "Pas de réseau : le lien n'est pas défait. Réessayez." }));
    setEnCours(null);
    if ("error" in r) return setErreur({ lien: p.lienId, texte: r.error });
    router.refresh();
    const refaire = r.refaire;
    montrer(
      `Lien défait : « ${coupe(p.designation, 60)} » n'a plus de matériel. Aucun prix ne change.`,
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
          <ul>
            {postes.map((p) => {
              const detail = [
                p.entreprise,
                quantiteParUnite(p.quantite, uniteArticle, p.unite),
                p.etat === "a_confirmer" ? "le poste a changé depuis : à reconfirmer" : p.etat === "absent" ? "n'est plus dans vos prix posés" : null,
              ]
                .filter(Boolean)
                .join(", ");
              const contenu = (
                <>
                  <span className="line-clamp-2 text-courant leading-snug font-semibold [overflow-wrap:anywhere]">{p.designation}</span>
                  <span className="mt-0.5 block text-second text-encre-2">{detail}</span>
                </>
              );
              return (
                <li key={`${p.lienId}-${p.posteId ?? "absent"}`} className="border-t border-filet px-[18px] py-2.5 first:border-t-0">
                  {p.etat === "absent" ? (
                    <div className="min-w-0">{contenu}</div>
                  ) : (
                    <Link href={adresseDuPrixPose(p.companyId, p.designation)} className="group flex min-h-11 items-start gap-2 hover:text-encre">
                      <span className="min-w-0 flex-1">{contenu}</span>
                      <ChevronRight aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2 group-hover:text-encre" />
                    </Link>
                  )}
                  <button
                    type="button"
                    disabled={enCours === p.lienId}
                    onClick={() => void defaire(p)}
                    className="mt-0.5 inline-flex min-h-11 items-center gap-1.5 text-second font-bold text-encre-2 underline decoration-filet-fort underline-offset-4 hover:text-encre disabled:opacity-50"
                  >
                    <Link2Off aria-hidden className="size-4 stroke-2" />
                    Défaire le lien
                  </button>
                  {erreur?.lien === p.lienId && (
                    <p role="alert" className="mt-1 flex items-start gap-1.5 text-second font-semibold text-erreur">
                      <CircleAlert aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
                      {erreur.texte}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="px-[18px] pt-1 pb-3 text-second text-encre-2">Aucun poste de vos prix posés n&apos;utilise cet article. Le lien se fait depuis un devis, avec « Proposer un prix », ou depuis un prix posé.</p>
      )}
    </Carte>
  );
}
