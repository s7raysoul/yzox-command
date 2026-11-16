import { Building2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { deNom } from "@/lettres/mots";
import { lireCarte } from "@/app/(app)/_carte/lecture";
import { Attestations, type AttestationVue } from "@/app/(app)/_offre/attestations";
import { etatAttestation } from "@/offres/bordereau";
import { ModifierCarte } from "./modifier";
import { AjouterReference } from "@/app/(app)/_offre/ajouter-reference";
import { nomRetour, retourSur } from "@/lettres/retour";
import { variablesDesHotes } from "@/lib/hotes";
import { EXEMPLE_DOMAINE } from "@/quotes/domaine";
import { lireAdresseDesDevis } from "@/app/(app)/_adresse-devis/actions";
import { BlocAdresseDevis } from "@/app/(app)/_adresse-devis/bloc-adresse-devis";
import { cibleNetlify } from "@/app/(app)/_adresse-devis/cible-netlify";

// La carte de l'entreprise avec ses attestations (lot 4, capture 27) : ses coordonnées (qui signent ses lettres), ses
// attestations déposées une fois (attestations_de à aujourd'hui : prête, à renouveler, manque ; « Déposer », « Remplacer »,
// « Corriger la date »), et ses références rangées (« Ajouter une référence », étape 4). La flèche ramène d'où l'on vient
// (l'offre qui y a mené, sinon la page de l'entreprise).

export const metadata: Metadata = { title: "Carte de l'entreprise" };

export default async function CarteEntreprisePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ retour?: string | string[] }> }) {
  const [{ id }, recherche] = await Promise.all([params, searchParams]);
  const chemin = retourSur(recherche.retour);
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();
  const [carte, { data: attestations }, { data: references }, adresseDevis] = await Promise.all([
    lireCarte(id),
    supabase.rpc("attestations_de", { p_entreprise: id }),
    supabase.from("company_references").select("id, objet, maitre_ouvrage, lieu, annee, volume").eq("company_id", id).order("ordre").order("annee", { ascending: false }).limit(50),
    // Lot 10 : l'adresse des devis de l'entreprise (bloc ajouté à la carte, _adresse-devis/).
    lireAdresseDesDevis(id),
  ]);
  if ("error" in carte) notFound();
  const v = carte.valeurs;
  const lignes: AttestationVue[] = ((attestations ?? []) as { sorte: string; libelle: string; etat: string; document_id: string | null; fichier: string | null; valable_jusquau: string | null }[]).map((a) => ({
    sorte: a.sorte,
    libelle: a.libelle,
    etat: etatAttestation(a.etat),
    documentId: a.document_id,
    fichier: a.fichier,
    valableJusquau: a.valable_jusquau,
  }));
  return (
    <>
      <EnTeteSousPage retour={chemin ? { href: chemin, label: nomRetour(chemin) } : { href: `/entreprises/${id}`, label: "l'entreprise" }} titre="Carte de l'entreprise" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">{carte.court}</h1>
        <p className="mt-1.5 text-second text-encre-2">Coordonnées, signataire et attestations</p>
      </div>
      <div className="flex flex-col gap-3 px-3 pt-4">
        <Carte titre="Coordonnées">
          <div className="flex items-start gap-3.5 px-[18px] py-2.5">
            <Building2 aria-hidden className="mt-0.5 size-5 shrink-0 stroke-2 text-encre-2" />
            <div className="min-w-0 flex-1 text-courant [overflow-wrap:anywhere]">
              <p className="font-semibold">{v.legal_name || carte.nom}</p>
              <p className="text-second text-encre-2">{[v.address, v.npa_localite, v.phone, v.email].filter(Boolean).join(" · ") || "Adresse, téléphone et e-mail à compléter"}</p>
              <p className="text-second text-encre-2">{[v.signatory_name, v.signatory_role].filter(Boolean).join(", ") || "Qui signe : à compléter"}</p>
            </div>
          </div>
          <ModifierCarte carte={carte} />
        </Carte>
        <Carte titre="Attestations" compteur="pour les offres">
          <Attestations companyId={id} lignes={lignes} quand="dans moins d'un mois" />
          <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">PDF ou photo. La date de validité se saisit au dépôt, ou se corrige ensuite.</p>
        </Carte>
        <Carte titre="Références" compteur={(references ?? []).length || undefined}>
          {(references ?? []).length === 0 ? (
            <p className="px-[18px] pb-2 text-courant text-encre-2">Aucune référence rangée pour l&apos;instant.</p>
          ) : (
            <ul>
              {(references ?? []).map((r) => (
                <li key={r.id} className="border-b border-filet px-[18px] py-2 last:border-b-0">
                  <p className="text-courant font-semibold">{r.objet}</p>
                  <p className="text-second text-encre-2">{[r.maitre_ouvrage, r.lieu, r.annee, r.volume].filter(Boolean).join(" · ")}</p>
                </li>
              ))}
            </ul>
          )}
          <AjouterReference companyId={id} nom={carte.court} />
          <Link href={`/entreprises/${id}`} className="flex min-h-12 items-center border-t border-filet px-[18px] text-courant font-bold text-action-texte hover:underline">
            {`La page ${deNom(carte.court)}`}
          </Link>
        </Carte>
        <BlocAdresseDevis
          companyId={id}
          adresse={adresseDevis.adresse ?? null}
          erreurDeLecture={adresseDevis.adresse ? null : (adresseDevis.error ?? null)}
          exemple={EXEMPLE_DOMAINE}
          cibleNetlify={cibleNetlify(variablesDesHotes())}
        />
      </div>
    </>
  );
}
