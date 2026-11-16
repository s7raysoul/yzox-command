-- Essais de la migration 20261117100000 (l'adresse des liens de devis, par entreprise) sur la base locale, sans rien y
-- laisser : transaction annulée. Trois entreprises et un compte « [Essai] ». Les anciens domaines vérifiés
-- (company_quote_domains_anciens) sont essayés à part, sur l'entreprise E.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/adresse_des_devis.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ae0000-0000-4000-8000-00000000fd01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-adresse-devis@exemple.local', '{"full_name":"[Essai] Administrateur"}');
-- Un administrateur : depuis 20261117120000, seul un administrateur règle le domaine des devis (le membre refusé :
-- supabase/tests/adresse_des_devis_admin.sql). La date reste au serveur, même pour lui.
update public.profiles set role = 'admin' where id = 'e5ae0000-0000-4000-8000-00000000fd01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000fda0', '[Essai] Adresse A', '[Essai] A', '{9991}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000fdb0', '[Essai] Adresse B', '[Essai] B', '{9991}', '{VD}', true);

-- Écrire un domaine et dire l'erreur obtenue (vide si acceptée).
create function pg_temp.essai(d text) returns text language plpgsql as $f$
begin
  update public.companies set quote_domain = d where id = '00000000-0000-4000-8000-00000000fda0';
  return '';
exception when others then
  return sqlstate || ' ' || coalesce((regexp_match(sqlerrm, 'constraint "([^"]+)"'))[1], sqlerrm);
end;
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- Formats acceptés, formats refusés, noms réservés (un membre, par la règle d'accès de companies).
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000fda0';
  d text;
  r text;
begin
  foreach d in array array['devis.fs-carrelage.ch', 'fs-carrelage.ch', 'a.b.c.d.exemple.ch', 'devis2.exemple.ch',
                           'xn--chauffage-lmb.ch', 'devis.xn--bcher-kva.ch', 'xn--80ak6aa92e.xn--p1ai',
                           'devis.xn--fs-pltrerie-b7a.xn--wgbh1c', '1er.exemple.swiss', 'a.co', 'devis.erigo.com', 'erigo.ch.exemple.ch',
                           'netlify.app.exemple.ch', repeat('a', 63) || '.ch',
                           repeat(repeat('a', 63) || '.', 3) || repeat('b', 61)] loop
    r := pg_temp.essai(d);
    assert r = '', format('accepté %s (%s caractères) : %s', d, char_length(d), r);
    assert (select quote_domain = d from public.companies where id = a), format('écrit tel quel : %s', d);
  end loop;
  foreach d in array array['https://devis.exemple.ch', 'devis.exemple.ch/', 'devis.exemple.ch/devis', 'devis.exemple.ch:443',
                           'Devis.Exemple.ch', 'DEVIS.EXEMPLE.CH', ' devis.exemple.ch', 'devis.exemple.ch ', 'devis exemple.ch',
                           'devis.exemple.ch.', '.exemple.ch', 'devis..exemple.ch', 'exemple', '-devis.exemple.ch',
                           'devis-.exemple.ch', 'devis.exemple.c', 'devis.exemple.-ch', 'devis.exemple.ch-', 'devis_1.exemple.ch',
                           'dévis.exemple.ch', '192.168.1.10', '10.0.0.1', 'devis.exemple.123', '*.exemple.ch',
                           'devis@exemple.ch', repeat('a', 64) || '.ch',
                           repeat(repeat('a', 63) || '.', 3) || repeat('b', 62)] loop
    r := pg_temp.essai(d);
    assert r = '23514 companies_quote_domain_format_check', format('refusé %s (%s caractères) : %s', d, char_length(d), r);
  end loop;
  foreach d in array array['localhost', 'devis.localhost', 'netlify.app', 'yzox-command.netlify.app',
                           'deploy-preview-12--yzox-command.netlify.app', 'erigo.ch', 'devis.erigo.ch', 'app.devis.erigo.ch',
                           -- Casse et point final : refusés par le format, avant la réserve (la base ne normalise pas).
                           'ERIGO.ch', 'Erigo.CH', 'erigo.ch.', 'devis.erigo.ch.', 'Devis.Erigo.ch', 'LOCALHOST', 'localhost.',
                           'Localhost', 'YZOX-COMMAND.NETLIFY.APP', 'yzox-command.netlify.app.', 'Netlify.App', ' erigo.ch'] loop
    r := pg_temp.essai(d);
    assert r in ('23514 companies_quote_domain_reserve_check', '23514 companies_quote_domain_format_check'),
      format('réservé %s : %s', d, r);
  end loop;
  foreach d in array array['ERIGO.ch', 'Erigo.CH', 'erigo.ch.', 'devis.erigo.ch.', 'LOCALHOST', 'localhost.',
                           'YZOX-COMMAND.NETLIFY.APP', 'yzox-command.netlify.app.'] loop
    assert pg_temp.essai(d) = '23514 companies_quote_domain_format_check', format('casse ou point final %s : format', d);
  end loop;
  -- localhost (sans point) tombe sur le format ; tous les autres noms réservés, sur la réserve.
  assert pg_temp.essai('devis.erigo.ch') = '23514 companies_quote_domain_reserve_check', 'devis.erigo.ch : réserve';
  assert pg_temp.essai('yzox-command.netlify.app') = '23514 companies_quote_domain_reserve_check', 'netlify : réserve';
  -- Vide, ou que des blancs : nul.
  foreach d in array array['', '   ', E'\t', E' \n '] loop
    assert pg_temp.essai(d) = '', format('vide %L accepté', d);
    assert (select quote_domain is null from public.companies where id = a), format('vide %L : nul', d);
  end loop;
end;
$$;

-- =====================================================================================================================
-- Unicité : un domaine pour une seule entreprise ; plusieurs entreprises sans domaine.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000fda0';
  b constant uuid := '00000000-0000-4000-8000-00000000fdb0';
begin
  assert (select count(*) from public.companies where id in (a, b) and quote_domain is null) = 2, 'deux sans domaine';
  update public.companies set quote_domain = 'devis.exemple-a.ch' where id = a;
  begin
    update public.companies set quote_domain = 'devis.exemple-a.ch' where id = b;
    raise exception 'le même domaine pour deux entreprises est passé';
  exception when unique_violation then
    assert sqlerrm like '%companies_quote_domain_key%', sqlerrm;
  end;
  update public.companies set quote_domain = 'devis.exemple-b.ch' where id = b;
  assert (select quote_domain from public.companies where id = b) = 'devis.exemple-b.ch', 'B a le sien';
end;
$$;

-- =====================================================================================================================
-- Un membre ne pose jamais la date de vérification, ni seule, ni avec le domaine, ni à la création.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000fda0';
begin
  begin
    update public.companies set quote_domain_verified_at = now() where id = a;
    raise exception 'un membre a posé la date';
  exception when insufficient_privilege then
    assert sqlerrm = 'La vérification du domaine des devis se fait par le serveur.', sqlerrm;
  end;
  begin
    update public.companies set quote_domain = 'devis.autre-a.ch', quote_domain_verified_at = now() where id = a;
    raise exception 'un membre a posé la date avec le domaine';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.companies (name, cfc_codes, cantons, quote_domain, quote_domain_verified_at)
    values ('[Essai] Adresse C', '{9991}', '{VD}', 'devis.exemple-c.ch', now());
    raise exception 'un membre a créé une entreprise vérifiée';
  exception when insufficient_privilege then null;
  end;
  -- Créer une entreprise avec un domaine (sans date) : permis.
  insert into public.companies (name, cfc_codes, cantons, quote_domain)
  values ('[Essai] Adresse C', '{9991}', '{VD}', 'devis.exemple-c.ch');
  assert (select quote_domain_verified_at is null from public.companies where quote_domain = 'devis.exemple-c.ch'), 'C sans date';
  assert (select quote_domain = 'devis.exemple-a.ch' and quote_domain_verified_at is null from public.companies where id = a), 'A inchangée';
end;
$$;

-- =====================================================================================================================
-- Le serveur (clé de service) pose la date ; même requête domaine + date : la date repart à nul.
reset role;
set local role service_role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000fda0';
begin
  update public.companies set quote_domain_verified_at = '2026-11-17T09:00:00Z' where id = a;
  assert (select quote_domain_verified_at = '2026-11-17T09:00:00Z' from public.companies where id = a), 'serveur : posée';
  update public.companies set quote_domain = 'devis.nouveau-a.ch', quote_domain_verified_at = '2026-11-17T10:00:00Z' where id = a;
  assert (select quote_domain_verified_at is null from public.companies where id = a), 'serveur : domaine changé, date nulle';
  update public.companies set quote_domain_verified_at = '2026-11-17T11:00:00Z' where id = a;
  -- Créer une entreprise déjà vérifiée par l'API : non, elle naît sans date.
  insert into public.companies (name, cfc_codes, cantons, quote_domain, quote_domain_verified_at)
  values ('[Essai] Adresse D', '{9991}', '{VD}', 'devis.exemple-d.ch', now());
  assert (select quote_domain_verified_at is null from public.companies where quote_domain = 'devis.exemple-d.ch'), 'D sans date';
  -- Une date sans domaine : refusée.
  begin
    update public.companies set quote_domain = null where quote_domain = 'devis.exemple-d.ch';
    update public.companies set quote_domain_verified_at = now() where quote_domain is null and name = '[Essai] Adresse D';
    raise exception 'une date sans domaine est passée';
  exception when check_violation then
    assert sqlerrm like '%companies_quote_domain_verified_at_check%', sqlerrm;
  end;
end;
$$;

-- =====================================================================================================================
-- Le membre change le domaine : la date s'efface ; il réécrit le même domaine : elle reste ; il peut l'effacer.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000fda0';
begin
  assert (select quote_domain_verified_at = '2026-11-17T11:00:00Z' from public.companies where id = a), 'A vérifiée';
  -- La carte de l'entreprise renvoie toute sa ligne : même domaine, même date, un autre champ change.
  update public.companies set quote_domain = 'devis.nouveau-a.ch', quote_domain_verified_at = '2026-11-17T11:00:00Z',
    phone = '[Essai] 021 000 00 00' where id = a;
  assert (select quote_domain_verified_at = '2026-11-17T11:00:00Z' from public.companies where id = a), 'même domaine : la date reste';
  update public.companies set phone = null where id = a;
  assert (select quote_domain_verified_at = '2026-11-17T11:00:00Z' from public.companies where id = a), 'autre champ : la date reste';
  -- La même date pour un autre domaine : la date s'efface quand même.
  update public.companies set quote_domain = 'devis.encore-a.ch', quote_domain_verified_at = '2026-11-17T11:00:00Z' where id = a;
  assert (select quote_domain_verified_at is null from public.companies where id = a), 'membre : domaine changé, date nulle';
  reset role;
  update public.companies set quote_domain_verified_at = '2026-11-17T12:00:00Z' where id = a;
  set local role authenticated;
  -- Retirer le domaine (vide) : le domaine et la date partent.
  update public.companies set quote_domain = '  ' where id = a;
  assert (select quote_domain is null and quote_domain_verified_at is null from public.companies where id = a), 'domaine retiré';
  reset role;
  update public.companies set quote_domain = 'devis.encore-a.ch' where id = a;
  update public.companies set quote_domain_verified_at = '2026-11-17T13:00:00Z' where id = a;
  set local role authenticated;
  -- Effacer la seule date : permis (la vérification se refera).
  update public.companies set quote_domain_verified_at = null where id = a;
  assert (select quote_domain = 'devis.encore-a.ch' and quote_domain_verified_at is null from public.companies where id = a), 'date effacée';
end;
$$;

-- =====================================================================================================================
-- Les anciens domaines vérifiés (company_quote_domains_anciens) : E change, retire, reprend ses domaines ; F ne peut
-- pas prendre ceux d'E. Les dates : T1 < T2 < T3.
reset role;
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000fde0', '[Essai] Adresse E', '[Essai] E', '{9991}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000fdf0', '[Essai] Adresse F', '[Essai] F', '{9991}', '{VD}', true);
create function pg_temp.ancien(d text) returns text language sql security definer as $f$
  select coalesce((select a.company_id::text || ' ' || to_char(a.verifie_le at time zone 'UTC', 'HH24:MI')
                   from public.company_quote_domains_anciens a where a.domaine = d), 'aucun')
$f$;
create function pg_temp.erreur(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$f$;
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000fde0';
  f constant uuid := '00000000-0000-4000-8000-00000000fdf0';
  r text;
begin
  -- Un domaine jamais vérifié qui change : rien à garder.
  update public.companies set quote_domain = 'devis.essai-e.ch' where id = e;
  update public.companies set quote_domain = 'devis.essai-e1.ch' where id = e;
  assert pg_temp.ancien('devis.essai-e.ch') = 'aucun', 'non vérifié : rien gardé';
  update public.companies set quote_domain = 'devis.essai-e.ch' where id = e;
  -- Vérifié (T1) puis changé : l'ancien domaine est gardé avec sa date.
  set local role service_role;
  update public.companies set quote_domain_verified_at = '2026-11-17T08:00:00Z' where id = e;
  reset role;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000fde0';
  f constant uuid := '00000000-0000-4000-8000-00000000fdf0';
  r text;
begin
  update public.companies set quote_domain = 'devis.essai-e2.ch' where id = e;
  assert pg_temp.ancien('devis.essai-e.ch') = e::text || ' 08:00', format('changé : gardé (%s)', pg_temp.ancien('devis.essai-e.ch'));
  -- Un membre ne lit ni n'écrit la table.
  r := pg_temp.erreur('select count(*) from public.company_quote_domains_anciens');
  assert r like '42501 %', format('membre lit : %s', r);
  r := pg_temp.erreur($q$delete from public.company_quote_domains_anciens$q$);
  assert r like '42501 %', format('membre efface : %s', r);
  r := pg_temp.erreur($q$insert into public.company_quote_domains_anciens (domaine, company_id, verifie_le)
                         values ('devis.pirate.ch', '00000000-0000-4000-8000-00000000fdf0', now())$q$);
  assert r like '42501 %', format('membre écrit : %s', r);
  -- F (un membre) ne prend pas l'ancien domaine d'E, ni en changeant, ni à la création.
  r := pg_temp.erreur($q$update public.companies set quote_domain = 'devis.essai-e.ch' where id = '00000000-0000-4000-8000-00000000fdf0'$q$);
  assert r = '23505 Ce domaine des devis a déjà servi à une autre entreprise.', format('F prend l''ancien d''E : %s', r);
  r := pg_temp.erreur($q$insert into public.companies (name, cfc_codes, cantons, quote_domain)
                         values ('[Essai] Adresse G', '{9991}', '{VD}', 'devis.essai-e.ch')$q$);
  assert r = '23505 Ce domaine des devis a déjà servi à une autre entreprise.', format('G naît avec l''ancien d''E : %s', r);
  -- Le nom de la règle est rendu à l'API (le code traduit par le code 23505).
  begin
    update public.companies set quote_domain = 'devis.essai-e.ch' where id = f;
  exception when unique_violation then
    declare c text;
    begin
      get stacked diagnostics c = constraint_name;
      assert c = 'company_quote_domains_anciens_pkey', format('règle : %s', c);
    end;
  end;
  -- Le domaine courant non vérifié d'E reste libre pour personne d'autre (index unique), comme avant.
  r := pg_temp.erreur($q$update public.companies set quote_domain = 'devis.essai-e2.ch' where id = '00000000-0000-4000-8000-00000000fdf0'$q$);
  assert r like '23505 %companies_quote_domain_key%', format('F prend le courant d''E : %s', r);
end;
$$;
reset role;
set local role service_role;
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000fde0';
  f constant uuid := '00000000-0000-4000-8000-00000000fdf0';
  r text;
begin
  -- retire_le : l'heure du changement (le serveur lit la table).
  assert (select retire_le = now() from public.company_quote_domains_anciens where domaine = 'devis.essai-e.ch'), 'retire_le';
  -- Le serveur non plus ne donne pas l'ancien domaine d'E à F.
  r := pg_temp.erreur($q$update public.companies set quote_domain = 'devis.essai-e.ch', quote_domain_verified_at = now()
                         where id = '00000000-0000-4000-8000-00000000fdf0'$q$);
  assert r = '23505 Ce domaine des devis a déjà servi à une autre entreprise.', format('serveur, F : %s', r);
  -- Ni n'écrit pour F un ancien domaine qui est le domaine courant d'E.
  r := pg_temp.erreur($q$insert into public.company_quote_domains_anciens (domaine, company_id, verifie_le)
                         values ('devis.essai-e2.ch', '00000000-0000-4000-8000-00000000fdf0', now())$q$);
  assert r = '23505 Ce domaine des devis est celui d''une autre entreprise.', format('serveur, ancien de F = courant d''E : %s', r);
  -- Ni ne déplace l'ancien domaine d'E vers F (clé primaire : un seul propriétaire).
  r := pg_temp.erreur($q$insert into public.company_quote_domains_anciens (domaine, company_id, verifie_le)
                         values ('devis.essai-e.ch', '00000000-0000-4000-8000-00000000fdf0', now())$q$);
  assert r like '23505 %company_quote_domains_anciens_pkey%', format('serveur, ancien d''E pour F : %s', r);
  -- Le serveur lit la table.
  assert (select count(*) from public.company_quote_domains_anciens where company_id = e) = 1, 'serveur lit';
  -- E2 vérifié (T2) puis retiré (vide) : gardé aussi.
  update public.companies set quote_domain_verified_at = '2026-11-17T09:00:00Z' where id = e;
  update public.companies set quote_domain = '' where id = e;
  assert pg_temp.ancien('devis.essai-e2.ch') = e::text || ' 09:00', 'retiré : gardé';
  assert (select quote_domain is null and quote_domain_verified_at is null from public.companies where id = e), 'E sans domaine';
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000fde0';
begin
  -- E reprend son ancien domaine (un membre, sans vérification) : il reste dans la table tant qu'il n'est pas revérifié.
  update public.companies set quote_domain = 'devis.essai-e.ch' where id = e;
  assert pg_temp.ancien('devis.essai-e.ch') <> 'aucun', 'repris, non vérifié : gardé';
end;
$$;
reset role;
set local role service_role;
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000fde0';
begin
  -- Revérifié (T3) : il sort de la table ; l'autre ancien domaine (E2) reste.
  update public.companies set quote_domain_verified_at = '2026-11-17T10:00:00Z' where id = e;
  assert pg_temp.ancien('devis.essai-e.ch') = 'aucun', 'revérifié : sorti';
  assert pg_temp.ancien('devis.essai-e2.ch') = e::text || ' 09:00', 'E2 reste';
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000fde0';
begin
  -- Un membre efface la date d'un domaine vérifié : il devient un ancien domaine (avec la date effacée).
  update public.companies set quote_domain_verified_at = null where id = e;
  assert pg_temp.ancien('devis.essai-e.ch') = e::text || ' 10:00', format('date effacée : gardé (%s)', pg_temp.ancien('devis.essai-e.ch'));
  -- Reprendre E2 puis le retirer avant toute vérification : sa date d'origine ne se perd pas.
  update public.companies set quote_domain = 'devis.essai-e2.ch' where id = e;
  update public.companies set quote_domain = 'devis.essai-e3.ch' where id = e;
  assert pg_temp.ancien('devis.essai-e2.ch') = e::text || ' 09:00', 'E2 repris puis quitté : gardé';
end;
$$;
reset role;
set local role service_role;
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000fde0';
begin
  -- Un domaine revérifié (12:00) puis dont la date est effacée : gardé avec la date de cette vérification.
  update public.companies set quote_domain = 'devis.essai-e.ch' where id = e;
  update public.companies set quote_domain_verified_at = '2026-11-17T12:00:00Z' where id = e;
  assert pg_temp.ancien('devis.essai-e.ch') = 'aucun', 'revérifié';
  update public.companies set quote_domain_verified_at = null where id = e;
  assert pg_temp.ancien('devis.essai-e.ch') = e::text || ' 12:00', 'gardé à 12:00';
  -- Domaine et date dans la même écriture, sur un autre domaine : la date tombe, l'ancien reste celui de 12:00.
  update public.companies set quote_domain = 'devis.essai-e4.ch', quote_domain_verified_at = '2026-11-17T13:00:00Z' where id = e;
  assert (select quote_domain_verified_at is null from public.companies where id = e), 'E4 non vérifié';
  assert pg_temp.ancien('devis.essai-e4.ch') = 'aucun', 'E4 pas gardé';
end;
$$;
reset role;
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000fde0';
begin
  -- La plus ancienne date l'emporte quand une ligne d'E est déjà là (sans repasser par la vérification).
  update public.company_quote_domains_anciens set verifie_le = '2026-11-17T06:00:00Z' where domaine = 'devis.essai-e2.ch';
  update public.companies set quote_domain = 'devis.essai-e2.ch' where id = e;
  set local role service_role;
  update public.companies set quote_domain_verified_at = '2026-11-17T15:00:00Z' where id = e;
  reset role;
  -- revérifié : sorti ; on le remet à la main avec une date plus ancienne, puis on le quitte : 06:00 l'emporte sur 15:00.
  insert into public.company_quote_domains_anciens (domaine, company_id, verifie_le) values ('devis.essai-e2.ch', e, '2026-11-17T06:00:00Z');
  update public.companies set quote_domain = 'devis.essai-e5.ch' where id = e;
  assert pg_temp.ancien('devis.essai-e2.ch') = e::text || ' 06:00', format('la plus ancienne : %s', pg_temp.ancien('devis.essai-e2.ch'));
  -- Une entreprise supprimée emporte ses anciens domaines.
  delete from public.companies where id = e;
  assert not exists (select 1 from public.company_quote_domains_anciens where company_id = e), 'E supprimée : rien ne reste';
  assert not has_function_privilege('authenticated', 'public.companies_quote_domain_ancien()', 'execute'), 'déclencheur ancien';
  assert not has_function_privilege('authenticated', 'public.quote_domain_verrou(text)', 'execute'), 'verrou';
  assert not has_table_privilege('anon', 'public.company_quote_domains_anciens', 'select'), 'anon : table fermée';
  assert not has_table_privilege('authenticated', 'public.company_quote_domains_anciens', 'select'), 'équipe : table fermée';
  assert has_table_privilege('service_role', 'public.company_quote_domains_anciens', 'select'), 'serveur : ouverte';
end;
$$;

-- =====================================================================================================================
-- anon et un compte hors équipe : aucune entreprise visible, aucune écriture.
reset role;
update public.companies set quote_domain_verified_at = '2026-11-17T14:00:00Z' where id = '00000000-0000-4000-8000-00000000fda0';
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true) \g /dev/null
do $$
declare
  n integer;
begin
  assert (select count(*) from public.companies) = 0, 'anon : rien à lire';
  assert (select count(*) from public.companies where quote_domain is not null) = 0, 'anon : aucun domaine';
  begin
    perform 1 from public.company_quote_domains_anciens;
    raise exception 'anon lit les anciens domaines';
  exception when insufficient_privilege then null;
  end;
  update public.companies set quote_domain = 'devis.pirate.ch', quote_domain_verified_at = now();
  get diagnostics n = row_count;
  assert n = 0, 'anon : rien écrit';
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000fd0ff","role":"authenticated"}', true) \g /dev/null
do $$
declare
  n integer;
begin
  assert (select count(*) from public.companies) = 0, 'hors équipe : rien à lire';
  update public.companies set quote_domain = null;
  get diagnostics n = row_count;
  assert n = 0, 'hors équipe : rien écrit';
end;
$$;
reset role;
do $$
begin
  assert (select quote_domain = 'devis.encore-a.ch' and quote_domain_verified_at = '2026-11-17T14:00:00Z'
          from public.companies where id = '00000000-0000-4000-8000-00000000fda0'), 'A intacte après anon';
  assert not has_function_privilege('anon', 'public.companies_quote_domain()', 'execute'), 'déclencheur : anon';
  assert not has_function_privilege('authenticated', 'public.companies_quote_domain()', 'execute'), 'déclencheur : équipe';
end;
$$;

select 'adresse des devis : tous les essais passent' as resultat;
rollback;
