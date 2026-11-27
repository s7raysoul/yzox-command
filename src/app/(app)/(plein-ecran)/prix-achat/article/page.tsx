import { ReceiptSwissFranc } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { lireLignesArticle } from "@/achats/lecture";
import { lireLiensDeLArticle, type PosteDeLArticle } from "@/achats/poste-materiel";
import { PostesDeLArticle } from "@/app/(app)/_poste-materiel/postes-de-l-article";
import {
  adresseDuDocument,
  adressePrixAchat,
  cleArticleLue,
  montantEnClair,
  nomDocument,
  parUnite,
  pastilleProposee,
  prixEnClair,
  quantiteEnMots,
  releverArticle,
  sorteLue,
  texteLu,
  titreArticle,
  type CleArticle,
  type LigneAchat,
  type Releve,
} from "@/achats/prix-achat";
import { requireUser } from "@/lib/auth";
import { longDate } from "@/lib/format";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";

// La fiche d'un prix d'achat (lot « prix-achat »), en plein écran et en lecture : un prix d'achat est un fait tiré d'une
// facture, il se lit avant de se corriger. Le dernier prix payé en grand, le plus bas et le plus haut, puis chaque achat avec
// sa date, sa quantité et le numéro de sa facture. Les prix proposés (offres, confirmations de commande) sont à part, chacun
// avec sa pastille : ils ne remplacent jamais le dernier prix payé. Ni « Modifier », ni suppression, ni « l'ajouter à ma
// bibliothèque » : les prix posés des entreprises ne sont jamais touchés d'ici.
//
// Lecture : une lecture de table (les lignes de l'article et leur document), aucune fonction de la base.

type Params = Record<string, string | string[] | undefined>;

const lire = cache(async (cle: CleArticle) => {
  const { supabase } = await requireUser();
  return lireLignesArticle(supabase, cle);
});

/**
 * Les postes qui utilisent cet article (lot « poste-materiel ») : un compte des liens vers l'article (lecture de table) ; une
 * lecture légère de plus (poste_materiel_de_article) seulement s'il y en a. Une lecture qui échoue n'empêche pas la fiche.
 */
async function lirePostes(cle: CleArticle): Promise<PosteDeLArticle[]> {
  const { supabase } = await requireUser();
  const { count, error } = await supabase
    .from("poste_materiel_liens")
    .select("id", { count: "exact", head: true })
    .eq("cle_article", cle.a)
    .eq("cle_fournisseur", cle.f)
    .eq("cle_unite", cle.u)
    .eq("monnaie", cle.m);
  if (error || !count) return [];
  return lireLiensDeLArticle(supabase, cle).catch(() => []);
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<Params> }): Promise<Metadata> {
  const cle = cleArticleLue(await searchParams);
  if (!cle) return { title: "Prix d'achat introuvable" };
  const { payes, proposes } = releverArticle(await lire(cle), cle.u);
  const l = (payes ?? proposes)?.dernier;
  return { title: l ? titreArticle(l) : "Prix d'achat introuvable" };
}

export default async function FichePrixAchat({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const cle = cleArticleLue(params);
  if (!cle) notFound();
  const sorte = sorteLue(params.sorte);
  const q = texteLu(params.q);
  const { payes, proposes } = releverArticle(await lire(cle), cle.u);
  const retour = { href: adressePrixAchat({ q, sorte }), label: "Prix d'achat", arriere: true };
  const reference = (payes ?? proposes)?.dernier;

  if (!reference) {
    return (
      <>
        <EnTeteSousPage retour={retour} titre="Prix d'achat" />
        <div className="px-3 pt-4">
          <Carte>
            <EtatVide icone={ReceiptSwissFranc} titre="Cet article n'a plus de prix">
              Le document d&apos;où venait ce prix a été retiré. Les autres prix sont dans la liste.
            </EtatVide>
          </Carte>
        </div>
      </>
    );
  }

  const postes = await lirePostes(cle);
  const complement = (reference.complement ?? "").split(/\s*\|\s*/).filter(Boolean);
  const unite = parUnite(reference.unite, cle.m);

  return (
    <>
      <EnTeteSousPage retour={retour} titre="Prix d'achat" />
      <div className="px-5 pt-2.5">
        <h1 className="text-phrase font-extrabold [overflow-wrap:anywhere]">{titreArticle(reference)}</h1>
        {complement.length > 0 && (
          <p className="mt-1 text-courant text-encre-2 [overflow-wrap:anywhere]">
            {complement.map((c, i) => (
              <span key={i} className="block">
                {c}
              </span>
            ))}
          </p>
        )}
        <p className="mt-1.5 text-courant font-semibold text-encre">
          {reference.document.fournisseur}
          {reference.article && <span className="font-normal text-encre-2">{`, article n° ${reference.article}`}</span>}
        </p>
      </div>

      <div className="flex flex-col gap-3 px-3 pt-4 lg:gap-4">
        {payes ? <DernierPrix releve={payes} unite={unite} titre="Dernier prix payé" /> : proposes && <DernierPrix releve={proposes} unite={unite} titre="Dernier prix proposé" propose />}
        <p className="px-3 text-second text-encre-2">Prix net pour une unité, rabais déduits, hors TVA, tel qu&apos;il est imprimé sur le document du fournisseur.</p>

        {/* Les postes des prix posés qui utilisent cet article (lot « poste-materiel »), et « Défaire le lien ». */}
        {(postes.length > 0 || payes) && <PostesDeLArticle postes={postes} uniteArticle={reference.unite} />}

        {payes && (
          <Carte titre="Achats" compteur={payes.lignes.length}>
            {payes.lignes.map((l) => (
              <LigneDAchat key={l.id} l={l} unite={unite} />
            ))}
          </Carte>
        )}
        {proposes && (
          <Carte titre="Prix proposés" compteur={proposes.lignes.length}>
            {payes && (
              <p className="px-[18px] pb-1 text-second text-encre-2">Offres et confirmations de commande de ce fournisseur : elles ne changent pas le dernier prix payé.</p>
            )}
            {proposes.lignes.map((l) => (
              <LigneDAchat key={l.id} l={l} unite={unite} propose />
            ))}
          </Carte>
        )}
      </div>
    </>
  );
}

/** Le dernier prix en grand (le fait que l'on vient chercher), d'où il vient, puis le plus bas, le plus haut et les achats. */
function DernierPrix({ releve, unite, titre, propose = false }: { releve: Releve; unite: string; titre: string; propose?: boolean }) {
  const d = releve.dernier.document;
  const quand = d.date_document ? `le ${longDate(d.date_document)}` : "sans date";
  return (
    <Carte as="section" aria-label={titre} className="px-[18px] pt-4 pb-4">
      <p className="flex flex-wrap items-center gap-2 text-courant font-semibold text-encre-2">
        {titre}
        {propose && <Pastille>{pastilleProposee(d.type_document)}</Pastille>}
      </p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5">
        <span className="text-[44px] leading-[1.05] font-extrabold tracking-[-0.02em] tabular-nums">{prixEnClair(releve.dernier.prix_net_unitaire)}</span>
        <span className="text-bouton font-semibold text-encre-2">{unite}</span>
      </p>
      <p className="mt-1.5 text-courant text-encre-2">{`${quand}, ${nomDocument(d).replace(/^./, (c) => c.toLowerCase())}`}</p>
      <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-filet pt-3.5">
        <div className="min-w-0">
          <dt className="text-second text-encre-2">Plus bas</dt>
          <dd className="text-titre-carte font-bold tabular-nums">{prixEnClair(releve.plusBas)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-second text-encre-2">Plus haut</dt>
          <dd className="text-titre-carte font-bold tabular-nums">{prixEnClair(releve.plusHaut)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-second text-encre-2">{propose ? "Documents" : "Achats"}</dt>
          <dd className="text-titre-carte font-bold tabular-nums">{releve.achats}</dd>
        </div>
      </dl>
    </Carte>
  );
}

/**
 * Une ligne d'un document : sa date ; en gris le document (« Facture 4062876323 ») et ce qui a été pris (« 1'200 pièces pour
 * 69.48 CHF ») ; à droite le prix pour une. Une ligne entrée avec un écart dit pourquoi, telle que la lecture l'a noté.
 */
function LigneDAchat({ l, unite, propose = false }: { l: LigneAchat; unite: string; propose?: boolean }) {
  const d = l.document;
  return (
    <Ligne
      href={adresseDuDocument(d.id)}
      titre={d.date_document ? longDate(d.date_document) : "Sans date"}
      sousTitreEntier
      sousTitre={
        <>
          <span className="block">
            {/* Proposé : la pastille dit la sorte (« Offre », « Commande »), le numéro suit ; payé : « Facture 4062876323 ». */}
            {propose ? (
              <>
                <Pastille className="mr-1.5 py-0.5 align-[1px]">{pastilleProposee(d.type_document)}</Pastille>
                {d.numero_document ? `n° ${d.numero_document}${d.version ? `, version ${d.version}` : ""}` : null}
              </>
            ) : (
              nomDocument(d)
            )}
          </span>
          <span className="block">{`${quantiteEnMots(l.quantite, l.unite)} pour ${montantEnClair(l.montant)} ${d.monnaie}`}</span>
          {l.controle === "écart expliqué" && l.explication && <span className="block">{`Note de la lecture : ${l.explication}`}</span>}
        </>
      }
      chiffre={<span className="tabular-nums">{prixEnClair(l.prix_net_unitaire)}</span>}
      sousChiffre={unite}
    />
  );
}
