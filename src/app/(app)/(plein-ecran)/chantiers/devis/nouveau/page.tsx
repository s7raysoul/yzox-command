import type { Metadata } from "next";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { projectHeading } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { EnTeteSousPage } from "@/kit/en-tete-sous-page";
import { PREFILL_MIN_SCORE, quotePrefill } from "@/quotes/prefill";
import { FormulaireNouveauDevis } from "./formulaire";

export const metadata: Metadata = { title: "Nouveau devis" };

const un = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Nouveau devis (lot 5, maquette écrans 6 à 8, 12) : une feuille courte, pour quelle entreprise, pour quel client, le chantier
 * si on veut ; aucun plan obligatoire. Depuis un chantier (?projet=, ?entreprise=) : l'entreprise pour laquelle il est gardé
 * est cochée, le client et le chantier repris de l'avis. Les plans et la lecture par l'IA restent une aide (« Partir des
 * plans », l'écran d'aujourd'hui).
 */
export default async function NouveauDevisPage({
  searchParams,
}: {
  searchParams: Promise<{ projet?: string | string[]; entreprise?: string | string[]; client?: string | string[] }>;
}) {
  const q = await searchParams;
  const projetId = UUID_RE.test(un(q.projet) ?? "") ? un(q.projet)! : null;
  const { supabase } = await requireUser();
  const clientId = UUID_RE.test(un(q.client) ?? "") ? un(q.client)! : null;
  const [choix, lecture, { data: projet }, { data: matches }, { data: fiche }] = await Promise.all([
    getChoix(),
    getLectureEntreprises(),
    projetId
      ? supabase
          .from("projects")
          .select("id, kind, title, description, nature, address, commune, applicant, owner, contracting_authority, architect, raw, project_analyses(summary)")
          .eq("id", projetId)
          .maybeSingle()
      : { data: null },
    projetId ? supabase.from("project_matches").select("company_id, score").eq("project_id", projetId).gte("score", PREFILL_MIN_SCORE).order("score", { ascending: false }) : { data: null },
    clientId ? supabase.from("clients").select("id, name, email, address").eq("id", clientId).maybeSingle() : { data: null },
  ]);
  const actives = lecture.actives;
  const demandee = un(q.entreprise);
  // L'entreprise cochée d'avance : celle du chantier gardé (?entreprise=), sinon celle choisie en haut, sinon la plus concernée
  // par le chantier ; aucune sinon (le patron choisit).
  const cochee =
    [demandee, choix?.id, (matches ?? [])[0]?.company_id].find((id) => id && actives.some((e) => e.id === id)) ?? (actives.length === 1 ? actives[0].id : null);
  const prefill = projet ? quotePrefill(projet, []) : null;
  const architecte = projet?.architect?.replace(/\s+/g, " ").trim() || null;
  const chantier = projet ? projectHeading(projet, "") : null;

  return (
    <div className="flex flex-col gap-3.5 pb-6">
      <EnTeteSousPage
        retour={
          projet
            ? { href: `/chantiers/${projet.id}`, label: chantier || "Chantier", arriere: true }
            : fiche
              ? { href: `/clients/${fiche.id}`, label: fiche.name, arriere: true }
              : { href: "/chantiers?etape=devis", label: "Devis", arriere: true }
        }
        titre="Nouveau devis"
      />
      <div className="px-5 pt-1">
        <h1 className="text-titre">Nouveau devis</h1>
        <p className="mt-1 text-courant text-encre-2">Vous tapez ou dictez vos postes ; vos prix sont proposés pendant la frappe. Les plans sont une aide, pas une obligation.</p>
      </div>
      <FormulaireNouveauDevis
        entreprises={actives.map((e) => ({ id: e.id, nom: e.name, court: nomCourt({ name: e.name, short_name: e.short_name }), material: e.material }))}
        cochee={cochee}
        projet={projet ? { id: projet.id, titre: chantier || "Chantier", commune: projet.commune } : null}
        client={prefill ? { nom: prefill.clientName, adresse: prefill.clientAddress } : null}
        architecte={architecte}
        fiche={fiche ? { id: fiche.id, nom: fiche.name, email: fiche.email ?? "", adresse: fiche.address ?? "" } : null}
      />
    </div>
  );
}
