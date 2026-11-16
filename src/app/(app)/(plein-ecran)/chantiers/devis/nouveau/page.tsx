import type { Metadata } from "next";
import { getChoix, getLectureEntreprises } from "@/companies/choix-serveur";
import { nomCourt } from "@/companies/nom-court";
import { requireUser } from "@/lib/auth";
import { projectHeading } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { X } from "lucide-react";
import { RondLien } from "@/kit/bouton";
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

  const retour = projet
    ? { href: `/chantiers/${projet.id}`, label: chantier || "le chantier" }
    : fiche
      ? { href: `/clients/${fiche.id}`, label: fiche.name }
      : { href: "/chantiers?etape=devis", label: "Devis" };
  // Une feuille, comme dans la maquette validée : elle monte sur un fond voilé, se ferme par ✕ (retour d'où l'on vient). C'est
  // une page à elle (pas un panneau posé sur l'écran d'avant) : le « + » de la coque reste un simple lien.
  return (
    <div className="-mb-6 flex min-h-dvh flex-col bg-(--voile) lg:mb-0 lg:min-h-0 lg:bg-transparent">
      <div aria-hidden className="h-14 shrink-0 lg:hidden" />
      {/* La même feuille que les panneaux de l'application (fond bg-panneau), courte comme la maquette (écran 6) : pour qui, le
          client, le chantier, « Créer le devis ». */}
      <section aria-labelledby="titre-nouveau-devis" className="flex flex-1 flex-col gap-3 rounded-t-panneau bg-panneau pt-2.5 pb-6 shadow-flottante lg:mx-auto lg:w-full lg:max-w-[560px] lg:flex-none lg:rounded-panneau lg:pt-5">
        <span aria-hidden className="mx-auto block h-[5px] w-10 rounded-full bg-filet lg:hidden" />
        <div className="flex items-start justify-between gap-3 pr-3 pl-5">
          <div className="min-w-0 pt-1.5">
            <h1 id="titre-nouveau-devis" className="text-titre-panneau font-bold">
              Nouveau devis
            </h1>
          </div>
          <RondLien href={retour.href} icone={X} label={`Fermer : retour à ${retour.label}`} variante="nu" />
        </div>
        <FormulaireNouveauDevis
          entreprises={actives.map((e) => ({ id: e.id, nom: e.name, court: nomCourt({ name: e.name, short_name: e.short_name }), material: e.material }))}
          cochee={cochee}
          projet={projet ? { id: projet.id, titre: chantier || "Chantier", commune: projet.commune } : null}
          client={prefill ? { nom: prefill.clientName, adresse: prefill.clientAddress } : null}
          architecte={architecte}
          fiche={fiche ? { id: fiche.id, nom: fiche.name, email: fiche.email ?? "", adresse: fiche.address ?? "" } : null}
        />
      </section>
    </div>
  );
}
