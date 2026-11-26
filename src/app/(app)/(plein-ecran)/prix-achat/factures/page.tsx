import { Copy, FileCheck2, FileQuestion, FileWarning, FileX2, ReceiptSwissFranc } from "lucide-react";
import type { Metadata } from "next";
import { phraseDuResultat, repartirLesLectures, type ResultatAchat, type TacheLue } from "@/achats/depot";
import { lireDocuments, lireLecturesRecentes } from "@/achats/lecture";
import { aRegarder, adresseDuDocument, etatDocument, fournisseurCourt, montantEnClair, noteDeLecture, nomDocument, parMois, phraseDocuments, type DocumentLu } from "@/achats/prix-achat";
import { requireUser } from "@/lib/auth";
import { MONTHS, shortDate, todayZurich } from "@/lib/format";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { SousTitreGroupe } from "@/kit/tuile";
import { ARegarder } from "../../../(coque)/prix-achat/a-regarder";

export const metadata: Metadata = { title: "Factures déposées" };

// Les factures déposées (lot « prix-achat ») : d'abord « À regarder » (ce qui attend un choix, avec ses gestes : un total
// différent, un doute, une ligne mise de côté, une lecture qui n'a pas pu se faire), puis « Le reste, sans geste à faire »
// (les lectures des dernières 24 heures : lue et juste, déjà connue, pas une facture, illisible), puis tous les documents par
// mois, chacun avec son état en mots ; un appui ouvre le document (ses lignes, ses gestes, son fichier). Un document réglé
// (gardé quand même, lignes de côté décidées) se dit en neutre, sans orangé.
//
// Lectures : deux lectures de table (les documents, les lectures de factures des dernières 24 heures), aucune fonction.

/** « novembre 2026 » (clé AAAA-MM) ; sans date : « Sans date ». */
function mois(cle: string) {
  if (!cle) return "Sans date";
  const [annee, m] = cle.split("-");
  const nom = MONTHS[Number(m) - 1] ?? cle;
  return `${nom.charAt(0).toUpperCase()}${nom.slice(1)} ${annee}`;
}

export default async function FacturesDeposees() {
  const { supabase } = await requireUser();
  const [docs, lectures] = await Promise.all([lireDocuments(supabase), lireLecturesRecentes(supabase)]);
  const regarder = docs.filter(aRegarder);
  const { echecs, reste } = repartirLesLectures(lectures ?? []);
  const aujourdhui = todayZurich();

  return (
    <>
      <EnTeteSousPage retour={{ href: "/prix-achat", label: "Prix d'achat", arriere: true }} titre="Prix d'achat" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Factures déposées</h1>
        <p className="mt-1.5 text-courant text-encre-2">{phraseDocuments(docs)}</p>
      </div>

      <div className="flex flex-col gap-3 px-3 pt-4 lg:max-w-[760px] lg:gap-4">
        <ARegarder docs={regarder} echecs={echecs} />
        <LeReste taches={reste} aujourdhui={aujourdhui} />
        {docs.length === 0 ? (
          <Carte>
            <EtatVide icone={ReceiptSwissFranc} titre="Aucun document pour l'instant">
              Les factures, offres et confirmations de commande des fournisseurs arrivent ici une fois lues, avec leur état.
            </EtatVide>
          </Carte>
        ) : (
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
        )}
        <p className="px-2 text-second text-encre-2">Prix lus par l&apos;IA sur vos factures, recalculés ligne par ligne. En cas de doute, ouvrez la facture.</p>
      </div>
    </>
  );
}

const ICONES_DU_RESTE = { lue: FileCheck2, deja: Copy, pas_facture: FileQuestion, illisible: FileX2 } as const;

/** « Le reste, sans geste à faire » : les lectures finies sans choix à faire ; « Déjà connue » dit quelle facture et y mène. */
function LeReste({ taches, aujourdhui }: { taches: TacheLue[]; aujourdhui: string }) {
  if (taches.length === 0) return null;
  return (
    <Carte titre="Le reste, sans geste à faire" compteur={taches.length}>
      {taches.map((t) => {
        const r = t.resultat as ResultatAchat;
        const phrase = phraseDuResultat(r, (iso) => `le ${(shortDate(iso.slice(0, 10), aujourdhui) ?? "").replaceAll(" ", " ")}`);
        if (!phrase) return null;
        const Icone = ICONES_DU_RESTE[r.issue as keyof typeof ICONES_DU_RESTE] ?? FileCheck2;
        const lue = r.issue === "lue" ? r : null;
        const document = r.issue === "lue" || r.issue === "deja" ? r.documentId : null;
        return (
          <Ligne
            key={t.id}
            href={document ? adresseDuDocument(document) : undefined}
            pastille={<Icone />}
            tonPastille={lue ? "document" : undefined}
            titre={lue ? `${fournisseurCourt(lue.fournisseur)}, ${lue.type}${lue.numero ? ` ${lue.numero}` : ""}` : t.nom}
            titreSurDeuxLignes
            sousTitreEntier
            sousTitre={
              <>
                <span className={lue ? "block font-semibold text-action-texte" : "block font-semibold text-encre"}>{phrase.titre}</span>
                <span className="block">{phrase.detail}</span>
              </>
            }
            chiffre={lue && lue.total !== null ? <span className="tabular-nums">{montantEnClair(lue.total)}</span> : undefined}
            sousChiffre={lue && lue.total !== null ? `${lue.monnaie} hors TVA` : undefined}
          />
        );
      })}
    </Carte>
  );
}

const ICONES = { juste: FileCheck2, ecart: FileWarning, "non-lu": FileX2 } as const;

/**
 * Un document : son fournisseur ; en gris son type, son numéro et sa date ; son état en mots (vert : lu et juste ; orangé :
 * à regarder, avec l'écart et les deux nombres ; neutre : réglé, « Gardée le 26 nov. ») ; à droite son total hors TVA.
 */
function LigneDocument({ d, aujourdhui }: { d: DocumentLu; aujourdhui: string }) {
  const etat = etatDocument(d);
  const Icone = ICONES[etat.ton];
  const enAttente = aRegarder(d);
  // Réglé (gardé quand même, lignes de côté décidées) : plus d'orangé, l'état se dit en neutre.
  // À regarder (un doute sur une facture au total juste compris) : orangé.
  const ton = enAttente ? (etat.ton === "juste" ? "ecart" : etat.ton) : etat.ton === "juste" ? "juste" : "regle";
  const garde = d.garde_le ? `Gardée le ${(shortDate(d.garde_le.slice(0, 10), aujourdhui) ?? "").replaceAll(" ", " ")}` : null;
  const note = etat.ton !== "juste" && !(d.lignes_de_cote && d.lignes_de_cote.length > 0) ? noteDeLecture(d.explication) : null;
  return (
    <Ligne
      href={adresseDuDocument(d.id)}
      pastille={<Icone />}
      tonPastille={ton === "juste" ? "document" : ton === "ecart" ? "presse" : "neutre"}
      titre={fournisseurCourt(d.fournisseur)}
      sousTitreEntier
      sousTitre={
        <>
          {/* La date courte, jamais coupée (« 12 août ») : le mois et l'année sont dans le titre du groupe. */}
          <span className="block">{[nomDocument(d), d.date_document ? (shortDate(d.date_document, aujourdhui) ?? "").replaceAll(" ", " ") : "sans date"].join(", ")}</span>
          <span className={cn("block font-semibold", ton === "juste" ? "text-action-texte" : ton === "ecart" ? "text-presse" : "text-encre")}>
            {[etat.titre, garde].filter(Boolean).join(" · ")}
          </span>
          {etat.detail && <span className="block">{etat.detail}</span>}
          {d.doute && <span className="block">{d.doute}</span>}
          {note && <span className="block [overflow-wrap:anywhere]">{note}</span>}
        </>
      }
      chiffre={d.total_ht_imprime !== null ? <span className="tabular-nums">{montantEnClair(d.total_ht_imprime)}</span> : undefined}
      sousChiffre={d.total_ht_imprime !== null ? `${d.monnaie} hors TVA` : "sans total"}
    />
  );
}
