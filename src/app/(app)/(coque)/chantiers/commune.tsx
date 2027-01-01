import { MapPinOff } from "lucide-react";
import { listeNoms, titreAffiche } from "@/chantiers/aujourdhui";
import { lienChantier, nomLigne, titreEtat } from "@/chantiers/chantiers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { adresseCommune, adresseSuiteCommune, aLaCommune, DEPUIS_COMMUNE, motTermineLe, phraseCommune, plageCommune, rangerCommune, regleToutes, TERMINES_DEPLIES, titreCommune } from "@/chantiers/commune";
import { lireCommune } from "@/chantiers/lecture-recherche";
import type { LigneChantier } from "@/chantiers/rail";
import { parametresFiltres, type FiltresChantiers, type TypeChantier } from "@/chantiers/type-chantier";
import { nomCourt } from "@/companies/nom-court";
import type { requireUser } from "@/lib/auth";
import { BoutonLien } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { LigneSuivi } from "@/kit/ligne-suivi";
import { Repli } from "@/kit/repli";
import { pourLeJournal } from "@/lib/journal";
import { texteDeLecture } from "@/lib/supabase/base-occupee";
import { aucunDuType, ChoixType, RetourTout } from "./choix-type";
import { placeApresCle } from "./en-tete-nouveau";

// La liste d'une commune (lot 7a), ouverte depuis Chercher, la recherche rapide ou la Carte : `/chantiers?commune=…&canton=…`.
// Tous les chantiers de la commune et de son canton pour l'entreprise choisie, sur une étape ou hors des étapes (écartés,
// délai passé…), chacun avec son étape. Une seule lecture (chantiers_page p_commune p_canton) : le total et les lignes.
// Avec « Toutes », un chantier se range à l'étape la plus avancée parmi les entreprises (ce n'est pas la somme de chacune).

/** Avis lus par page (la base en rend 500 au plus) ; au-delà, « Voir les suivants » reprend après la clé de la dernière ligne. */
export const LIGNES_COMMUNE = 500;

/** Sur plusieurs pages, distinguer les lignes visibles du total du groupe dans la commune. */
function compteur(montres: number, total: number) {
  return montres < total ? `${montres} sur ${total}` : total;
}

export async function ListeCommune({
  supabase,
  commune,
  canton,
  idChoisi,
  actives,
  lien,
  type = null,
  note = null,
  apresCle = null,
  position = 0,
  limite = LIGNES_COMMUNE,
}: Partial<FiltresChantiers> & {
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
  const adresseType = (choix: TypeChantier) => adresseCommune(commune, canton, lien, { type: choix, note });
  const toutes = new URLSearchParams(parametresFiltres({ type, note }));
  if (lien) toutes.set("entreprise", lien);
  const toutVoir = toutes.size > 0 ? `/chantiers?${toutes}` : "/chantiers";
  const nomEntreprise = idChoisi ? (actives.find((e) => e.id === idChoisi)?.name ?? null) : null;
  const courts = new Map(actives.map((e) => [e.id, nomCourt({ name: e.name, short_name: e.short_name })]));
  const noms = (ids: readonly string[]) => listeNoms(ids.flatMap((id) => (courts.has(id) ? [courts.get(id)!] : [])));
  // L'erreur gardée avec la lecture : « La base est occupée » si la file commune l'a refusée.
  const { page, erreur } = await lireCommune(supabase, { entreprises, commune, canton, type, limite, apresCle, chiffres: true }).then(
    (lue) => ({ page: lue, erreur: null as unknown }),
    (error: unknown) => {
      console.error("Chantiers : liste d'une commune", pourLeJournal(error));
      return { page: null, erreur: error };
    },
  );
  if (apresCle && (erreur as { cleRefusee?: boolean } | null)?.cleRefusee) redirect(adresseType(type));
  // Un seul mot pour ce qui est fermé sans décision : les fermés récents (« clos », moins de 7 jours) rejoignent les terminés,
  // date de fermeture sur la ligne ; « Hors des cinq étapes » ne garde que ce qui en est sorti par une décision ou un geste.
  const { enCours, horsEtapes, termines } = rangerCommune(page?.lignes ?? [], page?.termines ?? []);
  const nombreEnCours = Object.values(page?.chiffres?.etapes ?? {}).reduce((somme, n) => somme + n, 0);
  const nombreTermines = (page?.nombreTermines ?? 0) + (page?.chiffres?.horsRail.clos ?? 0);
  const nombreHorsEtapes = (page?.total ?? 0) - nombreEnCours - nombreTermines;
  const montres = enCours.length + horsEtapes.length + termines.length;
  const premier = page && apresCle ? placeApresCle(page.premierRang ?? (position ? position + 1 : null), montres, page.total, page.suite) : 1;
  const bilan = page && (!type || page.total > 0) ? phraseCommune(page.total, nombreTermines) : null;
  const ligne = (l: LigneChantier) => (
    <LigneSuivi
      key={l.cle}
      lieu={nomLigne(l)}
      canton={l.sorte === "devis_plans" ? null : l.canton}
      objet={titreAffiche(l)}
      etat={{ texte: titreEtat(l, noms(l.entreprises)), ton: l.etape === "signe" ? "pret" : "neutre" }}
      // Le retour retrouve la commune et ses filtres, même sans historique.
      href={lienChantier(l, DEPUIS_COMMUNE, lien, { type, note })}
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
              {bilan ? `. ${bilan}` : "."}
            </>
          ) : bilan ? (
            `Toutes les entreprises. ${bilan}`
          ) : (
            "Toutes les entreprises."
          )}
        </p>
        {/* La première page aussi dit quelle partie de la commune elle montre. */}
        {page && (apresCle || page.suite) && (
          <p className="mt-1 text-second text-encre-2">
            {montres > 0 && premier !== null && `${plageCommune(premier - 1, montres, page.total)}. `}
            {apresCle && (
              <Link href={adresseType(type)} prefetch={false} className="inline-flex min-h-12 items-center font-bold text-action-texte underline">
                Revenir au début
              </Link>
            )}
          </p>
        )}
        {/* Revenir aux chantiers de toutes les communes (les cinq étapes) : le lien dit où il mène. */}
        <BoutonLien href={toutVoir} prefetch={false} variante="discret" taille="compacte" className="-ml-[18px]">
          Toutes les communes
        </BoutonLien>
      </header>

      <ChoixType type={type} href={adresseType} />
      {!page ? (
        <Carte>
          <EtatVide
            icone={MapPinOff}
            titre="Cette commune n'a pas pu être lue"
            action={
              <BoutonLien href={adresseType(type)} prefetch={false} variante="secondaire">
                Réessayer
              </BoutonLien>
            }
          >
            {texteDeLecture(erreur, "Rien n'est perdu : vérifiez la connexion, puis réessayez.")}
          </EtatVide>
        </Carte>
      ) : montres === 0 ? (
        <Carte>
          {apresCle && page.total > 0 ? (
            <EtatVide icone={MapPinOff} titre="Il ne reste plus de chantier après cette position." />
          ) : (
            <EtatVide
              icone={MapPinOff}
              titre={`${type ? aucunDuType(type) : "Rien"} ${aLaCommune(commune)} pour l’instant`}
              action={type && <RetourTout href={adresseType(null)} />}
            >
              Les nouveaux avis de la commune arrivent avec la collecte de chaque matin.
            </EtatVide>
          )}
        </Carte>
      ) : (
        <>
          {enCours.length > 0 && (
            <Carte titre="En cours" compteur={compteur(enCours.length, nombreEnCours)}>
              {enCours.map(ligne)}
            </Carte>
          )}
          {horsEtapes.length > 0 && (
            <Repli titre="Hors des cinq étapes" apercu={compteur(horsEtapes.length, nombreHorsEtapes)} ouvert={horsEtapes.length <= TERMINES_DEPLIES}>
              {horsEtapes.map(ligne)}
            </Repli>
          )}
          {/* Les avis terminés sans décision : après les chantiers ouverts, le plus récemment fermé d'abord ; repliés quand ils
              sont nombreux. Chacun s'ouvre comme les autres. */}
          {termines.length > 0 && (
            <Repli titre="Terminés, sans décision" apercu={compteur(termines.length, nombreTermines)} ouvert={termines.length <= TERMINES_DEPLIES}>
              {termines.map((l) => (
                <LigneSuivi
                  key={l.cle}
                  lieu={nomLigne(l)}
                  canton={l.canton}
                  objet={titreAffiche(l)}
                  etat={{ texte: motTermineLe(l, page.jour), ton: "neutre" }}
                  href={lienChantier(l, DEPUIS_COMMUNE, lien, { type, note })}
                />
              ))}
            </Repli>
          )}
          {/* Plus d'avis qu'une page n'en lit : la suite de la même commune (jamais les listes par étape, où elle n'est plus filtrée). */}
          {page.suite && page.suiteCle && (
            <Carte>
              <LienCarte href={adresseSuiteCommune(commune, canton, lien, page.suiteCle, premier ? premier - 1 + montres : 0, { type, note })} prefetch={false}>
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
