import { CircleAlert, FileInput, Library } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { looksLikePlan } from "@/dossiers/plans";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { quoteCompanies } from "@/quotes/companies";
import { MAX_PLAN_BYTES, MAX_PLANS, MAX_PLANS_BYTES, MAX_QUOTE_COMPANIES } from "@/quotes/limits";
import { PREFILL_MIN_SCORE, quotePrefill } from "@/quotes/prefill";
import { hasPublishedPlan } from "@/quotes/sitn-plan";
import { QuoteForm } from "../../entreprises/[id]/devis/quote-form";
import { PageHeader } from "../../page-header";

export const metadata: Metadata = { title: "Nouveau devis" };

/**
 * Devis sur plans pour plusieurs entreprises à la fois. Depuis l'accueil : aucune entreprise cochée au départ. Depuis la fiche
 * d'un projet (?projet=<id>) : chantier, client, travaux et entreprises concernées sont repris du projet, lu avec les droits
 * de l'utilisateur ; à Neuchâtel, le plan publié par le SITN peut être joint sans rien déposer, et pour un appel d'offres, les
 * plans gardés du dossier déposé sur la fiche peuvent être repris.
 */
export default async function NewQuotePage({ searchParams }: { searchParams: Promise<{ projet?: string | string[] }> }) {
  const { projet } = await searchParams;
  const projectId = typeof projet === "string" && UUID_RE.test(projet) ? projet : null;
  const { supabase } = await requireUser();
  const [companies, { data: project }, { data: matches }, { data: keptPlans }] = await Promise.all([
    quoteCompanies(supabase),
    projectId
      ? supabase
          .from("projects")
          .select("id, kind, source, title, description, nature, address, commune, applicant, owner, contracting_authority, architect, raw, inquiry_end, project_analyses(summary)")
          .eq("id", projectId)
          .maybeSingle()
      : { data: null },
    projectId
      ? supabase.from("project_matches").select("company_id, score").eq("project_id", projectId).gte("score", PREFILL_MIN_SCORE).order("score", { ascending: false })
      : { data: null },
    projectId
      ? supabase.from("project_plan_files").select("id, name, size").eq("project_id", projectId).order("path")
      : { data: null },
  ]);

  // Entreprises concernées par le projet, les plus concernées d'abord ; une entreprise sans prix ne peut pas être cochée.
  const priced = new Set(companies.filter((c) => c.priced).map((c) => c.id));
  const concerned = [...new Set((matches ?? []).flatMap((m) => (m.company_id && priced.has(m.company_id) ? [m.company_id] : [])))];
  const prefill = project ? quotePrefill(project, concerned.slice(0, MAX_QUOTE_COMPANIES)) : undefined;
  const publishedPlan = project ? hasPublishedPlan(project) : false;

  // Plans du dossier d'appel d'offres : les PDF dont le nom évoque un plan sont cochés d'avance, dans l'ordre du dossier et
  // dans les limites d'un devis (le plan publié compte pour un, de 50 Mo au plus).
  let room = { count: MAX_PLANS - (publishedPlan ? 1 : 0), bytes: MAX_PLANS_BYTES - (publishedPlan ? MAX_PLAN_BYTES : 0) };
  const dossierPlans = project
    ? (keptPlans ?? []).map((p) => {
        const checked = looksLikePlan(p.name) && room.count > 0 && p.size <= room.bytes;
        if (checked) room = { count: room.count - 1, bytes: room.bytes - p.size };
        return { id: p.id, name: p.name, size: p.size, checked };
      })
    : [];

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={project ? { href: `/chantiers/${project.id}`, label: "Chantier" } : { href: "/", label: "Aujourd'hui" }}
        title="Nouveau devis"
        description="Déposez les plans d'un chantier une seule fois et cochez les entreprises concernées : chacune reçoit son devis, chiffré avec ses propres prix."
      />

      {projet !== undefined && !project && (
        <Notice tone="warning" icon={<CircleAlert aria-hidden />}>
          Projet introuvable : le formulaire n&apos;a pas été pré-rempli.
        </Notice>
      )}

      <Panel>
        {companies.some((c) => c.priced) ? (
          <div className="space-y-5">
            {project && prefill && (
              <Notice icon={<FileInput aria-hidden />}>
                Pré-rempli depuis le projet{" "}
                <Link href={`/chantiers/${project.id}`} className="font-medium text-accent hover:underline">
                  « {prefill.title || "sans titre"} »
                </Link>
                {project.architect?.trim() && <>, architecte : {project.architect.trim()}</>}. Vérifiez les champs avant de créer le devis.
                {concerned.length > MAX_QUOTE_COMPANIES && ` Seules les ${MAX_QUOTE_COMPANIES} entreprises les plus concernées sont cochées.`}
              </Notice>
            )}
            <QuoteForm companies={companies} prefill={prefill} publishedPlan={publishedPlan} dossierPlans={dossierPlans} />
          </div>
        ) : (
          <div className="flex flex-col gap-3 rounded-row bg-surface-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-start gap-2.5 text-fg-2">
              <Library className="mt-0.5 shrink-0 text-muted" aria-hidden />
              <span>Aucune entreprise n&apos;a de prix dans sa bibliothèque : l&apos;IA n&apos;aurait aucun prix à reprendre.</span>
            </p>
            <Link
              href="/entreprises"
              className="inline-flex h-10 shrink-0 items-center text-small font-medium text-accent hover:underline pointer-fine:lg:h-8"
            >
              Voir les entreprises
            </Link>
          </div>
        )}
      </Panel>
    </div>
  );
}
