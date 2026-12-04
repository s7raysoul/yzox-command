import { Building2, CircleHelp, ListChecks, MailSearch, MailX, MapPin, Plus, SearchX, UserPlus, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { nomDuCanton, SOURCE_DES_CANTONS } from "@/architects/cantons";
import {
  adresseDuCarnet,
  ajoutPropose,
  argumentsDeRecherche,
  requeteDeLaListe,
  lireNombreMontre,
  lireFiltres,
  lireReponseChercher,
  motDuCompte,
  ouDansLeCanton,
  pastillesDesCantons,
  phraseDuCarnet,
  titreDeLaListe,
  type FiltreNature,
  type Filtres,
} from "@/architects/carnet";
import { formatCount } from "@/estimates/numbers";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { ChampRecherche } from "@/kit/champ";
import { EtatVide } from "@/kit/etat-vide";
import { FiltreBascule } from "@/kit/filtre-bascule";
import { FiltreLien, Filtres as RangeeFiltres } from "@/kit/filtres";
import { RetenirDefilement } from "@/kit/memoire-liste";
import { requireUser } from "@/lib/auth";
import { Avis } from "@/app/(app)/_outils/avis";
import { BoutonTache } from "@/app/(app)/_outils/bouton-tache";
import { SansErreur } from "@/app/(app)/shell/sans-erreur";
import { startArchitects } from "../jobs-actions";
import { LigneFiche } from "./ligne-fiche";
import { PastillePriseVisible } from "./pastille-visible";
import { PartieRegistre, RegistreEnAttente, porteeDuRegistre } from "./registre";
import { SuiteDesFiches } from "./suite";

export const metadata: Metadata = { title: "Architectes" };

/**
 * « Ajouter un architecte », prérempli avec le canton choisi et la nature si l'on regarde bureaux ou personnes ; le nom cherché
 * seulement s'il ressemble à un nom entier (ajoutPropose).
 */
function adresseAjout(f: Filtres) {
  const p = new URLSearchParams();
  if (f.nature === "personne" || f.nature === "bureau") p.set("nature", f.nature);
  if (f.canton && f.canton !== "sans") p.set("canton", f.canton);
  const nom = ajoutPropose(f)?.nom;
  if (nom) p.set("nom", nom);
  const s = p.toString();
  return s ? `/architectes/ajouter?${s}` : "/architectes/ajouter";
}

// Les pastilles de nature : bureaux, personnes, et les fiches que la base n'a pas su classer (elle ne devine jamais une personne).
const NATURES: { cle: FiltreNature; label: string; icone: typeof Building2 }[] = [
  { cle: "bureau", label: "Bureaux", icone: Building2 },
  { cle: "personne", label: "Personnes", icone: UserRound },
  { cle: "inconnue", label: "À classer", icone: CircleHelp },
];

/**
 * Architectes (4.12.2026) : le carnet des bureaux ET des personnes, par canton. On y vient retrouver un architecte, ou en
 * ajouter un qu'on connaît. En haut : « Ajouter un architecte », la recherche par nom, les cantons (avec leur nombre), puis
 * une rangée qui s'allume d'un appui : Bureaux, Personnes, À classer | Ajoutés à la main, Du registre du commerce, Ne plus contacter,
 * De A à Z. Tout le
 * choix est dans l'adresse (retour et lien partagé). Une seule lecture par chargement (architectes_chercher : la page, le
 * total, ceux avec e-mail, le nombre par canton) ; « Voir la suite » en fait une par appui.
 * Avec un nom cherché, dessous, « Dans le registre du commerce » (registre.tsx) : rendu en flux, il n'attend que le registre
 * (une requête par recherche envoyée) et une lecture légère du carnet ; le carnet s'affiche sans l'attendre.
 */
export default async function ArchitectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const parametres = await searchParams;
  const f = lireFiltres(parametres);
  // Au retour d'une fiche, l'adresse dit combien de fiches étaient montrées (« Voir la suite ») : une seule lecture les relit.
  const montres = lireNombreMontre(parametres);
  const { supabase } = await requireUser();
  // Une seule lecture lourde (architectes_chercher) ; à côté, un compte léger de la table des propositions (index partiel).
  const [{ data, error }, { count: aVerifier }] = await Promise.all([
    supabase.rpc("architectes_chercher", argumentsDeRecherche(f, 0, montres)),
    supabase.from("architectes_propositions").select("id", { count: "exact", head: true }).eq("etat", "a_verifier"),
  ]);
  if (error) throw new Error(`Architectes : lecture impossible : ${error.message}`);
  const r = lireReponseChercher(data);
  const pastilles = pastillesDesCantons(r.parCanton, f.canton);
  const sansCanton = r.parCanton.find((x) => x.canton === null)?.n ?? 0;
  // La recherche par nom garde tout le reste du choix (champs cachés tirés de l'adresse, sans le nom).
  const garder = [...new URL(adresseDuCarnet(f, { q: "" }), "http://x").searchParams];
  // Le registre du commerce : le canton choisi, sinon Vaud, Fribourg, Genève, Neuchâtel ; le reste de la Suisse sur demande.
  const portee = porteeDuRegistre(f.canton, (Array.isArray(parametres.registre) ? parametres.registre[0] : parametres.registre) === "suisse");

  return (
    <div className="space-y-3.5 lg:max-w-[1040px] lg:space-y-5">
      <div className="flex flex-col gap-3 px-1 pt-1 lg:flex-row lg:items-end lg:justify-between lg:pt-0">
        <div>
          <h1 className="text-titre">Architectes</h1>
          <p className="mt-1.5 text-second text-encre-2">{phraseDuCarnet(r, f)}</p>
        </div>
        <BoutonLien href={adresseAjout(f)} icone={UserPlus} className="max-lg:w-full">
          Ajouter un architecte
        </BoutonLien>
      </div>

      {/* Formulaire GET : la recherche part à la touche Entrée, l'adresse la garde avec le reste du choix. */}
      <form role="search" action="/architectes" className="lg:max-w-[560px]">
        {garder.map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <ChampRecherche
          label={f.canton && f.canton !== "sans" ? `Chercher par le nom, ${ouDansLeCanton(f.canton)}` : "Chercher par le nom"}
          name="q"
          defaultValue={f.q}
          placeholder={f.canton && f.canton !== "sans" ? `Nom, ${nomDuCanton(f.canton)}` : "Nom du bureau ou de la personne"}
          enterKeyHint="search"
        />
      </form>

      <RangeeFiltres label="Canton" defile>
        {pastilles.map((p) => (
          <FiltreLien key={p.cle ?? "tous"} href={adresseDuCarnet(f, { canton: p.cle })} pris={p.pris} compteur={p.n} labelLu={`${p.label} : ${formatCount(p.n)}`}>
            {p.label}
          </FiltreLien>
        ))}
      </RangeeFiltres>
      <PastillePriseVisible rangee="Canton" cle={f.canton ?? "tous"} />

      {/* Chaque pastille s'allume et s'éteint d'un appui. Les trois premières se remplacent (une nature à la fois). */}
      <RangeeFiltres label="Affichage" defile>
        {NATURES.map((n) => (
          <FiltreBascule key={n.cle} href={adresseDuCarnet(f, { nature: f.nature === n.cle ? null : n.cle })} allume={f.nature === n.cle}>
            <n.icone aria-hidden className="size-[18px] stroke-2" />
            {n.label}
          </FiltreBascule>
        ))}
        <li aria-hidden className="mx-1 h-7 w-px shrink-0 bg-filet-fort" />
        {/* Une origine à la fois : allumer l'une éteint l'autre. */}
        <FiltreBascule href={adresseDuCarnet(f, { aLaMain: !f.aLaMain, duRegistre: false })} allume={f.aLaMain}>
          Ajoutés à la main
        </FiltreBascule>
        <FiltreBascule href={adresseDuCarnet(f, { duRegistre: !f.duRegistre, aLaMain: false })} allume={f.duRegistre}>
          Du registre du commerce
        </FiltreBascule>
        <FiltreBascule href={adresseDuCarnet(f, { nePlusContacter: !f.nePlusContacter })} allume={f.nePlusContacter}>
          <MailX aria-hidden className="size-[18px] stroke-2" />
          Ne plus contacter
        </FiltreBascule>
        <FiltreBascule href={adresseDuCarnet(f, { tri: f.tri === "nom" ? "activite" : "nom" })} allume={f.tri === "nom"}>
          De A à Z
        </FiltreBascule>
      </RangeeFiltres>
      <PastillePriseVisible rangee="Affichage" cle={`${f.nature}-${f.aLaMain}-${f.duRegistre}-${f.nePlusContacter}-${f.tri}`} />

      {/* Les coordonnées trouvées mais pas confirmées (20261213100000) : le patron décide, fiche par fiche. */}
      {(aVerifier ?? 0) > 0 && (
        <BoutonLien href="/architectes/a-verifier" variante="secondaire" taille="compacte" icone={ListChecks} className="max-lg:w-full">
          {formatCount(aVerifier ?? 0)} {(aVerifier ?? 0) > 1 ? "coordonnées trouvées, à vérifier" : "coordonnée trouvée, à vérifier"}
        </BoutonLien>
      )}

      {f.canton === "sans" && r.total > 0 && (
        <Avis ton="neutre" annonce={false}>
          Le canton se déduit de l&apos;adresse. Quand elle manque ou ne suffit pas, ouvrez la fiche et choisissez son canton.
        </Avis>
      )}
      {f.nature === "inconnue" && r.total > 0 && (
        <Avis ton="neutre" annonce={false}>
          Le carnet n&apos;a pas su dire si ce sont des bureaux ou des personnes. Ouvrez une fiche : un appui suffit pour la classer.
        </Avis>
      )}
      {f.nePlusContacter && r.total > 0 && (
        <Avis ton="neutre" annonce={false}>
          Ils ont demandé à ne plus être contactés : aucune lettre ni relance ne part vers eux, et leurs coordonnées ne sont plus cherchées.
        </Avis>
      )}

      <Carte titre={titreDeLaListe(f)} compteur={r.total > 0 ? r.total : undefined}>
        {r.fiches.length === 0 ? (
          <Vide f={f} sansCanton={sansCanton} />
        ) : (
          <>
            {/* Ordinateur : deux colonnes de lignes. */}
            <div className="lg:grid lg:grid-cols-2">
              {r.fiches.map((fiche) => (
                <LigneFiche key={fiche.id} fiche={fiche} liste={requeteDeLaListe(f)} />
              ))}
            </div>
            <SuiteDesFiches key={adresseDuCarnet(f)} filtres={f} dejaMontres={r.fiches.length} total={r.total} />
            {/* Le retour depuis une fiche retrouve la ligne quittée (avec ?n=…, la liste est déjà assez longue). */}
            <RetenirDefilement nom="architectes" fenetre />
          </>
        )}
      </Carte>

      {f.q && (
        <SansErreur secours={null}>
          <Suspense key={`${f.q}|${JSON.stringify(portee)}`} fallback={<RegistreEnAttente reste={"reste" in portee} />}>
            <PartieRegistre
              q={f.q}
              portee={portee}
              adresseReste={"romandie" in portee ? `${adresseDuCarnet(f)}&registre=suisse` : null}
              adresseAjout={adresseAjout(f)}
              liste={requeteDeLaListe(f)}
              dejaMontres={r.fiches.map((x) => x.id)}
            />
          </Suspense>
        </SansErreur>
      )}

      {/* La recherche des coordonnées de toutes les fiches (src/architects/job.ts) : le plafond et le détail des recherches
          sont dans les Réglages. */}
      <Carte titre="Coordonnées qui manquent">
        <div className="space-y-3 px-[18px] pb-3">
          <p className="text-courant text-encre-2">
            Chaque matin, l&apos;application lit d&apos;abord le site des bureaux à qui il manque l&apos;e-mail ou le téléphone, sans IA et sans coût ;
            puis l&apos;IA cherche ce qui manque encore, sur leur site ou dans un annuaire professionnel, dans la limite du plafond fixé dans les Réglages.
            Chaque coordonnée est vérifiée sur la page d&apos;où elle vient ; ce qui reste douteux est montré « à vérifier ». Vous pouvez aussi lancer la recherche maintenant. Une fiche venue du registre du commerce n&apos;est cherchée que si un chantier la cite : sinon, utilisez le bouton de sa fiche.
          </p>
          <BoutonTache start={startArchitects} label="Chercher les coordonnées maintenant" enCoursLabel="Recherche sur le web…" aide="En arrière-plan : quelques minutes." icone={<MailSearch aria-hidden />} />
          <p className="text-second text-encre-2">Deux bureaux au même nom dans des localités différentes partagent une page : corrigez-la au besoin.</p>
        </div>
      </Carte>

      <p className="px-1 pb-2 text-second text-encre-2">{SOURCE_DES_CANTONS}</p>
    </div>
  );
}

/** La liste est vide : dire pourquoi, et proposer d'ajouter celui qu'on cherchait. */
function Vide({ f, sansCanton }: { f: Filtres; sansCanton: number }) {
  const ajouter = (
    <BoutonLien href={adresseAjout(f)} variante="secondaire" taille="compacte" icone={Plus}>
      {f.q ? `Ajouter « ${f.q} »` : "Ajouter un architecte"}
    </BoutonLien>
  );
  if (!(f.q || f.canton || f.aLaMain || f.duRegistre || f.nature || f.nePlusContacter)) {
    return (
      <EtatVide icone={Building2} titre="Pas encore d'architecte" action={ajouter}>
        Les bureaux cités dans les avis de Fribourg et de Neuchâtel s&apos;ajoutent ici à chaque collecte. Vous pouvez aussi en ajouter un.
      </EtatVide>
    );
  }
  if (f.q) {
    // Un nom cherché : une seule ligne, sans bouton. Le registre du commerce, juste dessous, doit rester dans le premier écran
    // du téléphone ; « Ajouter « … » » n'est proposé qu'en bas du registre (rien trouvé, ou registre muet).
    return (
      <p className="flex items-center gap-2.5 px-[18px] pb-3 text-courant text-encre-2">
        <SearchX aria-hidden className="size-5 shrink-0 stroke-2" />
        {f.canton || f.nature || f.aLaMain || f.duRegistre || f.nePlusContacter ? "Pas dans votre carnet avec ces filtres." : "Pas encore dans votre carnet."}
      </p>
    );
  }
  if (f.nePlusContacter) {
    return (
      <EtatVide icone={MailX} titre="Aucune fiche à ne plus contacter">
        Quand quelqu&apos;un demande à ne plus être contacté, marquez-le sur sa fiche : il se retrouvera ici.
      </EtatVide>
    );
  }
  if (f.nature === "personne") {
    return (
      <EtatVide icone={UserRound} titre="Aucune personne pour l'instant" action={ajouter}>
        Les architectes que vous connaissez : ajoutez-les, avec leur bureau s&apos;il est dans le carnet.
      </EtatVide>
    );
  }
  if (f.nature === "inconnue") {
    return (
      <EtatVide icone={CircleHelp} titre="Tout est classé">
        Chaque fiche est un bureau ou une personne.
      </EtatVide>
    );
  }
  if (f.aLaMain) {
    return (
      <EtatVide icone={UserPlus} titre="Rien d'ajouté à la main" action={ajouter}>
        Les architectes que vous ajoutez vous-même se retrouvent ici.
      </EtatVide>
    );
  }
  if (f.duRegistre) {
    return (
      <EtatVide icone={Building2} titre="Rien du registre du commerce">
        Les entreprises que vous ajoutez depuis le registre du commerce (cherchez un nom ci-dessus) se retrouvent ici.
      </EtatVide>
    );
  }
  return (
    <EtatVide icone={MapPin} titre={`Aucun ${motDuCompte(1, f.nature)} ${ouDansLeCanton(f.canton)}`} action={ajouter}>
      {sansCanton > 0 && f.canton !== "sans"
        ? `${formatCount(sansCanton)} ${sansCanton > 1 ? "fiches n'ont" : "fiche n'a"} pas encore de canton : voyez « Sans canton ».`
        : "Ajoutez ceux que vous connaissez."}
    </EtatVide>
  );
}
