import { FileCheck2, FileWarning, FileX2, ReceiptSwissFranc } from "lucide-react";
import type { Metadata } from "next";
import { lireDocuments } from "@/achats/lecture";
import { aRegarder, adresseDuDocument, etatDocument, fournisseurCourt, montantEnClair, noteDeLecture, nomDocument, parMois, phraseDocuments, type DocumentLu } from "@/achats/prix-achat";
import { requireUser } from "@/lib/auth";
import { MONTHS, shortDate, todayZurich } from "@/lib/format";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { SousTitreGroupe } from "@/kit/tuile";

export const metadata: Metadata = { title: "Factures déposées" };

// Les factures déposées (lot « prix-achat ») : une ligne par document lu (facture, avoir, offre, confirmation de commande),
// avec son fournisseur, son numéro, sa date, son total hors TVA et son état en mots : « Lue, total juste » (ses prix sont
// entrés), « Total différent » avec l'écart et les deux nombres, les lignes mises de côté. Ce qui est à regarder vient
// d'abord ; puis tous les documents, par mois. Un appui ouvre le document (ses lignes, ses gestes, son fichier).
//
// Lecture : une lecture de table (les documents), aucune fonction de la base.

/** « novembre 2026 » (clé AAAA-MM) ; sans date : « Sans date ». */
function mois(cle: string) {
  if (!cle) return "Sans date";
  const [annee, m] = cle.split("-");
  const nom = MONTHS[Number(m) - 1] ?? cle;
  return `${nom.charAt(0).toUpperCase()}${nom.slice(1)} ${annee}`;
}


export default async function FacturesDeposees() {
  const { supabase } = await requireUser();
  const docs = await lireDocuments(supabase);
  const regarder = docs.filter(aRegarder);
  const aujourdhui = todayZurich();

  return (
    <>
      <EnTeteSousPage retour={{ href: "/prix-achat", label: "Prix d'achat", arriere: true }} titre="Prix d'achat" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Factures déposées</h1>
        <p className="mt-1.5 text-courant text-encre-2">{phraseDocuments(docs)}</p>
      </div>

      <div className="flex flex-col gap-3 px-3 pt-4 lg:gap-4">
        {docs.length === 0 ? (
          <Carte>
            <EtatVide icone={ReceiptSwissFranc} titre="Aucun document pour l'instant">
              Les factures, offres et confirmations de commande des fournisseurs arrivent ici une fois lues, avec leur état.
            </EtatVide>
          </Carte>
        ) : (
          <>
            {regarder.length > 0 && (
              <Carte titre="À regarder" compteur={regarder.length}>
                <p className="px-[18px] pb-1 text-second text-encre-2">Un total qui ne tombe pas juste, pas encore gardé, ou une ligne mise de côté qui attend votre choix.</p>
                {regarder.map((d) => (
                  <LigneDocument key={d.id} d={d} aujourdhui={aujourdhui} />
                ))}
              </Carte>
            )}
            <Carte titre="Tous les documents" compteur={docs.length}>
              {parMois(docs).map((g) => (
                <section key={g.cle || "sans-date"} aria-label={mois(g.cle)}>
                  <SousTitreGroupe className="pt-3">{mois(g.cle)}</SousTitreGroupe>
                  {g.docs.map((d) => (
                    <LigneDocument key={d.id} d={d} aujourdhui={aujourdhui} />
                  ))}
                </section>
              ))}
            </Carte>
          </>
        )}
      </div>
    </>
  );
}

const ICONES = { juste: FileCheck2, ecart: FileWarning, "non-lu": FileX2 } as const;
const TONS = { juste: "document", ecart: "presse", "non-lu": "neutre" } as const;

/**
 * Un document : son fournisseur ; en gris son type, son numéro et sa date ; son état en mots (vert : lu et juste ; orangé : à
 * regarder, avec l'écart et les deux nombres) ; à droite son total hors TVA.
 */
function LigneDocument({ d, aujourdhui }: { d: DocumentLu; aujourdhui: string }) {
  const etat = etatDocument(d);
  const Icone = ICONES[etat.ton];
  const note = etat.ton !== "juste" ? noteDeLecture(d.explication) : null;
  return (
    <Ligne
      href={adresseDuDocument(d.id)}
      pastille={<Icone />}
      tonPastille={TONS[etat.ton]}
      titre={fournisseurCourt(d.fournisseur)}
      sousTitreEntier
      sousTitre={
        <>
          {/* La date courte, jamais coupée (« 12 août ») : le mois et l'année sont dans le titre du groupe. */}
          <span className="block">{[nomDocument(d), d.date_document ? (shortDate(d.date_document, aujourdhui) ?? "").replaceAll(" ", " ") : "sans date"].join(", ")}</span>
          <span className={cn("block font-semibold", etat.ton === "juste" ? "text-action-texte" : etat.ton === "ecart" ? "text-presse" : "text-encre")}>{etat.titre}</span>
          {etat.detail && <span className="block">{etat.detail}</span>}
          {note && <span className="block [overflow-wrap:anywhere]">{note}</span>}
        </>
      }
      chiffre={d.total_ht_imprime !== null ? <span className="tabular-nums">{montantEnClair(d.total_ht_imprime)}</span> : undefined}
      sousChiffre={d.total_ht_imprime !== null ? `${d.monnaie} hors TVA` : "sans total"}
    />
  );
}
