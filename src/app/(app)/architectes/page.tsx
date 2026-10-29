import Link from "next/link";
import { localityOf, searchKey } from "@/architects/normalize";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "../page-header";
import { SearchButton } from "./search-button";

const LIMIT = 200;

/** Nom de domaine affiché pour un site web (sans « https:// » ni « www. »). */
function siteLabel(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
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
    <div className="space-y-6">
      <PageHeader
        eyebrow="Carnet"
        title="Architectes"
        description={
          count != null && count > 0
            ? search
              ? `${count} résultat${count > 1 ? "s" : ""}`
              : `${count} bureau${count > 1 ? "x" : ""} · ${withEmail ?? 0} avec e-mail · classés par projets pertinents des 90 derniers jours`
            : undefined
        }
      >
        <SearchButton />
      </PageHeader>

      <form role="search" className="flex max-w-md gap-2">
        <input
          name="q"
          type="search"
          defaultValue={search}
          placeholder="Nom du bureau"
          aria-label="Chercher un bureau"
          className="min-w-0 flex-1 rounded-lg border border-line-strong bg-surface px-3 py-2 text-sm text-fg focus:border-accent focus:ring-2 focus:ring-accent/30 focus:outline-none"
        />
        <button type="submit" className="rounded-lg border border-line-strong bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2">
          Chercher
        </button>
      </form>

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-surface p-8 text-center">
          <p className="font-medium text-fg-2">{search ? "Aucun bureau ne correspond" : "Carnet vide"}</p>
          <p className="mt-1 text-sm text-muted">
            {search
              ? "Essayez une partie du nom seulement."
              : "Les architectes des avis fribourgeois et neuchâtelois sont ajoutés à chaque collecte."}
          </p>
        </div>
      ) : (
        <section className="min-w-0 rounded-2xl border border-line bg-surface">
          {count != null && count > LIMIT && (
            <p className="border-b border-line px-5 py-3 text-sm text-muted">Les {LIMIT} premiers sur {count}.</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs whitespace-nowrap text-muted">
                  <th className="py-2.5 pr-3 pl-5 font-medium">Bureau</th>
                  <th className="px-2 py-2.5 font-medium">E-mail</th>
                  <th className="px-2 py-2.5 font-medium">Site web</th>
                  <th className="px-2 py-2.5 text-right font-medium" title="Projets pertinents ou très pertinents publiés ces 90 derniers jours">
                    Pertinents 90 j
                  </th>
                  <th className="px-2 py-2.5 text-right font-medium">Projets</th>
                  <th className="px-2 py-2.5 text-right font-medium">Envois</th>
                  <th className="px-2 py-2.5 text-right font-medium">Réponses</th>
                  <th className="py-2.5 pr-5 pl-2 text-right font-medium">Gagnés</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums">
                {rows.map((a) => (
                  <tr key={a.id} className="align-top">
                    <th scope="row" className="max-w-72 py-2.5 pr-3 pl-5 text-left font-normal">
                      <Link href={`/architectes/${a.id}`} className="line-clamp-2 font-medium hover:text-accent hover:underline">
                        {a.name}
                      </Link>
                      {localityOf(a.address) && <span className="block truncate text-xs text-muted">{localityOf(a.address)}</span>}
                    </th>
                    <td className="max-w-60 px-2 py-2.5">
                      {a.email ? (
                        <a href={`mailto:${a.email}`} className="block truncate text-accent hover:underline">
                          {a.email}
                        </a>
                      ) : (
                        <span className="text-faint">inconnu</span>
                      )}
                    </td>
                    <td className="max-w-48 px-2 py-2.5">
                      {a.website?.startsWith("http") ? (
                        <a href={a.website} target="_blank" rel="noreferrer" className="block truncate text-accent hover:underline">
                          {siteLabel(a.website)}
                        </a>
                      ) : (
                        <span className="text-faint">—</span>
                      )}
                    </td>
                    <td className={`px-2 py-2.5 text-right ${a.relevant_90d ? "font-semibold" : "text-muted"}`}>{a.relevant_90d ?? 0}</td>
                    <td className="px-2 py-2.5 text-right text-fg-2">{a.projects_total ?? 0}</td>
                    <td className="px-2 py-2.5 text-right text-fg-2">{a.drafts_sent ?? 0}</td>
                    <td className="px-2 py-2.5 text-right text-fg-2">{a.replies ?? 0}</td>
                    <td className={`py-2.5 pr-5 pl-2 text-right ${a.won ? "font-medium text-success" : "text-fg-2"}`}>{a.won ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="text-xs text-muted">
        Les e-mails sont cherchés par l&apos;IA uniquement sur le site du bureau ou dans un annuaire professionnel, et vérifiés sur la page
        source. Deux bureaux au nom identique dans des localités différentes partagent une fiche : corrigez-la au besoin.
      </p>
    </div>
  );
}
