import { FileText, Mail, MailQuestion, Printer, Repeat, type LucideIcon } from "lucide-react";
import { Carte } from "@/kit/carte";
import { Ligne } from "@/kit/ligne";
import { detailFamille, lienFamille, parFamille, titreFamille, type Famille, type LigneLettres } from "@/lettres/vos-lettres";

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

export function CarteVosLettres({ lignes, jour }: { lignes: LigneLettres[] | null; jour: string }) {
  if (lignes === null) {
    return (
      <Carte titre="Vos lettres et offres">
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
    <Carte titre="Vos lettres et offres" compteur={lignes.length} className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
      {familles.map(({ famille, lignes: l }) => {
        const Icone = ICONES[famille];
        return (
          <Ligne
            key={famille}
            pastille={<Icone />}
            titre={titreFamille(famille, l)}
            titreSurDeuxLignes
            sousTitre={detailFamille(famille, l, jour)}
            sousTitreEntier
            chiffre={l.length}
            href={lienFamille(famille, l)}
            fleche
          />
        );
      })}
    </Carte>
  );
}
