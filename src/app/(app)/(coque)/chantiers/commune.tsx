import { MapPinOff } from "lucide-react";
import { listeNoms, titreAffiche } from "@/chantiers/aujourdhui";
import { lienChantier, nomLigne, titreEtat } from "@/chantiers/chantiers";
import Link from "next/link";
import { adresseCommune, adresseSuiteCommune, aLaCommune, DEPUIS_COMMUNE, motTermineLe, phraseCommune, plageCommune, rangerCommune, regleToutes, TERMINES_DEPLIES, titreCommune } from "@/chantiers/commune";
import { lireCommune } from "@/chantiers/lecture-recherche";
import type { LigneChantier } from "@/chantiers/rail";
import { nomCourt } from "@/companies/nom-court";
import type { requireUser } from "@/lib/auth";
import { BoutonLien } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { LigneSuivi } from "@/kit/ligne-suivi";
import { Repli } from "@/kit/repli";
import { pourLeJournal } from "@/lib/journal";
import { texteDeLecture } from "@/lib/supabase/base-occupee";

// La liste d'une commune (lot 7a), ouverte depuis Chercher, la recherche rapide ou la Carte : `/chantiers?commune=…&canton=…`.
// Tous les chantiers de la commune et de son canton pour l'entreprise choisie, sur une étape ou hors des étapes (écartés,
// délai passé…), chacun avec son étape. Une seule lecture (chantiers_page p_commune p_canton) : le total et les lignes.
// Avec « Toutes », un chantier se range à l'étape la plus avancée parmi les entreprises (ce n'est pas la somme de chacune).

/** Avis lus par page (la base en rend 500 au plus) ; au-delà, « Voir les suivants » reprend après la clé de la dernière ligne. */
export const LIGNES_COMMUNE = 500;

export async function ListeCommune({
  supabase,
  commune,
  canton,
  idChoisi,
  actives,
  lien,
  apresCle = null,
  position = 0,
  limite = LIGNES_COMMUNE,
}: {
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"];
  /** Page suivante : reprendre après cette clé (suite_cle), et la place du premier avis montré (affichage seulement). */
  apresCle?: string | null;
  position?: number;
  limite?: number;
  commune: string;
  canton: string;
  /** L'entreprise montrée (choix de l'appareil ou lien), sinon null pour toutes. */
  idChoisi: string | null;
  actives: readonly { id: string; name: string; short_name: string | null }[];
  /** L'entreprise du lien (?entreprise=), gardée dans « Toutes les communes » et les liens des chantiers. */
  lien: string | null;
}) {
  const entreprises = idChoisi ? [idChoisi] : null;
  const nomEntreprise = idChoisi ? (actives.find((e) => e.id === idChoisi)?.name ?? null) : null;
  const courts = new Map(actives.map((e) => [e.id, nomCourt({ name: e.name, short_name: e.short_name })]));
  const noms = (ids: readonly string[]) => listeNoms(ids.flatMap((id) => (courts.has(id) ? [courts.get(id)!] : [])));
  // L'erreur gardée avec la lecture : « La base est occupée » si la file commune l'a refusée.
  const { page, erreur } = await lireCommune(supabase, { entreprises, commune, canton, limite, apresCle }).then(
    (lue) => ({ page: lue, erreur: null as unknown }),
    (error: unknown) => {
      console.error("Chantiers : liste d'une commune", pourLeJournal(error));
      return { page: null, erreur: error };
    },
  );
  const toutVoir = lien ? `/chantiers?entreprise=${encodeURIComponent(lien)}` : "/chantiers";
  // Un seul mot pour ce qui est fermé sans décision : les fermés récents (« clos », moins de 7 jours) rejoignent les terminés,
  // date de fermeture sur la ligne ; « Hors des cinq étapes » ne garde que ce qui en est sorti par une décision ou un geste.
  const { enCours, horsEtapes, termines } = rangerCommune(page?.lignes ?? [], page?.termines ?? []);
  const fermesRecents = termines.length - (page?.termines.length ?? 0);
  const nombreTermines = (page?.nombreTermines ?? 0) + fermesRecents;
  const ligne = (l: LigneChantier) => (
    <LigneSuivi
      key={l.cle}
      lieu={nomLigne(l)}
      canton={l.sorte === "devis_plans" ? null : l.canton}
      objet={titreAffiche(l)}
      etat={{ texte: titreEtat(l, noms(l.entreprises)), ton: l.etape === "signe" ? "pret" : "neutre" }}
      // Le retour du chantier revient ici (arrière dans l'historique) ; sans historique, à la liste de son étape.
      href={lienChantier(l, DEPUIS_COMMUNE, lien)}
    />
  );

  return (
    <div className="flex flex-col gap-3.5 lg:max-w-[760px] lg:gap-5">
      <header className="px-1 pt-1 lg:pt-0">
        <h1 className="text-titre">{titreCommune(commune, canton)}</h1>
        <p className="mt-0.5 text-courant text-encre-2">
          {nomEntreprise ? (
            <>
              {"Pour "}
              <b className="font-bold text-encre">{nomEntreprise}</b>
              {page ? `. ${phraseCommune(page.total, nombreTermines)}` : "."}
            </>
          ) : page ? (
            `Toutes les entreprises. ${phraseCommune(page.total, nombreTermines)}`
          ) : (
            "Toutes les entreprises."
          )}
        </p>
        {/* Une page suivante dit où l'on est, et ramène au début. */}
        {apresCle && page && (
          <p className="mt-1 text-second text-encre-2">
            {`${plageCommune(position, page.lignes.length + page.termines.length, page.total)}. `}
            <Link href={adresseCommune(commune, canton, lien)} className="font-bold text-action-texte underline">
              Revenir au début
            </Link>
          </p>
        )}
        {/* Revenir aux chantiers de toutes les communes (les cinq étapes) : le lien dit où il mène. */}
        <BoutonLien href={toutVoir} variante="discret" taille="compacte" className="-ml-[18px]">
          Toutes les communes
        </BoutonLien>
      </header>

      {!page ? (
        <Carte>
          <EtatVide
            icone={MapPinOff}
            titre="Cette commune n'a pas pu être lue"
            action={
              <BoutonLien href={adresseCommune(commune, canton, lien)} variante="secondaire">
                Réessayer
              </BoutonLien>
            }
          >
            {texteDeLecture(erreur, "Rien n'est perdu : vérifiez la connexion, puis réessayez.")}
          </EtatVide>
        </Carte>
      ) : page.lignes.length === 0 && page.termines.length === 0 ? (
        <Carte>
          {/* La phrase du haut dit déjà qu'il n'y a aucun chantier : la carte dit seulement ce qui vient. */}
          <EtatVide icone={MapPinOff} titre={`Rien ${aLaCommune(commune)} pour l'instant`}>
            Les nouveaux avis de la commune arrivent avec la collecte de chaque matin.
          </EtatVide>
        </Carte>
      ) : (
        <>
          {enCours.length > 0 && (
            <Carte titre="En cours" compteur={enCours.length}>
              {enCours.map(ligne)}
            </Carte>
          )}
          {horsEtapes.length > 0 && (
            <Repli titre="Hors des cinq étapes" apercu={horsEtapes.length} ouvert={horsEtapes.length <= TERMINES_DEPLIES}>
              {horsEtapes.map(ligne)}
            </Repli>
          )}
          {/* Les avis terminés sans décision : après les chantiers ouverts, le plus récemment fermé d'abord ; repliés quand ils
              sont nombreux. Chacun s'ouvre comme les autres. */}
          {termines.length > 0 && (
            <Repli titre="Terminés, sans décision" apercu={nombreTermines} ouvert={termines.length <= TERMINES_DEPLIES}>
              {termines.map((l) => (
                <LigneSuivi
                  key={l.cle}
                  lieu={nomLigne(l)}
                  canton={l.canton}
                  objet={titreAffiche(l)}
                  etat={{ texte: motTermineLe(l, page.jour), ton: "neutre" }}
                  href={lienChantier(l, DEPUIS_COMMUNE, lien)}
                />
              ))}
            </Repli>
          )}
          {/* Plus d'avis qu'une page n'en lit : la suite de la même commune (jamais les listes par étape, où elle n'est plus filtrée). */}
          {page.suite && page.suiteCle && (
            <Carte>
              <LienCarte href={adresseSuiteCommune(commune, canton, lien, page.suiteCle, position + page.lignes.length + page.termines.length)}>
                Voir les suivants
              </LienCarte>
            </Carte>
          )}
          {/* La règle de « Toutes » en note, sous les listes : elle explique l'état d'une ligne, sans passer avant la commune. */}
          {regleToutes(idChoisi) && <p className="px-1 text-second text-encre-2">{regleToutes(idChoisi)}</p>}
        </>
      )}
    </div>
  );
}
