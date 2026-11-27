import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NOM_APPLICATION } from "@/brand/nom";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { FiltreLien, Filtres } from "@/kit/filtres";
import type { Depart } from "./aide";
import { Clavier } from "./clavier";
import { FicheArticleAvecLiens, PrixPosesAvecLiens } from "./liens";
import { PostesDeLOffre } from "./offre";
import { PosteDuDevis } from "./poste";

// MAQUETTE (lot « poste-sans-prix ») : l'aide devant un poste de devis sans prix, en trois étapes (choix du patron, 27.11.2026),
// à lui soumettre avant de la construire. Rien n'est branché : ni lecture, ni enregistrement, ni IA ; les articles et les postes
// sont recopiés des vraies données locales (lecture seule), sauf l'exemple « proche », dit à l'écran. Chaque état s'ouvre par son
// adresse (?etat=…) pour les captures, puis tout se touche. En développement seulement (sous /kit-plein-ecran : introuvable en
// production, proxy.ts).

type Etat = {
  id: string;
  code: string;
  nom: string;
  vue: "poste" | "fiche" | "prix" | "offre";
  poste?: string;
  depart?: Depart;
  clavier?: boolean;
  titre: string;
  /** Ce que montre l'écran, et combien d'appuis. */
  dit: string;
  appuis: string;
  exemple?: boolean;
};

const ETATS: Etat[] = [
  {
    id: "a1",
    code: "A1",
    nom: "Matériel sûr",
    vue: "poste",
    poste: "3plis",
    titre: "Devis 2026-031",
    dit: `${NOM_APPLICATION} est sûr du matériel (même produit, même épaisseur, même unité) : une ligne sous la case, avec l'icône du reçu. La case reste vide.`,
    appuis: "0 appui pour voir le prix d'achat.",
  },
  {
    id: "a1-clavier",
    code: "A1",
    nom: "Clavier ouvert",
    vue: "poste",
    poste: "fermacell",
    clavier: true,
    titre: "Devis 2026-027",
    dit: "Le curseur dans la case, le clavier des chiffres ouvert : la ligne tient juste sous la case. Payé à deux prix très différents, le matériel montre les deux.",
    appuis: "0 appui.",
  },
  {
    id: "a2",
    code: "A2",
    nom: "Pas sûr",
    vue: "poste",
    poste: "laine200",
    titre: "Devis 2026-027",
    dit: `Deux laines de 200 mm ont été payées, à 18.28 et 36.22 : ${NOM_APPLICATION} ne choisit pas. Une seule ligne discrète pour chercher.`,
    appuis: "1 appui pour ouvrir la recherche.",
  },
  {
    id: "a3",
    code: "A3",
    nom: "Sans matériel",
    vue: "poste",
    poste: "regie",
    titre: "Devis 2026-027",
    dit: "De la régie : pas de matériel, donc rien du tout sous la case.",
    appuis: "Rien à faire.",
  },
  {
    id: "b",
    code: "B",
    nom: "Choisir le matériel",
    vue: "poste",
    poste: "laine200",
    depart: "chercher",
    titre: "Devis 2026-027",
    dit: "La feuille de recherche, préremplie avec les mots du poste ; les lignes de Prix d'achat. Un appui choisit. Aucun prix n'entre dans le devis.",
    appuis: "2 appuis : « Trouver le matériel », puis la ligne.",
  },
  {
    id: "c",
    code: "C",
    nom: "Le poste voisin",
    vue: "poste",
    poste: "fermacell",
    depart: "voisin",
    titre: "Devis 2026-027",
    dit: `« Proposer un prix » : ${NOM_APPLICATION} montre le poste voisin trouvé dans la bibliothèque, et demande une seule fois quel article il utilise.`,
    appuis: "1 appui pour arriver ici.",
  },
  {
    id: "c-quantite",
    code: "C",
    nom: "Avec quantité",
    vue: "poste",
    poste: "fermacell",
    depart: "quantite",
    titre: "Devis 2026-027",
    dit: "La cloison a une plaque de chaque côté : il en faut 2 par m². La question part de 1 ; ce que dit la désignation se prend d'un appui.",
    appuis: "La première fois, 6 appuis du poste au prix : Proposer, Choisir son matériel, la ligne, « 2 », Retenir, Prendre.",
  },
  {
    id: "c-rien",
    code: "C",
    nom: "Rien trouvé",
    vue: "poste",
    poste: "3plis",
    depart: "voisin-feuille",
    titre: "Devis 2026-031",
    dit: "Le voisin (3 plis 19 mm) n'a jamais été payé : la recherche ne trouve rien, et le dit. Le patron tape son prix.",
    appuis: "3 appuis puis « Laisser ».",
  },
  {
    id: "d-proche",
    code: "D",
    nom: "Proche",
    vue: "poste",
    poste: "osb18",
    depart: "calcul",
    titre: "Devis 2026-031",
    dit: "Exemple inventé : aucun calcul n'est « proche » avec les factures d'aujourd'hui (l'OSB de 18 mm n'a jamais été payé). Il montre seulement l'allure.",
    appuis: "Voisin déjà relié : 2 appuis, « Proposer un prix » puis « Prendre ».",
    exemple: true,
  },
  {
    id: "d-verifier",
    code: "D",
    nom: "À vérifier",
    vue: "poste",
    poste: "fermacell",
    depart: "calcul",
    titre: "Devis 2026-027",
    dit: "94.05 − 2 × 11.80 + 2 × 13.49 = 97.40, à vérifier : les deux plaques ne sont pas de la même gamme. Les autres points se déplient.",
    appuis: "Voisin déjà relié : 2 appuis.",
  },
  {
    id: "d-verifier-laine",
    code: "D",
    nom: "À vérifier, laine",
    vue: "poste",
    poste: "laine60",
    depart: "calcul",
    titre: "Devis 2026-031",
    dit: "32.00 − 25.63 + 11.35 = 17.70, à vérifier : le matériel fait 80 % du prix posé du voisin.",
    appuis: "Voisin déjà relié : 2 appuis.",
  },
  {
    id: "d-refuse",
    code: "D",
    nom: "Refusé",
    vue: "poste",
    poste: "osb25",
    depart: "calcul",
    titre: "Devis 2026-031",
    dit: `Rabais de −65 % et −78 % : ${NOM_APPLICATION} ne propose rien et dit pourquoi. Deux sorties : taper son prix, ou un autre poste voisin.`,
    appuis: "2 appuis : « Proposer un prix », puis « Taper mon prix ».",
  },
  {
    id: "e-article",
    code: "E",
    nom: "Fiche d'un article",
    vue: "fiche",
    titre: "Prix d'achat",
    dit: "Dans la fiche d'un article des prix d'achat : les postes de vos bibliothèques qui l'utilisent. Le rond retire le lien, « Annuler » le remet.",
    appuis: "1 appui pour retirer un lien.",
  },
  {
    id: "e-prix",
    code: "E",
    nom: "Un prix posé",
    vue: "prix",
    titre: "Entreprises et prix",
    dit: "Dans le panneau d'un prix posé : son matériel, à part et en gris, sous les champs du prix. La liste le signale par la ligne au reçu.",
    appuis: "2 appuis : le prix posé, puis « Retirer le lien ».",
  },
  {
    id: "f",
    code: "F",
    nom: "Offre",
    vue: "offre",
    titre: "Offre",
    dit: "Les postes à chiffrer d'une offre : une ligne sous la quantité, à gauche de la case. Un appui ouvre le même panneau, avec le calcul.",
    appuis: "2 appuis : la ligne, puis « Prendre » (voisin relié).",
  },
  {
    id: "f-panneau",
    code: "F",
    nom: "Offre, le poste ouvert",
    vue: "offre",
    poste: "fermacell",
    titre: "Offre",
    dit: "Un appui sur la ligne « Matériel » ouvre le panneau du poste : la même aide que dans un devis. « Prendre » met le prix dans la case de l'offre.",
    appuis: "2 appuis : la ligne, puis « Prendre » (voisin relié).",
  },
];

export function generateMetadata(): Metadata {
  if (process.env.NODE_ENV === "production") notFound();
  return { title: "Maquette : poste sans prix" };
}

export default async function MaquettePosteSansPrix({ searchParams }: { searchParams: Promise<{ etat?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { etat: lu } = await searchParams;
  const etat = ETATS.find((e) => e.id === lu) ?? ETATS[0];
  const retour =
    etat.vue === "fiche" ? { href: "/prix-achat", label: "Prix d'achat" } : etat.vue === "prix" ? { href: "/entreprises", label: "Entreprises et prix" } : { href: "/kit-plein-ecran", label: "Pièces" };

  return (
    <>
      <EnTeteSousPage retour={retour} titre={etat.titre} />
      <div className="px-3 pt-3">
        <p className="rounded-tuile bg-presse-fond px-4 py-2.5 text-second font-bold text-presse">
          {`Maquette ${etat.code}, ${etat.nom.toLowerCase()} : rien n'est lu ni enregistré.`}
          {etat.exemple && " Les nombres de cet état sont inventés."}
        </p>
      </div>

      <div className="pt-3 lg:grid lg:grid-cols-[minmax(0,1fr)_216px] lg:items-start lg:gap-5 lg:px-3">
        <div className={etat.vue === "poste" || etat.vue === "offre" ? "px-3 lg:px-0" : ""}>
          {etat.vue === "poste" && etat.poste && <PosteDuDevis key={etat.id} posteId={etat.poste} depart={etat.depart ?? "ligne"} clavier={etat.clavier} />}
          {etat.vue === "offre" && (
            <>
              <h1 className="mb-1 px-1 text-phrase font-extrabold">4 postes à chiffrer</h1>
              <p className="mb-3 px-1 text-courant text-encre-2">Chaque prix se garde en quittant sa case.</p>
              <PostesDeLOffre ouvert={etat.poste} />
            </>
          )}
          {etat.vue === "fiche" && <FicheArticleAvecLiens />}
          {etat.vue === "prix" && <PrixPosesAvecLiens ouvertAuDepart />}
        </div>

        {/* Pour le patron qui relit la maquette : ce que montre l'écran, et le nombre d'appuis. Pas dans l'écran construit. */}
        <aside aria-label="À propos de cet état" className="mx-3 mt-5 rounded-tuile px-4 py-3 shadow-[inset_0_0_0_1.5px_var(--filet-fort)] lg:sticky lg:top-4 lg:mx-0 lg:mt-0">
          <p className="text-second font-bold text-encre-2">{`${etat.code}, ${etat.nom.toLowerCase()}`}</p>
          <p className="mt-1 text-second text-encre">{etat.dit}</p>
          <p className="mt-2 text-second font-semibold text-encre">{etat.appuis}</p>
        </aside>
      </div>

      <div className="px-4 pt-5 pb-4">
        <Filtres label="États de la maquette" defile>
          {ETATS.map((e) => (
            <FiltreLien key={e.id} href={`/kit-plein-ecran/poste-sans-prix?etat=${e.id}`} pris={e.id === etat.id}>
              {`${e.code} ${e.nom}`}
            </FiltreLien>
          ))}
        </Filtres>
      </div>

      {etat.clavier && <Clavier />}
    </>
  );
}
