import { FileText, Mail, MapPin, Phone } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getChoix } from "@/companies/choix-serveur";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { lireLettresEtOffres } from "@/lettres/lecture";
import { cleLigne, commentPart, detailFamille, detailLigne, estFamille, estRelanceDevis, lienLigneDansLaFamille, parFamille, TITRES_FAMILLE, titreLigne, titreRelanceDevis } from "@/lettres/vos-lettres";
import { Pastille } from "@/kit/pastille";
import { retourDeLaFamille } from "@/lettres/retour";
import { CarteVosLettres } from "../../(coque)/_aujourdhui/vos-lettres";

const ICONES_CANAL = { email: Mail, courrier: MapPin, telephone: Phone } as const;

/** Toutes les familles de « Vos lettres et offres » (la carte de l'accueil), pour l'entreprise choisie en haut. */
async function ToutesLesFamilles() {
  const [{ supabase }, choix] = await Promise.all([requireUser(), getChoix()]);
  const lues = await lireLettresEtOffres(supabase, choix ? [choix.id] : null);
  return (
    <>
      {/* Le titre une seule fois : le grand, dans la page (ni petit titre en tête, ni titre de carte). */}
      <EnTeteSousPage retour={{ href: "/", label: "Aujourd'hui" }} />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">Vos lettres et offres</h1>
        <p className="mt-1.5 text-second text-encre-2">{choix ? `Pour ${choix.short}` : "Pour toutes vos entreprises"}</p>
      </div>
      <div className="px-3 pt-4">
        {lues && lues.length === 0 ? (
          <Carte>
            <EtatVide icone={FileText} titre="Rien à faire pour l'instant">
              Les lettres à relire, les offres à préparer et les relances arrivent ici.
            </EtatVide>
          </Carte>
        ) : (
          <CarteVosLettres lignes={lues} jour={todayZurich()} dansLaListe />
        )}
      </div>
    </>
  );
}

// La liste courte d'une famille de « Vos lettres et offres » (lot 4) : ses lignes, la plus urgente d'abord, chacune menant à sa
// lettre ou à son offre. La même lecture que la carte de l'accueil (lettres_et_offres), pour l'entreprise choisie en haut.

export const metadata: Metadata = { title: "Vos lettres et offres" };

export default async function LettresEtOffresPage({ searchParams }: { searchParams: Promise<{ famille?: string | string[]; depuis?: string | string[] }> }) {
  const recherche = await searchParams;
  const famille = Array.isArray(recherche.famille) ? recherche.famille[0] : recherche.famille;
  const depuis = (Array.isArray(recherche.depuis) ? recherche.depuis[0] : recherche.depuis) ?? null;
  // Sans famille (le raccourci de l'icône, lot 6) : toutes les familles, comme la carte de l'accueil ; une famille inconnue
  // ramène à l'accueil.
  if (famille === undefined) return <ToutesLesFamilles />;
  if (!estFamille(famille)) redirect("/");
  if (famille === "lettres_a_imprimer") redirect("/lettres-a-imprimer");
  const [{ supabase }, choix] = await Promise.all([requireUser(), getChoix()]);
  const lues = await lireLettresEtOffres(supabase, choix ? [choix.id] : null);
  const jour = todayZurich();
  const groupe = lues ? parFamille(lues).find((g) => g.famille === famille) : undefined;
  const lignes = groupe?.lignes ?? [];
  // Un appel ne s'appelle pas « Lettre à relire » (G15).
  // Un appel d'après la base (relire_sorte), comme partout.
  const estAppel = (l: (typeof lignes)[number]) => l.relire_sorte === "appel";
  const appels = famille === "lettres_a_relire" && lignes.length > 0 && lignes.every(estAppel);
  return (
    <>
      {/* Ouverte depuis la liste entière (depuis=liste) : le retour y ramène ; sinon, Aujourd'hui. */}
      <EnTeteSousPage retour={retourDeLaFamille(depuis)} titre="Vos lettres et offres" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre">{appels ? (lignes.length > 1 ? "Appels à préparer" : "Appel à préparer") : TITRES_FAMILLE[famille]}</h1>
        {lignes.length > 0 && <p className="mt-1.5 text-[18px] leading-[1.4] font-medium">{`${lignes.length} · ${detailFamille(famille, lignes, jour)}`}</p>}
        <p className="mt-1.5 text-second text-encre-2">{choix ? `Pour ${choix.short}` : "Pour toutes vos entreprises"}</p>
      </div>
      <div className="px-3 pt-4">
        {lues === null ? (
          <Carte>
            <p className="px-[18px] py-3 text-courant text-encre-2">La liste n&apos;a pas pu être lue. Rechargez la page dans un instant.</p>
          </Carte>
        ) : lignes.length === 0 ? (
          <Carte>
            <EtatVide icone={FileText} titre="Plus rien ici">
              Tout a été fait pour cette liste. Revenez à Aujourd&apos;hui pour la suite.
            </EtatVide>
          </Carte>
        ) : (
          <Carte className="[&>[data-ligne]+[data-ligne]]:border-t [&>[data-ligne]+[data-ligne]]:border-filet">
            {lignes.map((l) => {
              // La relance d'un devis (étape 10) : son propre titre, pas celui d'une lettre.
              const t = estRelanceDevis(l) ? { titre: titreRelanceDevis(l) } : titreLigne(l);
              // Une lettre à relire dit comment elle part, avec une icône et un mot (G15) : « À envoyer », « À poster », « À appeler ».
              const part = famille === "lettres_a_relire" && l.kind !== "offre" ? commentPart(estAppel(l) ? "telephone" : l.canal) : null;
              const Icone = part ? ICONES_CANAL[part.sorte] : FileText;
              return (
                <Ligne
                  key={cleLigne(l)}
                  pastille={<Icone />}
                  titre={t.titre}
                  titreSurDeuxLignes
                  sousTitre={detailLigne(famille, l, jour) || undefined}
                  sousTitreEntier
                  etat={part ? <Pastille ton={part.sorte === "telephone" ? "action" : "neutre"}>{part.mot}</Pastille> : undefined}
                  // La lettre, l'offre ou le devis ramène à cette liste (N19).
                  href={lienLigneDansLaFamille(l, famille, depuis)}
                  fleche
                />
              );
            })}
          </Carte>
        )}
      </div>
    </>
  );
}
