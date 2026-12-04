import { ArrowRight, Building2, ChevronDown, Landmark, LoaderCircle, Plus, SearchX } from "lucide-react";
import { nomDuCanton, type SigleCanton } from "@/architects/cantons";
import { ficheDepuisLaListe } from "@/architects/carnet";
import { COLONNES_CARNET, HOMONYME_EXPLICATION, filtreDuCarnet, raisonDuRegistre, rapprocherTout, type FicheDuCarnet, type Rapprochement } from "@/architects/annuaire";
import {
  REGISTRE_LIEN,
  REGISTRE_MAX,
  REGISTRE_MENTION,
  chercherAvecRepli,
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

/** La place de la partie « registre » pendant sa lecture (le carnet, lui, est déjà là) : quelque chose bouge pendant l'attente. */
export function RegistreEnAttente({ reste = false }: { reste?: boolean }) {
  return (
    <Carte titre={TITRE_REGISTRE}>
      <p className="flex items-start gap-2.5 px-[18px] pb-3 text-second text-encre-2" role="status">
        <LoaderCircle aria-hidden className="mt-px size-[18px] shrink-0 animate-spin stroke-2 motion-reduce:animate-none" />
        <span>{reste ? "Recherche dans toute la Suisse, une dizaine de secondes…" : "Recherche dans le registre du commerce…"}</span>
      </p>
    </Carte>
  );
}

const PHRASE_SUITE = "« Ajouter et chercher » crée la fiche, puis cherche son e-mail et son téléphone, dans la limite du plafond.";
const PHRASE_INDEPENDANTS = "Un architecte indépendant n'est pas toujours inscrit au registre : ajoutez-le vous-même.";

/**
 * « Dans le registre du commerce » (lot « recherche-par-nom ») : les entreprises inscrites dont le nom correspond, lues en
 * direct (une requête par affichage avec un nom cherché, une de plus quand « prénom nom » ne donne rien et que le dernier mot
 * est relancé seul ; src/architects/registre.ts), puis UNE lecture légère du carnet (la table, pas de fonction de la base)
 * pour dire « Déjà dans votre carnet ». Rendue en flux sous le carnet : elle ne le retarde jamais, et un registre muet ne le
 * cache pas. Les architectes (nom ou but « archit… ») d'abord ; les autres activités repliées, sans nouvelle requête.
 * `dejaMontres` : les fiches du carnet affichées juste au-dessus (leur ligne ici se réduit à « Déjà dans votre carnet »).
 */
export async function PartieRegistre({
  q,
  portee,
  adresseReste,
  adresseAjout,
  liste,
  dejaMontres,
}: {
  q: string;
  portee: Portee;
  adresseReste: string | null;
  adresseAjout: string;
  liste: string;
  dejaMontres: string[];
}) {
  const ajouter = (
    <BoutonLien href={adresseAjout} variante="secondaire" taille="compacte" icone={Plus}>
      {`Ajouter « ${q} »`}
    </BoutonLien>
  );
  if (!motsDuNom(q)) {
    return (
      <Carte titre={TITRE_REGISTRE}>
        <p className="px-[18px] pb-3 text-second text-encre-2">Tapez au moins trois lettres du nom pour chercher aussi dans le registre du commerce.</p>
      </Carte>
    );
  }
  const { reponse: r, repli } = await chercherAvecRepli(q, portee);
  if (r.etat !== "ok") {
    return (
      <Carte titre={TITRE_REGISTRE}>
        <div className="flex flex-col items-start gap-2.5 px-[18px] pb-3">
          <Avis ton="attention" annonce={false}>
            {r.etat === "muet" ? phraseRegistreMuet(r.raison) : "Tapez au moins trois lettres du nom pour chercher aussi dans le registre du commerce."}
          </Avis>
          <p className="text-second text-encre-2">{PHRASE_INDEPENDANTS}</p>
          {ajouter}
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
  const liens = carnetLu ? rapprocherTout(r.entreprises, fiches) : new Map<string, Rapprochement<FicheDuCarnet> | null>();
  const architectes = r.entreprises.filter((e) => e.architecture);
  const autres = r.entreprises.filter((e) => !e.architecture);
  const ligne = (e: EntrepriseRegistre) => <EntrepriseDuRegistre key={e.uid} e={e} lien={liens.get(e.uid) ?? null} carnetLu={carnetLu} liste={liste} dejaMontres={dejaMontres} />;

  return (
    <Carte titre={TITRE_REGISTRE} compteur={r.entreprises.length > 0 ? `${r.entreprises.length}${r.plus ? "+" : ""}` : undefined}>
      {repli && <p className="px-[18px] pb-1 text-second font-semibold text-encre">{`Rien avec « ${q} ». Voici ce qui correspond à « ${repli.mot} » :`}</p>}
      {r.entreprises.length === 0 ? (
        <EtatVide icone={SearchX} titre="Aucune entreprise inscrite à ce nom" action={ajouter}>
          {`Rien ${ouLaPortee(portee)}. Vérifiez l'orthographe, ou tapez une partie du nom seulement. ${PHRASE_INDEPENDANTS}`}
        </EtatVide>
      ) : (
        <>
          <p className="px-[18px] pb-1 text-second text-encre-2">
            {`Entreprises inscrites ${ouLaPortee(portee)}. ${PHRASE_SUITE}`}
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
          {architectes.length > 0 ? (
            <ul className="lg:grid lg:grid-cols-2">{architectes.map(ligne)}</ul>
          ) : (
            <p className="px-[18px] pb-2 text-second text-encre-2">Aucun bureau d&apos;architecture à ce nom ; d&apos;autres entreprises le portent.</p>
          )}
          {autres.length > 0 && (
            // Repliées par défaut, sans nouvelle requête : ni leur nom ni leur but ne parlent d'architecture.
            <details className="group border-t border-filet">
              <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-[18px] text-courant font-bold text-action-texte [&::-webkit-details-marker]:hidden">
                <ChevronDown aria-hidden className="size-5 shrink-0 stroke-2 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                {`Voir ${autres.length} autre${autres.length > 1 ? "s" : ""} entreprise${autres.length > 1 ? "s" : ""} au même nom`}
              </summary>
              <ul className="border-t border-filet lg:grid lg:grid-cols-2">{autres.map(ligne)}</ul>
            </details>
          )}
        </>
      )}
      <div className="flex flex-col gap-2 border-t border-filet px-[18px] pt-3 pb-2">
        {adresseReste && (
          // La page garde sa place : la partie registre annonce « une dizaine de secondes » à cet endroit.
          <BoutonLien href={adresseReste} scroll={false} variante="secondaire" taille="compacte" icone={ArrowRight} className="self-start max-sm:w-full">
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

// Un filet au-dessus de chaque ligne, sauf la première rangée (une ligne au téléphone, deux sur ordinateur) ; sur ordinateur,
// un filet vertical entre les deux colonnes : les lignes d'une même rangée ont la même hauteur (grille), les filets s'alignent.
const CLASSE_LIGNE = "flex gap-3 border-t border-filet px-[18px] py-3 max-lg:first:border-t-0 lg:odd:border-r lg:[&:nth-child(-n+2)]:border-t-0";

function EntrepriseDuRegistre({
  e,
  lien,
  carnetLu,
  liste,
  dejaMontres,
}: {
  e: EntrepriseRegistre;
  lien: Rapprochement<FicheDuCarnet> | null;
  carnetLu: boolean;
  liste: string;
  dejaMontres: string[];
}) {
  const lieu = [e.localite, e.canton].filter(Boolean).join(", ");
  const fiche = lien?.fiche ?? null;
  // La même fiche (sûre), sans adresse, sans canton ou sans source : un appui l'ouvre en la complétant (rien n'est écrasé).
  const aCompleter = lien?.sorte === "meme" && (!lien.fiche.address || !lien.fiche.source_nom || !lien.fiche.canton);
  const lienFiche = fiche ? ficheDepuisLaListe(fiche.id, liste) : null;

  // Déjà montrée juste au-dessus dans le carnet, et rien à compléter : une ligne courte suffit.
  if (lien?.sorte === "meme" && !aCompleter && dejaMontres.includes(lien.fiche.id)) {
    return (
      <li className={CLASSE_LIGNE}>
        <PastilleRonde>
          <Building2 />
        </PastilleRonde>
        <div className="min-w-0 flex-1">
          <p className="text-courant font-semibold [overflow-wrap:anywhere]">{e.nom}</p>
          <p className="text-second font-semibold text-action-texte">Déjà dans votre carnet, plus haut.</p>
        </div>
      </li>
    );
  }

  return (
    <li className={CLASSE_LIGNE}>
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
            {!e.architecture && <Pastille ton="neutre">Autre activité</Pastille>}
          </p>
        )}
        {lien && lienFiche && (lien.sorte === "autre-canton" || lien.sorte === "autre-entreprise") ? (
          <div className="flex flex-col items-start gap-1.5 pt-0.5">
            <p className="text-second font-semibold text-encre-2">
              {lien.sorte === "autre-canton" ? "Même nom dans votre carnet, autre canton" : "Même nom dans votre carnet, autre entreprise"}
            </p>
            <BoutonLien href={lienFiche} variante="secondaire" taille="compacte" icone={ArrowRight} className="max-sm:w-full">
              Ouvrir la fiche
            </BoutonLien>
            <p className="text-second text-encre-2">{HOMONYME_EXPLICATION}</p>
          </div>
        ) : lien?.sorte === "incertain" && lienFiche ? (
          <div className="flex flex-col items-start gap-1.5 pt-0.5">
            <p className="text-second font-semibold text-encre-2">Même nom dans votre carnet : vérifiez que c&apos;est bien elle</p>
            <BoutonLien href={lienFiche} variante="secondaire" taille="compacte" icone={ArrowRight} className="max-sm:w-full">
              Ouvrir la fiche
            </BoutonLien>
            <AjouterDuRegistre uid={e.uid} nom={e.nom} mode="confirmer" liste={liste} />
          </div>
        ) : lien?.sorte === "meme" && lienFiche ? (
          <div className="flex flex-col items-start gap-1.5 pt-0.5">
            <p className="text-second font-semibold text-action-texte">Déjà dans votre carnet</p>
            {aCompleter ? (
              <AjouterDuRegistre uid={e.uid} nom={e.nom} mode="completer" liste={liste} />
            ) : (
              <BoutonLien href={lienFiche} variante="secondaire" taille="compacte" icone={ArrowRight} className="max-sm:w-full">
                Ouvrir sa fiche
              </BoutonLien>
            )}
          </div>
        ) : carnetLu ? (
          <div className="pt-0.5">
            {/* LA règle du départ automatique (raisonDuRegistre) : la même que l'action qui lance la recherche. */}
            <AjouterDuRegistre uid={e.uid} nom={e.nom} mode={raisonDuRegistre(e) === null ? "chercher" : "carnet"} liste={liste} />
          </div>
        ) : null}
      </div>
    </li>
  );
}
