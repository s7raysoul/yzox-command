-- Essais de la migration 20261207100000 (« bureaux et personnes, ne plus contacter, annuaire ») sur la base locale, sans rien
-- y laisser : transaction annulée ; comptes, entreprise, chantier, fiches et lettres « [Essai] ». Les vraies fiches sont
-- relevées au début et comparées à la fin.
--   1. La forme : colonnes, contrôles, index, déclencheurs (dont la garde sur trois tables) ; les anciennes signatures
--      d'architecte_ajouter et d'architectes_chercher sont parties, les nouvelles ont leurs droits (rien pour anon).
--   2. La nature d'après le nom : formes juridiques et mots de bureau ; jamais « personne » ; l'existant est cohérent.
--   3. La collecte : nature déduite à la création.
--   4. Ajouter à la main : un bureau, une personne rattachée, une personne seule ; les refus ; l'appel d'avant (huit
--      paramètres) marche toujours.
--   5. Le rattachement en direct : refus (pas un bureau, soi-même, bureau qui devient personne avec des personnes),
--      détacher, bureau supprimé.
--   6. « Ne plus contacter » : date et auteur posés, raison, date non falsifiable, retrait.
--   7. La garde : une adresse marquée ne peut plus être posée comme destinataire (lettre, message commun, relance), en
--      création comme en changement ; une adresse déjà posée reste ; une autre adresse passe ; retirée, la marque ne gêne plus.
--   8. Chercher : filtres nature et « ne plus contacter », champs de plus, pastilles ; l'appel d'avant (six paramètres).
--   9. Le canton : main > annuaire > adresse ; un membre ne se dit pas « annuaire » ; l'annuaire exige sa source, unique.
--  10. Les droits sous les rôles de l'API.
--  11. Les vraies fiches n'ont pas bougé.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/architectes_personnes.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

create function pg_temp.erreur(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$f$;

create temp table t_avant on commit drop as
  select (select count(*) from public.architects) as n,
         (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a) as empreinte;
grant select on t_avant to authenticated, service_role, anon;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c00000-0000-4000-8000-00000000b001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-personnes-1@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5c00000-0000-4000-8000-00000000b002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-personnes-2@exemple.local', '{"full_name":"[Essai] Hors équipe"}');
delete from public.profiles where id = 'e5c00000-0000-4000-8000-00000000b002';

create function pg_temp.membre() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5c00000-0000-4000-8000-00000000b001","role":"authenticated"}', true) $f$;
create function pg_temp.hors_equipe() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5c00000-0000-4000-8000-00000000b002","role":"authenticated"}', true) $f$;
create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.personne() returns void language sql as $f$
  select set_config('request.jwt.claims', '', true) $f$;
create function pg_temp.fiche(k text) returns public.architects language sql as $f$
  select * from public.architects where name_key = k $f$;
create function pg_temp.id(k text) returns uuid language sql as $f$
  select id from public.architects where name_key = k $f$;
grant execute on function pg_temp.erreur(text), pg_temp.membre(), pg_temp.hors_equipe(), pg_temp.serveur(), pg_temp.personne(),
  pg_temp.fiche(text), pg_temp.id(text) to authenticated, service_role, anon;

-- =====================================================================================================================
-- 1. La forme.
do $$
declare
  c text;
begin
  foreach c in array array['nature', 'bureau_id', 'ne_plus_contacter', 'ne_plus_contacter_le', 'ne_plus_contacter_par',
                           'ne_plus_contacter_raison', 'source_nom', 'source_id', 'source_url', 'source_lu_le'] loop
    assert exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'architects' and column_name = c), 'colonne ' || c;
  end loop;
  foreach c in array array['architects_nature_valeur', 'architects_bureau_pas_soi', 'architects_bureau_personne',
                           'architects_ne_plus_contacter_date', 'architects_ne_plus_contacter_vide', 'architects_source_unique',
                           'architects_annuaire_source'] loop
    assert exists (select 1 from pg_constraint where conrelid = 'public.architects'::regclass and conname = c), 'contrôle ' || c;
  end loop;
  assert to_regclass('public.architects_ne_plus_contacter_email_idx') is not null and to_regclass('public.architects_bureau_id_idx') is not null, 'index';
  assert (select count(*) from pg_trigger where not tgisinternal and tgname in ('architects_nature', 'architects_ne_plus_contacter')
          and tgrelid = 'public.architects'::regclass) = 2, 'déclencheurs des fiches';
  assert (select count(*) from pg_trigger where not tgisinternal and tgfoid = 'public.garde_ne_plus_contacter()'::regprocedure
          and tgrelid in ('public.offer_drafts'::regclass, 'public.project_contacts'::regclass, 'public.follow_ups'::regclass)) = 3, 'garde sur trois tables';
  assert to_regprocedure('public.architecte_ajouter(text,text,text,text,text,text,text,text)') is null
     and to_regprocedure('public.architectes_chercher(text,text,text,text,integer,integer)') is null, 'anciennes signatures parties';
  assert (select count(*) from pg_proc where proname in ('architecte_ajouter', 'architectes_chercher') and pronamespace = 'public'::regnamespace) = 2, 'une version de chacune';
  foreach c in array array['public.architecte_ajouter(text,text,text,text,text,text,text,text,text,uuid)',
                           'public.architectes_chercher(text,text,text,text,integer,integer,text,boolean)', 'public.nature_de_nom(text)'] loop
    assert not has_function_privilege('anon', c, 'execute') and has_function_privilege('authenticated', c, 'execute')
       and has_function_privilege('service_role', c, 'execute'), c || ' : droits';
    assert (select proconfig @> array['search_path=""'] and not prosecdef from pg_proc where oid = c::regprocedure), c || ' : invoker, search_path vide';
  end loop;
  foreach c in array array['public.architects_nature()', 'public.architects_ne_plus_contacter()', 'public.garde_ne_plus_contacter()'] loop
    assert not has_function_privilege('authenticated', c, 'execute') and not has_function_privilege('anon', c, 'execute'), c || ' : déclencheur seulement';
  end loop;
  assert (select count(*) from pg_policy where polrelid = 'public.architects'::regclass) = 4, 'règles d''accès inchangées';
  assert not exists (select 1 from public.architects where ne_plus_contacter), 'aucune fiche marquée à la mise en ligne';
end;
$$;

-- =====================================================================================================================
-- 2. La nature d'après le nom.
do $$
begin
  assert public.nature_de_nom('Atelier du Lac Sàrl') = 'bureau' and public.nature_de_nom('Bâtir S.A.') = 'bureau'
     and public.nature_de_nom('Bâtir SA') = 'bureau' and public.nature_de_nom('Dupont & Cie') = 'bureau'
     and public.nature_de_nom('Bauplan GmbH') = 'bureau' and public.nature_de_nom('Plan AG') = 'bureau'
     and public.nature_de_nom('Rossi Sagl') = 'bureau' and public.nature_de_nom('Plan S.à r.l.') = 'bureau', 'formes juridiques';
  assert public.nature_de_nom('Lac Architectes') = 'bureau' and public.nature_de_nom('Binz Architekten') = 'bureau'
     and public.nature_de_nom('P18 architecture') = 'bureau' and public.nature_de_nom('Atelier 404') = 'bureau'
     and public.nature_de_nom('Bureau d''architecture du Bourg') = 'bureau' and public.nature_de_nom('Plan & Partner') = 'bureau', 'mots de bureau';
  assert public.nature_de_nom('Jean Essai') is null, 'un nom de personne : rien';
  assert public.nature_de_nom('Jean Essai architecte') is null, 'singulier « architecte » : rien';
  assert public.nature_de_nom('Commune de Essai') is null, 'une commune : rien';
  assert public.nature_de_nom('Saint-Sauveur Salut') is null and public.nature_de_nom('Agassiz') is null, 'pas de forme dans un mot';
  assert public.nature_de_nom(null) is null and public.nature_de_nom('') is null, 'vide';
  assert not exists (select 1 from public.architects where nature = 'personne'), 'jamais « personne » d''office';
  assert not exists (select 1 from public.architects where nature is distinct from public.nature_de_nom(name)), 'l''existant : la nature du nom';
end;
$$;

-- =====================================================================================================================
-- 3. La collecte (clé de service).
set local role service_role;
select pg_temp.serveur() \g /dev/null
insert into public.architects (name, name_key, address, email) values
  ('[Essai] Atelier Personnes SA', 'essai atelier personnes', 'Rue 1, 1700 Fribourg', 'atelier@essai-personnes.example'),
  ('[Essai] Jean Essai', 'essai jean essai', null, null);
do $$
begin
  assert (pg_temp.fiche('essai atelier personnes')).nature = 'bureau', 'collecte : bureau';
  assert (pg_temp.fiche('essai jean essai')).nature is null, 'collecte : inconnu';
end;
$$;
reset role;

-- =====================================================================================================================
-- 4. Ajouter à la main.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  j jsonb;
  b uuid := pg_temp.id('essai atelier personnes');
begin
  j := public.architecte_ajouter('[Essai] Claire Essai', 'essai claire essai', p_bureau_id => b);
  assert j ->> 'action' = 'cree' and j ->> 'message' = 'Personne ajoutée.' and j -> 'bureau' ->> 'nature' = 'personne'
     and (j -> 'bureau' ->> 'bureau_id')::uuid = b, 'personne rattachée : ' || j::text;
  j := public.architecte_ajouter('[Essai] Paul Essai', 'essai paul essai', 'NE', p_nature => 'personne');
  assert j ->> 'action' = 'cree' and j -> 'bureau' ->> 'nature' = 'personne' and j -> 'bureau' -> 'bureau_id' = 'null'::jsonb
     and j -> 'bureau' ->> 'canton' = 'NE', 'personne seule';
  j := public.architecte_ajouter('[Essai] Ami Sans Forme', 'essai ami sans forme', p_nature => 'Bureau');
  assert j -> 'bureau' ->> 'nature' = 'bureau' and j ->> 'message' = 'Bureau ajouté.', 'bureau dit';
  -- L'appel d'avant, huit paramètres par position : marche toujours (nature du nom).
  j := public.architecte_ajouter('[Essai] Vieux Appel Architectes', 'essai vieux appel architectes', 'VD', null, null, null, null, null);
  assert j ->> 'action' = 'cree' and j -> 'bureau' ->> 'nature' = 'bureau', 'appel d''avant : ' || j::text;
  j := public.architecte_ajouter('[Essai] Sans Rien', 'essai sans rien');
  assert j -> 'bureau' -> 'nature' = 'null'::jsonb, 'sans nature : inconnue';
  -- Doublon : la fiche existante, avec le bon message.
  j := public.architecte_ajouter('[Essai] CLAIRE ESSAI', 'essai claire essai');
  assert j ->> 'action' = 'existe' and j ->> 'message' = 'Cette personne est déjà dans le carnet.', 'doublon personne';
  j := public.architecte_ajouter('[Essai] Atelier Personnes', 'essai atelier personnes');
  assert j ->> 'action' = 'existe' and j ->> 'message' = 'Ce bureau est déjà dans le carnet.', 'doublon bureau';
  -- Les refus.
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] X', 'essai x y', p_nature => 'chose')$q$) like '22023 Nature inconnue%', 'nature inconnue';
  assert pg_temp.erreur(format('select public.architecte_ajouter(%L, %L, p_bureau_id => %L)', '[Essai] X', 'essai x y', pg_temp.id('essai paul essai')))
    = '22023 Le bureau de rattachement doit être une fiche « bureau ».', 'rattachée à une personne';
  assert pg_temp.erreur(format('select public.architecte_ajouter(%L, %L, p_bureau_id => %L)', '[Essai] X', 'essai x y', pg_temp.id('essai jean essai')))
    = '22023 Le bureau de rattachement doit être une fiche « bureau ».', 'rattachée à une fiche inconnue';
  assert pg_temp.erreur(format('select public.architecte_ajouter(%L, %L, p_bureau_id => %L)', '[Essai] X', 'essai x y', gen_random_uuid()))
    = '22023 Le bureau de rattachement doit être une fiche « bureau ».', 'bureau introuvable';
  assert pg_temp.erreur(format('select public.architecte_ajouter(%L, %L, p_nature => %L, p_bureau_id => %L)', '[Essai] X', 'essai x y', 'bureau', pg_temp.id('essai atelier personnes')))
    = '22023 Seule une personne se rattache à un bureau.', 'un bureau rattaché';
  assert pg_temp.fiche('essai x y') is null, 'refus : rien d''écrit';
end;
$$;

-- =====================================================================================================================
-- 5. Le rattachement en direct.
do $$
begin
  assert pg_temp.erreur(format('update public.architects set bureau_id = %L where name_key = %L', pg_temp.id('essai paul essai'), 'essai jean essai'))
    like '22023 Seule une personne%', 'inconnu rattaché';
  update public.architects set nature = 'personne' where name_key = 'essai jean essai';
  assert pg_temp.erreur(format('update public.architects set bureau_id = %L where name_key = %L', pg_temp.id('essai paul essai'), 'essai jean essai'))
    = '22023 Le bureau de rattachement doit être une fiche « bureau ».', 'rattaché à une personne';
  assert pg_temp.erreur(format('update public.architects set bureau_id = id where name_key = %L', 'essai jean essai'))
    = '22023 Le bureau de rattachement doit être une fiche « bureau ».', 'soi-même (le déclencheur répond avant le contrôle architects_bureau_pas_soi)';
  update public.architects set bureau_id = pg_temp.id('essai atelier personnes') where name_key = 'essai jean essai';
  assert pg_temp.erreur(format('update public.architects set nature = %L where name_key = %L', 'personne', 'essai atelier personnes'))
    = '22023 Des personnes sont rattachées à ce bureau : détachez-les d''abord.', 'bureau qui change de nature';
  update public.architects set bureau_id = null where name_key = 'essai jean essai';
end;
$$;

-- =====================================================================================================================
-- 6. « Ne plus contacter », par un membre.
do $$
declare
  a public.architects;
  le timestamptz;
begin
  update public.architects set ne_plus_contacter = true, ne_plus_contacter_raison = '  Demande écrite du bureau  ' where name_key = 'essai atelier personnes';
  a := pg_temp.fiche('essai atelier personnes');
  assert a.ne_plus_contacter and a.ne_plus_contacter_le is not null and a.ne_plus_contacter_par = 'e5c00000-0000-4000-8000-00000000b001'
     and a.ne_plus_contacter_raison = 'Demande écrite du bureau', 'marque posée : ' || row_to_json(a)::text;
  le := a.ne_plus_contacter_le;
  update public.architects set ne_plus_contacter_le = now() - interval '1 year', ne_plus_contacter_par = null, ne_plus_contacter_raison = 'Par téléphone'
    where name_key = 'essai atelier personnes';
  a := pg_temp.fiche('essai atelier personnes');
  assert a.ne_plus_contacter_le = le and a.ne_plus_contacter_par = 'e5c00000-0000-4000-8000-00000000b001'
     and a.ne_plus_contacter_raison = 'Par téléphone', 'date et auteur non falsifiables, raison changée';
  assert pg_temp.erreur(format('update public.architects set ne_plus_contacter_raison = %L where name_key = %L', repeat('r', 301), 'essai atelier personnes'))
    = '22023 La raison est trop longue (300 caractères au maximum).', 'raison trop longue';
  assert pg_temp.erreur($q$update public.architects set ne_plus_contacter_le = now() where name_key = 'essai paul essai'$q$) = '', 'date sans marque : ignorée';
  assert (pg_temp.fiche('essai paul essai')).ne_plus_contacter_le is null, 'date sans marque : vide';
end;
$$;
reset role;

-- =====================================================================================================================
-- 7. La garde (écritures de la base, comme celles de l'application).
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000b0a00', '[Essai] Garde', '[Essai] G', '{9993}', '{FR}', false);
insert into public.projects (id, source, source_ref, kind, canton, title, architect_id) values
  ('e5c00000-0000-4000-8000-0000000b0001', 'fr_fo', '[Essai] GARDE-1', 'enquete', 'FR', '[Essai] Chantier garde', pg_temp.id('essai atelier personnes'));
do $$
declare
  d uuid;
begin
  -- Une lettre, un message commun et une relance à l'adresse marquée : refusés (casse et espaces ignorés).
  assert pg_temp.erreur($q$insert into public.offer_drafts (project_id, company_id, kind, recipient_email)
    values ('e5c00000-0000-4000-8000-0000000b0001', '00000000-0000-4000-8000-0000000b0a00', 'prise_de_contact', ' Atelier@Essai-Personnes.example ')$q$)
    = 'PGRST {"code" : "YZ020", "message" : "Ce destinataire a demandé à ne plus être contacté (fiche d''architecte marquée « ne plus contacter »).", "details" : null, "hint" : null}',
    'lettre refusée (public.refuser : l''API rend le code YZ020, statut 409)';
  assert pg_temp.erreur($q$insert into public.project_contacts (project_id, lead_company_id, company_ids, recipient_email)
    values ('e5c00000-0000-4000-8000-0000000b0001', '00000000-0000-4000-8000-0000000b0a00', '{00000000-0000-4000-8000-0000000b0a00}', 'atelier@essai-personnes.example')$q$)
    like 'PGRST %"YZ020"%', 'message commun refusé';
  -- Une lettre sans destinataire, puis l'adresse posée : refusée ; une autre adresse : acceptée.
  insert into public.offer_drafts (project_id, company_id, kind) values
    ('e5c00000-0000-4000-8000-0000000b0001', '00000000-0000-4000-8000-0000000b0a00', 'prise_de_contact') returning id into d;
  assert pg_temp.erreur(format('update public.offer_drafts set recipient_email = %L where id = %L', 'atelier@essai-personnes.example', d)) like 'PGRST %"YZ020"%', 'adresse posée : refusée';
  update public.offer_drafts set recipient_email = 'autre@essai-personnes.example' where id = d;
  -- Une relance ne s'écrit que sur une lettre partie (follow_ups_lettre_partie).
  update public.offer_drafts set status = 'envoye', sent_at = now(), channel = 'email' where id = d;
  assert pg_temp.erreur(format($q$insert into public.follow_ups (draft_id, reason, subject, body, recipient_email) values (%L, 'sans_reponse', '[Essai]', '[Essai]', %L)$q$,
    d, 'atelier@essai-personnes.example')) like 'PGRST %"YZ020"%', 'relance refusée';
  insert into public.follow_ups (draft_id, reason, subject, body, recipient_email) values (d, 'sans_reponse', '[Essai]', '[Essai]', 'autre@essai-personnes.example');
  -- La marque retirée : l'adresse passe de nouveau ; reposée, une lettre qui la porte déjà n'est pas touchée (seule une
  -- nouvelle pose est refusée), un autre champ de la lettre se modifie.
  update public.architects set ne_plus_contacter = false where name_key = 'essai atelier personnes';
  assert (pg_temp.fiche('essai atelier personnes')).ne_plus_contacter_raison is null and (pg_temp.fiche('essai atelier personnes')).ne_plus_contacter_le is null, 'retrait : tout s''efface';
  update public.offer_drafts set recipient_email = 'atelier@essai-personnes.example' where id = d;
  update public.architects set ne_plus_contacter = true where name_key = 'essai atelier personnes';
  update public.offer_drafts set recipient_name = '[Essai] Atelier', recipient_email = 'ATELIER@essai-personnes.example' where id = d;
  assert (select recipient_name from public.offer_drafts where id = d) = '[Essai] Atelier', 'lettre déjà adressée : modifiable';
end;
$$;

-- =====================================================================================================================
-- 8. Chercher (la marque de l'atelier a été retirée puis reposée sans raison en 7).
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  j jsonb;
  b jsonb;
begin
  update public.architects set bureau_id = pg_temp.id('essai atelier personnes') where name_key = 'essai jean essai';
  j := public.architectes_chercher(p_cle => 'essai', p_tri => 'nom', p_limite => 50);
  assert (j ->> 'total')::integer = 7, 'total : ' || (j ->> 'total');
  select x into b from jsonb_array_elements(j -> 'bureaux') x where x ->> 'name' = '[Essai] Atelier Personnes SA';
  assert b ->> 'nature' = 'bureau' and (b ->> 'personnes')::integer = 2 and (b ->> 'ne_plus_contacter')::boolean
     and b -> 'ne_plus_contacter_raison' = 'null'::jsonb and b ->> 'ne_plus_contacter_le' is not null and b ? 'source_nom', 'bureau : ' || b::text;
  select x into b from jsonb_array_elements(j -> 'bureaux') x where x ->> 'name' = '[Essai] Claire Essai';
  assert b ->> 'nature' = 'personne' and b ->> 'bureau_nom' = '[Essai] Atelier Personnes SA' and b -> 'personnes' = 'null'::jsonb
     and not (b ->> 'ne_plus_contacter')::boolean, 'personne : ' || b::text;
  j := public.architectes_chercher(p_cle => 'essai', p_nature => 'personne');
  assert (j ->> 'total')::integer = 3, 'personnes : ' || (j ->> 'total');
  j := public.architectes_chercher(p_cle => 'essai', p_nature => 'bureau');
  assert (j ->> 'total')::integer = 3, 'bureaux : ' || (j ->> 'total');
  j := public.architectes_chercher(p_cle => 'essai', p_nature => 'inconnue');
  assert (j ->> 'total')::integer = 1, 'inconnues';
  j := public.architectes_chercher(p_cle => 'essai', p_ne_plus_contacter => true);
  assert (j ->> 'total')::integer = 1 and j -> 'bureaux' -> 0 ->> 'name' = '[Essai] Atelier Personnes SA', 'marquées';
  j := public.architectes_chercher(p_cle => 'essai', p_ne_plus_contacter => false, p_nature => 'personne');
  assert (j ->> 'total')::integer = 3 and (select sum((p ->> 'n')::integer) from jsonb_array_elements(j -> 'par_canton') p) = 3,
    'pastilles avec les nouveaux filtres';
  -- L'appel d'avant (six paramètres par position) : même forme de réponse.
  j := public.architectes_chercher(null, 'essai', null, 'nom', 50, 0);
  assert (j ->> 'total')::integer = 7 and j ? 'avec_email' and j ? 'par_canton', 'appel d''avant';
  assert pg_temp.erreur($q$select public.architectes_chercher(p_nature => 'chose')$q$) like '22023 Nature inconnue%', 'nature inconnue';
  assert pg_temp.erreur($q$select public.architectes_chercher(null, null, 'ailleurs')$q$) like '22023 Origine inconnue%', 'origine inconnue';
  assert (public.architectes_chercher(p_origine => 'annuaire') ->> 'total')::integer = 0, 'origine annuaire : permise';
end;
$$;
reset role;

-- =====================================================================================================================
-- 9. Le canton : main > annuaire > adresse ; l'annuaire.
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  a public.architects;
begin
  -- Une fiche « adresse » (FR) reçoit le canton de l'annuaire : il l'emporte, et l'adresse ne le change plus.
  assert (pg_temp.fiche('essai atelier personnes')).canton_source = 'adresse', 'départ : adresse';
  update public.architects set canton = 'BE', canton_source = 'annuaire', source_nom = '[Essai] Registre', source_id = 'CHE-000.000.001'
    where name_key = 'essai atelier personnes';
  a := pg_temp.fiche('essai atelier personnes');
  assert a.canton = 'BE' and a.canton_source = 'annuaire', 'annuaire > adresse';
  update public.architects set address = 'Rue 2, 2000 Neuchâtel' where name_key = 'essai atelier personnes';
  assert (pg_temp.fiche('essai atelier personnes')).canton = 'BE', 'adresse changée : annuaire reste';
  perform public.architectes_canton_recalculer();
  assert (pg_temp.fiche('essai atelier personnes')).canton = 'BE', 'recalcul : annuaire reste';
  update public.architects set canton = 'NE', canton_source = 'adresse' where name_key = 'essai atelier personnes';
  assert (pg_temp.fiche('essai atelier personnes')).canton = 'BE', 'une source « adresse » ne remplace pas l''annuaire';
  -- Une mise à jour de l'annuaire (source inchangée) reste « annuaire ».
  update public.architects set canton = 'SO' where name_key = 'essai atelier personnes';
  assert (pg_temp.fiche('essai atelier personnes')).canton_source = 'annuaire' and (pg_temp.fiche('essai atelier personnes')).canton = 'SO', 'annuaire mis à jour';
  -- Un canton « main » : l'annuaire ne le remplace pas.
  update public.architects set canton = 'VD' where name_key = 'essai paul essai';
  update public.architects set canton = 'NE', canton_source = 'main' where name_key = 'essai paul essai';
  update public.architects set canton = 'GE', canton_source = 'annuaire' where name_key = 'essai paul essai';
  a := pg_temp.fiche('essai paul essai');
  assert a.canton = 'NE' and a.canton_source = 'main', 'main > annuaire : ' || a.canton || ' ' || a.canton_source;
  update public.architects set canton_source = 'annuaire' where name_key = 'essai paul essai';
  assert (pg_temp.fiche('essai paul essai')).canton_source = 'main', 'source seule : ne descend pas';
  -- L'annuaire exige sa source ; une source ne sert qu'une fois.
  assert pg_temp.erreur($q$insert into public.architects (name, name_key, origine) values ('[Essai] Sans Source SA', 'essai sans source', 'annuaire')$q$)
    like '23514 %architects_annuaire_source%', 'annuaire sans source';
  insert into public.architects (name, name_key, origine, canton, canton_source, source_nom, source_id, source_url, source_lu_le)
    values ('[Essai] Registre Un SA', 'essai registre un', 'annuaire', 'FR', 'annuaire', '[Essai] Registre', 'CHE-000.000.002', 'https://essai.example/2', now());
  a := pg_temp.fiche('essai registre un');
  assert a.origine = 'annuaire' and a.canton = 'FR' and a.canton_source = 'annuaire' and a.nature = 'bureau' and a.ajoute_le is null, 'fiche de l''annuaire';
  assert pg_temp.erreur($q$insert into public.architects (name, name_key, origine, source_nom, source_id) values ('[Essai] Registre Deux SA', 'essai registre deux', 'annuaire', '[Essai] Registre', 'CHE-000.000.002')$q$)
    like '23505 %architects_source_unique%', 'source unique';
end;
$$;
reset role;

set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
begin
  -- Un membre ne se dit pas « annuaire ».
  insert into public.architects (name, name_key, canton, canton_source) values ('[Essai] Membre Annuaire', 'essai membre annuaire', 'JU', 'annuaire');
  assert (pg_temp.fiche('essai membre annuaire')).canton_source = 'main' and (pg_temp.fiche('essai membre annuaire')).origine = 'main', 'membre : main';
  update public.architects set canton_source = 'annuaire' where name_key = 'essai membre annuaire';
  assert (pg_temp.fiche('essai membre annuaire')).canton_source = 'main', 'membre : reste main';
  -- Un membre change le canton d'une fiche de l'annuaire : main.
  update public.architects set canton = 'VS' where name_key = 'essai registre un';
  assert (pg_temp.fiche('essai registre un')).canton_source = 'main', 'membre sur fiche annuaire : main';
  assert pg_temp.erreur($q$update public.architects set origine = 'annuaire' where name_key = 'essai paul essai'$q$) like '42501 %', 'origine : membre refusé';
end;
$$;
reset role;

-- =====================================================================================================================
-- 10. Les droits.
set local role anon;
select pg_temp.personne() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.architectes_chercher()$q$) like '42501 %', 'anon : chercher';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Anon', 'essai anon')$q$) like '42501 %', 'anon : ajouter';
  assert pg_temp.erreur($q$select public.nature_de_nom('X SA')$q$) like '42501 %', 'anon : nature';
end;
$$;
reset role;
set local role authenticated;
select pg_temp.hors_equipe() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Intrus', 'essai intrus', p_nature => 'personne')$q$) = '42501 Réservé à l''équipe.', 'hors équipe';
end;
$$;
reset role;

-- =====================================================================================================================
-- 11. Les vraies fiches n'ont pas bougé.
do $$
begin
  assert (select count(*) from public.architects where name not like '[Essai]%') = (select n from t_avant)
     and (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a where name not like '[Essai]%')
       = (select empreinte from t_avant), 'les vraies fiches : même nombre, même empreinte';
end;
$$;

rollback;

\echo 'architectes_personnes : tous les essais passent'
