-- Essai du parcours réel du lot 11 (gestes par entreprise, une lettre par entreprise), sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprises, compte et chantier « [Essai] », identifiants en e11b7000-, code de métier 7777.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/gestes_par_entreprise.sql
\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e11b7000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-lot11@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e11b7000-0000-4000-8000-00000000a001';

insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('e11b7000-0000-4000-8000-0000000000a0', '[Essai] A', '{7777}', '{VD}', true),
  ('e11b7000-0000-4000-8000-0000000000b0', '[Essai] B', '{7777}', '{VD}', true);

insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end)
values ('e11b7000-0000-4000-8000-000000000001', 'vd_camac', '[Essai] lot 11', 'enquete', 'VD', 'Vevey', '[Essai] parcours lot 11',
  'Bureau Essai SA', (now() at time zone 'Europe/Zurich')::date + 20);
insert into public.project_analyses (project_id, summary, size, trades, model)
values ('e11b7000-0000-4000-8000-000000000001', '[Essai]', 'petit', '[{"cfc": "7777", "confidence": "haute"}]', '[Essai]');

create function pg_temp.etape(p uuid, sel uuid[]) returns text language sql as $f$
  select coalesce(r.etape, r.hors_rail) from public.chantiers_rail(sel) r where r.project_id = p
$f$;
create function pg_temp.listes(p uuid, sel uuid[]) returns text[] language sql as $f$
  select r.listes from public.chantiers_rail(sel) r where r.project_id = p
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e11b7000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

do $$
declare
  a constant uuid := 'e11b7000-0000-4000-8000-0000000000a0';
  b constant uuid := 'e11b7000-0000-4000-8000-0000000000b0';
  p constant uuid := 'e11b7000-0000-4000-8000-000000000001';
  g jsonb;
  g2 jsonb;
  u jsonb;
begin
  assert pg_temp.etape(p, array[a]) = 'nouveau' and pg_temp.etape(p, array[b]) = 'nouveau', 'départ : Nouveau pour A et B';

  -- 1. « Garder » avec A choisie en haut : tri_decider pour A seule (ce que fait keepProject).
  g := public.tri_decider(p, array[a], 'garder');
  assert pg_temp.etape(p, array[a]) = 'garde', 'gardé pour A';
  assert pg_temp.etape(p, array[b]) = 'nouveau' and 'a_trier' = any (pg_temp.listes(p, array[b])), 'B : encore à trier, dans chantiers_rail';
  -- Lot 13 (Nouveau sans seuil) : avec toutes, encore à trier pour B et pour toute autre entreprise active qui n'a rien
  -- décidé (les vraies aussi) ; jamais pour A.
  assert (select encore_a_trier_pour @> array[b] and not (a = any (encore_a_trier_pour)) from public.chantiers_rail() r where r.project_id = p),
    'Toutes : encore à trier pour B';
  -- Ce que la lettre de A vérifie avant de s'enregistrer (gardePourEntreprise) : gardé pour A, pas pour B.
  assert (select decision from public.project_company_triage where project_id = p and company_id = a) = 'garder', 'ligne de A';
  assert not exists (select 1 from public.project_company_triage where project_id = p and company_id = b), 'rien pour B';

  -- La lettre de A (ce que la rédaction crée, à son nom) ; puis B garde : la lettre de A ne bouge pas.
  insert into public.offer_drafts (id, project_id, company_id, kind, status, content)
  values ('e11b7000-0000-4000-8000-0000000000d1', p, a, 'prise_de_contact', 'brouillon', '{"email_subject":"[Essai]","email_body":"[Essai]"}');
  g2 := public.tri_decider(p, array[b], 'garder');
  assert pg_temp.etape(p, array[b]) = 'garde', 'gardé pour B';
  assert (select status from public.offer_drafts where id = 'e11b7000-0000-4000-8000-0000000000d1') = 'brouillon', 'la lettre de A reste';
  assert not exists (select 1 from public.project_contacts where project_id = p), 'aucun message commun';

  -- 2. « Annuler » le geste de B (par son identifiant) : B redevient à trier, A reste gardée avec sa lettre.
  u := public.tri_annuler_geste((g2 ->> 'geste')::uuid);
  assert (u ->> 'n')::int = 1, 'un geste défait';
  assert pg_temp.etape(p, array[b]) = 'nouveau' and pg_temp.etape(p, array[a]) = 'garde', 'B à trier, A gardée';

  -- 3. Écarter pour A seule (avec A choisie) : sa lettre est mise de côté ; B reste à trier.
  g := public.tri_decider(p, array[a], 'ecarter', 'trop_loin');
  assert (select status from public.offer_drafts where id = 'e11b7000-0000-4000-8000-0000000000d1') = 'ignore', 'lettre de A mise de côté';
  assert pg_temp.etape(p, array[a]) = 'ecarte' and pg_temp.etape(p, array[b]) = 'nouveau', 'écarté pour A, à trier pour B';
  -- « Annuler » : A gardée de nouveau (décision d'avant), sa lettre revient.
  perform public.tri_annuler_geste((g ->> 'geste')::uuid);
  assert pg_temp.etape(p, array[a]) = 'garde', 'A de nouveau gardée';
  assert (select status from public.offer_drafts where id = 'e11b7000-0000-4000-8000-0000000000d1') = 'brouillon', 'lettre de A revenue';

  -- 4. « Toutes » : écarter pour tout le groupe (A et B), puis annuler.
  g := public.tri_decider(p, array[a, b], 'ecarter', 'carnet_plein');
  -- Lot 13 : « tout le groupe » de l'essai (A et B) ; avec toutes, les vraies entreprises l'ont encore à trier.
  assert pg_temp.etape(p, array[a, b]) = 'ecarte', 'écarté pour tout le groupe';
  perform public.tri_annuler_geste((g ->> 'geste')::uuid);
  assert pg_temp.etape(p, array[a]) = 'garde' and pg_temp.etape(p, array[b]) = 'nouveau', 'retour exact';

  -- 5. Remettre à trier pour A : sa lettre supprimée, puis son geste défait (le premier « Garder ») : de nouveau à trier.
  delete from public.offer_drafts where id = 'e11b7000-0000-4000-8000-0000000000d1';
  perform public.tri_annuler_geste((select geste from public.project_company_triage where project_id = p and company_id = a));
  assert pg_temp.etape(p, array[a]) = 'nouveau' and pg_temp.etape(p, array[b]) = 'nouveau', 'de nouveau à trier pour A et B';
  assert not exists (select 1 from public.project_company_triage where project_id = p), 'plus aucune décision';
  assert not exists (select 1 from public.project_triage where project_id = p), 'plus de résumé';
end;
$$;

reset role;
rollback;
\echo 'parcours du lot 11 : tous les essais passent'
