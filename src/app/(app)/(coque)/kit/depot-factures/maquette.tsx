"use client";

import { Check, CircleDashed, Copy, FileCheck2, FileQuestion, FileUp, FileWarning, FileX2, LoaderCircle, ScanLine } from "lucide-react";
import { Bouton } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";

// MAQUETTE (lot « prix-achat ») : le dépôt de nouvelles factures, en tête de la page Prix d'achat, à soumettre au patron
// avant de le construire. Rien n'est branché : aucun fichier n'est envoyé, aucune lecture par l'IA, rien n'est écrit en base.
// Les exemples reprennent des fournisseurs et des articles des vraies factures ; les états montrés sont des exemples. En
// développement seulement (sous /kit : introuvable en production, proxy.ts).

export function MaquetteDepot() {
  return (
    <div className="space-y-3.5 lg:max-w-[760px] lg:space-y-5">
      <p className="rounded-tuile bg-presse-fond px-4 py-2.5 text-second font-bold text-presse">Maquette : rien n&apos;est envoyé ni lu, les états sont des exemples.</p>
      <div className="px-1 pt-1 lg:pt-0">
        <h1 className="text-titre">Prix d&apos;achat fournisseurs</h1>
        <p className="mt-1.5 text-courant text-encre-2">Le matériel payé aux fournisseurs, lu sur leurs factures, pour tout le groupe.</p>
      </div>

      {/* Le geste : un bouton, plusieurs fichiers à la fois (PDF ou photos) ; sur ordinateur, on peut aussi les glisser ici. */}
      <Carte className="px-[18px] py-4">
        <Bouton icone={FileUp} large>
          Déposer des factures
        </Bouton>
        <p className="mt-2.5 text-center text-second text-encre-2">
          PDF ou photos, plusieurs à la fois. <span className="hidden lg:inline">Ou glissez les fichiers sur cette carte.</span>
        </p>
      </Carte>

      <h2 className="px-1 pt-2 text-titre-carte font-bold text-encre-2">Pendant la lecture</h2>
      <Carte titre="Factures en lecture" compteur="2 sur 5">
        <p className="px-[18px] pb-1 text-courant text-encre-2">Vous pouvez quitter cette page : la lecture continue.</p>
        <LigneFichier nom="Facture Gétaz 28679404.pdf" etat="lue" />
        <LigneFichier nom="Facture Würth 4062876323.pdf" etat="lue" />
        <LigneFichier nom="Photo facture Roulin.jpg" etat="lit" />
        <LigneFichier nom="Facture Gétaz 28647946.pdf" etat="file" />
        <LigneFichier nom="Bon de livraison Gétaz.pdf" etat="file" />
      </Carte>

      <h2 className="px-1 pt-2 text-titre-carte font-bold text-encre-2">Après la lecture</h2>
      <Carte titre="À vous de voir" compteur={2}>
        <p className="px-[18px] pb-1 text-courant text-encre-2">Seulement ce qui attend votre choix : un total qui ne tombe pas juste, une ligne que la lecture a mise de côté.</p>

        {/* Total différent : rien n'entre tant qu'il n'a pas choisi. */}
        <Resultat
          icone={FileWarning}
          ton="presse"
          titre="Romande Energie, facture 90346693"
          etat="Total différent de 0.01 CHF"
          detail="Les lignes font 7'343.28, la facture dit 7'343.29. Rien n'est entré pour l'instant."
        >
          <Bouton variante="secondaire" taille="compacte">
            Voir les lignes
          </Bouton>
          <Bouton variante="discret" taille="compacte">
            Garder quand même
          </Bouton>
        </Resultat>

        {/* Lignes mises de côté : la ligne telle qu'imprimée, jamais devinée. */}
        <Resultat
          icone={ScanLine}
          ton="presse"
          titre="Würth, facture 4062710872"
          etat="1 ligne mise de côté"
          detail="Les autres lignes sont entrées. Celle-ci n'a pas pu être lue ; la voici telle qu'imprimée :"
        >
          <p className="w-full rounded-tuile bg-carte-2 px-3.5 py-2.5 text-second text-encre [overflow-wrap:anywhere]">0996890001 090 1 2 1 -247.15 1 -247.23</p>
          <Bouton variante="secondaire" taille="compacte">
            Taper le prix
          </Bouton>
          <Bouton variante="discret" taille="compacte">
            Laisser de côté
          </Bouton>
        </Resultat>
      </Carte>

      <Carte titre="Le reste, sans geste à faire" compteur={5}>
        <Ligne
          pastille={<FileCheck2 />}
          tonPastille="document"
          titre="Gétaz-Miauton, facture 28679404"
          titreSurDeuxLignes
          sousTitreEntier
          sousTitre={
            <>
              <span className="block font-semibold text-action-texte">Lue, total juste</span>
              <span className="block">13 lignes lues, leurs prix sont entrés</span>
            </>
          }
          chiffre="16'340.86"
          sousChiffre="CHF hors TVA"
        />
        <Ligne
          pastille={<FileCheck2 />}
          tonPastille="document"
          titre="Würth, facture 4062876323"
          titreSurDeuxLignes
          sousTitreEntier
          sousTitre={
            <>
              <span className="block font-semibold text-action-texte">Lue, total juste</span>
              <span className="block">7 prix entrés</span>
            </>
          }
          chiffre="364.17"
          sousChiffre="CHF hors TVA"
        />
        <Ligne
          pastille={<Copy />}
          titre="Facture Gétaz 28647946.pdf"
          titreSurDeuxLignes
          sousTitreEntier
          sousTitre={
            <>
              <span className="block font-semibold text-encre">Déjà connue</span>
              <span className="block">Cette facture est déjà là, déposée le 11 novembre : rien n&apos;est fait.</span>
            </>
          }
        />
        <Ligne
          pastille={<FileQuestion />}
          titre="Bon de livraison Gétaz.pdf"
          titreSurDeuxLignes
          sousTitreEntier
          sousTitre={
            <>
              <span className="block font-semibold text-encre">Pas une facture</span>
              <span className="block">On y lit un bon de livraison, sans prix : rien n&apos;est entré.</span>
            </>
          }
        />
        <Ligne
          pastille={<FileX2 />}
          titre="Photo facture Roulin.jpg"
          titreSurDeuxLignes
          sousTitreEntier
          sousTitre={
            <>
              <span className="block font-semibold text-encre">Illisible</span>
              <span className="block">La photo est floue : reprenez-la à plat, à la lumière, puis déposez-la.</span>
            </>
          }
        />
      </Carte>
    </div>
  );
}

/** Un fichier en lecture : en file, se lit, lue. Aucun pourcentage : seulement ce qui est vrai. */
function LigneFichier({ nom, etat }: { nom: string; etat: "file" | "lit" | "lue" }) {
  const Icone = etat === "lue" ? Check : etat === "lit" ? LoaderCircle : CircleDashed;
  return (
    <Ligne
      pastille={<Icone className={cn(etat === "lit" && "animate-spin motion-reduce:animate-none")} />}
      tonPastille={etat === "lue" ? "document" : "neutre"}
      titre={nom}
      titreSurDeuxLignes
      etat={<Pastille ton={etat === "lue" ? "action" : "neutre"}>{etat === "lue" ? "Lue" : etat === "lit" ? "Se lit…" : "En file"}</Pastille>}
    />
  );
}

/** Un résultat qui attend un choix : ce qui ne va pas, en mots, puis les deux gestes. */
function Resultat({
  icone: Icone,
  ton,
  titre,
  etat,
  detail,
  children,
}: {
  icone: typeof FileWarning;
  ton: "presse";
  titre: string;
  etat: string;
  detail: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border-t border-filet px-[18px] py-3 first-of-type:border-t-0">
      <div className="flex items-start gap-3.5">
        <span aria-hidden className={cn("grid size-11 shrink-0 place-items-center rounded-full [&_svg]:size-[22px] [&_svg]:stroke-2", ton === "presse" && "bg-presse-point text-sur-presse-point")}>
          <Icone />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-courant leading-[1.3] font-semibold">{titre}</p>
          <p className="mt-0.5 text-second font-semibold text-presse">{etat}</p>
          <p className="mt-0.5 text-second text-encre-2">{detail}</p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2 pl-[58px]">{children}</div>
    </div>
  );
}
