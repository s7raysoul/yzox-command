import { Check, Handshake, MessageSquareText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { lireChiffresDuJour } from "@/chantiers/lecture";
import { lienListe } from "@/chantiers/chantiers";
import { regleToutes } from "@/chantiers/commune";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { shortDate, todayZurich } from "@/lib/format";
import { withOrigin } from "@/lib/origins";
import { lienDeLaLettre } from "@/lettres/lien-de-la-lettre";
import { lienDuDevis } from "@/quotes/lien-du-devis";
import { CANTONS, SOURCE_LABELS } from "@/lib/referentiels";
import { displayHeading } from "@/lib/sentence-case";
import { formatChf } from "@/offers/outcomes";
import { Carte } from "@/kit/carte";
import { cn } from "@/kit/cn";
import { EtatVide } from "@/kit/etat-vide";
import { ETAPES, RailEtapes } from "@/kit/etapes";
import { Ligne } from "@/kit/ligne";
import { Repli } from "@/kit/repli";
import {
  adresseStats,
  anneesProposees,
  gainsDe,
  ligneEntreprise,
  nomPeriode,
  parEntreprise,
  PERIODE_PAR_DEFAUT,
  PERIODES,
  phraseGains,
  titreGains,
  taux,
  totalGains,
  totauxEnvoi,
  type Gain,
  type LigneEnvoi,
  type Periode,
} from "./chiffres";
import { pourLeJournal } from "@/lib/journal";

export const metadata: Metadata = { title: "Statistiques" };

// Première année de l'application : on ne remonte pas plus loin.
const PREMIERE_ANNEE = 2025;
const GAINS_MONTRES = 5;

const NOMS_CANTONS: Record<string, string> = Object.fromEntries(CANTONS.map((c) => [c.code, c.label]));
// Les devis sur plans envoyés au client sont une source à part (code donné par outcome_stats).
const NOMS_SOURCES: Record<string, string> = { ...SOURCE_LABELS, devis_plans: "Devis sur plans" };

type Supabase = Awaited<ReturnType<typeof requireUser>>["supabase"];

// Statistiques (lot 7a). On y vient savoir combien on a gardé, contacté, signé, et ce qui a été gagné. De haut en bas : où en
// sont les chantiers aujourd'hui (les cinq étapes, la même lecture que Chantiers), ce qui est gagné dans l'année (une affaire par
// ligne), puis le chemin de l'envoi à la signature sur une période, et le détail replié. Tout suit l'entreprise choisie en haut,
// sauf le détail, qui compare les entreprises et le dit.

/**
 * Les affaires gagnées (won_wall), lues une seule fois par année dans une même page : l'année affichée et les années
 * passées (pour proposer celles qui ont des gains) se recoupent quand on regarde une année passée.
 */
function lecteurDesGains(supabase: Supabase) {
  const lues = new Map<number, Promise<Awaited<ReturnType<typeof lire>>>>();
  const lire = async (annee: number) => supabase.rpc("won_wall", { p_year: annee });
  return (annee: number) => {
    let lue = lues.get(annee);
    if (!lue) lues.set(annee, (lue = lire(annee)));
    return lue;
  };
}
type LecteurDesGains = ReturnType<typeof lecteurDesGains>;

/** Affaires gagnées d'une année (won_wall), titres des envois remis en titre de chantier. */
async function lireGains(supabase: Supabase, annee: number, gains: LecteurDesGains): Promise<Gain[] | null> {
  const { data, error } = await gains(annee);
  if (error) return null;
  const ids = [...new Set((data ?? []).filter((r) => r.kind === "envoi" && r.project_id).map((r) => r.project_id))];
  const envois = (data ?? []).filter((r) => r.kind === "envoi").map((r) => r.id);
  const titres = new Map<string, string>();
  // La sorte de chaque envoi gagné (lettre ou offre) : sa page sous le chantier, dans la nouvelle interface.
  const pages = new Map<string, string>();
  const [projets, lettres] = await Promise.all([
    ids.length > 0 ? supabase.from("projects").select("id, title, description, nature, commune, project_analyses(summary)").in("id", ids) : null,
    envois.length > 0 ? supabase.from("offer_drafts").select("id, kind, project_id, company_id").in("id", envois) : null,
  ]);
  for (const p of projets?.data ?? []) titres.set(p.id, displayHeading(p));
  for (const d of lettres?.data ?? []) pages.set(d.id, lienDeLaLettre(d));
  return (data ?? []).map((r) => ({
    kind: r.kind === "envoi" ? "envoi" : "devis",
    id: r.id,
    companyId: r.company_id,
    amount: Number(r.amount_ht),
    signed: r.signed,
    wonAt: r.won_at,
    title: (r.kind === "envoi" && r.project_id ? titres.get(r.project_id) : null) ?? r.title,
    // Un envoi dont la lecture de la sorte a manqué : la page de son chantier (jamais l'ancienne page « gagné »).
    href: r.kind === "envoi" ? (pages.get(r.id) ?? (r.project_id ? `/chantiers/${r.project_id}` : "/chantiers?etape=signe")) : lienDuDevis(r.id),
  }));
}

/** L'instant d'il y a tant de jours (début de la période). */
function instantIlYA(jours: number) {
  return new Date(Date.now() - jours * 86_400_000).toISOString();
}

/** Les entreprises de chaque affaire gagnée, année par année (won_wall), pour proposer les années qui ont des gains. */
async function entreprisesParAnnee(annees: number[], gains: LecteurDesGains): Promise<Map<number, string[]>> {
  const lues = await Promise.all(annees.map((a) => gains(a)));
  return new Map(annees.map((a, i) => [a, (lues[i].data ?? []).map((r) => r.company_id)]));
}

export default async function StatistiquesPage({ searchParams }: { searchParams: Promise<{ periode?: string; annee?: string }> }) {
  const { periode, annee: anneeLue } = await searchParams;
  const { supabase } = await requireUser();
  const aujourdhui = todayZurich();
  const anneeEnCours = Number(aujourdhui.slice(0, 4));
  const jours: Periode = PERIODES.find((p) => String(p) === periode) ?? PERIODE_PAR_DEFAUT;
  const demandee = /^\d{4}$/.test(anneeLue ?? "") ? Number(anneeLue) : NaN;
  const annee = demandee >= PREMIERE_ANNEE && demandee <= anneeEnCours ? demandee : anneeEnCours;
  const passees = Array.from({ length: Math.max(0, anneeEnCours - PREMIERE_ANNEE) }, (_, i) => anneeEnCours - 1 - i);
  const depuis = instantIlYA(jours);

  const [choix, lecture] = await Promise.all([getChoix(), getLectureEntreprises()]);
  // Toutes les entreprises, inactives comprises, par nom : la lecture déjà faite pour le choix d'entreprise de cette requête
  // (mêmes colonnes, même ordre ; vide si elle a manqué, comme une lecture manquée ici), sans relire la table.
  const entreprisesToutes = lecture.toutes;
  const entreprise = choix?.id ?? null;
  const gagneesEn = lecteurDesGains(supabase);
  const [chiffres, gainsLus, gagneesParAnnee, envoi, communes, architectes] = await Promise.all([
    lireChiffresDuJour(supabase, { entreprises: entreprise ? [entreprise] : null }).catch((error: unknown) => {
      console.error("Statistiques : étapes", pourLeJournal(error));
      return null;
    }),
    lireGains(supabase, annee, gagneesEn),
    entreprisesParAnnee(passees, gagneesEn),
    supabase.rpc("outcome_stats", { p_since: depuis }),
    supabase.rpc("outcome_top", { p_since: depuis, p_dimension: "commune", p_limit: 10 }),
    supabase.rpc("outcome_top", { p_since: depuis, p_dimension: "architect", p_limit: 10 }),
  ]);

  const noms = new Map(entreprisesToutes.map((e) => [e.id, nomCourt({ name: e.name, short_name: e.short_name })]));
  const nomChoisi = choix ? (lecture.actives.find((e) => e.id === choix.id)?.name ?? choix.name) : null;
  const gains = gainsLus ? gainsDe(gainsLus, entreprise) : [];
  const total = totalGains(gains);
  const lignesEnvoi = (envoi.data ?? []) as LigneEnvoi[];
  const t = totauxEnvoi(lignesEnvoi, entreprise);
  // Les années passées qui ont des gains pour l'entreprise choisie (toutes : n'importe laquelle), et celle de la page.
  const annees = anneesProposees(gagneesParAnnee, entreprise, anneeEnCours, annee);
  // Les devis sur plans n'ont pas de canton : le tableau par canton le dit quand ses totaux s'en trouvent réduits.
  const parCanton = lignesEnvoi.filter((l) => l.dimension === "canton");
  const tousEnvoi = totauxEnvoi(lignesEnvoi, null);
  const cantonReduit =
    parCanton.reduce((s, l) => s + l.prepared, 0) !== tousEnvoi.prepares || parCanton.reduce((s, l) => s + l.sent, 0) !== tousEnvoi.envoyes;

  return (
    <div className="space-y-3.5 lg:max-w-[1040px] lg:space-y-5">
      <header className="px-1 pt-1 lg:pt-0">
        <h1 className="text-titre">Statistiques</h1>
        <p className="mt-0.5 text-courant text-encre-2">
          {nomChoisi ? (
            <>
              {"Pour "}
              <b className="font-bold text-encre">{nomChoisi}</b>
            </>
          ) : (
            "Toutes les entreprises"
          )}
        </p>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-5">
        {/* Où en sont les chantiers : la même lecture que la page Chantiers (chantiers_chiffres). */}
        <Carte titre="Vos chantiers aujourd'hui" className="pb-3">
          {chiffres ? (
            <>
              <RailEtapes nombres={ETAPES.map((e) => chiffres.etapes[e.cle])} lien={(i) => lienListe({ etape: ETAPES[i].cle })} className="px-3" />
              <p className="px-[18px] pt-2 text-second text-encre-2">
                {phraseHorsEtapes(chiffres.horsRail.ecarte, chiffres.horsRail.perdu)} Touchez une étape pour en voir la liste.
              </p>
              {regleToutes(entreprise) && <p className="px-[18px] pt-1.5 text-second text-encre-2">{regleToutes(entreprise)}</p>}
            </>
          ) : (
            <p className="px-[18px] pb-1 text-courant text-encre-2">Les étapes n&apos;ont pas pu être lues. Rechargez la page dans un instant.</p>
          )}
        </Carte>

        {/* De l'envoi à la signature, sur la période choisie. */}
        <Carte titre="De l'envoi à la signature" className="pb-4">
          <Choix
            label="Choisir la période"
            choix={PERIODES.map((p) => ({ href: adresseStats(annee, p, anneeEnCours), texte: nomPeriode(p), pris: p === jours }))}
          />
          {envoi.error ? (
            <p className="px-[18px] pt-2 text-courant text-encre-2">Ces nombres n&apos;ont pas pu être lus. Rechargez la page dans un instant.</p>
          ) : (
            <>
              <dl className="grid grid-cols-2 gap-2.5 px-[18px] pt-3">
                <Tuile nom="Préparés" valeur={t.prepares} />
                <Tuile nom="Envoyés" valeur={t.envoyes} />
                <Tuile nom="Réponses" valeur={t.reponses} note={t.envoyes > 0 ? `${taux(t.reponses, t.envoyes)} des envois` : "Rien n'est encore parti"} />
                <Tuile nom={`Gagnés en ${nomPeriode(jours)}`} valeur={t.gagnes} note={t.gagnes + t.perdus > 0 ? `${taux(t.gagnes, t.gagnes + t.perdus)} des affaires conclues` : "Aucune affaire conclue"} />
              </dl>
              <p className="px-[18px] pt-2.5 text-second text-encre-2">Lettres, offres et devis sur plans préparés sur {nomPeriode(jours, true)}, et leur suite notée dans le suivi.</p>
            </>
          )}
        </Carte>
      </div>

      {/* Ce qui est gagné dans l'année : une ligne par affaire (won_wall), le total en tête. */}
      <Carte titre={titreGains(annee, anneeEnCours)} className="pb-2">
        {annees.length > 1 && (
          <Choix label="Choisir l'année" choix={annees.map((a) => ({ href: adresseStats(a, jours, anneeEnCours), texte: String(a), pris: a === annee }))} />
        )}
        {gainsLus === null ? (
          <p className="px-[18px] py-2 text-courant text-encre-2">Les affaires gagnées n&apos;ont pas pu être lues. Rechargez la page dans un instant.</p>
        ) : (
          <>
            <p className="px-[18px] pt-2 pb-1 text-courant font-semibold text-encre">{phraseGains(total.nombre, total.montant, annee, annee === anneeEnCours)}</p>
            {!entreprise && total.nombre > 0 && (
              <BarresEntreprises lignes={parEntreprise(gains, entreprisesToutes.map((e) => ({ id: e.id, nom: noms.get(e.id) ?? e.name, active: e.is_active })))} />
            )}
            {gains.slice(0, GAINS_MONTRES).map((g) => (
              <LigneGain key={`${g.kind}:${g.id}`} g={g} aujourdhui={aujourdhui} entreprise={entreprise ? null : (noms.get(g.companyId) ?? null)} />
            ))}
            {gains.length > GAINS_MONTRES && (
              <details className="group/suite">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center px-4 py-3 text-courant font-bold text-action-texte hover:underline group-open/suite:hidden [&::-webkit-details-marker]:hidden">
                  {gains.length - GAINS_MONTRES > 1 ? `Voir les ${gains.length - GAINS_MONTRES} autres` : "Voir l'autre"}
                </summary>
                {gains.slice(GAINS_MONTRES).map((g) => (
                  <LigneGain key={`${g.kind}:${g.id}`} g={g} aujourdhui={aujourdhui} entreprise={entreprise ? null : (noms.get(g.companyId) ?? null)} />
                ))}
              </details>
            )}
          </>
        )}
      </Carte>

      {/* Le détail compare les entreprises : il les montre toujours toutes, et le dit. */}
      {!envoi.error && lignesEnvoi.length > 0 && (
        <Repli titre="Le détail, entreprise par entreprise" apercu={nomPeriode(jours)}>
          {entreprise && <p className="px-[18px] pb-2 text-second text-encre-2">Ce détail compare les entreprises : il les montre toutes.</p>}
          <div className="space-y-5 pt-1">
            <Tableau titre="Par entreprise" colonne="Entreprise" lignes={parDimension(lignesEnvoi, "company", (id) => noms.get(id) ?? "Entreprise")} />
            <Tableau
              titre="Par canton"
              colonne="Canton"
              lignes={parDimension(lignesEnvoi, "canton", (c) => NOMS_CANTONS[c] ?? c)}
              note={cantonReduit ? "Les devis sur plans n'ont pas de canton : ils ne comptent pas dans ce tableau." : undefined}
            />
            <Tableau titre="Par source" colonne="Source" lignes={parDimension(lignesEnvoi, "source", (c) => NOMS_SOURCES[c] ?? c)} />
            {(communes.data ?? []).length + (architectes.data ?? []).length === 0 ? (
              // Personne n'a encore répondu : une seule phrase, pas deux cartes vides.
              <EtatVide icone={MessageSquareText} titre="Qui répond le plus ? Pas encore de réponse notée" className="pt-3">
                Notez les réponses reçues dans le suivi des devis : les communes et les architectes qui répondent le plus viendront ici.
              </EtatVide>
            ) : (
              <div className="grid gap-5 lg:grid-cols-2">
                <Classement titre="Communes qui répondent le plus" lignes={communes.data ?? []} />
                <Classement titre="Architectes qui répondent le plus" lignes={architectes.data ?? []} />
              </div>
            )}
          </div>
        </Repli>
      )}

      <div className="space-y-1 px-1 pt-2 text-second text-encre-2">
        <p>Réponses : envois qui ont reçu une réponse, une visite, un devis ou une affaire gagnée.</p>
        <p>Devis sur plans : seuls ceux envoyés comptent ; une réponse, une visite ou une affaire gagnée y compte comme réponse.</p>
        <p>Gagnés : affaires gagnées sur les affaires conclues (gagnées et perdues).</p>
      </div>
    </div>
  );
}

/** « Et 12 écartés, 3 perdus. » : ce qui est sorti des étapes, lu avec elles. */
function phraseHorsEtapes(ecartes: number, perdus: number): string {
  const parties = [ecartes > 0 && `${formatCount(ecartes)} ${ecartes > 1 ? "écartés" : "écarté"}`, perdus > 0 && `${formatCount(perdus)} ${perdus > 1 ? "perdus" : "perdu"}`].filter(Boolean);
  return parties.length > 0 ? `Et ${parties.join(", ")}.` : "";
}

/** Choix en pilules (période, année) : des liens, celui de la page en encre. */
function Choix({ label, choix }: { label: string; choix: { href: string; texte: string; pris: boolean }[] }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-2 px-[18px] pt-1">
      {choix.map((c) => (
        <Link
          key={c.href}
          href={c.href}
          scroll={false}
          aria-current={c.pris ? "page" : undefined}
          className={cn(
            "inline-flex min-h-11 items-center rounded-full px-4 text-second font-bold",
            c.pris ? "bg-encre text-fond" : "bg-carte-2 text-encre hover:bg-filet",
          )}
        >
          {c.texte}
        </Link>
      ))}
    </nav>
  );
}

function Tuile({ nom, valeur, note }: { nom: string; valeur: number; note?: string }) {
  return (
    <div className="rounded-tuile bg-carte-2 px-3.5 py-3">
      <dt className="text-second font-semibold text-encre-2">{nom}</dt>
      <dd className="mt-0.5 text-[28px] leading-tight font-extrabold tracking-tight text-encre tabular-nums">{formatCount(valeur)}</dd>
      {note && <dd className="mt-0.5 text-second text-encre-2">{note}</dd>}
    </div>
  );
}

function BarresEntreprises({ lignes }: { lignes: ReturnType<typeof parEntreprise> }) {
  return (
    <ul className="space-y-2.5 px-[18px] pt-2 pb-3">
      {lignes.map((l) => (
        <li key={l.id}>
          <p className="flex items-baseline justify-between gap-3 text-second">
            <span className="min-w-0 truncate font-bold text-encre">{l.nom}</span>
            <span className="shrink-0 text-encre-2 tabular-nums">{ligneEntreprise(l.nombre, l.montant)}</span>
          </p>
          <span aria-hidden className="mt-1 block h-2.5 overflow-hidden rounded-full bg-carte-2">
            {l.part > 0 && <span className="block h-full rounded-full bg-action" style={{ width: `${Math.max(3, Math.round(l.part * 100))}%` }} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

function LigneGain({ g, aujourdhui, entreprise }: { g: Gain; aujourdhui: string; entreprise: string | null }) {
  const quand = `${g.signed ? "Signé en ligne" : "Noté gagné"} le ${shortDate(g.wonAt, aujourdhui)}`;
  return (
    <Ligne
      pastille={g.signed ? <Handshake /> : <Check />}
      titre={g.title}
      sousTitre={entreprise ? `${quand}, ${entreprise}` : quand}
      chiffre={formatChf(g.amount, { round: true })}
      sousChiffre="hors taxes"
      href={withOrigin(g.href ?? "/chantiers?etape=signe", "statistiques")}
    />
  );
}

type LigneTableau = LigneEnvoi & { nom: string };

function parDimension(lignes: readonly LigneEnvoi[], dimension: string, nom: (cle: string) => string): LigneTableau[] {
  return lignes
    .filter((l) => l.dimension === dimension)
    .map((l) => ({ ...l, nom: nom(l.key) }))
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

const COLONNES = ["Préparés", "Envoyés", "Réponses", "Devis", "Gagnés", "Perdus", "Réponses en %", "Gagnés en %", "Montant gagné"];

/** Un tableau du détail : il défile dans son cadre au téléphone (jamais la page), la première colonne reste visible. */
function Tableau({ titre, colonne, lignes, note }: { titre: string; colonne: string; lignes: LigneTableau[]; note?: string }) {
  return (
    <section>
      <h3 className="px-[18px] pb-1.5 text-courant font-bold text-encre">{titre}</h3>
      {lignes.length === 0 ? (
        <p className="px-[18px] text-second text-encre-2">Rien sur la période.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-[15px] tabular-nums">
            <thead>
              <tr className="border-y border-filet bg-carte-2 text-left text-second whitespace-nowrap text-encre-2">
                <th scope="col" className="sticky left-0 bg-carte-2 py-2.5 pr-3 pl-[18px] font-semibold">
                  {colonne}
                </th>
                {COLONNES.map((c, i) => (
                  <th key={c} scope="col" className={cn("py-2.5 text-right font-semibold", i === COLONNES.length - 1 ? "pr-[18px] pl-3" : "px-3")}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-filet">
              {lignes.map((l) => (
                <tr key={l.key}>
                  <th scope="row" className="sticky left-0 max-w-52 truncate bg-carte py-3 pr-3 pl-[18px] text-left font-semibold text-encre">
                    {l.nom}
                  </th>
                  {[l.prepared, l.sent, l.replies, l.quotes, l.won, l.lost].map((n, i) => (
                    <td key={i} className={cn("px-3 py-3 text-right", i === 4 && n > 0 ? "font-bold text-action-texte" : "text-encre-2")}>
                      {formatCount(n)}
                    </td>
                  ))}
                  <td className="px-3 py-3 text-right whitespace-nowrap text-encre-2">{taux(l.replies, l.sent)}</td>
                  <td className="px-3 py-3 text-right whitespace-nowrap text-encre-2">{taux(l.won, l.won + l.lost)}</td>
                  <td className="py-3 pr-[18px] pl-3 text-right whitespace-nowrap text-encre">{formatChf(Number(l.won_amount), { round: true })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {note && <p className="px-[18px] pt-2 text-second text-encre-2">{note}</p>}
    </section>
  );
}

function Classement({ titre, lignes }: { titre: string; lignes: { key: string; replies: number; won: number; won_amount: number }[] }) {
  return (
    <section>
      <h3 className="px-[18px] pb-1 text-courant font-bold text-encre">{titre}</h3>
      {lignes.length === 0 ? (
        <EtatVide icone={MessageSquareText} titre="Aucune réponse notée" className="pt-3">
          Notez les réponses reçues dans le suivi des devis pour voir qui répond le plus.
        </EtatVide>
      ) : (
        <ol>
          {lignes.map((l, i) => (
            <li key={l.key} className="flex items-center justify-between gap-3 px-[18px] py-2.5">
              <span className="flex min-w-0 items-center gap-3">
                <span className="w-6 shrink-0 text-right text-second font-semibold text-encre-2 tabular-nums">{i + 1}</span>
                <span className="truncate text-courant font-semibold text-encre">{l.key}</span>
              </span>
              <span className="shrink-0 text-right text-second text-encre-2 tabular-nums">
                {`${formatCount(l.won)} ${l.won > 1 ? "gagnées" : "gagnée"}, ${formatCount(l.replies)} ${l.replies > 1 ? "réponses" : "réponse"}`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
