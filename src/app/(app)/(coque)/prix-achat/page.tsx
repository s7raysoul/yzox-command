import { Copy, FileCheck2, FileQuestion, FileWarning, FileX2, ReceiptSwissFranc, SearchX, Store } from "lucide-react";
import type { Metadata } from "next";
import { phraseDuResultat, repartirLesLectures, type ResultatAchat, type TacheLue } from "@/achats/depot";
import { ARTICLES_MAX, lireArticles, lireDocumentsDuDepot, lireLecturesRecentes } from "@/achats/lecture";
import {
  adresseArticle,
  adresseDuDocument,
  adressePrixAchat,
  cleDe,
  fournisseurCourt,
  fournisseursDe,
  montantEnClair,
  parUnite,
  pastilleProposee,
  prixEnClair,
  sorteLue,
  texteLu,
  titreArticle,
  verbeDuPrix,
  type ArticleLu,
  type Sorte,
} from "@/achats/prix-achat";
import { requireUser } from "@/lib/auth";
import { shortDate, todayZurich } from "@/lib/format";
import { texteDeLecture } from "@/lib/supabase/base-occupee";
import { pourLeJournal } from "@/lib/journal";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { Bascule, FiltreLien, Filtres } from "@/kit/filtres";
import { Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { ChampChercher } from "../chercher/champ-chercher";
import { AVousDeVoir } from "./a-voir";
import { DepotFactures } from "./depot";

export const metadata: Metadata = { title: "Prix d'achat" };

// Prix d'achat fournisseurs (lot « prix-achat ») : ce que le groupe a payé à ses fournisseurs, lu sur leurs factures. On y vient
// retrouver un prix : un champ (désignation, numéro d'article, fournisseur), « Payés » ou « Proposés » (offres et confirmations
// de commande, jamais mêlées aux prix payés), un fournisseur au besoin ; une ligne par article, le dernier prix à droite. Un
// appui ouvre sa fiche, en lecture (un prix d'achat est un fait tiré d'une facture). Rien ici ne touche aux prix posés des
// entreprises (leur bibliothèque, Entreprises et prix), ni à ce que voit un client.
//
// En tête, le dépôt de nouvelles factures (maquette validée le 26.11.2026) : « Déposer des factures », « Factures en lecture »,
// puis « À vous de voir » (seulement ce qui attend un choix) et « Le reste, sans geste à faire ».
//
// Lectures : un seul appel de prix_achat_articles par chargement (la recherche et la sorte y sont faites par la base ; le
// filtre par fournisseur sur ce qu'elle rend), plus deux lectures de table légères : les documents (leur état, pour la carte
// et « À vous de voir ») et les lectures de factures des dernières 24 heures (jobs). Pendant une lecture, l'écran pose une
// question légère toutes les cinq secondes (une lecture de table) et ne se relit que quand une lecture de plus est finie.

type Params = { q?: string | string[]; sorte?: string | string[]; f?: string | string[] };

export default async function PrixAchatPage({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const q = texteLu(p.q);
  const sorte = sorteLue(p.sorte);
  const f = texteLu(p.f, 200);
  const { supabase } = await requireUser();
  const [lu, depot, lectures] = await Promise.all([
    lireArticles(supabase, sorte, q).then(
      (r) => ({ ok: true as const, ...r }),
      (erreur: unknown) => {
        console.error("Prix d'achat : liste", pourLeJournal(erreur));
        return { ok: false as const, erreur };
      },
    ),
    lireDocumentsDuDepot(supabase),
    lireLecturesRecentes(supabase),
  ]);
  const resume = depot ? { n: depot.n, aRegarder: depot.aVoir.length } : null;
  const { recentes, echecs, reste } = repartirLesLectures(lectures ?? []);

  return (
    // Ordinateur : la liste à gauche, les documents à droite (jamais étirée sur toute la largeur).
    <div className="lg:grid lg:max-w-[1120px] lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-6">
      <div className="min-w-0 space-y-3.5 lg:space-y-5">
        <div className="px-1 pt-1 lg:pt-0">
          <h1 className="text-titre">Prix d&apos;achat fournisseurs</h1>
          <p className="mt-1.5 max-w-[60ch] text-courant text-encre-2">
            Le matériel payé aux fournisseurs, lu sur leurs factures, pour tout le groupe. Prix nets par unité, rabais déduits, hors TVA.
          </p>
        </div>

        <DepotFactures recentes={recentes} />
        <AVousDeVoir docs={depot?.aVoir ?? []} echecs={echecs} />
        <LeReste taches={reste} aujourdhui={todayZurich()} />

        {/* Téléphone : les documents en tête (ce qui est à regarder se voit d'abord) ; ordinateur : dans la colonne de droite. */}
        <CarteDocuments resume={resume} className="lg:hidden" />

        <ChampChercher
          depart={q}
          chemin="/prix-achat"
          garder={{ sorte: sorte === "offres" ? "offres" : "", f }}
          label="Chercher un prix d'achat par désignation, numéro d'article ou fournisseur"
          placeholder="Désignation, n° d'article, fournisseur"
          className="lg:max-w-[640px]"
        />

        {/* Deux natures de prix, jamais mêlées : ce qui a été payé (factures), ce qui a été proposé (offres, commandes). */}
        <Bascule
          label="Prix payés ou proposés"
          choix={[
            { href: adressePrixAchat({ q, f }), texte: "Payés", pris: sorte === "factures" },
            { href: adressePrixAchat({ q, f, sorte: "offres" }), texte: "Proposés", pris: sorte === "offres" },
          ]}
        />

        {lu.ok ? (
          <Liste articles={lu.articles} total={lu.total} q={q} sorte={sorte} f={f} />
        ) : (
          <Carte>
            <EtatVide
              icone={SearchX}
              titre="Les prix n'ont pas pu être lus"
              action={
                <BoutonLien href={adressePrixAchat({ q, sorte, f })} variante="secondaire">
                  Réessayer
                </BoutonLien>
              }
            >
              {texteDeLecture(lu.erreur, "Rien n'est perdu : vérifiez la connexion, puis réessayez.")}
            </EtatVide>
          </Carte>
        )}
      </div>

      <aside className="hidden space-y-5 lg:sticky lg:top-6 lg:block">
        <CarteDocuments resume={resume} />
        <Carte titre="À ne pas confondre">
          <p className="px-[18px] pb-2 text-courant text-encre-2">
            Ici, ce que le matériel vous a coûté. Les prix posés de chaque entreprise, ceux qui chiffrent les devis, sont dans Entreprises et prix.
          </p>
          <Ligne href="/entreprises" pastille={<Store />} titre="Entreprises et prix" sousTitre="Coordonnées, métiers, prix posés" sousTitreEntier fleche />
        </Carte>
      </aside>
    </div>
  );
}

const ICONES_DU_RESTE = { lue: FileCheck2, deja: Copy, pas_facture: FileQuestion, illisible: FileX2 } as const;

/** « Le reste, sans geste à faire » : les lectures finies sans choix à faire (lue et juste, déjà connue, pas une facture, illisible). */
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
        return (
          <Ligne
            key={t.id}
            href={lue ? adresseDuDocument(lue.documentId) : undefined}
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

/** Le résumé des documents déposés, qui mène à leur liste ; ce qui est à regarder (total différent, lignes de côté) se dit. */
function CarteDocuments({ resume, className }: { resume: { n: number; aRegarder: number } | null; className?: string }) {
  const n = resume?.n ?? 0;
  const aRegarder = resume?.aRegarder ?? 0;
  const sousTitre = !resume
    ? "Le nombre n'a pas pu être lu"
    : n === 0
      ? "Aucun document pour l'instant"
      : [`${n} document${n > 1 ? "s" : ""}`, aRegarder > 0 ? `${aRegarder} à regarder` : "tous les totaux justes"].join(", ");
  return (
    <Carte className={className}>
      <Ligne
        href="/prix-achat/factures"
        pastille={aRegarder > 0 ? <FileWarning /> : <FileCheck2 />}
        tonPastille={aRegarder > 0 ? "presse" : "document"}
        titre="Factures déposées"
        sousTitre={sousTitre}
        fleche
      />
    </Carte>
  );
}

function Liste({ articles, total, q, sorte, f }: { articles: ArticleLu[]; total: number; q: string; sorte: Sorte; f: string }) {
  const fournisseurs = fournisseursDe(articles);
  const choisi = fournisseurs.find((x) => x.cle === f) ?? null;
  const montres = choisi ? articles.filter((a) => a.cle_fournisseur === choisi.cle) : articles;
  const titre = sorte === "factures" ? "Prix payés" : "Prix proposés";

  if (articles.length === 0) {
    return (
      <Carte>
        {q ? (
          <EtatVide
            icone={SearchX}
            titre={`Rien pour « ${q} »`}
            action={
              <BoutonLien href={adressePrixAchat({ sorte })} variante="secondaire" taille="compacte">
                {sorte === "factures" ? "Voir tous les prix payés" : "Voir tous les prix proposés"}
              </BoutonLien>
            }
          >
            Essayez un seul mot de la désignation, un numéro d&apos;article ou le nom du fournisseur.
          </EtatVide>
        ) : sorte === "factures" ? (
          <EtatVide icone={ReceiptSwissFranc} titre="Pas encore de prix payé">
            Les prix arrivent ici dès que des factures de fournisseurs sont lues.
          </EtatVide>
        ) : (
          <EtatVide icone={ReceiptSwissFranc} titre="Pas encore de prix proposé">
            Les prix des offres et des confirmations de commande des fournisseurs arrivent ici, à part des prix payés.
          </EtatVide>
        )}
      </Carte>
    );
  }

  const aujourdhui = todayZurich();
  return (
    <>
      {fournisseurs.length > 1 && (
        <Filtres label="Fournisseur" defile>
          <FiltreLien href={adressePrixAchat({ q, sorte })} pris={!choisi} compteur={articles.length} labelLu={`Tous les fournisseurs : ${articles.length} articles`}>
            Tous
          </FiltreLien>
          {fournisseurs.map((x) => (
            <FiltreLien key={x.cle} href={adressePrixAchat({ q, sorte, f: x.cle })} pris={choisi?.cle === x.cle} compteur={x.n} labelLu={`${x.nom} : ${x.n} article${x.n > 1 ? "s" : ""}`}>
              {x.nom}
            </FiltreLien>
          ))}
        </Filtres>
      )}
      <Carte titre={choisi ? `${titre}, ${choisi.nom}` : titre} compteur={montres.length}>
        {montres.map((a) => (
          <LigneArticle key={`${a.cle_fournisseur}|${a.cle_article}|${a.cle_unite}|${a.monnaie}`} a={a} sorte={sorte} q={q} aujourdhui={aujourdhui} />
        ))}
        {total > articles.length && (
          <p className="px-[18px] pt-2 pb-2 text-second text-encre-2">
            Les {ARTICLES_MAX} premiers articles sur {total} : ajoutez un mot pour préciser.
          </p>
        )}
      </Carte>
    </>
  );
}

/** Le complément tel qu'imprimé, ses lignes à la suite (« 60X100X13000MM 6PCE, 06010030 »). */
const complementSurUneLigne = (c: string | null) => (c ? c.split(/\s*\|\s*/).filter(Boolean).join(", ") : null);

/**
 * Un article : la désignation sur deux lignes au plus ; en gris, le complément (les mesures), puis le fournisseur, le numéro
 * d'article et la date du dernier prix ; à droite le prix et son unité. Un prix proposé porte sa pastille (« Offre »,
 * « Commande ») ; un prix payé n'en a pas.
 */
function LigneArticle({ a, sorte, q, aujourdhui }: { a: ArticleLu; sorte: Sorte; q: string; aujourdhui: string }) {
  const complement = complementSurUneLigne(a.complement);
  // « payé le 7 oct. » ne se coupe jamais : il passe à la ligne entier.
  const quand = a.dernier_le ? `${verbeDuPrix(a.dernier_type)} ${shortDate(a.dernier_le, aujourdhui)}`.replaceAll(" ", " ") : null;
  const meta = [fournisseurCourt(a.fournisseur), a.article ? `n° ${a.article}` : null, quand].filter(Boolean).join(", ");
  return (
    <Ligne
      href={adresseArticle(cleDe(a), sorte, q)}
      titre={titreArticle(a)}
      titreSurDeuxLignes
      sousTitreEntier
      sousTitre={
        <>
          {/* Sur deux lignes au plus, coupé n'importe où : la mesure (« 6X120/70 ») est souvent à la fin, et c'est elle qui distingue
              deux vis du même nom. */}
          {complement && <span className="line-clamp-2 [overflow-wrap:anywhere]">{complement}</span>}
          <span className="block">
            {sorte === "offres" && (
              <Pastille className="mr-1.5 py-0.5 align-[1px]">{pastilleProposee(a.dernier_type)}</Pastille>
            )}
            {meta}
          </span>
        </>
      }
      chiffre={<span className="tabular-nums">{prixEnClair(a.dernier_prix)}</span>}
      sousChiffre={parUnite(a.unite, a.monnaie)}
    />
  );
}
