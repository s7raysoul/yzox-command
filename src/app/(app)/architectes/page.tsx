import { Globe, Search, SearchX, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { localityOf, searchKey } from "@/architects/normalize";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import { inputClass } from "@/components/ui/field";
import { Meta, MetaItem } from "@/components/ui/meta";
import { Panel, listClass } from "@/components/ui/panel";
import { formatCount } from "@/estimates/numbers";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "../page-header";
import { SearchButton } from "./search-button";

export const metadata: Metadata = { title: "Architectes" };

const LIMIT = 200;

// Grand écran : colonnes alignées (bureau, contact, cinq compteurs) ; en dessous, chaque bureau sur une ligne empilée.
const COLUMNS = "xl:grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_repeat(5,auto)] xl:gap-x-6";
const SPAN_ALL = "xl:col-span-7 xl:grid xl:grid-cols-subgrid";

// optional : masqué au téléphone quand il vaut 0 (la plupart des bureaux n'ont encore reçu aucun envoi).
const COUNTERS = [
  { key: "relevant_90d", label: "Pertinents (90 jours)", title: "Projets pertinents ou très pertinents publiés ces 90 derniers jours", optional: false },
  { key: "projects_total", label: "Projets", optional: false },
  { key: "drafts_sent", label: "Envois", optional: true },
  { key: "replies", label: "Réponses", optional: true },
  { key: "won", label: "Gagnés", optional: true },
] as const;

/** Nom de domaine affiché pour un site web (sans « https:// » ni « www. »). */
function siteLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function counterTone(key: (typeof COUNTERS)[number]["key"], value: number) {
  if (value === 0) return "text-muted";
  if (key === "relevant_90d") return "font-semibold text-fg";
  if (key === "won") return "font-medium text-success";
  return "text-fg-2";
}

export default async function ArchitectsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const search = (q ?? "").trim().slice(0, 100);
  // Recherche sur le nom normalisé : sans accents ni forme juridique, donc seulement lettres, chiffres et espaces.
  const key = search ? searchKey(search) : "";
  const { supabase } = await requireUser();

  let query = supabase
    .from("architect_overview")
    .select("id, name, address, email, website, relevant_90d, projects_total, drafts_sent, replies, won", { count: "exact" })
    .order("relevant_90d", { ascending: false })
    .order("projects_total", { ascending: false })
    .order("name")
    .limit(LIMIT);
  if (key) query = query.ilike("name_key", `%${key}%`);
  const [{ data: architects, count }, { count: withEmail }] = await Promise.all([
    query,
    supabase.from("architects").select("id", { count: "exact", head: true }).not("email", "is", null),
  ]);
  const rows = architects ?? [];

  return (
    <div className="space-y-8 lg:space-y-10">
      <PageHeader
        title="Architectes"
        description={
          count != null && count > 0
            ? search
              ? `${formatCount(count)} résultat${count > 1 ? "s" : ""} pour « ${search} ».`
              : `${formatCount(count)} bureau${count > 1 ? "x" : ""}, dont ${formatCount(withEmail ?? 0)} avec e-mail, classés par projets pertinents des 90 derniers jours.`
            : undefined
        }
        actions={<SearchButton />}
      />

      <div className="space-y-4">
        <form role="search" className="flex max-w-xl gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" aria-hidden />
            <input
              name="q"
              type="search"
              defaultValue={search}
              placeholder="Nom du bureau"
              aria-label="Rechercher un bureau par son nom"
              className={cn(inputClass, "pl-10")}
            />
          </div>
          <Button type="submit">Rechercher</Button>
          {search && (
            <ButtonLink href="/architectes" variant="ghost">
              Effacer
            </ButtonLink>
          )}
        </form>

        <Panel flush>
          {rows.length === 0 ? (
            search ? (
              <EmptyState
                icon={<SearchX aria-hidden />}
                title="Aucun bureau ne correspond"
                action={
                  <ButtonLink href="/architectes" size="sm">
                    Voir tous les bureaux
                  </ButtonLink>
                }
              >
                Essayez une partie du nom seulement.
              </EmptyState>
            ) : (
              <EmptyState icon={<Users aria-hidden />} title="Aucun architecte pour le moment">
                Les architectes des avis fribourgeois et neuchâtelois sont ajoutés à chaque collecte.
              </EmptyState>
            )
          ) : (
            <>
              {count != null && count > LIMIT && (
                <p className="border-b border-line px-5 py-3 text-small text-muted lg:px-6">
                  Les {LIMIT} premiers bureaux sur {formatCount(count)}. Cherchez un nom pour trouver les autres.
                </p>
              )}
              <div className={COLUMNS}>
                {/* En-têtes de colonnes (grand écran) : chaque compteur garde aussi son libellé pour les lecteurs d'écran. */}
                <div aria-hidden className={cn("hidden border-b border-line px-6 py-2.5 text-small whitespace-nowrap text-muted", SPAN_ALL)}>
                  <span>Bureau</span>
                  <span>Contact</span>
                  {COUNTERS.map((c) => (
                    <span key={c.key} title={"title" in c ? c.title : undefined} className="text-right">
                      {c.label}
                    </span>
                  ))}
                </div>
                <ul className={cn(listClass, SPAN_ALL)}>
                  {rows.map((a) => {
                    const locality = localityOf(a.address);
                    const website = a.website?.startsWith("http") ? a.website : null;
                    return (
                      <li key={a.id} className={cn("px-5 py-3.5 lg:px-6 xl:items-center", SPAN_ALL)}>
                        <div className="min-w-0">
                          <Link href={`/architectes/${a.id}`} className="line-clamp-2 font-medium text-fg hover:text-accent hover:underline">
                            {a.name}
                          </Link>
                          {locality && (
                            <Meta className="mt-0.5">
                              <MetaItem kind="place">{locality}</MetaItem>
                            </Meta>
                          )}
                        </div>

                        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-small xl:mt-0 xl:flex-col xl:items-start xl:gap-y-0.5">
                          {a.email ? (
                            <MetaItem kind="email" title={a.email}>
                              <a href={`mailto:${a.email}`} className="text-accent hover:underline">
                                {a.email}
                              </a>
                            </MetaItem>
                          ) : (
                            <Badge>E-mail inconnu</Badge>
                          )}
                          {website && (
                            <MetaItem icon={<Globe aria-hidden />} title={website}>
                              <a href={website} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                                {siteLabel(website)}
                              </a>
                            </MetaItem>
                          )}
                        </div>

                        <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-small xl:col-span-5 xl:mt-0 xl:grid xl:grid-cols-subgrid xl:text-[15px]">
                          {COUNTERS.map((c) => {
                            const value = a[c.key] ?? 0;
                            return (
                              <div key={c.key} className={cn("flex items-baseline gap-1.5 xl:block xl:text-right", c.optional && value === 0 && "max-xl:hidden")}>
                                <dt className="text-muted xl:sr-only" title={"title" in c ? c.title : undefined}>
                                  {c.label}
                                </dt>
                                <dd className={cn("tabular-nums", counterTone(c.key, value))}>{formatCount(value)}</dd>
                              </div>
                            );
                          })}
                        </dl>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </>
          )}
        </Panel>
      </div>

      <footer className="space-y-1 text-small text-muted">
        <p>
          Les e-mails sont cherchés par l&apos;IA uniquement sur le site du bureau ou dans un annuaire professionnel, et vérifiés sur la page
          source.
        </p>
        <p>Deux bureaux au nom identique dans des localités différentes partagent une fiche : corrigez-la au besoin.</p>
      </footer>
    </div>
  );
}
