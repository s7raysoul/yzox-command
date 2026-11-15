import { Building2, Plus } from "lucide-react";
import type { Metadata } from "next";
import { ajouterJours, detailNouveau, donneesPhrase, listeNoms, phraseDuMatin, rangerAujourdhui } from "@/chantiers/aujourdhui";
import { lirePage, LIGNES_MAX, type PageChantiers } from "@/chantiers/lecture";
import { collectionHealth } from "@/collectors/health";
import { getChoix, getEntreprisesActives } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { BoutonLien } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { ColonnesEtapes } from "@/kit/colonnes-etapes";
import { EtatVide } from "@/kit/etat-vide";
import { Lueur } from "@/kit/lueur";
import { CarteATrier, ColonneNouveaux, type Groupe } from "./_aujourdhui/a-trier";
import {
  aFaire,
  CarteARelire,
  CarteARendre,
  CollecteEnRetard,
  ContenuEtape,
  PhraseDuMatin,
  pretsDesChiffres,
  Raccourcis,
  VIDE_COLONNE,
  VosChantiers,
  type Noms,
} from "./_aujourdhui/cartes";
import { Decisions, type EntrepriseCourte } from "./_aujourdhui/decisions";
import { NOUVEAU_DEVIS } from "../_coque/navigation";

// Le modèle « %s — Yzox » de la mise en page ne s'applique pas à la page de son propre segment : titre entier.
export const metadata: Metadata = { title: { absolute: "Aujourd'hui — Erigo" } };

/** Le rail en une lecture (liste nulle : les cinq étapes, qui portent tous les à-faire), 500 lignes par page. */
async function lireRail(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], entreprises: string[] | null): Promise<PageChantiers> {
  const page = await lirePage(supabase, { entreprises, limite: LIGNES_MAX });
  if (!page.suite) return page;
  // Plus de 500 chantiers sur le rail (rare) : les pages suivantes complètent les listes, dédoublonnées par clé. Les nombres
  // restent ceux de la première lecture ; une ligne qui aurait bougé entre-temps est au pire montrée à sa place d'avant.
  const lignes = [...page.lignes];
  const vues = new Set(lignes.map((l) => l.cle));
  let apres = page.lignes.length;
  for (let tour = 0; tour < 4 && apres < page.total; tour++) {
    const suite = await lirePage(supabase, { entreprises, limite: LIGNES_MAX, apres });
    for (const l of suite.lignes) {
      if (vues.has(l.cle)) continue;
      vues.add(l.cle);
      lignes.push(l);
    }
    apres += suite.lignes.length;
    if (!suite.suite) return { ...page, lignes, suite: false };
  }
  return { ...page, lignes };
}

/**
 * Aujourd'hui (maquette D). Téléphone, de haut en bas : la phrase du matin, « À rendre » (orange, s'il y a des offres à rendre
 * d'ici après-demain), « À relire et envoyer », « À trier » (✕ ✓ sur la ligne, groupes à mettre de côté), « Vos chantiers »
 * (les cinq étapes), et la collecte quand elle est en retard. Ordinateur large : la phrase et ses raccourcis à côté de
 * « À rendre », puis le tableau des cinq étapes ; ordinateur moyen : les cartes du téléphone sur deux colonnes.
 *
 * Une seule lecture de chantiers_page donne tous les nombres et toutes les listes : la phrase, les titres des cartes et le
 * rail ne peuvent pas se contredire. Chaque décision rafraîchit la page (actions du Tri) : tout suit.
 */
export default async function AujourdhuiPage() {
  const { supabase } = await requireUser();
  const [choix, actives] = await Promise.all([getChoix(), getEntreprisesActives()]);

  if (actives.length === 0) {
    return (
      <Carte className="lg:max-w-[640px]">
        <EtatVide
          icone={Building2}
          titre="Ajoutez vos entreprises"
          action={
            <BoutonLien href="/entreprises/nouvelle" icone={Plus}>
              Ajouter une entreprise
            </BoutonLien>
          }
        >
          Leurs métiers et leurs cantons servent à trier les chantiers.
        </EtatVide>
      </Carte>
    );
  }

  const [lecture, sante] = await Promise.all([
    lireRail(supabase, choix ? [choix.id] : null).catch((error: unknown) => {
      console.error("Aujourd'hui : lecture des chantiers", error);
      return null;
    }),
    collectionHealth(supabase).catch(() => null),
  ]);

  if (!lecture) {
    return (
      <Carte className="lg:max-w-[640px]">
        <EtatVide titre="Les chantiers n'ont pas pu être lus">Rechargez la page dans un instant.</EtatVide>
      </Carte>
    );
  }

  const { jour, chiffres: c } = lecture;
  const vue = rangerAujourdhui(lecture);
  const entreprises: EntrepriseCourte[] = actives.map((e) => ({ id: e.id, court: nomCourt({ name: e.name, short_name: e.short_name }), material: e.material }));
  const court = new Map(entreprises.map((e) => [e.id, e.court]));
  const noms: Noms = (ids) => listeNoms(ids.flatMap((id) => (court.has(id) ? [court.get(id)!] : [])));
  const entrepriseChoisie = choix ? (court.get(choix.id) ?? null) : null;

  const phrases = phraseDuMatin(donneesPhrase(jour, c, vue));
  const items = aFaire(vue, jour, noms);
  const prets = pretsDesChiffres(c);
  const detail = detailNouveau(c);
  // Seuls les vrais groupes se mettent de côté en bloc (ceux que decide_liasse vise) ; ce sont ceux des lignes « en_bloc ».
  const groupes: Groupe[] = c.groupes.flatMap((g) => (g.groupe === "autre_metier" || g.groupe === "sans_contact" ? [{ groupe: g.groupe, n: g.n }] : []));
  const etape = (code: "garde" | "contacte" | "signe") =>
    c.etapes[code] > 0 ? <ContenuEtape etape={code} nombre={c.etapes[code]} lignes={vue.parEtape[code]} noms={noms} /> : undefined;
  const horsMetier = c.horsRail.hors_metier;
  // Huit lignes à trier : trois montrées au téléphone, quatre sur ordinateur, et de quoi combler quand une ligne décidée part.
  const aTrier = vue.aTrier.slice(0, 8);

  // Collecte en retard : la dernière réussie date d'avant hier (plus d'un jour).
  const derniere = sante?.lastSuccessAt ? todayZurich(new Date(sante.lastSuccessAt)) : null;
  const collecteEnRetard = sante !== null && (derniere === null || derniere < ajouterJours(jour, -1));

  return (
    <Decisions jour={jour} entreprises={entreprises} entrepriseChoisie={entrepriseChoisie}>
      <Lueur />
      <div className="flex flex-col gap-3.5 lg:gap-6">
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(380px,440px)] xl:items-start xl:gap-8">
          <div>
            <PhraseDuMatin jour={jour} phrases={phrases} />
            {/* Ordinateur large : les choses prêtes en raccourcis sous la phrase (place de « Faire le tour » en tête, lot 6). */}
            <div className="hidden xl:block">
              <Raccourcis items={items} prets={prets} enAttente={c.enAttenteInfos} />
            </div>
          </div>
          <CarteARendre jour={jour} nombre={c.offresARendre} lignes={vue.aRendre} noms={noms} className="hidden xl:block" />
        </div>

        {/* Téléphone (une colonne) et ordinateur moyen (deux colonnes). */}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-2 lg:gap-5 xl:hidden">
          <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
            <CarteARendre jour={jour} nombre={c.offresARendre} lignes={vue.aRendre} noms={noms} />
            <CarteARelire items={items} prets={prets} enAttente={c.enAttenteInfos} />
          </div>
          <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
            <CarteATrier jour={jour} aTrier={c.aTrier} lignes={aTrier} groupes={groupes} horsMetier={horsMetier} entrepriseChoisie={entrepriseChoisie} />
            <VosChantiers chiffres={c} detail={detail} />
          </div>
        </div>

        {/* Ordinateur large : les cinq étapes en colonnes. */}
        <ColonnesEtapes
          className="hidden xl:block"
          colonnes={[
            {
              nombre: c.etapes.nouveau,
              contenu:
                c.etapes.nouveau > 0 || groupes.length > 0 || horsMetier > 0 ? (
                  <ColonneNouveaux jour={jour} aTrier={c.aTrier} detail={detailNouveau(c, false)} lignes={aTrier} groupes={groupes} horsMetier={horsMetier} />
                ) : undefined,
              vide: VIDE_COLONNE.nouveau,
            },
            { nombre: c.etapes.garde, contenu: etape("garde"), vide: VIDE_COLONNE.garde },
            { nombre: c.etapes.contacte, contenu: etape("contacte"), vide: VIDE_COLONNE.contacte },
            {
              nombre: c.etapes.devis,
              contenu: c.etapes.devis > 0 && (
                <ContenuEtape
                  etape="devis"
                  nombre={c.etapes.devis}
                  lignes={vue.parEtape.devis}
                  noms={noms}
                  apres={
                    <LienCarte href={NOUVEAU_DEVIS.href} className="min-h-12 justify-start px-1.5 text-[15px]">
                      Nouveau devis sur plans
                    </LienCarte>
                  }
                />
              ),
              vide: VIDE_COLONNE.devis,
            },
            { nombre: c.etapes.signe, contenu: etape("signe"), vide: VIDE_COLONNE.signe },
          ]}
        />

        {collecteEnRetard && <CollecteEnRetard derniere={derniere} className="mt-1" />}
      </div>
    </Decisions>
  );
}
