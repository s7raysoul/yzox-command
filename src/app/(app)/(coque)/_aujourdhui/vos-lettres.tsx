import { FileText, Mail, MailQuestion, Printer, Repeat, type LucideIcon } from "lucide-react";
import { Fragment } from "react";
import { Carte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { commentPart, detailFamille, estDernierEchec, lienFamille, lienFamilleDepuisLaListe, nombreDeLettresEtOffres, parFamille, titreFamille, type Famille, type LigneLettres } from "@/lettres/vos-lettres";
import { RelancerChiffrage } from "./relancer-chiffrage";
import { Pastille } from "@/kit/pastille";

// « Vos lettres et offres » (lot 4, capture 14 de la maquette, variante 1) : une ligne par famille non vide, son nombre (le
// nombre de ses lignes dans lettres_et_offres) à droite, ce qu'elle contient dessous ; un appui mène à sa seule ligne ou à la
// liste courte de ses lignes. Toute vide : une phrase courte à sa place. Lecture manquée : on le dit.

const ICONES: Record<Famille, LucideIcon> = {
  lettres_a_relire: FileText,
  est_elle_partie: MailQuestion,
  offres_a_preparer: FileText,
  lettres_a_imprimer: Printer,
  a_relancer: Repeat,
};

/**
 * dansLaListe : la carte posée sur la page « Vos lettres et offres » elle-même. Son titre est celui de la page (écrit une seule
 * fois), et chaque appui y ramène : une famille par « depuis=liste », une lettre, une offre ou un devis par lienDepuisLaListe.
 */
export function CarteVosLettres({ lignes, jour, dansLaListe = false }: { lignes: LigneLettres[] | null; jour: string; dansLaListe?: boolean }) {
  const titre = dansLaListe ? undefined : "Vos lettres et offres";
  if (lignes === null) {
    return (
      <Carte titre={titre}>
        <p className="flex items-start gap-3 px-[18px] pb-3 text-courant text-encre-2">
          <Mail aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
          Vos lettres et offres n&apos;ont pas pu être lues. Rechargez la page dans un instant.
        </p>
      </Carte>
    );
  }
  const familles = parFamille(lignes);
  // Rien en cours : une phrase courte à la place de la carte (D10), pour savoir où les lettres arriveront.
  if (familles.length === 0) {
    return (
      <p className="flex items-start gap-3 px-2 text-courant text-encre-2">
        <Mail aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2" />
        Aucune lettre ni offre en cours : elles arriveront ici quand vous garderez un chantier.
      </p>
    );
  }
  return (
    <Carte titre={titre} compteur={titre ? nombreDeLettresEtOffres(lignes) : undefined} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {familles.map(({ famille, lignes: l }) => {
        const Icone = ICONES[famille];
        // Une seule offre dont le dernier chiffrage a échoué : le geste sous sa ligne (la raison est dans la ligne).
        const echec = famille === "offres_a_preparer" && l.length === 1 && estDernierEchec(l[0]) && l[0].project_id ? l[0] : null;
        return (
          <Fragment key={famille}>
          <Ligne
            pastille={<Icone />}
            titre={titreFamille(famille, l)}
            titreSurDeuxLignes
            sousTitre={detailFamille(famille, l, jour)}
            sousTitreEntier
            // Une lettre à relire seule dit comment elle part, comme dans la liste (G15) : « À envoyer », « À poster », « À appeler ».
            chiffre={famille === "lettres_a_relire" && l.length === 1 ? undefined : l.length}
            etat={
              famille === "lettres_a_relire" && l.length === 1 ? (
                <Pastille ton={l[0].relire_sorte === "appel" ? "action" : "neutre"}>{commentPart(l[0].relire_sorte === "appel" ? "telephone" : l[0].canal).mot}</Pastille>
              ) : undefined
            }
            href={dansLaListe ? lienFamilleDepuisLaListe(famille, l) : lienFamille(famille, l)}
            fleche
          />
          {echec?.project_id && <RelancerChiffrage projectId={echec.project_id} companyId={echec.company_id} />}
          </Fragment>
        );
      })}
    </Carte>
  );
}
