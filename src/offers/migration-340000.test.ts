import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// La migration 20261117340000 (corrections de la relecture finale du lot 4) : les formes que le code suit (depart.ts,
// courrier-pdf.ts, relance-postale-serveur.ts, bordereau-serveur.ts, series.ts). Lue dans cette branche : sans elle, le test
// échoue (il ne se saute jamais).

const sql = () => readFileSync("supabase/migrations/20261117340000_relecture_lot_4.sql", "utf8");
function fonction(nom: string): string {
  const s = sql();
  const debut = s.search(new RegExp(`create (or replace )?function public\\.${nom}\\(`, "i"));
  assert.ok(debut >= 0, `fonction ${nom} absente`);
  return s.slice(debut, s.indexOf("$", s.indexOf("end;", debut)));
}

test("20261117340000 : ce qui part reste comme il est parti — depart_appel, depart_politesse, la date d'impression", () => {
  const s = sql();
  for (const c of ["add column depart_appel text,", "add column depart_politesse text,", "add column lettre_imprimee_le timestamptz,", "add column depart_date_lettre date;"]) assert.ok(s.includes(c), c);
  const garde = fonction("offer_drafts_depart_garde");
  // Écrites dans la même écriture que le départ (le code), figées ensuite ; la date : la dernière impression par la poste.
  assert.ok(garde.includes("raise exception 'Cette lettre est partie : sa mise en page et sa date ne changent plus.' using errcode = '55000';"));
  assert.ok(garde.includes("(coalesce(case when new.channel = 'courrier' then new.lettre_imprimee_le end, new.sent_at, now()) at time zone 'Europe/Zurich')::date"));
  assert.ok(garde.includes("raise exception 'L''impression d''une lettre se note par lettre_imprimee.' using errcode = '42501';"));
  const imprimee = fonction("lettre_imprimee");
  assert.ok(imprimee.startsWith("create function public.lettre_imprimee(p_draft uuid)"));
  assert.ok(imprimee.includes("'date_lettre', v_d.depart_date_lettre"), "partie : la date figée");
});

test("20261117340000 : la deuxième lettre — formules à l'impression, « postée » exige l'impression, annulée d'office, suppression gardée", () => {
  const s = sql();
  assert.ok(s.includes("add column formule_appel text,") && s.includes("add column formule_politesse text,"));
  assert.ok(s.includes("add constraint relances_postales_statut_check check (statut in ('preparation', 'postee', 'annulee'))"));
  assert.ok(fonction("relance_postale_imprimee").startsWith("create function public.relance_postale_imprimee(p_relance uuid, p_appel text default null, p_politesse text default null)"));
  assert.ok(fonction("relance_postale_postee").includes("raise exception 'Imprimez-la d''abord : le texte a changé depuis l''impression.' using errcode = '55000';"));
  const annulee = fonction("offer_drafts_relance_annulee");
  assert.ok(annulee.includes("if new.outcome in ('gagne', 'perdu') and new.outcome is distinct from old.outcome then"));
  assert.ok(annulee.includes("set statut = 'annulee', annulee_le = now(), annulee_raison = 'suivi_termine'"));
  assert.ok(fonction("offer_drafts_relance_garde").includes("raise exception 'Cette lettre porte une deuxième lettre postée : elle ne se supprime pas.' using errcode = '55000';"));
  assert.ok(s.includes("raise exception 'Cette relance est annulée : le suivi de la lettre est terminé.' using errcode = '55000';"));
});

test("20261117340000 : la version du chiffrage pour le bordereau ; les séries par entreprise", () => {
  const s = sql();
  assert.ok(s.includes("add column version integer not null default 1 check (version >= 1),"));
  assert.ok(fonction("bordereau_telecharge").startsWith("create function public.bordereau_telecharge(p_estimate uuid, p_prix integer, p_version integer default null)"));
  assert.ok(s.includes("alter table public.dossier_series add column company_id uuid references public.companies (id) on delete cascade;"));
  // serie_choisir : une série d'une autre entreprise n'existe pas pour celle-ci (seriesPour suit la même règle).
  assert.ok(fonction("serie_choisir").includes("and (s.company_id is null or s.company_id = p_company)"));
});
