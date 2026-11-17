import { MapPinOff } from "lucide-react";
import { listeNoms, titreAffiche } from "@/chantiers/aujourdhui";
import { lienChantier, nomLigne, titreEtat } from "@/chantiers/chantiers";
import { adresseCommune, aLaCommune, motTermine, phraseCommune, regleToutes, TERMINES_DEPLIES, titreCommune } from "@/chantiers/commune";
import { lireCommune } from "@/chantiers/lecture-recherche";
import type { LigneChantier } from "@/chantiers/rail";
import { nomCourt } from "@/companies/nom-court";
import type { requireUser } from "@/lib/auth";
import { BoutonLien } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { LigneSuivi } from "@/kit/ligne-suivi";
import { Repli } from "@/kit/repli";

// La liste d'une commune (lot 7a), ouverte depuis Chercher, la recherche rapide ou la Carte : `/chantiers?commune=…&canton=…`.
// Tous les chantiers de la commune et de son canton pour l'entreprise choisie, sur une étape ou hors des étapes (écartés,
// délai passé…), chacun avec son étape. Une seule lecture (chantiers_page p_commune p_canton) : le total et les lignes.
// Avec « Toutes », un chantier se range à l'étape la plus avancée parmi les entreprises (ce n'est pas la somme de chacune).

const LIGNES = 500;

export async function ListeCommune({
  supabase,
  commune,
  canton,
  idChoisi,
  actives,
  lien,
}: {
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"];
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
  const page = await lireCommune(supabase, { entreprises, commune, canton, limite: LIGNES }).catch((error: unknown) => {
    console.error("Chantiers : liste d'une commune", error);
    return null;
  });
  const toutVoir = lien ? `/chantiers?entreprise=${encodeURIComponent(lien)}` : "/chantiers";
  // « En cours » ne garde que les chantiers sur une des cinq étapes ; ceux qui en sont sortis (écarté, plus tard, fermé depuis
  // peu…) viennent dessous avec leur état : un « Fermé sans décision » sous « En cours » se contredisait.
  const enCours = page?.lignes.filter((l) => l.etape !== null) ?? [];
  const horsEtapes = page?.lignes.filter((l) => l.etape === null) ?? [];
  const ligne = (l: LigneChantier) => (
    <LigneSuivi
      key={l.cle}
      lieu={nomLigne(l)}
      canton={l.sorte === "devis_plans" ? null : l.canton}
      objet={titreAffiche(l)}
      etat={{ texte: titreEtat(l, noms(l.entreprises)), ton: l.etape === "signe" ? "pret" : "neutre" }}
      // Le retour du chantier revient ici (arrière dans l'historique) ; sans historique, à la liste de son étape.
      href={lienChantier(l, "chantiers:commune", lien)}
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
              {page ? `. ${phraseCommune(page.total, page.nombreTermines)}` : "."}
            </>
          ) : page ? (
            `Toutes les entreprises. ${phraseCommune(page.total, page.nombreTermines)}`
          ) : (
            "Toutes les entreprises."
          )}
        </p>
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
            Rien n&apos;est perdu : vérifiez la connexion, puis réessayez.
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
          {page.termines.length > 0 && (
            <Repli titre="Terminés, sans décision" apercu={page.nombreTermines} ouvert={page.termines.length <= TERMINES_DEPLIES}>
              {page.termines.map((l) => (
                <LigneSuivi
                  key={l.cle}
                  lieu={nomLigne(l)}
                  canton={l.canton}
                  objet={titreAffiche(l)}
                  etat={{ texte: motTermine(l.sorte), ton: "neutre" }}
                  href={lienChantier(l, "chantiers:commune", lien)}
                />
              ))}
            </Repli>
          )}
          {page.suite && (
            <Carte>
              <LienCarte href={toutVoir}>{`Les ${page.lignes.length + page.termines.length} premiers sur ${page.total} sont montrés : voir les listes par étape`}</LienCarte>
            </Carte>
          )}
          {/* La règle de « Toutes » en note, sous les listes : elle explique l'état d'une ligne, sans passer avant la commune. */}
          {regleToutes(idChoisi) && <p className="px-1 text-second text-encre-2">{regleToutes(idChoisi)}</p>}
        </>
      )}
    </div>
  );
}
