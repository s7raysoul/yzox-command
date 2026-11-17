import { CalendarCheck2, CalendarClock, Clock, FileWarning, HardHat, House, ListTodo, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { ailleursAgenda } from "@/agenda/ailleurs";
import { buildAgendaEvents, type AgendaEvent, type AgendaEventType } from "@/agenda/events";
import { getCalendarToken } from "@/agenda/token";
import { filtrerEvenements } from "@/companies/choix";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { addDays } from "@/documents/status";
import { isAdmin, requireUser } from "@/lib/auth";
import { refusHorsEquipe } from "@/lib/equipe";
import { todayZurich } from "@/lib/format";
import { siteUrl } from "@/lib/site-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { Carte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";
import { LieuEtCanton, Ligne } from "@/kit/ligne";
import { Pastille } from "@/kit/pastille";
import { nomsEntreprises } from "../chercher/resultats";
import { Abonnement } from "./abonnement";
import { ailleursAVenir, estPassee, LIGNES_PAR_JOUR, semblables, phraseAilleurs, phraseDelais, ranger, texteAutres, vueLigne, type Jour } from "./delais";

export const metadata: Metadata = { title: "Délais" };

const JOURS = 60;

const ICONES: Record<AgendaEventType, LucideIcon> = {
  delai_offre: Clock,
  fin_enquete: House,
  date_cle: CalendarClock,
  action: ListTodo,
  document: FileWarning,
  chantier: HardHat,
};

// Délais (lot 7a, maquette D). On y vient voir ce qui ferme : les offres à rendre, les fins d'enquête, les dates des dossiers,
// les choses à faire du suivi, les attestations à renouveler et les débuts de travaux, jour après jour, cette semaine d'abord.
// Aujourd'hui et demain sont sur l'orangé. La source est celle du calendrier abonné (src/agenda/events.ts) : ce que la page
// montre est ce que le téléphone reçoit. Chaque nombre est la longueur d'une liste montrée ici.

/** L'instant de la lecture (ISO), pour dire « passé » d'une heure d'aujourd'hui déjà dépassée. */
function instantPresent() {
  return new Date().toISOString();
}

export default async function AgendaPage() {
  const { supabase, user } = await requireUser();
  const aujourdhui = todayZurich();
  const [toutes, jeton, base, admin, choix, lecture] = await Promise.all([
    buildAgendaEvents(supabase, { from: aujourdhui, to: addDays(aujourdhui, JOURS) }),
    // Jeton lu avec le client admin (table réservée au serveur), créé à la première visite. Le lien ouvre tout l'agenda :
    // jamais montré (ni créé) pour un compte hors de l'équipe.
    refusHorsEquipe(supabase, user.id).then((refus) => (refus ? null : getCalendarToken(createAdminClient()))).catch(() => null),
    siteUrl(),
    isAdmin(supabase, user.id),
    getChoix(),
    getLectureEntreprises(),
  ]);
  const url = jeton && base ? `${base}/api/agenda.ics?token=${encodeURIComponent(jeton)}` : null;
  const entreprise = choix && { id: choix.id, cfcCodes: choix.cfcCodes };
  const events = filtrerEvenements(toutes, entreprise);
  const ailleurs = ailleursAgenda(toutes, entreprise);
  const noms = new Map(lecture.actives.map((e) => [e.id, nomCourt({ name: e.name, short_name: e.short_name })]));
  const court = choix ? (noms.get(choix.id) ?? choix.short) : null;
  const sections = ranger(events, aujourdhui);
  const maintenant = instantPresent();
  // La phrase compte ce qui reste à faire : une heure déjà passée aujourd'hui n'y est plus.
  const phrase = phraseDelais(events, maintenant);
  const restent = ailleursAVenir(ailleurs, maintenant, aujourdhui);
  const ailleursTexte = phraseAilleurs(restent.n, restent.aujourdhui);

  return (
    // Ordinateur : les jours à gauche, le calendrier du téléphone à droite (il reste en vue en descendant).
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 lg:max-w-[1120px] lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6">
      <div className="min-w-0 space-y-3.5 lg:space-y-4">
        <header className="px-1 pt-1 lg:pt-0">
          <h1 className="text-titre">Délais</h1>
          <p className="mt-0.5 text-courant text-encre-2">
            {choix ? (
              <>
                {"Pour "}
                <b className="font-bold text-encre">{choix.name}</b>
                {`, les ${JOURS} prochains jours.`}
              </>
            ) : (
              `Toutes les entreprises, les ${JOURS} prochains jours.`
            )}
          </p>
          {phrase && <p className="mt-2 text-courant font-semibold text-encre">{phrase}</p>}
          {ailleursTexte && <p className="mt-1 text-second text-encre-2">{ailleursTexte}</p>}
        </header>

        {events.length === 0 ? (
          <Carte>
            <EtatVide icone={CalendarCheck2} titre={`Aucun délai dans les ${JOURS} prochains jours`}>
              Les offres à rendre et les fins d&apos;enquête de vos chantiers viendront ici, dès qu&apos;une date tombe dans la période.
            </EtatVide>
          </Carte>
        ) : (
          sections.map((section) => (
            <section key={section.periode} aria-labelledby={`periode-${section.periode}`} className="space-y-3">
              <h2 id={`periode-${section.periode}`} className="px-1 pt-2 text-titre-carte font-bold text-encre">
                {section.titre}
              </h2>
              {section.jours.map((jour) => (
                <CarteJour key={jour.jour} jour={jour} noms={noms} court={court} maintenant={maintenant} />
              ))}
            </section>
          ))
        )}
      </div>

      <aside className="min-w-0 lg:sticky lg:top-6 lg:self-start">
        <Abonnement url={url} peutRegenerer={admin} entreprise={choix && court ? { id: choix.id, court } : null} />
      </aside>
    </div>
  );
}

function CarteJour({ jour, noms, court, maintenant }: { jour: Jour; noms: Map<string, string>; court: string | null; maintenant: string }) {
  if (jour.lignes.length === 0 && jour.autres.length === 0) {
    return (
      <Carte titre={jour.titre} niveauTitre={3}>
        <p className="px-[18px] pb-2 text-courant text-encre-2">Rien ne ferme aujourd&apos;hui.</p>
      </Carte>
    );
  }
  const montrees = jour.lignes.slice(0, LIGNES_PAR_JOUR);
  // Deux lignes qui se liraient pareil montrent leur ligne grise en entier (la fin du titre les distingue).
  const pareilles = semblables([...jour.lignes, ...jour.autres], maintenant);
  const suite = jour.lignes.slice(LIGNES_PAR_JOUR);
  return (
    // Orangé tant qu'il reste quelque chose à faire ce jour-là : une journée dont toutes les heures sont passées ne presse plus.
    <Carte titre={jour.titre} niveauTitre={3} ton={jour.presse && [...jour.lignes, ...jour.autres].some((e) => !estPassee(e, maintenant)) ? "presse" : "normal"}>
      {montrees.map((e) => (
        <LigneDelai key={e.uid} e={e} noms={noms} court={court} maintenant={maintenant} entier={pareilles.has(e.uid)} />
      ))}
      {suite.length > 0 && (
        <Repliable resume={suite.length > 1 ? `Voir les ${suite.length} autres` : "Voir l'autre"}>
          {suite.map((e) => (
            <LigneDelai key={e.uid} e={e} noms={noms} court={court} maintenant={maintenant} entier={pareilles.has(e.uid)} />
          ))}
        </Repliable>
      )}
      {jour.autres.length > 0 && (
        <Repliable resume={texteAutres(jour.autres.length)}>
          {jour.autres.map((e) => (
            <LigneDelai key={e.uid} e={e} noms={noms} court={court} maintenant={maintenant} entier={pareilles.has(e.uid)} />
          ))}
        </Repliable>
      )}
    </Carte>
  );
}

/** Pied de carte qui déplie la suite du jour (natif : clavier et lecteur d'écran sans script). */
function Repliable({ resume, children }: { resume: string; children: React.ReactNode }) {
  return (
    <details className="group/suite">
      <summary className="flex min-h-12 w-full cursor-pointer list-none items-center justify-center px-4 py-3 text-courant font-bold text-action-texte group-data-[ton=presse]/carte:text-presse hover:underline group-open/suite:hidden [&::-webkit-details-marker]:hidden">
        {resume}
      </summary>
      {children}
    </details>
  );
}

function LigneDelai({
  e,
  noms,
  court,
  maintenant,
  entier = false,
}: {
  e: AgendaEvent;
  noms: Map<string, string>;
  court: string | null;
  maintenant: string;
  /** La ligne grise en entier : une autre ligne du jour se lirait pareil. */
  entier?: boolean;
}) {
  const v = vueLigne(e, maintenant);
  const Icone = ICONES[e.type];
  // Les entreprises du délai, sauf quand une seule est choisie : elle est déjà dite en haut.
  const entreprises = court ? null : nomsEntreprises(e.companyIds ?? [], noms);
  return (
    <Ligne
      pastille={<Icone />}
      titre={v.canton ? <LieuEtCanton lieu={v.titre} canton={v.canton} /> : v.titre}
      sousTitre={v.sousTitre}
      sousTitreLong={!(v.sousTitreEntier || entier)}
      sousTitreEntier={v.sousTitreEntier || entier}
      // Le lot (« Lot 242, installations de chauffage : votre métier ») distingue deux offres du même chantier ; puis les
      // entreprises.
      detail={
        v.lot || entreprises ? (
          <>
            {v.lot && <span className="block font-semibold text-encre-2">{v.lot}</span>}
            {entreprises && <span className="block">{entreprises}</span>}
          </>
        ) : undefined
      }
      chiffre={v.heure ?? undefined}
      sousChiffre={v.passe ? "passé" : undefined}
      etat={v.obligatoire ? <Pastille ton="presse">Obligatoire</Pastille> : undefined}
      href={v.href}
    />
  );
}
