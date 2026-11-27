import { FileCheck2, FileWarning, ReceiptSwissFranc, SearchX, Store } from "lucide-react";
import type { Metadata } from "next";
import { repartirLesLectures } from "@/achats/depot";
import { ARTICLES_MAX, lireArticles, lireLecturesRecentes, lireResumeDuDepot } from "@/achats/lecture";
import {
  adresseArticle,
  adressePrixAchat,
  cleDe,
  fournisseurCourt,
  fournisseursDe,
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
import { DepotFactures } from "./depot";

export const metadata: Metadata = { title: "Prix d'achat" };

// Prix d'achat fournisseurs (lot « prix-achat ») : ce que le groupe a payé à ses fournisseurs, lu sur leurs factures. On y vient
// d'abord retrouver un prix : le champ (désignation, numéro d'article, fournisseur) est juste sous le titre, puis « Payés » ou
// « Proposés » (offres et confirmations de commande, jamais mêlées aux prix payés), un fournisseur au besoin ; une ligne par
// article, le dernier prix à droite. Un appui ouvre sa fiche, en lecture. Rien ici ne touche aux prix posés des entreprises
// (leur bibliothèque, Entreprises et prix), ni à ce que voit un client.
//
// Le dépôt (maquette validée le 26.11.2026, corrigée après le parcours de l'ergonome) : « Déposer des factures » compact,
// « Factures en lecture » pendant la lecture, et une seule ligne « N factures à regarder » qui mène à Factures déposées, où
// vivent les cartes et leurs gestes. Téléphone : sous le champ ; ordinateur : dans la colonne de droite.
//
// Lectures : un seul appel de prix_achat_articles par chargement (la recherche et la sorte y sont faites par la base ; le
// filtre par fournisseur sur ce qu'elle rend), plus trois lectures de table légères : deux comptes des documents (sans lire
// une ligne) et les lectures de factures des dernières 24 heures (jobs). Pendant une lecture, l'écran pose une question légère
// toutes les cinq secondes (une lecture de table) et ne se relit que quand une lecture de plus est finie.

type Params = { q?: string | string[]; sorte?: string | string[]; f?: string | string[] };

export default async function PrixAchatPage({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const q = texteLu(p.q);
  const sorte = sorteLue(p.sorte);
  const f = texteLu(p.f, 200);
  const { supabase } = await requireUser();
  const [lu, resume, lectures] = await Promise.all([
    lireArticles(supabase, sorte, q).then(
      (r) => ({ ok: true as const, ...r }),
      (erreur: unknown) => {
        console.error("Prix d'achat : liste", pourLeJournal(erreur));
        return { ok: false as const, erreur };
      },
    ),
    lireResumeDuDepot(supabase),
    lireLecturesRecentes(supabase),
  ]);
  const { recentes, echecs } = repartirLesLectures(lectures ?? []);
  const aRegarder = resume ? resume.aRegarder + echecs.length : null;

  return (
    // Ordinateur : la liste à gauche, le dépôt et les documents à droite (jamais étirée sur toute la largeur). Téléphone : le
    // titre, le champ, le dépôt, la ligne « à regarder », puis la liste.
    <div className="space-y-3.5 lg:grid lg:max-w-[1120px] lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-x-6 lg:space-y-0 lg:gap-y-5">
      <div className="px-1 pt-1 lg:col-start-1 lg:pt-0">
        <h1 className="text-titre">Prix d&apos;achat fournisseurs</h1>
        <p className="mt-1.5 max-w-[62ch] text-courant text-encre-2">
          Le matériel payé aux fournisseurs, lu sur leurs factures. Liste commune à tout le groupe. Prix nets par unité, rabais de ligne déduits, hors TVA.
        </p>
      </div>

      <ChampChercher
        depart={q}
        chemin="/prix-achat"
        garder={{ sorte: sorte === "offres" ? "offres" : "", f }}
        label="Chercher un prix d'achat par désignation, numéro d'article ou fournisseur"
        placeholder="Désignation, n° d'article, fournisseur"
        className="lg:col-start-1 lg:max-w-[640px]"
      />

      <aside className="space-y-3.5 lg:col-start-2 lg:row-span-6 lg:row-start-1 lg:space-y-5">
        <DepotFactures recentes={recentes} />
        <LigneARegarder n={resume?.n ?? null} aRegarder={aRegarder} />
        <Carte className="hidden lg:block" titre="À ne pas confondre">
          <p className="px-[18px] pb-2 text-courant text-encre-2">
            Ici, ce que le matériel vous a coûté. Les prix posés de chaque entreprise, ceux qui chiffrent les devis, sont dans Entreprises et prix.
          </p>
          <Ligne href="/entreprises" pastille={<Store />} titre="Entreprises et prix" sousTitre="Coordonnées, métiers, prix posés" sousTitreEntier fleche />
        </Carte>
      </aside>

      {/* Deux natures de prix, jamais mêlées : ce qui a été payé (factures), ce qui a été proposé (offres, commandes). */}
      <div className="lg:col-start-1">
        <Bascule
          label="Prix payés ou proposés"
          choix={[
            { href: adressePrixAchat({ q, f }), texte: "Payés", pris: sorte === "factures" },
            { href: adressePrixAchat({ q, f, sorte: "offres" }), texte: "Proposés", pris: sorte === "offres" },
          ]}
        />
      </div>

      <div className="space-y-3.5 lg:col-start-1 lg:space-y-5">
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
        <p className="px-1 text-second text-encre-2">Prix lus par l&apos;IA sur vos factures, recalculés ligne par ligne. En cas de doute, ouvrez la facture.</p>
      </div>

      {/* Téléphone : le rappel en une ligne, en bas. */}
      <Carte className="lg:hidden">
        <Ligne href="/entreprises" pastille={<Store />} titre="Les prix posés des entreprises" sousTitre="Ceux qui chiffrent les devis : Entreprises et prix" sousTitreEntier fleche />
      </Carte>
    </div>
  );
}

/**
 * La seule ligne du dépôt sur cette page : « 4 factures à regarder », qui mène à Factures déposées (les cartes et leurs gestes
 * y vivent) ; sans rien à regarder, les documents déposés.
 */
function LigneARegarder({ n, aRegarder }: { n: number | null; aRegarder: number | null }) {
  const titre = aRegarder ? `${aRegarder} facture${aRegarder > 1 ? "s" : ""} à regarder` : "Factures déposées";
  const sousTitre =
    n === null ? "Le nombre n'a pas pu être lu" : n === 0 ? "Aucun document pour l'instant" : `${n} document${n > 1 ? "s" : ""} déposé${n > 1 ? "s" : ""}${aRegarder ? "" : ", rien à regarder"}`;
  return (
    <Carte>
      <Ligne
        href="/prix-achat/factures"
        pastille={aRegarder ? <FileWarning /> : <FileCheck2 />}
        tonPastille={aRegarder ? "presse" : "document"}
        titre={titre}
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
