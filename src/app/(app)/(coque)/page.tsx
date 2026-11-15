import { NOM_APPLICATION } from "@/brand/nom";
import { Building2, Plus } from "lucide-react";
import type { Metadata } from "next";
import {
  ajouterJours,
  detailNouveau,
  donneesPhrase,
  listeNoms,
  phraseDuMatin,
  manquesDesBloquees,
  rangerAujourdhui,
} from "@/chantiers/aujourdhui";
import { lirePage, LIGNES_MAX, type PageChantiers } from "@/chantiers/lecture";
import { collectionHealth } from "@/collectors/health";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { BoutonLien } from "@/kit/bouton";
import { Carte, LienCarte } from "@/kit/carte";
import { ColonnesEtapes } from "@/kit/colonnes-etapes";
import { EtatVide } from "@/kit/etat-vide";
import { Lueur } from "@/kit/lueur";
import { getDayPlan } from "@/today/request";
import type { Geste } from "@/today/types";
import { CarteADecider, CarteARelire, CarteATrier, ColonneNouveaux, LectureImpossible, TuileDevis, type Groupe } from "./_aujourdhui/a-trier";
import {
  aFaire,
  AussiAFaire,
  CarteARendre,
  clientsAFaire,
  ContenuEtape,
  LIEN_ETAPE,
  PhraseDuMatin,
  pretsDesChiffres,
  Raccourcis,
  VIDE_COLONNE,
  VosChantiers,
  type Noms,
} from "./_aujourdhui/cartes";
import { Decisions, type EntrepriseCourte } from "./_aujourdhui/decisions";
import { NOUVEAU_DEVIS } from "../_coque/navigation";

// Le modèle « %s — nom de l'application » de la mise en page ne s'applique pas à la page de son propre segment : titre entier.
export const metadata: Metadata = { title: { absolute: `Aujourd'hui — ${NOM_APPLICATION}` } };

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
 * Aujourd'hui (maquette D). Téléphone, de haut en bas : la date (et la collecte si elle a plus d'un jour), la phrase du matin,
 * « À décider » (appels d'offres qui ferment), « À rendre » (offres gardées), « À relire et envoyer », « À trier » (✕ ✓ sur la
 * ligne, chantiers à mettre de côté), « Vos chantiers » (les cinq étapes), « Aussi à faire ». Ordinateur large : la phrase et
 * ses raccourcis à côté des cartes orange, puis le tableau des cinq étapes ; ordinateur moyen : les cartes sur deux colonnes.
 *
 * Deux sources, jamais mêlées. Le rail : une seule lecture de chantiers_page donne ses nombres et ses listes (la phrase, les
 * titres des cartes et les étapes ne peuvent pas se contredire). Le plan du jour (computeDayPlan, lu une fois) : les clients
 * qui ont écrit et « Aussi à faire ». Chaque décision rafraîchit la page (actions du Tri) : tout suit.
 */
export default async function AujourdhuiPage() {
  const { supabase } = await requireUser();
  const [choix, lecture] = await Promise.all([getChoix(), getLectureEntreprises()]);

  // Lecture des entreprises manquée : ce n'est pas « aucune entreprise ».
  if (!lecture.lu) {
    return <LectureImpossible titre="Les entreprises n'ont pas pu être lues" texte="Rien n'est perdu : vérifiez la connexion, puis réessayez." />;
  }
  const actives = lecture.actives;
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

  const [rail, sante, plan] = await Promise.all([
    lireRail(supabase, choix ? [choix.id] : null).catch((error: unknown) => {
      console.error("Aujourd'hui : lecture des chantiers", error);
      return null;
    }),
    collectionHealth(supabase).catch(() => null),
    getDayPlan().catch((error: unknown) => {
      console.error("Aujourd'hui : plan du jour", error);
      return null;
    }),
  ]);

  if (!rail) {
    return (
      <LectureImpossible
        titre="Les chantiers n'ont pas pu être lus"
        texte="L'écran ne peut pas dire ce qui vous attend tant que la lecture n'a pas réussi. Rien n'est perdu : réessayez dans un instant."
      />
    );
  }

  const { jour, chiffres: c } = rail;
  const vue = rangerAujourdhui(rail);
  const entreprises: EntrepriseCourte[] = actives.map((e) => ({
    id: e.id,
    court: nomCourt({ name: e.name, short_name: e.short_name }),
    material: e.material,
  }));
  const court = new Map(entreprises.map((e) => [e.id, e.court]));
  const noms: Noms = (ids) => listeNoms(ids.flatMap((id) => (court.has(id) ? [court.get(id)!] : [])));
  const entrepriseChoisie = choix ? (court.get(choix.id) ?? null) : null;

  // Plan du jour (autre source) : seulement « Aussi à faire » (documents, coordonnées, suites à donner), que le rail ne porte
  // pas. Les clients qui attendent une réponse viennent du rail (liste messages_clients), jamais du plan : pas de doublon.
  const gestes: Geste[] = (plan?.gestures ?? []).filter((g) => g.kind !== "client");
  const clients = clientsAFaire(vue.clients, jour, noms);

  const phrases = phraseDuMatin(
    donneesPhrase(jour, c, vue, { entreprise: entrepriseChoisie }),
  );
  const items = aFaire(vue, jour, noms);
  const manques = manquesDesBloquees(vue.enAttente);
  const prets = pretsDesChiffres(c);
  const detail = detailNouveau(c);
  // Seuls les vrais groupes se mettent de côté en bloc (ceux que decide_liasse vise) ; ce sont ceux des lignes « en_bloc ».
  const groupes: Groupe[] = c.groupes.flatMap((g) => (g.groupe === "autre_metier" || g.groupe === "sans_contact" ? [{ groupe: g.groupe, n: g.n }] : []));
  const horsMetier = c.horsRail.hors_metier;
  // Huit lignes à trier : trois montrées au téléphone, quatre sur ordinateur, et de quoi combler quand une ligne décidée part.
  const aTrier = vue.aTrier.slice(0, 8);
  const aRendre = c.offresGardeesARendre;

  // Collecte en retard : la dernière réussie date d'avant hier (plus d'un jour).
  const derniere = sante?.lastSuccessAt ? todayZurich(new Date(sante.lastSuccessAt)) : null;
  const collecte = sante !== null && (derniere === null || derniere < ajouterJours(jour, -1)) ? { derniere } : null;

  const etape = (code: "garde" | "contacte" | "signe") =>
    c.etapes[code] > 0 ? <ContenuEtape etape={code} nombre={c.etapes[code]} lignes={vue.parEtape[code]} noms={noms} /> : undefined;
  const devisMontres = vue.parEtape.devis.slice(0, 4);
  const devisAutres = Math.max(0, c.etapes.devis - devisMontres.length);
  const lienDevis = (l: (typeof devisMontres)[number]) =>
    l.quoteId && l.entreprises[0] ? `/entreprises/${l.entreprises[0]}/devis/${l.quoteId}` : l.projectId ? `/projets/${l.projectId}` : "/suivi";

  return (
    <Decisions jour={jour} entreprises={entreprises} entrepriseChoisie={entrepriseChoisie}>
      <Lueur />
      <div className="flex flex-col gap-3.5 lg:gap-6">
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(380px,460px)] xl:items-start xl:gap-8">
          <div>
            <PhraseDuMatin jour={jour} phrases={phrases} collecte={collecte} />
            {/* Ordinateur large : ce qui est prêt en raccourcis sous la phrase (place de « Faire le tour » en tête, lot 6). */}
            <div className="hidden xl:block">
              <Raccourcis items={[...clients, ...items]} prets={prets} enAttente={c.enAttenteInfos} manques={manques} />
            </div>
          </div>
          <div className="hidden flex-col gap-3.5 xl:flex">
            <CarteADecider jour={jour} nombre={c.offresADecider} lignes={vue.aDecider} />
            <CarteARendre jour={jour} nombre={aRendre} lignes={vue.aRendre} noms={noms} />
          </div>
        </div>

        {/* Téléphone (une colonne) et ordinateur moyen (deux colonnes). */}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-2 lg:gap-5 xl:hidden">
          <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
            <CarteADecider jour={jour} nombre={c.offresADecider} lignes={vue.aDecider} />
            <CarteARendre jour={jour} nombre={aRendre} lignes={vue.aRendre} noms={noms} />
            <CarteARelire clients={clients} items={items} prets={prets} enAttente={c.enAttenteInfos} manques={manques} />
          </div>
          <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
            <CarteATrier jour={jour} aTrier={c.aTrier} lignes={aTrier} groupes={groupes} horsMetier={horsMetier} entrepriseChoisie={entrepriseChoisie} />
            <VosChantiers chiffres={c} detail={detail} />
            <AussiAFaire gestes={gestes} erreur={plan === null} />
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
                <>
                  {devisMontres.map((l) => (
                    <TuileDevis key={l.cle} l={l} href={lienDevis(l)} qui={noms(l.entreprises)} />
                  ))}
                  {devisAutres > 0 && (
                    <LienCarte href={LIEN_ETAPE.devis} className="min-h-12 justify-start px-1.5 text-[15px]">
                      {devisAutres === 1 ? "Voir l'autre" : `Voir les ${devisAutres} autres`}
                    </LienCarte>
                  )}
                  <LienCarte href={NOUVEAU_DEVIS.href} className="min-h-12 justify-start px-1.5 text-[15px]">
                    Nouveau devis sur plans
                  </LienCarte>
                </>
              ),
              vide: VIDE_COLONNE.devis,
            },
            { nombre: c.etapes.signe, contenu: etape("signe"), vide: VIDE_COLONNE.signe },
          ]}
        />
        <div className="hidden xl:block xl:max-w-[720px]">
          <AussiAFaire gestes={gestes} erreur={plan === null} />
        </div>
      </div>
    </Decisions>
  );
}
