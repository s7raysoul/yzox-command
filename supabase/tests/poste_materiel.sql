-- Essais de la migration 20261129100000 (« le matériel d'un poste de la bibliothèque ») sur la base locale, sans rien y
-- laisser : tout tourne dans une transaction annulée ; un membre, deux entreprises, des postes, des documents d'achat et des
-- lignes « [Essai] », des empreintes factices. L'essai passe sur une base vide comme sur une base où les vrais prix sont
-- chargés : chaque vérification ne regarde que les lignes d'essai ; les vrais prix posés et les vrais prix d'achat sont
-- relevés au début et comparés à la fin.
--   1. La forme : table, RLS, droits (lecture pour l'équipe et le serveur, aucune écriture directe, rien pour anon) ;
--      fonctions (definer pour écrire, invoker pour lire, search_path vide, rien pour anon) ; hors de la file commune ;
--      rien de posé sur price_items (aucune contrainte, aucun déclencheur, aucun index de plus, aucune clé étrangère vers elle).
--   2. Lier, relier (inchangé), changer la quantité, changer d'article (remplacé, avec ce qu'il y avait avant) ; un article
--      seulement proposé ; deux entreprises, deux liens.
--   3. Les refus : poste absent ou sans unité, article inexistant, d'un document qui ne compte pas, sans unité, illisible ;
--      quantités absurdes ; rien n'est écrit. Les bornes passent.
--   4. Les lectures : une entreprise, un poste, un article ; les lignes payées pour le calcul (même dernier prix, mêmes
--      plus bas, plus haut, achats et lignes que prix_achat_articles) ; paramètres refusés.
--   5. Le poste modifié : clé inchangée (majuscules, accents, espaces, prix) : le lien tient ; désignation ou unité
--      changée : « a_confirmer » ; relié de nouveau : l'ancien lien est retiré.
--   6. Le poste supprimé : « absent », gardé ; il revient avec un poste de même clé.
--   7. La bibliothèque remplacée (bibliotheque_remplacer) : les postes gardés retrouvent leur lien, les autres sont
--      « absent » ; relier remet l'identifiant à jour.
--   8. Délier : le lien rendu, de quoi le refaire (refait à l'identique), sans effet la seconde fois ; un lien « absent » ne
--      se refait pas.
--   9. L'article sans prix qui compte : le document retiré, le lien reste, la lecture le dit.
--  10. Deux postes à la même clé partagent le lien.
--  11. Les droits sous les rôles de l'API : anon, hors équipe, serveur, écritures directes.
--  12. La charge : 300 postes et 300 liens, les lectures en quelques millisecondes.
--  13. L'entreprise supprimée emporte ses liens ; price_items et les prix d'achat réels n'ont pas bougé.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/poste_materiel.sql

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

-- Avant tout : les vrais prix posés et les vrais prix d'achat.
create temp table t_avant on commit drop as
  select (select count(*) from public.price_items) as n_prix,
         (select md5(coalesce(string_agg(p::text, '|' order by p.id), '')) from public.price_items p) as empreinte_prix,
         (select count(*) from public.prix_achat_documents where fournisseur not like '[Essai]%') as n_docs,
         (select count(*) from public.prix_achat_documents where compte and fournisseur not like '[Essai]%') as n_comptent,
         (select count(*) from public.prix_achat_lignes li join public.prix_achat_documents d on d.id = li.document_id
          where d.fournisseur not like '[Essai]%') as n_lignes,
         (select count(*) from public.poste_materiel_liens) as n_liens,
         (select count(*) from pg_constraint where conrelid = 'public.price_items'::regclass or confrelid = 'public.price_items'::regclass) as n_contraintes_prix,
         (select count(*) from pg_trigger where tgrelid = 'public.price_items'::regclass) as n_declencheurs_prix,
         (select count(*) from pg_index where indrelid = 'public.price_items'::regclass) as n_index_prix;
grant select on t_avant to authenticated, service_role, anon;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c00000-0000-4000-8000-00000000c001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-poste-materiel@exemple.local', '{"full_name":"[Essai] Patron"}');
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000c0a00', '[Essai] Matériel A', '[Essai] MA', '{9994}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000c0b00', '[Essai] Matériel B', null, '{9994}', '{VD}', true);
insert into public.price_items (company_id, cfc, designation, unit, unit_price) values
  ('00000000-0000-4000-8000-0000000c0a00', '271', '[Essai] Cloison fibres-gypse 12,5 mm, une plaque par face', 'm2', 80),
  ('00000000-0000-4000-8000-0000000c0a00', '271', '[Essai] Cloison fibres-gypse 15 mm, une plaque par face', 'm2', 92),
  ('00000000-0000-4000-8000-0000000c0a00', null, '[Essai] Divers fibres-gypse', null, 100),
  ('00000000-0000-4000-8000-0000000c0a00', '271', '[Essai] Fixation des plaques', 'pce', 1.5),
  ('00000000-0000-4000-8000-0000000c0a00', '271', '[Essai] Doublage simple', 'm2', 40),
  ('00000000-0000-4000-8000-0000000c0b00', '271', '[Essai] Cloison fibres-gypse 12,5 mm, une plaque par face', 'm2', 85);

create temp table t_art (nom text primary key, f text, a text, u text, m text) on commit drop;
create temp table t_ids (cle text primary key, id uuid) on commit drop;
grant select, insert, update, delete on t_art, t_ids to authenticated, service_role, anon;

-- Un poste de l'entreprise A (ou B) par sa désignation, sans le préfixe.
create function pg_temp.poste(d text, c uuid default '00000000-0000-4000-8000-0000000c0a00') returns uuid language sql as $f$
  select id from public.price_items where company_id = c and designation = '[Essai] ' || d order by id limit 1 $f$;
create function pg_temp.lier(p uuid, art text, q numeric default 1) returns jsonb language sql as $f$
  select public.poste_materiel_lier(p, t.f, t.a, t.u, t.m, q) from t_art t where t.nom = art $f$;
create function pg_temp.membre() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5c00000-0000-4000-8000-00000000c001","role":"authenticated"}', true) $f$;
create function pg_temp.nb_liens() returns bigint language sql as $f$
  select count(*) from public.poste_materiel_liens where company_id in ('00000000-0000-4000-8000-0000000c0a00', '00000000-0000-4000-8000-0000000c0b00') $f$;
grant execute on function pg_temp.erreur(text), pg_temp.poste(text, uuid), pg_temp.lier(uuid, text, numeric), pg_temp.membre(),
  pg_temp.nb_liens() to authenticated, service_role, anon;

-- =====================================================================================================================
-- 1. La forme.
do $$
declare
  t constant text := 'public.poste_materiel_liens';
  f record;
begin
  assert (select relrowsecurity from pg_class where oid = t::regclass), 'RLS';
  assert has_table_privilege('authenticated', t, 'select') and has_table_privilege('service_role', t, 'select'), 'lecture';
  assert not has_table_privilege('anon', t, 'select'), 'anon ne lit pas';
  assert not (has_table_privilege('anon', t, 'insert') or has_table_privilege('anon', t, 'update')
           or has_table_privilege('anon', t, 'delete') or has_table_privilege('anon', t, 'truncate')), 'anon n''écrit pas';
  assert not (has_table_privilege('authenticated', t, 'insert') or has_table_privilege('authenticated', t, 'update')
           or has_table_privilege('authenticated', t, 'delete') or has_table_privilege('authenticated', t, 'truncate')),
    'l''équipe n''écrit pas directement';
  assert not (has_table_privilege('service_role', t, 'insert') or has_table_privilege('service_role', t, 'update')
           or has_table_privilege('service_role', t, 'delete') or has_table_privilege('service_role', t, 'truncate')),
    'le serveur n''écrit pas directement';
  assert (select count(*) from pg_policy where polrelid = t::regclass) = 1
     and (select polcmd from pg_policy where polrelid = t::regclass) = 'r', 'une seule règle, de lecture';
  assert (select indisunique from pg_index where indexrelid = 'public.poste_materiel_liens_poste_unique'::regclass),
    'au plus un article par poste';
  assert (select attgenerated = 's' from pg_attribute where attrelid = t::regclass and attname = 'poste_cle_designation')
     and (select attgenerated = 's' from pg_attribute where attrelid = t::regclass and attname = 'poste_cle_unite'), 'clé du poste tenue par la base';

  for f in
    select p.oid::regprocedure::text as nom, p.proname, p.prosecdef, p.proconfig, p.provolatile
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'poste_materiel%'
  loop
    assert f.proconfig @> array['search_path=""'], f.nom || ' : search_path vide';
    assert not has_function_privilege('anon', f.nom, 'execute') and not has_function_privilege('public', f.nom, 'execute'), f.nom || ' : anon refusé';
    assert has_function_privilege('authenticated', f.nom, 'execute') and has_function_privilege('service_role', f.nom, 'execute'),
      f.nom || ' : équipe et serveur';
    assert (f.proname in ('poste_materiel_lier', 'poste_materiel_delier')) = f.prosecdef, f.nom || ' : definer pour écrire, invoker pour lire';
    assert (f.proname in ('poste_materiel_lier', 'poste_materiel_delier')) = (f.provolatile = 'v'), f.nom || ' : lectures stables';
    assert position(f.proname in pg_get_functiondef('public.file_commune()'::regprocedure)) = 0, f.nom || ' : hors de la file commune';
  end loop;
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'poste_materiel%') = 6, 'six fonctions';
  assert to_regprocedure('public.poste_materiel_lier(uuid,text,text,text,text,numeric)') is not null
     and to_regprocedure('public.poste_materiel_delier(uuid)') is not null
     and to_regprocedure('public.poste_materiel_rattachement(uuid)') is not null
     and to_regprocedure('public.poste_materiel_de_entreprise(uuid,uuid)') is not null
     and to_regprocedure('public.poste_materiel_de_article(text,text,text,text)') is not null
     and to_regprocedure('public.poste_materiel_prix_payes(jsonb)') is not null, 'les signatures du contrat';
  -- Rien posé sur price_items, rien qui pointe vers elle.
  assert not exists (select 1 from pg_constraint where conrelid = t::regclass and confrelid = 'public.price_items'::regclass),
    'aucune clé étrangère vers price_items';
  assert not exists (select 1 from pg_depend d where d.refobjid = 'public.price_items'::regclass and d.classid = 'pg_constraint'::regclass
                     and d.objid in (select oid from pg_constraint where conrelid = t::regclass)), 'aucune contrainte liée à price_items';
end;
$$;

-- =====================================================================================================================
-- 2. Les documents d'achat d'essai, puis lier, en membre de l'équipe.
set local role authenticated;
select pg_temp.membre() \g /dev/null

do $$
declare
  j jsonb;
begin
  -- F1 : deux plaques (12,5 et 15 mm) et une bande sans unité.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Plâtres du Léman SA","type_document":"facture","numero_document":"PM-1","date_document":"2026-06-01",
      "total_ht_imprime":3850.00,"empreinte_fichier":"e5c00000000000000000000000000001"}',
    '[{"article":"FG125","designation":"Plaque fibres-gypse 12,5 mm","complement":"bord TB","quantite":100,"unite":"M2",
       "prix_brut":30,"rabais_pct":-20,"prix_net":24,"prix_net_unitaire":24,"montant":2400.00,"nature":"article"},
      {"article":"FG150","designation":"Plaque fibres-gypse 15 mm","complement":"bord TB","quantite":50,"unite":"M2",
       "prix_brut":35,"rabais_pct":-20,"prix_net":28,"prix_net_unitaire":28,"montant":1400.00,"nature":"article"},
      {"designation":"Bande à joint","quantite":10,"prix_net_unitaire":5,"montant":50.00,"nature":"article"}]');
  assert j ->> 'verdict' = 'juste' and (j ->> 'compte')::boolean, 'F1 : ' || j::text;
  insert into t_ids values ('F1', (j ->> 'id')::uuid);
  -- F2 : la plaque de 12,5 mm plus tard, à un autre rabais, unité écrite autrement (même article).
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Plâtres du Léman SA","type_document":"facture","numero_document":"PM-2","date_document":"2026-09-01",
      "total_ht_imprime":1020.00,"empreinte_fichier":"e5c00000000000000000000000000002"}',
    '[{"article":"FG125","designation":"Plaque fibres-gypse 12,5 mm","complement":"bord TB, nouvelle palette","quantite":40,"unite":"m2 ",
       "prix_brut":30,"rabais_pct":-15,"prix_net":25.5,"prix_net_unitaire":25.5,"montant":1020.00,"nature":"article"}]');
  assert j ->> 'verdict' = 'juste' and (j ->> 'compte')::boolean, 'F2 : ' || j::text;
  insert into t_ids values ('F2', (j ->> 'id')::uuid);
  -- O1 : une vis seulement proposée.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Plâtres du Léman SA","type_document":"offre","numero_document":"PO-1","date_document":"2026-10-01",
      "total_ht_imprime":50.00,"empreinte_fichier":"e5c00000000000000000000000000003"}',
    '[{"article":"VIS-1","designation":"Vis fibres-gypse","quantite":1000,"unite":"PCE","prix_net_unitaire":0.05,"montant":50.00,"nature":"article"}]');
  assert (j ->> 'compte')::boolean, 'O1 : ' || j::text;
  insert into t_ids values ('O1', (j ->> 'id')::uuid);
  -- X1 : un écart que rien n'explique, ses prix ne comptent pas.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Plâtres du Léman SA","type_document":"facture","numero_document":"PM-3","date_document":"2026-09-10",
      "total_ht_imprime":999.00,"empreinte_fichier":"e5c00000000000000000000000000004"}',
    '[{"article":"NC-1","designation":"Article qui ne compte pas","quantite":1,"unite":"M2","prix_net_unitaire":10,"montant":10.00,"nature":"article"}]');
  assert not (j ->> 'compte')::boolean, 'X1 : ' || j::text;
  insert into t_ids values ('X1', (j ->> 'id')::uuid);
  -- S1 : une plaque qui sera retirée (article sans prix qui compte, partie 9).
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Plâtres du Léman SA","type_document":"facture","numero_document":"PM-4","date_document":"2026-05-01",
      "total_ht_imprime":12.00,"empreinte_fichier":"e5c00000000000000000000000000005"}',
    '[{"article":"SP-1","designation":"Plaque à retirer","quantite":1,"unite":"M2","prix_net_unitaire":12,"montant":12.00,"nature":"article"}]');
  assert (j ->> 'compte')::boolean, 'S1 : ' || j::text;
  insert into t_ids values ('S1', (j ->> 'id')::uuid);
end;
$$;
reset role;

-- Les clés des articles, telles que prix_achat_articles les rend.
insert into t_art
select n.nom, d.cle_fournisseur, li.cle_article, lower(coalesce(btrim(li.unite), '')), d.monnaie
from (values ('FG125', 'F1', 1), ('FG150', 'F1', 2), ('BANDE', 'F1', 3), ('VIS', 'O1', 1), ('NC', 'X1', 1), ('SP', 'S1', 1)) n(nom, doc, rang)
join t_ids i on i.cle = n.doc
join public.prix_achat_lignes li on li.document_id = i.id and li.rang = n.rang
join public.prix_achat_documents d on d.id = li.document_id;
do $$ begin
  assert (select count(*) from t_art) = 6, 'six articles d''essai';
  assert (select a from t_art where nom = 'FG125') = 'n:FG125' and (select u from t_art where nom = 'FG125') = 'm2', 'clé FG125';
  assert (select u from t_art where nom = 'BANDE') = '', 'la bande n''a pas d''unité';
  assert exists (select 1 from public.prix_achat_articles(null, 'factures', 1000, 0) x, t_art t
                 where t.nom = 'FG125' and (x.cle_fournisseur, x.cle_article, x.cle_unite, x.monnaie) = (t.f, t.a, t.u, t.m)),
    'la clé est celle de prix_achat_articles';
end $$;

set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  j jsonb;
  p uuid := pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face');
  v_id uuid;
begin
  -- Créer : quantité 1 par défaut.
  j := public.poste_materiel_lier(p, (select f from t_art where nom = 'FG125'), 'n:FG125', 'm2', 'CHF');
  assert j ->> 'action' = 'cree' and j -> 'avant' = 'null'::jsonb, 'créé : ' || j::text;
  v_id := (j -> 'lien' ->> 'id')::uuid;
  insert into t_ids values ('L125', v_id);
  assert (j -> 'lien' ->> 'quantite_par_unite')::numeric = 1, '1 par défaut';
  assert (j -> 'lien' ->> 'poste_id')::uuid = p and (j -> 'lien' ->> 'company_id')::uuid = '00000000-0000-4000-8000-0000000c0a00', 'poste et entreprise';
  assert j -> 'lien' ->> 'poste_designation' = '[Essai] Cloison fibres-gypse 12,5 mm, une plaque par face' and j -> 'lien' ->> 'poste_unite' = 'm2', 'poste tel que confirmé';
  assert j -> 'lien' ->> 'poste_cle_designation' = '[essai] cloison fibres gypse 12,5 mm, une plaque par face', 'clé du poste : ' || (j -> 'lien' ->> 'poste_cle_designation');
  assert (j -> 'lien' ->> 'confirme_par')::uuid = 'e5c00000-0000-4000-8000-00000000c001' and (j -> 'lien' ->> 'confirme_le') is not null, 'qui, quand';
  -- Ce qu'on voit de l'article : sa ligne la plus récente (F2), unité telle qu'imprimée.
  assert j -> 'lien' ->> 'article_fournisseur' = '[Essai] Plâtres du Léman SA' and j -> 'lien' ->> 'article_numero' = 'FG125'
     and j -> 'lien' ->> 'article_complement' = 'bord TB, nouvelle palette' and j -> 'lien' ->> 'article_unite' = 'm2', 'article vu : ' || j::text;

  -- Relier à l'identique : inchangé, même ligne, même date de confirmation.
  j := pg_temp.lier(p, 'FG125');
  assert j ->> 'action' = 'inchange' and (j -> 'lien' ->> 'id')::uuid = v_id and j -> 'avant' = 'null'::jsonb, 'inchangé : ' || j::text;
  -- La quantité : 2 plaques par m² ; remplacé, avec ce qu'il y avait avant.
  j := pg_temp.lier(p, 'FG125', 2);
  assert j ->> 'action' = 'remplace' and (j -> 'lien' ->> 'id')::uuid = v_id and (j -> 'lien' ->> 'quantite_par_unite')::numeric = 2, 'quantité : ' || j::text;
  assert (j -> 'avant' ->> 'quantite_par_unite')::numeric = 1 and j -> 'avant' ->> 'etat' = 'lie' and j -> 'avant' ->> 'cle_article' = 'n:FG125', 'avant : ' || j::text;
  -- Un autre article : remplacé.
  j := pg_temp.lier(p, 'FG150', 2);
  assert j ->> 'action' = 'remplace' and j -> 'lien' ->> 'cle_article' = 'n:FG150' and j -> 'avant' ->> 'cle_article' = 'n:FG125', 'article : ' || j::text;
  -- Et retour (pour la suite) : un seul lien pour ce poste.
  j := pg_temp.lier(p, 'FG125', 2);
  assert j ->> 'action' = 'remplace', 'retour : ' || j::text;
  assert (select count(*) from public.poste_materiel_liens where company_id = '00000000-0000-4000-8000-0000000c0a00') = 1, 'un lien par poste';

  -- Le poste de 15 mm : son article ; la fixation : la vis seulement proposée ; le même poste dans l'entreprise B : à part.
  j := pg_temp.lier(pg_temp.poste('Cloison fibres-gypse 15 mm, une plaque par face'), 'FG150', 2);
  assert j ->> 'action' = 'cree', '15 mm : ' || j::text;
  insert into t_ids values ('L150', (j -> 'lien' ->> 'id')::uuid);
  j := pg_temp.lier(pg_temp.poste('Fixation des plaques'), 'VIS', 30);
  assert j ->> 'action' = 'cree', 'vis proposée : ' || j::text;
  insert into t_ids values ('LVIS', (j -> 'lien' ->> 'id')::uuid);
  j := pg_temp.lier(pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face', '00000000-0000-4000-8000-0000000c0b00'), 'FG125', 2);
  assert j ->> 'action' = 'cree' and (j -> 'lien' ->> 'company_id')::uuid = '00000000-0000-4000-8000-0000000c0b00', 'B : ' || j::text;
  insert into t_ids values ('LB', (j -> 'lien' ->> 'id')::uuid);
  assert pg_temp.nb_liens() = 4, 'quatre liens';
end;
$$;

-- =====================================================================================================================
-- 3. Les refus : rien n'est écrit.
do $$
declare
  p constant uuid := pg_temp.poste('Doublage simple');
  f constant text := (select f from t_art where nom = 'FG125');
  e text;
  q numeric;
begin
  e := pg_temp.erreur(format('select public.poste_materiel_lier(null, %L, %L, %L, %L)', f, 'n:FG125', 'm2', 'CHF'));
  assert e = '22023 Le poste est obligatoire.', e;
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', gen_random_uuid(), f, 'n:FG125', 'm2', 'CHF'));
  assert e = '22023 Poste introuvable dans les prix posés (supprimé, ou la liste a été remplacée ?).', e;
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', pg_temp.poste('Divers fibres-gypse'), f, 'n:FG125', 'm2', 'CHF'));
  assert e like '22023 Le poste n''a pas d''unité%', e;
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', p, f, 'n:INCONNU', 'm2', 'CHF'));
  assert e = '22023 Article introuvable dans les prix d''achat qui comptent.', e;
  -- Le bon article, une autre unité ou une autre monnaie : un autre article, introuvable.
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', p, f, 'n:FG125', 'pce', 'CHF'));
  assert e = '22023 Article introuvable dans les prix d''achat qui comptent.', e;
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', p, f, 'n:FG125', 'm2', 'EUR'));
  assert e = '22023 Article introuvable dans les prix d''achat qui comptent.', e;
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', p, 'autre fournisseur', 'n:FG125', 'm2', 'CHF'));
  assert e = '22023 Article introuvable dans les prix d''achat qui comptent.', e;
  -- Un article d'un document qui ne compte pas.
  e := pg_temp.erreur(format('select pg_temp.lier(%L, %L)', p, 'NC'));
  assert e = '22023 Article introuvable dans les prix d''achat qui comptent.', e;
  -- Un article sans unité.
  e := pg_temp.erreur(format('select pg_temp.lier(%L, %L)', p, 'BANDE'));
  assert e like '22023 L''article n''a pas d''unité%', e;
  -- Illisibles.
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, null, %L, %L, %L)', p, 'n:FG125', 'm2', 'CHF'));
  assert e like '22023 L''article est obligatoire%', e;
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', p, f, 'FG125', 'm2', 'CHF'));
  assert e = '22023 Article illisible.', e;
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', p, f, 'n:FG125', 'm2', 'chf'));
  assert e = '22023 Article illisible.', e;
  -- Les quantités absurdes.
  foreach q in array array[0, -1, 1000.000001, 1001, 0.0000001, 1.1234567, 'NaN'::numeric, 'Infinity'::numeric] loop
    e := pg_temp.erreur(format('select pg_temp.lier(%L, %L, %s)', p, 'FG125', quote_literal(q) || '::numeric'));
    assert e like '22023 Quantité par unité %: un nombre de plus de 0 à 1000, 6 décimales au plus.', q::text || ' : ' || e;
  end loop;
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L, null)', p, f, 'n:FG125', 'm2', 'CHF'));
  assert e like '22023 Quantité par unité vide%', e;
  assert pg_temp.nb_liens() = 4, 'rien d''écrit par les refus';
  -- Les bornes passent : 1000 et 0,000001.
  assert pg_temp.lier(p, 'FG125', 1000) ->> 'action' = 'cree', '1000';
  assert pg_temp.lier(p, 'FG125', 0.000001) ->> 'action' = 'remplace', '0,000001';
  insert into t_ids values ('LDOUBLAGE', (select id from public.poste_materiel_liens where poste_id = p));
  assert (select quantite_par_unite from public.poste_materiel_liens where poste_id = p) = 0.000001, 'six décimales gardées';
end;
$$;

-- =====================================================================================================================
-- 4. Les lectures.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000c0a00';
  r record;
  x record;
  n integer;
begin
  -- Toute l'entreprise A : ses cinq postes, chacun une ligne ; pas de lien « absent ».
  assert (select count(*) from public.poste_materiel_de_entreprise(a)) = 5, 'cinq postes';
  assert (select string_agg(etat, ',' order by poste_designation) from public.poste_materiel_de_entreprise(a))
       = 'lie,lie,sans_lien,lie,lie', 'états : ' || (select string_agg(poste_designation || '=' || etat, ' ; ' order by poste_designation) from public.poste_materiel_de_entreprise(a));
  select * into r from public.poste_materiel_de_entreprise(a, pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face'));
  assert r.etat = 'lie' and r.lien_id = (select id from t_ids where cle = 'L125') and r.quantite_par_unite = 2, 'le poste 12,5 : ' || row_to_json(r)::text;
  assert r.poste_prix = 80 and r.poste_unite = 'm2' and r.poste_cfc = '271', 'le poste tel qu''il est';
  assert r.article_etat = 'paye' and r.article_designation = 'Plaque fibres-gypse 12,5 mm', 'article payé';
  -- Le dernier prix payé : celui de prix_achat_articles.
  select * into x from public.prix_achat_articles(null, 'factures', 1000, 0) y
  where (y.cle_fournisseur, y.cle_article, y.cle_unite, y.monnaie) = (r.cle_fournisseur, r.cle_article, r.cle_unite, r.monnaie);
  assert r.dernier_prix_paye = x.dernier_prix and r.dernier_prix_paye = 25.5 and r.dernier_paye_le = x.dernier_le
     and r.dernier_paye_le = '2026-09-01', 'dernier prix payé';
  select * into r from public.poste_materiel_de_entreprise(a, pg_temp.poste('Fixation des plaques'));
  assert r.article_etat = 'propose' and r.dernier_prix_paye is null and r.dernier_paye_le is null, 'vis proposée : ' || row_to_json(r)::text;
  select * into r from public.poste_materiel_de_entreprise(a, pg_temp.poste('Divers fibres-gypse'));
  assert r.etat = 'sans_lien' and r.lien_id is null and r.article_etat is null and r.poste_unite is null, 'sans lien';
  -- Un poste d'une autre entreprise : rien ; une entreprise sans poste : rien.
  assert not exists (select 1 from public.poste_materiel_de_entreprise(a, pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face', '00000000-0000-4000-8000-0000000c0b00'))), 'autre entreprise';
  assert not exists (select 1 from public.poste_materiel_de_entreprise(gen_random_uuid())), 'entreprise inconnue';

  -- Les postes qui utilisent un article : FG125 dans A et dans B, et le doublage.
  select count(*) into n from public.poste_materiel_de_article((select f from t_art where nom = 'FG125'), 'n:FG125', 'm2', 'CHF');
  assert n = 3, format('FG125 : trois postes, pas %s', n);
  select * into r from public.poste_materiel_de_article((select f from t_art where nom = 'FG125'), 'n:FG125', 'm2', 'CHF')
  where company_id = '00000000-0000-4000-8000-0000000c0b00';
  assert r.etat = 'lie' and r.entreprise = '[Essai] Matériel B' and r.poste_prix = 85 and r.quantite_par_unite = 2, 'B : ' || row_to_json(r)::text;
  assert (select string_agg(entreprise, ',' order by entreprise) from public.poste_materiel_de_article((select f from t_art where nom = 'FG125'), 'n:FG125', 'm2', 'CHF'))
       = '[Essai] MA,[Essai] MA,[Essai] Matériel B', 'nom court, à défaut le nom';
  assert not exists (select 1 from public.poste_materiel_de_article('x', 'n:x', 'm2', 'CHF')), 'article sans lien';

  -- Les lignes payées pour le calcul : FG125 (deux factures), FG150 (une), la vis (proposée : aucune), un inconnu (aucune).
  assert (select string_agg(cle_article || '#' || recent || '=' || prix_net_unitaire || '/' || rabais_pct, ' ' order by cle_article, recent)
          from public.poste_materiel_prix_payes((select jsonb_agg(jsonb_build_object('cle_fournisseur', ta.f, 'cle_article', ta.a, 'cle_unite', ta.u, 'monnaie', ta.m))
                                                 from t_art ta where nom in ('FG125', 'FG150', 'VIS'))
                                                || '[{"cle_fournisseur":"x","cle_article":"n:x","cle_unite":"m2","monnaie":"CHF"}]'))
       = 'n:FG125#1=25.5/-15 n:FG125#2=24/-20 n:FG150#1=28/-20', 'lignes payées : ' ||
         (select string_agg(cle_article || '#' || recent || '=' || prix_net_unitaire || '/' || rabais_pct, ' ' order by cle_article, recent)
          from public.poste_materiel_prix_payes((select jsonb_agg(jsonb_build_object('cle_fournisseur', ta.f, 'cle_article', ta.a, 'cle_unite', ta.u, 'monnaie', ta.m))
                                                 from t_art ta where nom in ('FG125', 'FG150', 'VIS'))));
  -- Mêmes chiffres que prix_achat_articles (sorte « factures »), et tout ce qu'il faut pour comparer au même rabais.
  for r in select * from public.poste_materiel_prix_payes((select jsonb_agg(jsonb_build_object('cle_fournisseur', ta.f, 'cle_article', ta.a, 'cle_unite', ta.u, 'monnaie', ta.m))
                                                           from t_art ta where nom in ('FG125', 'FG150'))) loop
    select * into x from public.prix_achat_articles(null, 'factures', 1000, 0) y
    where (y.cle_fournisseur, y.cle_article, y.cle_unite, y.monnaie) = (r.cle_fournisseur, r.cle_article, r.cle_unite, r.monnaie);
    assert (r.prix_min, r.prix_max, r.achats, r.lignes) = (x.prix_min, x.prix_max, x.achats, x.lignes), 'chiffres : ' || row_to_json(r)::text;
    if r.recent = 1 then
      assert r.prix_net_unitaire = x.dernier_prix and r.date_document = x.dernier_le and r.document_id = x.dernier_document_id, 'dernier : ' || row_to_json(r)::text;
    end if;
    assert r.prix_brut is not null and r.rabais_pct is not null and r.quantite > 0 and r.document_id is not null and r.ligne_id is not null
       and r.numero_document like 'PM-%' and r.depose_le is not null and r.controle = 'exact', 'colonnes : ' || row_to_json(r)::text;
  end loop;
  -- Le même article demandé deux fois : ses lignes une fois.
  assert (select count(*) from public.poste_materiel_prix_payes((select jsonb_agg(jsonb_build_object('cle_fournisseur', ta.f, 'cle_article', ta.a, 'cle_unite', ta.u, 'monnaie', ta.m))
                                                                 from t_art ta, generate_series(1, 2) where nom = 'FG125'))) = 2, 'demandé deux fois';
  -- Les paramètres refusés.
  assert pg_temp.erreur('select * from public.poste_materiel_prix_payes(null)') like '22023 %tableau%', 'nul';
  assert pg_temp.erreur('select * from public.poste_materiel_prix_payes(''[]'')') like '22023 %tableau%', 'vide';
  assert pg_temp.erreur('select * from public.poste_materiel_prix_payes(''{}'')') like '22023 %tableau%', 'objet';
  assert pg_temp.erreur('select * from public.poste_materiel_prix_payes((select jsonb_agg(''{"cle_fournisseur":"x","cle_article":"n:x","cle_unite":"m2","monnaie":"CHF"}''::jsonb) from generate_series(1, 21)))')
         = '22023 poste_materiel_prix_payes : 20 articles au plus.', '21 articles';
  assert pg_temp.erreur('select * from public.poste_materiel_prix_payes(''["x"]'')') = '22023 poste_materiel_prix_payes : article 1 illisible.', 'pas un objet';
  assert pg_temp.erreur('select * from public.poste_materiel_prix_payes(''[{"cle_fournisseur":"x","cle_article":"n:x","cle_unite":"m2","monnaie":"CHF","prix":1}]'')')
         = '22023 poste_materiel_prix_payes : article 1 : clé inconnue « prix ».', 'clé inconnue';
  assert pg_temp.erreur('select * from public.poste_materiel_prix_payes(''[{"cle_fournisseur":"x","cle_article":"n:x","cle_unite":null,"monnaie":"CHF"}]'')')
         = '22023 poste_materiel_prix_payes : article 1 : les quatre clés sont des textes.', 'clé nulle';
end;
$$;

-- =====================================================================================================================
-- 5. Le poste modifié (en membre, directement dans price_items, comme le panneau d'un prix posé).
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000c0a00';
  p constant uuid := pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face');
  r record;
  j jsonb;
begin
  -- Majuscules, accents, espaces, prix, CFC : la clé ne change pas, le lien tient.
  update public.price_items set designation = '[ESSAI]  Cloison fibres gypse 12,5 MM, une plaque par face ', unit = 'M2', unit_price = 81, cfc = '272' where id = p;
  select * into r from public.poste_materiel_de_entreprise(a, p);
  assert r.etat = 'lie' and r.lien_id = (select id from t_ids where cle = 'L125'), 'clé inchangée : ' || row_to_json(r)::text;
  -- La désignation change (12,5 devient 18 mm) : « a_confirmer », le lien ne vaut plus d'office.
  update public.price_items set designation = '[Essai] Cloison fibres-gypse 18 mm, une plaque par face', unit = 'm2' where id = p;
  select * into r from public.poste_materiel_de_entreprise(a, p);
  assert r.etat = 'a_confirmer' and r.lien_id = (select id from t_ids where cle = 'L125')
     and r.poste_designation = '[Essai] Cloison fibres-gypse 18 mm, une plaque par face'
     and r.lien_designation = '[Essai] Cloison fibres-gypse 12,5 mm, une plaque par face', 'désignation changée : ' || row_to_json(r)::text;
  select * into r from public.poste_materiel_de_article((select f from t_art where nom = 'FG125'), 'n:FG125', 'm2', 'CHF') where lien_id = (select id from t_ids where cle = 'L125');
  assert r.etat = 'a_confirmer' and r.poste_id = p and r.poste_designation like '%18 mm%' and r.lien_designation like '%12,5 mm%', 'fiche de l''article : ' || row_to_json(r)::text;
  -- L'unité change : toujours « a_confirmer ».
  update public.price_items set designation = '[Essai] Cloison fibres-gypse 12,5 mm, une plaque par face', unit = 'm' where id = p;
  assert (select etat from public.poste_materiel_de_entreprise(a, p)) = 'a_confirmer', 'unité changée';
  -- « Garder ce matériel » : relié tel qu'il est ; l'ancien lien est retiré, rendu dans « avant ».
  j := pg_temp.lier(p, 'FG125', 2);
  assert j ->> 'action' = 'cree' and j -> 'avant' ->> 'etat' = 'a_confirmer' and (j -> 'avant' ->> 'id')::uuid = (select id from t_ids where cle = 'L125'), 'repris : ' || j::text;
  assert not exists (select 1 from public.poste_materiel_liens where id = (select id from t_ids where cle = 'L125')), 'ancien lien retiré';
  assert (select etat from public.poste_materiel_de_entreprise(a, p)) = 'lie', 'relié';
  -- Remis comme avant (pour la suite).
  perform public.poste_materiel_delier((j -> 'lien' ->> 'id')::uuid);
  update public.price_items set designation = '[Essai] Cloison fibres-gypse 12,5 mm, une plaque par face', unit = 'm2', unit_price = 80, cfc = '271' where id = p;
  j := pg_temp.lier(p, 'FG125', 2);
  update t_ids set id = (j -> 'lien' ->> 'id')::uuid where cle = 'L125';
  assert pg_temp.nb_liens() = 5, 'cinq liens';
end;
$$;

-- =====================================================================================================================
-- 6. Le poste supprimé : « absent », gardé ; il revient avec un poste de même clé.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000c0a00';
  r record;
begin
  delete from public.price_items where id = pg_temp.poste('Doublage simple');
  assert pg_temp.nb_liens() = 5, 'le lien reste';
  select * into r from public.poste_materiel_de_entreprise(a) where etat = 'absent';
  assert r.poste_id is null and r.lien_id = (select id from t_ids where cle = 'LDOUBLAGE') and r.poste_designation = '[Essai] Doublage simple'
     and r.poste_unite = 'm2' and r.article_etat = 'paye', 'absent : ' || row_to_json(r)::text;
  assert (select count(*) from public.poste_materiel_de_entreprise(a)) = 5, 'quatre postes et un absent';
  assert not exists (select 1 from public.poste_materiel_de_entreprise(a, (select poste_id from public.poste_materiel_liens where id = (select id from t_ids where cle = 'LDOUBLAGE')))),
    'demandé par son ancien identifiant : rien';
  select * into r from public.poste_materiel_de_article((select f from t_art where nom = 'FG125'), 'n:FG125', 'm2', 'CHF') where lien_id = (select id from t_ids where cle = 'LDOUBLAGE');
  assert r.etat = 'absent' and r.poste_id is null and r.poste_designation = '[Essai] Doublage simple' and r.poste_prix is null, 'fiche de l''article : ' || row_to_json(r)::text;
  -- Un poste de même clé revient (écrit autrement) : le lien tient de nouveau.
  insert into public.price_items (company_id, designation, unit, unit_price) values (a, '[Essai] doublage  SIMPLE', 'M2', 41);
  select * into r from public.poste_materiel_de_entreprise(a, pg_temp.poste('doublage  SIMPLE'));
  assert r.etat = 'lie' and r.lien_id = (select id from t_ids where cle = 'LDOUBLAGE'), 'revenu : ' || row_to_json(r)::text;
end;
$$;

-- =====================================================================================================================
-- 7. La bibliothèque remplacée : nouveaux identifiants ; les postes gardés retrouvent leur lien, les autres sont « absent ».
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000c0a00';
  ancien uuid := pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face');
  r record;
  j jsonb;
begin
  assert public.bibliotheque_remplacer(a, '[
    {"cfc":"271","designation":"[Essai] Cloison fibres-gypse 12,5 mm, une plaque par face","unit":"m2","unit_price":83},
    {"cfc":"271","designation":"[Essai] Cloison fibres-gypse 15 mm,  une plaque par face","unit":"m2","unit_price":95},
    {"designation":"[Essai] Divers fibres-gypse","unit_price":100}]') = 3, 'remplacée';
  assert pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face') <> ancien, 'nouvel identifiant';
  assert pg_temp.nb_liens() = 5, 'aucun lien perdu';
  assert (select string_agg(coalesce(poste_designation, '?') || '=' || etat, ' ; ' order by etat, poste_designation) from public.poste_materiel_de_entreprise(a))
       = '[Essai] Doublage simple=absent ; [Essai] Fixation des plaques=absent ; [Essai] Cloison fibres-gypse 12,5 mm, une plaque par face=lie ; [Essai] Cloison fibres-gypse 15 mm,  une plaque par face=lie ; [Essai] Divers fibres-gypse=sans_lien',
    'après le remplacement : ' || (select string_agg(coalesce(poste_designation, '?') || '=' || etat, ' ; ' order by etat, poste_designation) from public.poste_materiel_de_entreprise(a));
  select * into r from public.poste_materiel_de_entreprise(a, pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face'));
  assert r.lien_id = (select id from t_ids where cle = 'L125') and r.poste_prix = 83 and r.quantite_par_unite = 2, 'même lien, nouveau prix : ' || row_to_json(r)::text;
  -- Relier remet l'identifiant du poste à jour, sans rien changer de ce qui a été confirmé.
  assert (select poste_id from public.poste_materiel_liens where id = (select id from t_ids where cle = 'L125')) = ancien, 'ancien identifiant gardé';
  j := pg_temp.lier(pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face'), 'FG125', 2);
  assert j ->> 'action' = 'inchange' and (j -> 'lien' ->> 'poste_id')::uuid = pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face')
     and (j -> 'lien' ->> 'confirme_le')::timestamptz = (select confirme_le from public.poste_materiel_liens where id = (select id from t_ids where cle = 'L125')), 'identifiant remis à jour : ' || j::text;
  -- Le lien du poste de 15 mm garde son ancien identifiant : modifié ensuite, il n'est plus reconnu comme le même poste
  -- (« absent », pas « a_confirmer ») ; c'est la limite de l'identifiant gardé en confort.
  update public.price_items set designation = '[Essai] Cloison fibres-gypse 18 mm, une plaque par face' where id = pg_temp.poste('Cloison fibres-gypse 15 mm,  une plaque par face');
  assert (select etat from public.poste_materiel_rattachement(a) where lien_id = (select id from t_ids where cle = 'L150')) = 'absent', 'limite de l''identifiant';
  update public.price_items set designation = '[Essai] Cloison fibres-gypse 15 mm, une plaque par face' where id = pg_temp.poste('Cloison fibres-gypse 18 mm, une plaque par face');
  assert (select etat from public.poste_materiel_rattachement(a) where lien_id = (select id from t_ids where cle = 'L150')) = 'lie', 'revenu';
end;
$$;

-- =====================================================================================================================
-- 8. Délier : le lien rendu, de quoi le refaire.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000c0a00';
  p constant uuid := pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face');
  j jsonb;
  k jsonb;
  avant public.poste_materiel_liens;
begin
  select * into avant from public.poste_materiel_liens where id = (select id from t_ids where cle = 'L125');
  j := public.poste_materiel_delier(avant.id);
  assert j ->> 'action' = 'delie' and (j -> 'lien' ->> 'id')::uuid = avant.id, 'délié : ' || j::text;
  assert j -> 'refaire' = jsonb_build_object('p_poste', p, 'p_cle_fournisseur', avant.cle_fournisseur, 'p_cle_article', 'n:FG125',
    'p_cle_unite', 'm2', 'p_monnaie', 'CHF', 'p_quantite_par_unite', 2), 'refaire : ' || j::text;
  assert (select etat from public.poste_materiel_de_entreprise(a, p)) = 'sans_lien', 'sans lien';
  -- « Annuler » : les paramètres rendus, tels quels.
  k := j -> 'refaire';
  j := public.poste_materiel_lier((k ->> 'p_poste')::uuid, k ->> 'p_cle_fournisseur', k ->> 'p_cle_article', k ->> 'p_cle_unite',
                                  k ->> 'p_monnaie', (k ->> 'p_quantite_par_unite')::numeric);
  assert j ->> 'action' = 'cree' and (j -> 'lien' ->> 'quantite_par_unite')::numeric = 2 and j -> 'lien' ->> 'cle_article' = 'n:FG125', 'refait : ' || j::text;
  update t_ids set id = (j -> 'lien' ->> 'id')::uuid where cle = 'L125';
  -- Une seconde fois : sans effet.
  j := public.poste_materiel_delier(avant.id);
  assert j = '{"action":"absent","lien":null,"refaire":null}'::jsonb, 'déjà délié : ' || j::text;
  -- Un lien « absent » se retire, ne se refait pas.
  j := public.poste_materiel_delier((select id from t_ids where cle = 'LDOUBLAGE'));
  assert j ->> 'action' = 'delie' and j -> 'refaire' = 'null'::jsonb and j -> 'lien' ->> 'poste_designation' = '[Essai] Doublage simple', 'absent : ' || j::text;
  assert pg_temp.erreur('select public.poste_materiel_delier(null)') = '22023 Le lien est obligatoire.', 'nul';
  assert pg_temp.nb_liens() = 4, 'quatre liens';
end;
$$;
reset role;

-- =====================================================================================================================
-- 9. L'article sans prix qui compte : le document retiré, le lien reste, la lecture le dit.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000c0a00';
  p constant uuid := pg_temp.poste('Divers fibres-gypse');
  r record;
  j jsonb;
begin
  update public.price_items set unit = 'm2' where id = p;
  j := pg_temp.lier(p, 'SP');
  assert j ->> 'action' = 'cree', 'lié : ' || j::text;
  perform public.prix_achat_retirer((select id from t_ids where cle = 'S1'));
  select * into r from public.poste_materiel_de_entreprise(a, p);
  assert r.etat = 'lie' and r.article_etat = 'sans_prix' and r.dernier_prix_paye is null and r.article_designation = 'Plaque à retirer', 'sans prix : ' || row_to_json(r)::text;
  assert not exists (select 1 from public.poste_materiel_prix_payes((select jsonb_agg(jsonb_build_object('cle_fournisseur', ta.f, 'cle_article', ta.a, 'cle_unite', ta.u, 'monnaie', ta.m)) from t_art ta where nom = 'SP'))),
    'aucune ligne payée';
  assert (select count(*) from public.poste_materiel_de_article((select f from t_art where nom = 'SP'), 'n:SP-1', 'm2', 'CHF')) = 1, 'la fiche le montre encore';
  -- Plus d'article : un nouveau lien vers lui est refusé, l'ancien reste.
  assert pg_temp.erreur(format('select pg_temp.lier(%L, %L, 2)', p, 'SP')) = '22023 Article introuvable dans les prix d''achat qui comptent.', 'relier refusé';
  assert (select quantite_par_unite from public.poste_materiel_liens where id = (j -> 'lien' ->> 'id')::uuid) = 1, 'le lien reste tel quel';
end;
$$;

-- =====================================================================================================================
-- 10. Deux postes à la même clé partagent le lien.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000c0a00';
  v_origine uuid := (select poste_id from public.poste_materiel_liens where id = (select id from t_ids where cle = 'L125'));
  v_double uuid;
begin
  -- Le double a un identifiant plus petit que l'original : le poste d'origine est rendu, pas le premier venu.
  insert into public.price_items (id, company_id, cfc, designation, unit, unit_price)
  values ('00000000-0000-4000-8000-000000000001', a, '999', '[Essai] Cloison fibres-gypse 12,5 mm, une plaque par face', 'm2', 79)
  returning id into v_double;
  assert (select count(distinct poste_id) from public.poste_materiel_de_entreprise(a) where lien_id = (select id from t_ids where cle = 'L125')) = 2, 'deux postes, un lien';
  assert (select count(*) from public.poste_materiel_de_article((select f from t_art where nom = 'FG125'), 'n:FG125', 'm2', 'CHF')
          where lien_id = (select id from t_ids where cle = 'L125')) = 2, 'deux lignes sur la fiche';
  -- Délier rend le poste d'origine pour le refaire (pas le double, au plus petit identifiant).
  assert (public.poste_materiel_delier((select id from t_ids where cle = 'L125')) -> 'refaire' ->> 'p_poste')::uuid = v_origine, 'refaire : le poste d''origine';
  -- Relier l'un puis l'autre : le même lien (même clé), inchangé la seconde fois.
  assert pg_temp.lier(v_origine, 'FG125', 2) ->> 'action' = 'cree', 'relié';
  assert pg_temp.lier(v_double, 'FG125', 2) ->> 'action' = 'inchange', 'le double : même lien';
  update t_ids set id = (select id from public.poste_materiel_liens where poste_id = v_double) where cle = 'L125';
  delete from public.price_items where id = v_double;
  -- Le double parti, son poste d'origine (l'autre) porte toujours la clé : le lien tient.
  assert (select etat from public.poste_materiel_de_entreprise(a, v_origine)) = 'lie', 'le lien tient';
  perform public.poste_materiel_delier((select id from t_ids where cle = 'L125'));
end;
$$;
reset role;

-- =====================================================================================================================
-- 11. Les droits sous les rôles de l'API.
-- anon : aucune fonction, aucune lecture.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true) \g /dev/null
do $$
declare e text;
begin
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', gen_random_uuid(), 'x', 'n:x', 'm2', 'CHF'));
  assert e like '42501 permission denied for function poste_materiel_lier%', e;
  e := pg_temp.erreur(format('select public.poste_materiel_delier(%L)', gen_random_uuid()));
  assert e like '42501 permission denied for function poste_materiel_delier%', e;
  e := pg_temp.erreur('select * from public.poste_materiel_de_entreprise(''00000000-0000-4000-8000-0000000c0a00'')');
  assert e like '42501 permission denied for function poste_materiel_de_entreprise%', e;
  e := pg_temp.erreur('select * from public.poste_materiel_de_article(''x'', ''n:x'', ''m2'', ''CHF'')');
  assert e like '42501 permission denied for function poste_materiel_de_article%', e;
  e := pg_temp.erreur('select * from public.poste_materiel_prix_payes(''[]'')');
  assert e like '42501 permission denied for function poste_materiel_prix_payes%', e;
  e := pg_temp.erreur('select * from public.poste_materiel_rattachement(''00000000-0000-4000-8000-0000000c0a00'')');
  assert e like '42501 permission denied for function poste_materiel_rattachement%', e;
  e := pg_temp.erreur('select count(*) from public.poste_materiel_liens');
  assert e like '42501 permission denied for table poste_materiel_liens%', e;
end;
$$;
reset role;

-- Un compte connecté hors équipe (aucun profil) : refusé à l'écriture, ne voit rien.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000c00ff","role":"authenticated"}', true) \g /dev/null
do $$
declare e text;
begin
  e := pg_temp.erreur(format('select public.poste_materiel_lier(%L, %L, %L, %L, %L)', gen_random_uuid(), 'x', 'n:x', 'm2', 'CHF'));
  assert e = '42501 Réservé à l''équipe.', e;
  e := pg_temp.erreur(format('select public.poste_materiel_delier(%L)', (select id from t_ids where cle = 'L150')));
  assert e = '42501 Réservé à l''équipe.', e;
  assert not exists (select 1 from public.poste_materiel_liens), 'ne lit aucun lien';
  assert not exists (select 1 from public.poste_materiel_de_entreprise('00000000-0000-4000-8000-0000000c0a00')), 'ne lit aucun poste';
  assert not exists (select 1 from public.poste_materiel_rattachement('00000000-0000-4000-8000-0000000c0a00')), 'ne rattache rien';
  assert not exists (select 1 from public.poste_materiel_de_article((select f from t_art where nom = 'FG150'), 'n:FG150', 'm2', 'CHF')), 'fiche vide';
  assert not exists (select 1 from public.poste_materiel_prix_payes((select jsonb_agg(jsonb_build_object('cle_fournisseur', ta.f, 'cle_article', ta.a, 'cle_unite', ta.u, 'monnaie', ta.m)) from t_art ta where nom = 'FG150'))),
    'aucun prix';
end;
$$;
reset role;

-- L'équipe : aucune écriture directe.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare e text;
begin
  e := pg_temp.erreur('insert into public.poste_materiel_liens (company_id, poste_designation, poste_unite, cle_fournisseur, cle_article, cle_unite, monnaie, article_fournisseur)
                       values (''00000000-0000-4000-8000-0000000c0a00'', ''[Essai] x'', ''m2'', ''x'', ''n:x'', ''m2'', ''CHF'', ''x'')');
  assert e like '42501 permission denied for table poste_materiel_liens%', e;
  e := pg_temp.erreur('update public.poste_materiel_liens set quantite_par_unite = 3');
  assert e like '42501 permission denied for table poste_materiel_liens%', e;
  e := pg_temp.erreur('delete from public.poste_materiel_liens');
  assert e like '42501 permission denied for table poste_materiel_liens%', e;
  assert (select count(*) from public.poste_materiel_liens where company_id = '00000000-0000-4000-8000-0000000c0a00') >= 3, 'l''équipe lit les liens';
end;
$$;
reset role;

-- Le serveur : lie et délie par les fonctions (personne n'a confirmé : confirme_par nul), aucune écriture directe.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  e text;
  j jsonb;
begin
  j := pg_temp.lier(pg_temp.poste('Cloison fibres-gypse 12,5 mm, une plaque par face'), 'FG125', 2);
  assert j ->> 'action' = 'cree' and j -> 'lien' -> 'confirme_par' = 'null'::jsonb, 'serveur : ' || j::text;
  assert (select count(*) from public.poste_materiel_de_entreprise('00000000-0000-4000-8000-0000000c0a00')) >= 3, 'le serveur lit';
  assert public.poste_materiel_delier((j -> 'lien' ->> 'id')::uuid) ->> 'action' = 'delie', 'serveur délie';
  e := pg_temp.erreur('delete from public.poste_materiel_liens');
  assert e like '42501 permission denied for table poste_materiel_liens%', e;
end;
$$;
reset role;

-- =====================================================================================================================
-- 12. La charge : 300 postes, une facture de 300 articles, 300 liens ; les lectures en quelques millisecondes.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000c0b00';
  j jsonb;
  f text;
  t0 timestamptz;
  ms_entreprise numeric;
  ms_article numeric;
  ms_prix numeric;
  ms_lier numeric;
  n integer;
begin
  insert into public.price_items (company_id, cfc, designation, unit, unit_price)
  select c, '271', '[Essai] Charge poste n° ' || i || ', plaque de ' || (10 + i % 20) || ' mm', 'm2', 50 + i
  from generate_series(1, 300) i;
  j := public.prix_achat_enregistrer(
    jsonb_build_object('fournisseur', '[Essai] Charge SA', 'type_document', 'facture', 'numero_document', 'CH-1', 'date_document', '2026-10-15',
                       'total_ht_imprime', (select sum(i * 10)::numeric from generate_series(1, 300) i), 'empreinte_fichier', 'e5c000000000000000000000000000ff'),
    (select jsonb_agg(jsonb_build_object('article', 'CH-' || i, 'designation', '[Essai] Article de charge ' || i, 'quantite', 10, 'unite', 'M2',
                                         'prix_brut', i * 1.25, 'rabais_pct', -20, 'prix_net_unitaire', i, 'montant', i * 10, 'nature', 'article') order by i)
     from generate_series(1, 300) i));
  assert j ->> 'verdict' = 'juste', 'facture de charge : ' || j::text;
  select d.cle_fournisseur into f from public.prix_achat_documents d where d.id = (j ->> 'id')::uuid;
  t0 := clock_timestamp();
  perform public.poste_materiel_lier(pi.id, f, 'n:CH-' || split_part(split_part(pi.designation, 'n° ', 2), ',', 1), 'm2', 'CHF', 2)
  from public.price_items pi where pi.company_id = c and pi.designation like '[Essai] Charge%';
  ms_lier := extract(epoch from clock_timestamp() - t0) * 1000 / 300;
  t0 := clock_timestamp();
  select count(*) into n from public.poste_materiel_de_entreprise(c);
  ms_entreprise := extract(epoch from clock_timestamp() - t0) * 1000;
  assert n = 301, format('301 postes, pas %s', n);
  assert (select count(*) from public.poste_materiel_de_entreprise(c) where etat = 'lie' and article_etat = 'paye') = 301, 'tous reliés';
  t0 := clock_timestamp();
  perform * from public.poste_materiel_de_article(f, 'n:CH-150', 'm2', 'CHF');
  ms_article := extract(epoch from clock_timestamp() - t0) * 1000;
  t0 := clock_timestamp();
  select count(*) into n from public.poste_materiel_prix_payes((select jsonb_agg(jsonb_build_object('cle_fournisseur', f, 'cle_article', 'n:CH-' || i, 'cle_unite', 'm2', 'monnaie', 'CHF'))
                                                               from generate_series(1, 20) i));
  ms_prix := extract(epoch from clock_timestamp() - t0) * 1000;
  assert n = 20, format('20 lignes, pas %s', n);
  raise warning 'charge : lier % ms par lien ; une entreprise de 301 postes % ms ; un article % ms ; 20 articles % ms',
    round(ms_lier, 2), round(ms_entreprise, 1), round(ms_article, 1), round(ms_prix, 1);
  assert ms_entreprise < 500 and ms_article < 200 and ms_prix < 200, 'lectures légères';
end;
$$;
reset role;

-- =====================================================================================================================
-- 13. L'entreprise supprimée emporte ses liens ; rien de réel n'a bougé.
do $$
begin
  delete from public.companies where id in ('00000000-0000-4000-8000-0000000c0a00', '00000000-0000-4000-8000-0000000c0b00');
  assert pg_temp.nb_liens() = 0, 'liens emportés avec l''entreprise';
  assert (select count(*) from public.poste_materiel_liens) = (select n_liens from t_avant), 'les autres liens n''ont pas bougé';
  assert (select count(*) from public.price_items) = (select n_prix from t_avant)
     and (select md5(coalesce(string_agg(p::text, '|' order by p.id), '')) from public.price_items p) = (select empreinte_prix from t_avant),
    'price_items : même nombre, même empreinte';
  assert (select count(*) from pg_constraint where conrelid = 'public.price_items'::regclass or confrelid = 'public.price_items'::regclass) = (select n_contraintes_prix from t_avant)
     and (select count(*) from pg_trigger where tgrelid = 'public.price_items'::regclass) = (select n_declencheurs_prix from t_avant)
     and (select count(*) from pg_index where indrelid = 'public.price_items'::regclass) = (select n_index_prix from t_avant),
    'price_items : mêmes contraintes, déclencheurs, index';
  assert (select count(*) from public.prix_achat_documents where fournisseur not like '[Essai]%') = (select n_docs from t_avant)
     and (select count(*) from public.prix_achat_documents where compte and fournisseur not like '[Essai]%') = (select n_comptent from t_avant)
     and (select count(*) from public.prix_achat_lignes li join public.prix_achat_documents d on d.id = li.document_id
          where d.fournisseur not like '[Essai]%') = (select n_lignes from t_avant), 'prix d''achat réels inchangés';
end;
$$;

rollback;

\echo 'poste_materiel : tous les essais passent'
