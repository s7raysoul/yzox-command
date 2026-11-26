import { FileCheck2, FileWarning, FileX2 } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { lireDocument, type LigneDuDocument } from "@/achats/lecture";
import { etatDocument, fournisseurCourt, lignesAVoir, montantEnClair, nomDocument, noteDeLecture, parUnite, prixEnClair, quantiteEnMots, titreDuDocument } from "@/achats/prix-achat";
import { requireUser } from "@/lib/auth";
import { longDate } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { Ligne } from "@/kit/ligne";
import { GesteLigneDeCote } from "../../../(coque)/prix-achat/a-voir";
import { GestesDuDocument } from "./gestes";

// Un document déposé (lot « prix-achat », « Voir les lignes ») : son état en mots, ses lignes telles que la lecture les a
// entrées (quantité, prix net par unité, montant), les lignes mises de côté avec leurs gestes, puis « Voir la facture » (le
// fichier par un lien signé de courte durée, jamais public), « Garder quand même » pour un total différent, « Retirer ce
// document ». Aucun prix n'est modifiable ici : un prix d'achat est un fait tiré d'une facture.
//
// Lectures : deux lectures de table (le document, ses lignes), aucune fonction de la base.

type Params = { id?: string | string[] };

const lire = cache(async (id: string) => {
  const { supabase } = await requireUser();
  return lireDocument(supabase, id);
});

const idLu = (p: Params) => {
  const id = Array.isArray(p.id) ? p.id[0] : p.id;
  return id && UUID_RE.test(id) ? id : null;
};

export async function generateMetadata({ searchParams }: { searchParams: Promise<Params> }): Promise<Metadata> {
  const id = idLu(await searchParams);
  const lu = id ? await lire(id) : null;
  return { title: lu ? titreDuDocument(lu.doc) : "Document introuvable" };
}

export default async function DocumentDepose({ searchParams }: { searchParams: Promise<Params> }) {
  const id = idLu(await searchParams);
  if (!id) notFound();
  const lu = await lire(id);
  if (!lu) notFound();
  const { doc, lignes } = lu;
  const etat = etatDocument(doc);
  const Icone = etat.ton === "juste" ? FileCheck2 : etat.ton === "ecart" ? FileWarning : FileX2;
  const deCote = lignesAVoir(doc);
  // La note de la lecture redit les lignes de côté quand la base les garde avec leur texte (elles sont montrées plus bas).
  const note = etat.ton !== "juste" && !(doc.lignes_de_cote && doc.lignes_de_cote.length > 0) ? noteDeLecture(doc.explication) : null;
  // « Garder quand même » : un document dont les prix ne comptent pas encore (total différent ou rien de lu), pas encore gardé.
  const aGarder = doc.compte === false && !doc.garde_le;

  return (
    <>
      <EnTeteSousPage retour={{ href: "/prix-achat", label: "Prix d'achat", arriere: true }} titre="Prix d'achat" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">{fournisseurCourt(doc.fournisseur)}</h1>
        <p className="mt-1.5 text-courant text-encre-2">
          {[nomDocument(doc), doc.date_document ? longDate(doc.date_document) : "sans date", doc.fournisseur !== fournisseurCourt(doc.fournisseur) ? doc.fournisseur : null].filter(Boolean).join(" · ")}
        </p>
      </div>

      <div className="flex flex-col gap-3 px-3 pt-4 lg:max-w-[760px] lg:gap-4">
        <Carte>
          <Ligne
            pastille={<Icone />}
            tonPastille={etat.ton === "juste" ? "document" : etat.ton === "ecart" ? "presse" : "neutre"}
            titre={<span className={cn(etat.ton === "juste" ? "text-action-texte" : etat.ton === "ecart" ? "text-presse" : "text-encre")}>{etat.titre}</span>}
            sousTitreEntier
            sousTitre={
              <>
                {etat.detail && <span className="block">{etat.detail}</span>}
                {aGarder && <span className="block">Rien n&apos;est entré pour l&apos;instant : ses prix ne comptent pas.</span>}
                {doc.garde_le && <span className="block">Gardé quand même : ses prix comptent.</span>}
                {note && <span className="block [overflow-wrap:anywhere]">{note}</span>}
              </>
            }
            chiffre={doc.total_ht_imprime !== null ? <span className="tabular-nums">{montantEnClair(doc.total_ht_imprime)}</span> : undefined}
            sousChiffre={doc.total_ht_imprime !== null ? `${doc.monnaie} hors TVA` : "sans total"}
          />
          <GestesDuDocument id={doc.id} aGarder={aGarder} fichier={Boolean(doc.chemin_fichier)} />
        </Carte>

        {deCote.length > 0 && (
          <Carte titre="Mises de côté" compteur={deCote.length}>
            <p className="px-[18px] pb-1 text-second text-encre-2">La lecture n&apos;a pas pu les lire : les voici telles qu&apos;imprimées, jamais devinées.</p>
            {deCote.map((l) => (
              <div key={l.rang} className="border-t border-filet px-[18px] py-3 first-of-type:border-t-0">
                <GesteLigneDeCote documentId={doc.id} ligne={l} />
              </div>
            ))}
          </Carte>
        )}

        <Carte titre="Lignes lues" compteur={lignes.length}>
          {lignes.length === 0 ? (
            <p className="px-[18px] pb-3 text-courant text-encre-2">Aucune ligne n&apos;a été lue.</p>
          ) : (
            lignes.map((l) => <LigneLue key={l.id} l={l} monnaie={doc.monnaie} />)
          )}
          {lignes.length > 0 && (
            <p className="border-t border-filet px-[18px] py-3 text-second text-encre-2">
              Les lignes font <span className="font-semibold text-encre tabular-nums">{montantEnClair(doc.somme_des_lignes)}</span> {doc.monnaie} hors TVA
              {doc.total_ht_imprime !== null ? (
                <>
                  , le document dit <span className="font-semibold text-encre tabular-nums">{montantEnClair(doc.total_ht_imprime)}</span>.
                </>
              ) : (
                "."
              )}
            </p>
          )}
        </Carte>
      </div>
    </>
  );
}

/** Une ligne lue : la désignation, la quantité et le prix net par unité ; à droite le montant. */
function LigneLue({ l, monnaie }: { l: LigneDuDocument; monnaie: string }) {
  const titre = l.designation ?? (l.article ? `n° ${l.article}` : "Ligne");
  const precisions = [
    l.article && l.designation ? `n° ${l.article}` : null,
    l.quantite !== 1 || l.unite ? `${quantiteEnMots(l.quantite, l.unite)} à ${prixEnClair(l.prix_net_unitaire)} ${parUnite(l.unite, monnaie)}` : null,
    l.nature === "frais" ? "frais" : l.nature === "gratuit" ? "offert" : l.nature === "acompte" ? "acompte" : null,
    l.hors_total ? "variante, hors total" : null,
    l.controle === "écart expliqué" && l.explication ? l.explication : null,
    l.saisie_main ? "prix tapé à la main" : null,
  ].filter(Boolean);
  return (
    <Ligne
      titre={titre}
      titreSurDeuxLignes
      sousTitreEntier
      sousTitre={precisions.length > 0 ? precisions.join(", ") : undefined}
      chiffre={<span className="tabular-nums">{montantEnClair(l.montant)}</span>}
      sousChiffre={monnaie}
    />
  );
}
