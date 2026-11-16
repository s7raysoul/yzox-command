import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

// La migration 20261116250000 (le choix d'une série par entreprise ; le destinataire corrigé à la main) : les formes que le code
// suit (series.ts, bordereau-serveur.ts, destinataire.ts, recipients.ts). Lue dans cette branche une fois fusionnée, sinon dans
// celle de l'agent de la base (lettre-et-offre-base) par git. Ni l'une ni l'autre : le test échoue (il ne se saute jamais).

const CHEMIN = "supabase/migrations/20261116250000_serie_par_entreprise.sql";

function migration(): string {
  if (existsSync(CHEMIN)) return readFileSync(CHEMIN, "utf8");
  try {
    return execFileSync("git", ["show", `lettre-et-offre-base:${CHEMIN}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 16 * 1024 * 1024 });
  } catch {
    assert.fail(`${CHEMIN} introuvable (ni dans cette branche, ni dans lettre-et-offre-base)`);
  }
}

/** Le corps d'une fonction de la migration, de « create function public.<nom>( » à sa fin « $$; ». */
function fonction(sql: string, nom: string): string {
  const debut = sql.indexOf(`create function public.${nom}(`);
  assert.ok(debut >= 0, `fonction ${nom} absente`);
  return sql.slice(debut, sql.indexOf("$$;", debut));
}

test("20261116250000 : dossier_series_choix, un choix par chantier et par entreprise (ce que lireSeriesEtChoix lit)", () => {
  const sql = migration();
  const table = sql.slice(sql.indexOf("create table public.dossier_series_choix ("), sql.indexOf(");", sql.indexOf("create table public.dossier_series_choix (")));
  for (const colonne of [
    "project_id uuid not null references public.projects (id) on delete cascade",
    "company_id uuid not null references public.companies (id) on delete cascade",
    "serie_id uuid not null",
    "choisie_le timestamptz not null default now()",
    "choisie_par uuid references auth.users (id) on delete set null",
    "primary key (project_id, company_id)",
    "foreign key (serie_id, project_id) references public.dossier_series (id, project_id) on delete cascade",
  ]) {
    assert.ok(table.includes(colonne), colonne);
  }
  // Écrite seulement par serie_choisir : un membre ne l'écrit pas directement.
  assert.ok(sql.includes("revoke insert, update, delete, truncate, references, trigger on public.dossier_series_choix from authenticated;"));
});

test("20261116250000 : serie_choisir(p_project, p_company, p_serie) — ses paramètres, ce qu'elle rend, ses refus (ce que choisirLaSerie traduit)", () => {
  const f = fonction(migration(), "serie_choisir");
  assert.ok(f.startsWith("create function public.serie_choisir(p_project uuid, p_company uuid, p_serie uuid)\nreturns jsonb"));
  // p_serie nul : le choix retiré ; sinon posé, avec sa date.
  assert.ok(f.includes("if p_serie is null then"));
  assert.ok(f.includes("return jsonb_build_object('project', p_project, 'company', p_company, 'serie', null, 'retire', found);"));
  assert.ok(f.includes("return jsonb_build_object('project', p_project, 'company', p_company, 'serie', p_serie, 'choisie_le', v_le);"));
  // Les refus : 55000 pour une offre déposée, P0002 pour une série d'un autre chantier (ou une entreprise inconnue), 42501.
  assert.ok(f.includes("raise exception 'L''offre est déposée : son chiffrage ne se relance plus.' using errcode = '55000'"));
  assert.ok(f.includes("raise exception 'série introuvable pour ce chantier' using errcode = 'P0002'"));
  assert.ok(f.includes("raise exception 'chantier ou entreprise introuvable' using errcode = 'P0002'"));
  assert.ok(f.includes("using errcode = '42501'"));
});

test("20261116250000 : dossier_series.choisie et choisie_le disparaissent ; « plus récente » se juge sur le choix de l'entreprise", () => {
  const sql = migration();
  assert.ok(sql.includes("alter table public.dossier_series drop column choisie, drop column choisie_le;"));
  assert.ok(sql.includes("drop trigger dossier_series_choisie_le on public.dossier_series;"));
  // La même règle que etatDuBordereau (bordereau-serveur.ts).
  assert.ok(sql.includes("s2.deposee_le > case when ch.serie_id = se.id then ch.choisie_le else se.deposee_le end"));
  // chiffrage_reserver refuse une autre série que la choisie (reserverChiffrage passe l'empreinte).
  assert.ok(sql.includes("c.project_id = p_project and c.company_id = p_company and s.empreinte <> p_serie_empreinte"));
});

test("20261116250000 : offer_drafts.destinataire_corrige_le — posée à l'heure de la base, un membre ne la remet jamais à vide", () => {
  const sql = migration();
  assert.ok(sql.includes("alter table public.offer_drafts add column destinataire_corrige_le timestamptz;"));
  const f = fonction(sql, "offer_drafts_destinataire_corrige");
  // Un membre (corrigerDestinataire passe par la session) : toute valeur non nulle devient l'heure de la base.
  assert.ok(f.includes("if current_user not in ('authenticated', 'anon') then"));
  assert.ok(f.includes("new.destinataire_corrige_le := now();"));
  // La remettre à vide : refusé (42501).
  assert.ok(f.includes("if new.destinataire_corrige_le is null and old.destinataire_corrige_le is not null then"));
  assert.ok(f.includes("raise exception 'La correction du destinataire ne s''efface pas.' using errcode = '42501';"));
  assert.ok(sql.includes("before insert or update of destinataire_corrige_le on public.offer_drafts"));
});
