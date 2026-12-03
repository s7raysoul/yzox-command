import { FileText, Globe, Mail, MapPin, Phone, Send, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getCompanyMarks } from "@/brand/company-marks";
import { formatCount } from "@/estimates/numbers";
import { Carte } from "@/kit/carte";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { EtatVide } from "@/kit/etat-vide";
import { Ligne } from "@/kit/ligne";
import { Pastille, type TonPastille } from "@/kit/pastille";
import { requireUser } from "@/lib/auth";
import { longDate, relativeDateTime, shortDate } from "@/lib/format";
import { withOrigin } from "@/lib/origins";
import { lienDeLaLettre } from "@/lettres/lien-de-la-lettre";
import { displayHeading } from "@/lib/sentence-case";
import { UUID_RE } from "@/lib/validation";
import { OUTCOMES, type OutcomeCode } from "@/offers/outcomes";
import { domaine, ligneEnvoi, phraseChantiersArchitecte, siteSur } from "@/app/(app)/_outils/textes";
import { CantonDuBureau } from "./canton-du-bureau";
import { ContactForm } from "./contact-form";
import { FindButton } from "./find-button";
import { NotesForm } from "./notes-form";

// D'où vient l'e-mail, en mots (la recherche le note) ; « Incertaine » se dit, le reste reste neutre.
const PROVENANCE: Record<string, string> = {
  haute: "trouvé sur le site du bureau",
  moyenne: "trouvé dans un annuaire professionnel",
  faible: "trouvé, à vérifier",
  manuel: "saisi à la main",
};

// Où en est une lettre ou une offre envoyée : vert pour ce qui avance, neutre pour le reste.
const TON_RESULTAT: Record<OutcomeCode, TonPastille> = {
  en_attente: "neutre",
  reponse: "action",
  visite: "action",
  devis: "neutre",
  gagne: "action",
  perdu: "neutre",
};

const PROJECT_LIMIT = 100;

/** Le bureau, lu une fois pour le titre de l'onglet et la page (cache de React). */
const loadArchitect = cache(async (id: string) => {
  if (!UUID_RE.test(id)) return null;
  const { supabase } = await requireUser();
  const { data } = await supabase.from("architect_overview").select("*").eq("id", id).maybeSingle();
  return data;
});

/**
 * Le canton du bureau et son origine (colonnes de 20261204100000, absentes de architect_overview, figée à sa création) : une
 * lecture légère de la table ; le nom du membre qui l'a ajouté, une de plus, seulement pour un bureau ajouté à la main.
 */
async function loadCanton(id: string) {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("architects").select("canton, canton_source, origine, ajoute_le, ajoute_par").eq("id", id).maybeSingle();
  if (!data) return null;
  let ajoutePar: string | null = null;
  if (data.origine === "main" && data.ajoute_par) {
    const { data: profil } = await supabase.from("profiles").select("full_name").eq("id", data.ajoute_par).maybeSingle();
    ajoutePar = profil?.full_name ?? null;
  }
  return { ...data, ajoutePar };
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const architect = await loadArchitect((await params).id);
  return { title: architect?.name ?? "Page introuvable" };
}

/**
 * La page d'un bureau d'architecte (lot 7b) : comment le joindre d'abord (e-mail, téléphone, site, « Modifier », « Chercher son
 * e-mail »), puis ses chantiers, ce qui lui a été envoyé, quelques chiffres et les notes de l'équipe. Mêmes lectures qu'avant.
 */
export default async function ArchitectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();

  const [architect, { data: projects, count: nbProjets }, { data: sent, count: nbEnvois }, marks, lieu] = await Promise.all([
    loadArchitect(id),
    supabase
      .from("projects")
      .select("id, title, description, nature, commune, canton, kind, published_on, project_analyses(summary)", { count: "exact" })
      .eq("architect_id", id)
      .order("published_on", { ascending: false, nullsFirst: false })
      .limit(PROJECT_LIMIT),
    // Ce qui a été envoyé pour les projets du bureau ; un message commun compté une fois, comme « Envois » de architect_overview.
    supabase
      .from("offer_drafts")
      .select("id, kind, sent_at, recipient_email, outcome, project_id, company_id, companies(name), projects!inner(architect_id, title, description, nature, commune, project_analyses(summary))", { count: "exact" })
      .eq("projects.architect_id", id)
      .eq("status", "envoye")
      .eq("group_member", false)
      .order("sent_at", { ascending: false, nullsFirst: false })
      .limit(100),
    getCompanyMarks(),
    loadCanton(id),
  ]);
  if (!architect) notFound();

  const website = siteSur(architect.website);
  const sourceUrl = siteSur(architect.email_source_url);
  const provenance = PROVENANCE[architect.email_confidence ?? ""];
  const projets = projects ?? [];
  const envois = sent ?? [];
  // Les chantiers se comptent sous « Ses chantiers » (la liste, et ceux pour vos métiers, nommés) ; ici, ce qu'ont donné les envois.
  const chiffres: { label: string; valeur: number }[] = [
    { label: "réponses", valeur: architect.replies ?? 0 },
    { label: "gagnés", valeur: architect.won ?? 0 },
  ];

  return (
    <>
      <EnTeteSousPage retour={{ href: "/architectes", label: "Architectes", arriere: true }} titre="Architecte" />
      <div className="px-5 pt-2.5">
        <h1 className="text-titre [overflow-wrap:anywhere]">{architect.name}</h1>
        {architect.address && (
          <p className="mt-1.5 flex items-start gap-1.5 text-second text-encre-2">
            <MapPin aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
            <span className="min-w-0">{architect.address}</span>
          </p>
        )}
        {lieu?.origine === "main" && (
          <p className="mt-1.5 flex items-start gap-1.5 text-second text-encre-2">
            <UserPlus aria-hidden className="mt-px size-4 shrink-0 stroke-2" />
            <span className="min-w-0">
              Ajouté {lieu.ajoutePar ? `par ${lieu.ajoutePar} ` : "à la main "}
              {lieu.ajoute_le ? `le ${longDate(lieu.ajoute_le)}` : ""}
            </span>
          </p>
        )}
        <CantonDuBureau architectId={architect.id} nom={architect.name} canton={lieu?.canton ?? null} source={lieu?.canton_source ?? null} />
      </div>

      <div className="flex flex-col gap-3 px-3 pt-4">
        <Carte titre="Pour le joindre">
          {architect.email ? (
            <Ligne
              href={`mailto:${architect.email}`}
              pastille={<Mail />}
              titre={architect.email}
              sousTitre={provenance ? `E-mail ${provenance}` : "E-mail"}
            />
          ) : (
            <Ligne pastille={<Mail />} titre="E-mail pas connu" sousTitre={architect.email_checked_at ? `Dernière recherche ${relativeDateTime(architect.email_checked_at)}` : "Jamais cherché"} />
          )}
          {architect.phone && <Ligne href={`tel:${architect.phone.replace(/[^\d+]/g, "")}`} pastille={<Phone />} titre={architect.phone} sousTitre="Téléphone" />}
          {website && (
            <Ligne
              pastille={<Globe />}
              // Le site s'ouvre à côté : l'application reste ouverte derrière.
              titre={
                <a href={website} target="_blank" rel="noreferrer" className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-3 focus-visible:outline-focus">
                  {domaine(website)}
                </a>
              }
              sousTitre="Site web"
            />
          )}
          {architect.email && sourceUrl && (
            <a href={sourceUrl} target="_blank" rel="noreferrer" className="flex min-h-12 items-center px-[18px] text-courant font-bold text-action-texte hover:underline">
              Voir la page d&apos;où vient l&apos;e-mail
            </a>
          )}
          <div className="flex flex-col gap-2.5 border-t border-filet px-[18px] pt-3 pb-2 sm:flex-row sm:flex-wrap sm:items-start">
            <FindButton architectId={architect.id} hasEmail={Boolean(architect.email)} />
            <ContactForm architectId={architect.id} nom={architect.name} email={architect.email} website={architect.website} phone={architect.phone} address={architect.address} />
          </div>
          {architect.email && architect.email_checked_at && (
            <p className="px-[18px] pb-2 text-second text-encre-2">Dernière recherche de l&apos;e-mail {relativeDateTime(architect.email_checked_at)}.</p>
          )}
        </Carte>

        <Carte titre="Ce qu'ont donné les envois">
          <dl className="grid grid-cols-2 gap-2 px-3.5 pb-2">
            {chiffres.map((c) => (
              // Le chiffre en gros au-dessus de son libellé ; dans le code, le libellé d'abord (ordre d'une liste de définitions).
              // justify-end : en colonne inversée, le chiffre reste en haut de chaque tuile, même quand un libellé tient sur deux lignes.
              <div key={c.label} className="flex flex-col-reverse justify-end rounded-tuile bg-carte-2 px-3 py-2.5">
                <dt className="text-second text-encre-2">{c.label}</dt>
                <dd className="text-titre-carte font-bold">{formatCount(c.valeur)}</dd>
              </div>
            ))}
          </dl>
        </Carte>

        <Carte titre="Ses chantiers" compteur={nbProjets || undefined}>
          {phraseChantiersArchitecte(nbProjets ?? projets.length, architect.relevant_90d ?? 0) && (
            <p className="px-[18px] pb-1 text-second text-encre-2">{phraseChantiersArchitecte(nbProjets ?? projets.length, architect.relevant_90d ?? 0)}</p>
          )}
          {projets.length === 0 ? (
            <EtatVide icone={FileText} titre="Pas encore de chantier relié">
              Les avis qui citent ce bureau s&apos;ajoutent ici à chaque collecte.
            </EtatVide>
          ) : (
            <>
              {projets.map((p) => (
                <Ligne
                  key={p.id}
                  // Le retour de la page du chantier ramène à ce bureau, pas à la liste.
                  href={withOrigin(`/chantiers/${p.id}`, "architecte", id)}
                  pastille={p.canton ?? <FileText />}
                  titre={displayHeading(p)}
                  titreSurDeuxLignes
                  sousTitre={[p.commune, p.published_on && `publié le ${shortDate(p.published_on)}`].filter(Boolean).join(", ")}
                  fleche
                />
              ))}
              {(nbProjets ?? 0) > projets.length && <p className="px-[18px] pt-1 pb-2 text-second text-encre-2">Les {PROJECT_LIMIT} plus récents.</p>}
            </>
          )}
        </Carte>

        <Carte titre="Lettres et offres envoyées" compteur={nbEnvois || undefined}>
          {envois.length === 0 ? (
            <EtatVide icone={Send} titre="Rien d'envoyé à ce bureau">
              Les lettres et les offres envoyées pour ses chantiers apparaîtront ici.
            </EtatVide>
          ) : (
            envois.map((d) => {
              const outcome = OUTCOMES.find((o) => o.code === (d.outcome ?? "en_attente"));
              const entreprise = marks.get(d.company_id)?.short ?? d.companies?.name;
              return (
                <Ligne
                  key={d.id}
                  href={withOrigin(lienDeLaLettre(d), "architecte", id)}
                  pastille={d.kind === "offre" ? <FileText /> : <Send />}
                  titre={displayHeading(d.projects, { fallback: "Chantier" })}
                  // L'adresse à laquelle elle est partie : l'e-mail du bureau a pu changer depuis.
                  sousTitre={ligneEnvoi(d.kind === "offre" ? "offre" : "lettre", entreprise, d.sent_at ? shortDate(d.sent_at) : null, d.recipient_email)}
                  sousTitreEntier
                  etat={outcome ? <Pastille ton={TON_RESULTAT[outcome.code]}>{outcome.label}</Pastille> : undefined}
                />
              );
            })
          )}
        </Carte>

        <Carte titre="Notes de l'équipe">
          <NotesForm architectId={architect.id} notes={architect.notes} />
        </Carte>
      </div>
    </>
  );
}
