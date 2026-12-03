import { Building2, MailSearch, MapPin, Plus, SearchX, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import { nomDuCanton, SOURCE_DES_CANTONS } from "@/architects/cantons";
import { adresseDuCarnet, argumentsDeRecherche, lireFiltres, lireReponseChercher, ouDansLeCanton, pastillesDesCantons, phraseDuCarnet, type Filtres } from "@/architects/carnet";
import { formatCount } from "@/estimates/numbers";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { ChampRecherche } from "@/kit/champ";
import { EtatVide } from "@/kit/etat-vide";
import { FiltreLien, Filtres as RangeeFiltres } from "@/kit/filtres";
import { requireUser } from "@/lib/auth";
import { Avis } from "@/app/(app)/_outils/avis";
import { BoutonTache } from "@/app/(app)/_outils/bouton-tache";
import { startArchitects } from "../jobs-actions";
import { LigneBureau } from "./ligne-bureau";
import { PastillePriseVisible } from "./pastille-visible";
import { SuiteDesBureaux } from "./suite";

export const metadata: Metadata = { title: "Architectes" };

/** « Ajouter un architecte », prérempli avec le canton choisi et le nom cherché. */
function adresseAjout(f: Filtres) {
  const p = new URLSearchParams();
  if (f.canton && f.canton !== "sans") p.set("canton", f.canton);
  if (f.q) p.set("nom", f.q);
  const s = p.toString();
  return s ? `/architectes/ajouter?${s}` : "/architectes/ajouter";
}

/**
 * Architectes (4.12.2026) : le carnet des bureaux, par canton. On y vient retrouver un bureau, ou ajouter un architecte qu'on
 * connaît. En haut : « Ajouter un architecte », la recherche par nom, les cantons (avec leur nombre), puis « Ajoutés à la main » et
 * « De A à Z ». Tout le choix est dans l'adresse (retour et lien partagé). Une seule lecture par chargement
 * (architectes_chercher : la page, le total, ceux avec e-mail, le nombre par canton) ; « Voir la suite » en fait une par appui.
 */
export default async function ArchitectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = lireFiltres(await searchParams);
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("architectes_chercher", argumentsDeRecherche(f));
  if (error) throw new Error(`Architectes : lecture impossible : ${error.message}`);
  const r = lireReponseChercher(data);
  const pastilles = pastillesDesCantons(r.parCanton, f.canton);
  const sansCanton = r.parCanton.find((x) => x.canton === null)?.n ?? 0;
  const filtre = Boolean(f.q || f.canton || f.aLaMain);
  const titreCarte = f.canton === "sans" ? "Sans canton" : f.canton ? nomDuCanton(f.canton) : f.q ? "Résultats" : "Bureaux";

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

      {/* Formulaire GET : la recherche part à la touche Entrée, l'adresse la garde avec le canton, l'ordre et l'origine choisis. */}
      <form role="search" action="/architectes" className="lg:max-w-[560px]">
        {f.canton && <input type="hidden" name="canton" value={f.canton} />}
        {f.aLaMain && <input type="hidden" name="origine" value="main" />}
        {f.tri === "nom" && <input type="hidden" name="tri" value="nom" />}
        <ChampRecherche
          label={f.canton && f.canton !== "sans" ? `Chercher un bureau par son nom, ${ouDansLeCanton(f.canton)}` : "Chercher un bureau par son nom"}
          name="q"
          defaultValue={f.q}
          placeholder={f.canton && f.canton !== "sans" ? `Nom du bureau, ${nomDuCanton(f.canton)}` : "Nom du bureau ou de la personne"}
          enterKeyHint="search"
        />
      </form>

      <RangeeFiltres label="Canton" defile>
        {pastilles.map((p) => (
          <FiltreLien
            key={p.cle ?? "tous"}
            href={adresseDuCarnet(f, { canton: p.cle })}
            pris={p.pris}
            compteur={p.n}
            labelLu={`${p.label} : ${formatCount(p.n)} ${p.n > 1 ? "bureaux" : "bureau"}`}
          >
            {p.label}
          </FiltreLien>
        ))}
      </RangeeFiltres>
      <PastillePriseVisible rangee="Canton" cle={f.canton ?? "tous"} />

      {/* Deux choix qui s'allument et s'éteignent d'un appui : seulement ceux ajoutés à la main ; de A à Z au lieu des plus actifs. */}
      <RangeeFiltres label="Affichage">
        <FiltreLien href={adresseDuCarnet(f, { aLaMain: !f.aLaMain })} pris={f.aLaMain}>
          Ajoutés à la main
        </FiltreLien>
        <FiltreLien href={adresseDuCarnet(f, { tri: f.tri === "nom" ? "activite" : "nom" })} pris={f.tri === "nom"}>
          De A à Z
        </FiltreLien>
      </RangeeFiltres>

      {f.canton === "sans" && r.total > 0 && (
        <Avis ton="neutre" annonce={false}>
          Le canton se déduit de l&apos;adresse. Quand elle manque ou ne suffit pas, ouvrez le bureau et choisissez son canton.
        </Avis>
      )}

      <Carte titre={titreCarte} compteur={r.total > 0 ? r.total : undefined}>
        {r.bureaux.length === 0 ? (
          <Vide f={f} sansCanton={sansCanton} filtre={filtre} />
        ) : (
          <>
            {/* Ordinateur : deux colonnes de lignes. */}
            <div className="lg:grid lg:grid-cols-2">
              {r.bureaux.map((b) => (
                <LigneBureau key={b.id} bureau={b} />
              ))}
            </div>
            <SuiteDesBureaux key={adresseDuCarnet(f)} filtres={f} dejaMontres={r.bureaux.length} total={r.total} />
          </>
        )}
      </Carte>

      <Carte titre="E-mails qui manquent">
        <div className="space-y-3 px-[18px] pb-3">
          <p className="text-courant text-encre-2">
            L&apos;IA cherche l&apos;e-mail des bureaux à qui une lettre est prête, sur leur site ou dans un annuaire professionnel, et le vérifie sur la page
            d&apos;où il vient. Elle le fait chaque matin ; vous pouvez aussi la lancer maintenant.
          </p>
          <BoutonTache start={startArchitects} label="Chercher les e-mails maintenant" enCoursLabel="Recherche sur le web…" aide="En arrière-plan : quelques minutes." icone={<MailSearch aria-hidden />} />
          <p className="text-second text-encre-2">Deux bureaux au même nom dans des localités différentes partagent une page : corrigez-la au besoin.</p>
        </div>
      </Carte>

      <p className="px-1 pb-2 text-second text-encre-2">{SOURCE_DES_CANTONS}</p>
    </div>
  );
}

/** La liste est vide : dire pourquoi, et proposer d'ajouter le bureau qu'on cherchait. */
function Vide({ f, sansCanton, filtre }: { f: Filtres; sansCanton: number; filtre: boolean }) {
  const ajouter = (
    <BoutonLien href={adresseAjout(f)} variante="secondaire" taille="compacte" icone={Plus}>
      {f.q ? `Ajouter «\u00a0${f.q}\u00a0»` : "Ajouter un architecte"}
    </BoutonLien>
  );
  if (!filtre) {
    return (
      <EtatVide icone={Building2} titre="Pas encore d'architecte" action={ajouter}>
        Les bureaux cités dans les avis de Fribourg et de Neuchâtel s&apos;ajoutent ici à chaque collecte. Vous pouvez aussi en ajouter un.
      </EtatVide>
    );
  }
  if (f.q) {
    return (
      <EtatVide icone={SearchX} titre="Aucun bureau ne correspond" action={ajouter}>
        Essayez une partie du nom seulement{f.canton ? ", ou tous les cantons" : ""}. S&apos;il n&apos;est pas dans le carnet, ajoutez-le.
      </EtatVide>
    );
  }
  if (f.aLaMain) {
    return (
      <EtatVide icone={UserPlus} titre="Aucun bureau ajouté à la main" action={ajouter}>
        Les architectes que vous ajoutez vous-même se retrouvent ici.
      </EtatVide>
    );
  }
  return (
    <EtatVide icone={MapPin} titre={`Aucun bureau ${ouDansLeCanton(f.canton)}`} action={ajouter}>
      {sansCanton > 0 && f.canton !== "sans"
        ? `${formatCount(sansCanton)} ${sansCanton > 1 ? "bureaux n'ont" : "bureau n'a"} pas encore de canton : voyez « Sans canton ».`
        : "Ajoutez les bureaux que vous connaissez."}
    </EtatVide>
  );
}
