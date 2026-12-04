import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import { lieuDeLaFiche } from "@/architects/carnet";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { Avis } from "@/app/(app)/_outils/avis";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Coordonnées à vérifier" };

/** Au plus, des propositions lues (les fiches qui en ont, rangées par la plus ancienne proposition). */
const LIMITE = 300;

const QUOI = { email: "e-mail", telephone: "téléphone", site: "site" } as const;

/**
 * « Coordonnées à vérifier » (20261213100000) : les fiches qui ont une coordonnée trouvée par une recherche mais pas confirmée
 * par l'application. Un appui ouvre la fiche, où « Garder » et « Écarter » se décident une à une. Une lecture légère de la
 * table des propositions (index partiel), avec le nom de la fiche ; aucune lecture lourde.
 */
export default async function CoordonneesAVerifierPage() {
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("architectes_propositions")
    .select("architect_id, sorte, architects(id, name, address, canton)")
    .eq("etat", "a_verifier")
    .order("cree_le")
    .limit(LIMITE);
  const fiches = new Map<string, { id: string; nom: string; lieu: string | null; sortes: Set<string> }>();
  for (const p of data ?? []) {
    const a = Array.isArray(p.architects) ? p.architects[0] : p.architects;
    if (!a) continue;
    const f = fiches.get(a.id) ?? { id: a.id, nom: a.name, lieu: lieuDeLaFiche(a), sortes: new Set<string>() };
    f.sortes.add(QUOI[p.sorte as keyof typeof QUOI] ?? p.sorte);
    fiches.set(a.id, f);
  }
  const liste = [...fiches.values()];
  return (
    <>
      <EnTeteSousPage retour={{ href: "/architectes", label: "Architectes", arriere: true }} titre="Architectes" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Coordonnées à vérifier</h1>
        <p className="mt-1.5 text-second text-encre-2">
          La recherche les a vues, mais l&apos;application n&apos;a pas pu les confirmer. Ouvrez une fiche pour les garder ou les écarter.
        </p>
      </div>
      <div className="flex flex-col gap-3 px-3 pt-4">
        <Carte titre="Fiches" compteur={liste.length || undefined}>
          {error ? (
            <div className="px-[18px] pb-3">
              <Avis ton="erreur">La liste n&apos;a pas pu se charger. Réessayez dans un instant.</Avis>
            </div>
          ) : liste.length === 0 ? (
            <EtatVide icone={ListChecks} titre="Rien à vérifier">
              Les coordonnées trouvées mais pas confirmées apparaîtront ici.
            </EtatVide>
          ) : (
            liste.map((f) => (
              <Ligne
                key={f.id}
                href={`/architectes/${f.id}`}
                pastille={<ListChecks />}
                titre={f.nom}
                sousTitre={[`${[...f.sortes].join(", ")} à vérifier`, f.lieu].filter(Boolean).join(" · ")}
                fleche
              />
            ))
          )}
          {(data ?? []).length >= LIMITE && <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">Les {LIMITE} plus anciennes propositions.</p>}
        </Carte>
      </div>
    </>
  );
}
