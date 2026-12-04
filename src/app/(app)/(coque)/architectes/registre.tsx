import { ArrowRight, Building2, Landmark, Plus, SearchX } from "lucide-react";
import { nomDuCanton, type SigleCanton } from "@/architects/cantons";
import { COLONNES_CARNET, HOMONYME_EXPLICATION, estIndividuelle, filtreDuCarnet, rapprochement, type FicheDuCarnet, type Rapprochement } from "@/architects/annuaire";
import {
  REGISTRE_LIEN,
  REGISTRE_MAX,
  REGISTRE_MENTION,
  chercherAuRegistre,
  motsDuNom,
  phraseRegistreMuet,
  uidLisible,
  type EntrepriseRegistre,
  type Portee,
} from "@/architects/registre";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { PastilleRonde } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { requireUser } from "@/lib/auth";
import { Avis } from "@/app/(app)/_outils/avis";
import { AjouterDuRegistre } from "./ajouter-du-registre";

export const TITRE_REGISTRE = "Dans le registre du commerce";

/** La portée d'une recherche au registre : le canton choisi, sinon les quatre cantons de l'application, ou le reste sur demande. */
export function porteeDuRegistre(canton: SigleCanton | "sans" | null, reste: boolean): Portee {
  if (canton && canton !== "sans") return { canton };
  return reste ? { reste: true } : { romandie: true };
}

function ouLaPortee(p: Portee) {
  if ("canton" in p) return `dans le canton de ${nomDuCanton(p.canton)}`;
  return "romandie" in p ? "à Vaud, Fribourg, Genève et Neuchâtel" : "dans le reste de la Suisse";
}

/** La place de la partie « registre » pendant sa lecture (le carnet, lui, est déjà là). */
export function RegistreEnAttente() {
  return (
    <Carte titre={TITRE_REGISTRE}>
      <p className="px-[18px] pb-3 text-second text-encre-2" aria-live="polite">
        Recherche dans le registre du commerce…
      </p>
    </Carte>
  );
}

/**
 * « Dans le registre du commerce » (lot « recherche-par-nom ») : les entreprises inscrites dont le nom correspond, lues en
 * direct (une requête par affichage avec un nom cherché ; src/architects/registre.ts), puis UNE lecture légère du
 * carnet (la table, pas de fonction de la base) pour dire « Déjà dans votre carnet ». Rendue en flux sous le carnet : elle ne
 * le retarde jamais, et un registre muet ne le cache pas.
 */
export async function PartieRegistre({ q, portee, adresseReste, adresseAjout }: { q: string; portee: Portee; adresseReste: string | null; adresseAjout: string }) {
  if (!motsDuNom(q)) {
    return (
      <Carte titre={TITRE_REGISTRE}>
        <p className="px-[18px] pb-3 text-second text-encre-2">Tapez au moins trois lettres du nom pour chercher aussi dans le registre du commerce.</p>
      </Carte>
    );
  }
  const r = await chercherAuRegistre(q, portee);
  if (r.etat !== "ok") {
    return (
      <Carte titre={TITRE_REGISTRE}>
        <div className="px-[18px] pb-3">
          <Avis ton="attention" annonce={false}>
            {r.etat === "muet" ? phraseRegistreMuet(r.raison) : "Tapez au moins trois lettres du nom pour chercher aussi dans le registre du commerce."}
          </Avis>
        </div>
      </Carte>
    );
  }

  // « Déjà dans votre carnet » : une lecture légère de la table (même nom normalisé, ou même numéro IDE déjà pris au registre).
  // Si elle échoue, l'écran ne sait pas qui y est déjà : il le dit, et ne propose aucun ajout.
  let fiches: FicheDuCarnet[] = [];
  let carnetLu = true;
  const filtre = filtreDuCarnet(r.entreprises);
  if (filtre) {
    const { supabase } = await requireUser();
    const { data, error } = await supabase.from("architects").select(COLONNES_CARNET).or(filtre).limit(REGISTRE_MAX * 2);
    carnetLu = !error;
    fiches = data ?? [];
  }

  return (
    <Carte titre={TITRE_REGISTRE} compteur={r.entreprises.length > 0 ? `${r.entreprises.length}${r.plus ? "+" : ""}` : undefined}>
      {r.entreprises.length === 0 ? (
        <EtatVide
          icone={SearchX}
          titre="Aucune entreprise inscrite à ce nom"
          action={
            <BoutonLien href={adresseAjout} variante="secondaire" taille="compacte" icone={Plus}>
              {`Ajouter « ${q} »`}
            </BoutonLien>
          }
        >
          {`Rien ${ouLaPortee(portee)}. Un architecte indépendant n'est pas toujours inscrit au registre : ajoutez-le vous-même, ses coordonnées seront cherchées ensuite.`}
        </EtatVide>
      ) : (
        <>
          <p className="px-[18px] pb-1 text-second text-encre-2">
            {`Entreprises inscrites ${ouLaPortee(portee)}, les architectes d'abord.`}
            {r.plus ? ` Les ${REGISTRE_MAX} premières : précisez le nom pour en voir d'autres.` : ""}
          </p>
          {!carnetLu && (
            <div className="px-[18px] pb-2">
              <Avis ton="attention" annonce={false}>
                Votre carnet n&apos;a pas pu être lu : impossible de dire lesquelles y sont déjà. Rien ne peut être ajouté pour l&apos;instant ; réessayez dans
                un moment.
              </Avis>
            </div>
          )}
          <ul className="lg:grid lg:grid-cols-2">
            {r.entreprises.map((e) => (
              <EntrepriseDuRegistre key={e.uid} e={e} lien={carnetLu ? rapprochement(e, fiches) : null} carnetLu={carnetLu} />
            ))}
          </ul>
        </>
      )}
      <div className="flex flex-col gap-2 border-t border-filet px-[18px] pt-3 pb-2">
        {adresseReste && (
          <BoutonLien href={adresseReste} variante="secondaire" taille="compacte" icone={ArrowRight} className="self-start max-sm:w-full">
            Chercher dans le reste de la Suisse (plus lent)
          </BoutonLien>
        )}
        <p className="text-second text-encre-2">
          {REGISTRE_MENTION.replace(/\.$/, "")} (
          <a href={REGISTRE_LIEN} target="_blank" rel="noreferrer" className="font-semibold text-action-texte underline">
            opendata.swiss
          </a>
          ).
        </p>
      </div>
    </Carte>
  );
}

function EntrepriseDuRegistre({ e, lien, carnetLu }: { e: EntrepriseRegistre; lien: Rapprochement<FicheDuCarnet> | null; carnetLu: boolean }) {
  const lieu = [e.localite, e.canton].filter(Boolean).join(", ");
  const fiche = lien?.fiche ?? null;
  // La même fiche, sans adresse, sans canton ou sans source : un appui l'ouvre en la complétant (rien n'est écrasé).
  const aCompleter = lien?.sorte === "meme" && (!lien.fiche.address || !lien.fiche.source_nom || !lien.fiche.canton);
  return (
    <li className="flex gap-3 border-t border-filet px-[18px] py-3 first:border-t-0 lg:[&:nth-child(2)]:border-t-0">
      <PastilleRonde>{lien?.sorte === "meme" ? <Building2 /> : <Landmark />}</PastilleRonde>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-courant font-semibold [overflow-wrap:anywhere]">{e.nom}</p>
        <p className="text-second text-encre-2">
          {[e.forme, lieu].filter(Boolean).join(" · ") || "Lieu pas connu"}
          <span className="sr-only">{`. Numéro IDE ${uidLisible(e.uid)}.`}</span>
        </p>
        {(e.enLiquidation || !e.architecture) && (
          <p className="flex flex-wrap gap-1.5">
            {e.enLiquidation && <Pastille ton="neutre">En liquidation</Pastille>}
            {/* Ni le nom ni le but ne disent « architecte » : une autre activité qui porte le même nom. */}
            {!e.architecture && <Pastille ton="neutre">Autre activité</Pastille>}
          </p>
        )}
        {lien && fiche && lien.sorte !== "meme" ? (
          <div className="flex flex-col items-start gap-1.5 pt-0.5">
            <p className="text-second font-semibold text-encre-2">
              {lien.sorte === "autre-canton" ? "Même nom dans votre carnet, autre canton" : "Même nom dans votre carnet, autre entreprise"}
            </p>
            <BoutonLien href={`/architectes/${fiche.id}`} variante="secondaire" taille="compacte" icone={ArrowRight} className="max-sm:w-full">
              Ouvrir la fiche
            </BoutonLien>
            <p className="text-second text-encre-2">{HOMONYME_EXPLICATION}</p>
          </div>
        ) : fiche ? (
          <div className="flex flex-col items-start gap-1.5 pt-0.5">
            <p className="text-second font-semibold text-action-texte">Déjà dans votre carnet</p>
            {aCompleter ? (
              <AjouterDuRegistre uid={e.uid} nom={e.nom} completer />
            ) : (
              <BoutonLien href={`/architectes/${fiche.id}`} variante="secondaire" taille="compacte" icone={ArrowRight} className="max-sm:w-full">
                Ouvrir sa fiche
              </BoutonLien>
            )}
          </div>
        ) : carnetLu ? (
          <div className="pt-0.5">
            <AjouterDuRegistre uid={e.uid} nom={e.nom} chercher={!estIndividuelle(e) && !e.enLiquidation} />
          </div>
        ) : null}
      </div>
    </li>
  );
}
