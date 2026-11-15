import { Building2 } from "lucide-react";
import type { Metadata } from "next";
import { companyMarksFrom } from "@/brand/company-marks-from";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Panel } from "@/components/ui/panel";
import { trousDeFiche } from "@/companies/fiche";
import { requireUser } from "@/lib/auth";
import { todayZurich } from "@/lib/format";
import { originHref } from "@/lib/origins";
import { UUID_RE } from "@/lib/validation";
import { phraseFeuille } from "@/offers/readiness";
import { getDayCounts } from "@/today/request";
import { ofName } from "@/app/(app)/tri/labels";
import { PageHeader } from "../../page-header";
import { FeuilleForm, type SheetCompany } from "./feuille-form";

export const metadata: Metadata = { title: "Feuille des entreprises" };

// Origines d'où l'on vient remplir la feuille ; sinon, le retour mène à la liste des entreprises.
const RETOURS = new Set(["a-valider", "accueil", "tri"]);

/**
 * Feuille des entreprises : signataire, téléphone, e-mail et localité de base des entreprises actives, sur une page (5 × 4
 * champs ne tiennent pas dans une feuille au téléphone). `?entreprise=<uuid>` : une seule entreprise active ; `#entreprise-<id>`
 * fait défiler jusqu'à elle. Rien d'autre de la fiche ne change. La phrase d'en-tête dit les trous que ces réponses
 * rempliront : ceux de toutes les entreprises (day_counts, quel que soit le choix de l'appareil : la feuille les montre
 * toutes), ou ceux de l'entreprise seule (même règle, par entreprise).
 */
export default async function CompanySheetPage({ searchParams }: { searchParams: Promise<{ entreprise?: string; depuis?: string }> }) {
  const { entreprise, depuis } = await searchParams;
  const { supabase } = await requireUser();
  // Une entreprise : ses propres trous de fiche (draft_holes et draft_readiness) ; la feuille entière n'en lit pas plus.
  const seule = Boolean(entreprise && UUID_RE.test(entreprise));
  const [{ data: rows, error }, counts, holesRead, readinessRead] = await Promise.all([
    // Toutes les entreprises : les lettres d'un sceau dépendent de ses voisines.
    supabase.from("companies").select("id, name, mark_letters, cfc_codes, signatory_name, phone, email, base_locality, signature, is_active").order("name"),
    getDayCounts(),
    seule ? supabase.rpc("draft_holes") : null,
    seule ? supabase.rpc("draft_readiness", { p_today: todayZurich() }) : null,
  ]);
  if (error) throw new Error(`Feuille des entreprises : lecture impossible : ${error.message}`);
  const companies = rows ?? [];
  const marks = companyMarksFrom(companies);
  const actives = companies.filter((c) => c.is_active);
  const one = entreprise && UUID_RE.test(entreprise) ? actives.find((c) => c.id === entreprise) : undefined;
  const shown: SheetCompany[] = (one ? [one] : actives).map((c) => {
    const mark = marks.get(c.id);
    return {
      id: c.id,
      name: c.name,
      short: mark?.short ?? c.name,
      letters: mark?.letters ?? "?",
      material: mark?.material ?? "generique",
      signatory_name: c.signatory_name,
      phone: c.phone,
      email: c.email,
      base_locality: c.base_locality,
    };
  });
  const origin = depuis && RETOURS.has(depuis) ? originHref(depuis) : null;
  // Feuille entière : les trous de toutes les entreprises, même avec une entreprise choisie sur l'appareil.
  const feuille = counts.toutes ?? counts;
  const propres = one
    ? (trousDeFiche(
        holesRead?.data ?? [],
        new Map((readinessRead?.data ?? []).map((r) => [r.draft_id, r])),
        new Map(companies.map((c) => [c.id, c])),
      ).get(one.id) ?? { trous: 0, lettres: 0 })
    : null;

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        back={origin ? { href: origin.href, label: origin.label } : { href: "/entreprises", label: "Entreprises" }}
        title={one ? `Feuille ${ofName(marks.get(one.id)?.short ?? one.name)}` : "Feuille des entreprises"}
        description={propres ? phraseFeuille(propres.trous, propres.lettres) : phraseFeuille(feuille.profile_holes, feuille.profile_holes_drafts)}
      />
      {shown.length > 0 ? (
        // key : une autre entreprise (ou toutes) repart des valeurs enregistrées.
        <FeuilleForm key={one?.id ?? "toutes"} companies={shown} />
      ) : (
        <Panel>
          <EmptyState
            icon={<Building2 aria-hidden />}
            title="Aucune entreprise active"
            action={
              <ButtonLink href="/entreprises" size="sm">
                Voir les entreprises
              </ButtonLink>
            }
          >
            La feuille réunit les entreprises actives : activez-en une depuis sa fiche.
          </EmptyState>
        </Panel>
      )}
    </div>
  );
}
