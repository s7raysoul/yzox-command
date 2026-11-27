-- Essais de la migration 20261128100000 (« prix d'achat fournisseurs ») sur la base locale, sans rien y laisser : tout
-- tourne dans une transaction annulée ; un membre, des fournisseurs, des documents et des lignes « [Essai] », des empreintes
-- factices. Aucune ligne réelle du dossier des factures n'y figure. L'essai passe sur une base vide comme sur une base où
-- les vrais prix sont chargés : chaque vérification ne regarde que les lignes d'essai (fournisseurs « [Essai] … »,
-- identifiants et noms de fichiers d'essai, comptes comparés à ceux relevés au début).
--   1. La forme : tables, RLS, droits (lecture pour l'équipe et le serveur, aucune écriture directe, rien pour anon) ;
--      fonctions (definer pour l'écriture, invoker pour la lecture, search_path vide, rien pour anon) ; hors de la file
--      commune ; le seau privé « achats » et ses trois règles.
--   2. Enregistrer : le contrôle de chaque ligne (exact, écart expliqué, sans objet), la somme et le verdict (juste au
--      centime, arrondi aux 5 centimes en francs seulement, écart, non lu), qui a déposé.
--   3. Les refus : une ligne fausse sans explication, un « prix pour 100 » mal divisé (même expliqué), un rabais positif,
--      une majoration négative, les clés, natures, nombres, dates, empreintes, chemins et lignes non lues illisibles ;
--      rien n'est écrit. Le nom d'origine du fichier n'est jamais gardé.
--   4. Rejouer : même fichier, remplacé sans doublon ; autre fichier au même contenu, « double » ; même facture au même
--      numéro lue autrement, « double » ; même numéro d'offre au contenu différent, deux documents ; une relecture qui
--      rejoint un autre document (contenu ou numéro de facture), refusée.
--   4b. Garder quand même : un document à écart ne compte pas, puis compte ; sans effet la seconde fois ; une relecture du
--      fichier repart de zéro. Le doute de la lecture : ne compte pas d'office, se lève par « Garder », reste comme trace.
--   5. La lecture par article (seulement les documents qui comptent) : factures et offres à part, dernier prix (départagé même à date et heure égales), plus
--      bas, plus haut, achats, lignes, quantité, rabais, avoirs et variantes laissés de côté, regroupement sans numéro d'article, recherche par mots, pages,
--      paramètres refusés.
--   5b. Les lignes mises de côté : rangées et numérotées, « a_voir », avec leur montant s'il se lit ; elles ne font compter
--      les prix que si chacune a son montant et que l'écart égale leur somme à 0,05 près (les deux défauts relevés à la
--      relecture : un total de 10 000 pour 150 lus et 2 de côté ; un total de 10 pour 1 000 lus) ; laisser, taper le prix
--      (mêmes contrôles), refus d'une ligne absente ou déjà décidée ; somme, écart, verdict recalculés ; « compte » jamais
--      remis à faux, vrai dès que le total devient juste ; a_regarder.
--   6. Les droits sous les rôles de l'API : hors équipe, anon, écritures directes ; le stockage.
--   7. Retirer : le chemin rendu, les lignes emportées, sans effet la seconde fois.
--   8. La charge : 5000 lignes, la lecture en quelques millisecondes.
--   9. price_items n'a pas bougé ; le type de tâche « achats » existe, les autres sont gardés ; un fichier n'est lu que par
--      une tâche à la fois (23505 pour la seconde).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/prix_achat.sql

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

-- La bibliothèque de prix, avant : elle ne doit pas bouger.
create temp table t_prix on commit drop as
  select count(*) as n, md5(coalesce(string_agg(p::text, '|' order by p.id), '')) as empreinte from public.price_items p;

create temp table t_ids (cle text primary key, id uuid) on commit drop;
grant select, insert, update on t_ids to authenticated, service_role, anon;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a00000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-prix-achat@exemple.local', '{"full_name":"[Essai] Acheteur"}');

-- =====================================================================================================================
-- 1. La forme.
do $$
declare
  t text;
  f record;
begin
  foreach t in array array['public.prix_achat_documents', 'public.prix_achat_lignes'] loop
    assert (select relrowsecurity from pg_class where oid = t::regclass), t || ' : RLS';
    assert has_table_privilege('authenticated', t, 'select') and has_table_privilege('service_role', t, 'select'), t || ' : lecture';
    assert not has_table_privilege('anon', t, 'select'), t || ' : anon ne lit pas';
    assert not (has_table_privilege('anon', t, 'insert') or has_table_privilege('anon', t, 'update')
             or has_table_privilege('anon', t, 'delete') or has_table_privilege('anon', t, 'truncate')), t || ' : anon n''écrit pas';
    assert not (has_table_privilege('authenticated', t, 'insert') or has_table_privilege('authenticated', t, 'update')
             or has_table_privilege('authenticated', t, 'delete') or has_table_privilege('authenticated', t, 'truncate')),
      t || ' : l''équipe n''écrit pas directement';
    assert not (has_table_privilege('service_role', t, 'insert') or has_table_privilege('service_role', t, 'update')
             or has_table_privilege('service_role', t, 'delete') or has_table_privilege('service_role', t, 'truncate')),
      t || ' : le serveur n''écrit pas directement';
    assert (select count(*) from pg_policy where polrelid = t::regclass) = 1
       and (select polcmd from pg_policy where polrelid = t::regclass) = 'r', t || ' : une seule règle, de lecture';
  end loop;

  for f in
    select p.oid::regprocedure::text as nom, p.proname, p.prosecdef, p.proconfig, p.provolatile
    from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'prix_achat%'
  loop
    assert f.proconfig @> array['search_path=""'], f.nom || ' : search_path vide';
    assert not has_function_privilege('anon', f.nom, 'execute'), f.nom || ' : anon refusé';
    if f.proname in ('prix_achat_ligne_controler', 'prix_achat_ligne_ecrire', 'prix_achat_verdict') then
      -- Les aides privées : personne ne les appelle, et elles n'écrivent qu'à l'intérieur des fonctions d'écriture.
      assert not has_function_privilege('authenticated', f.nom, 'execute') and not has_function_privilege('service_role', f.nom, 'execute')
         and not f.prosecdef, f.nom || ' : aide privée';
    else
      assert has_function_privilege('authenticated', f.nom, 'execute') and has_function_privilege('service_role', f.nom, 'execute'),
        f.nom || ' : équipe et serveur';
      assert (f.proname = 'prix_achat_articles') = not f.prosecdef, f.nom || ' : definer pour écrire, invoker pour lire';
    end if;
  end loop;
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'prix_achat%') = 8,
    'huit fonctions (cinq de l''équipe, trois aides privées)';
  assert to_regprocedure('public.prix_achat_garder(uuid)') is not null
     and to_regprocedure('public.prix_achat_ligne_de_cote(uuid,integer,text,jsonb)') is not null, 'les fonctions de l''écran';
  assert (select pg_get_expr(adbin, adrelid) from pg_attrdef where adrelid = 'public.prix_achat_documents'::regclass
          and adnum = (select attnum from pg_attribute where attrelid = 'public.prix_achat_documents'::regclass and attname = 'lignes_de_cote')) = '''[]''::jsonb',
    'lignes_de_cote : [] par défaut';
  assert (select attgenerated = 's' from pg_attribute where attrelid = 'public.prix_achat_documents'::regclass and attname = 'a_regarder'),
    'a_regarder tenue par la base';
  assert to_regclass('public.prix_achat_documents_a_regarder_idx') is not null, 'index des documents à regarder';
  assert (select indisunique and pg_get_expr(indpred, indrelid) like '%achats%queued%running%'
          from pg_index where indexrelid = 'public.jobs_achats_un_fichier_unique'::regclass), 'un fichier, une lecture à la fois';
  assert (select attnotnull and atthasdef from pg_attribute where attrelid = 'public.prix_achat_lignes'::regclass and attname = 'saisie_main'),
    'saisie_main';
  assert (select provolatile from pg_proc where oid = 'public.prix_achat_articles(text,text,integer,integer)'::regprocedure) = 's', 'lecture stable';
  assert position('prix_achat' in pg_get_functiondef('public.file_commune()'::regprocedure)) = 0, 'hors de la file commune';

  assert not exists (select 1 from pg_attribute where attrelid = 'public.prix_achat_documents'::regclass and attname = 'nom_fichier'
                     and not attisdropped), 'pas de nom d''origine du fichier';
  assert (select indisunique from pg_index where indexrelid = 'public.prix_achat_documents_numero_unique'::regclass),
    'une facture (un avoir) par fournisseur et numéro';
  assert (select not public and file_size_limit = 20971520 from storage.buckets where id = 'achats'), 'seau privé, 20 Mo';
  assert (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and polname like '%pièces d''achat%') = 3,
    'trois règles du seau';
  assert not exists (select 1 from pg_policy where polrelid = 'storage.objects'::regclass and polname like '%pièces d''achat%'
                     and polcmd = 'w'), 'pas de remplacement de fichier';
  assert not exists (select 1 from pg_policy where polrelid = 'storage.objects'::regclass and polname like '%pièces d''achat%'
                     and polroles <> array['authenticated'::regrole::oid]), 'règles pour l''équipe seulement';
end;
$$;

-- =====================================================================================================================
-- 2. Enregistrer, en membre de l'équipe.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a00000-0000-4000-8000-00000000a001","role":"authenticated"}', true) \g /dev/null

do $$
declare
  j jsonb;
  d public.prix_achat_documents;
begin
  -- Une facture juste : un article à 4 décimales (prix pour 100), un écart expliqué, des frais, un rabais, un gratuit.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","numero_document":"E-1001","date_document":"2026-07-01",
      "monnaie":"CHF","total_ht_imprime":300.00,"empreinte_fichier":"E5A00000000000000000000000000001",
      "chemin_fichier":"e5a00000000000000000000000000001.pdf","nom_fichier":"[Essai] Chantier Dupont, facture 1, un nom très long à ignorer, encore et encore, sans limite de longueur pour un champ jamais gardé, ni contrôlé, ni rangé dans la base, jamais : il porte souvent le nom du client ou du chantier, que toute l équipe lirait sinon. Fin du nom [Essai]..........................................................................................pdf"}',
    '[{"article":"ART-1","designation":"Vis à bois fraisée","complement":"tête Torx","quantite":1000,"unite":"PCE",
       "prix_brut":15.09,"rabais_pct":-25,"prix_net":11.32,"prix_pour":100,"prix_net_unitaire":0.1132,"montant":113.20,"nature":"article"},
      {"article":"ART-2","designation":"Équerre renforcée","quantite":0.374,"unite":"KG","prix_net_unitaire":520.0,
       "montant":194.69,"nature":"article","explication":"quantité imprimée arrondie"},
      {"designation":"Frais de port","quantite":1,"prix_net":12,"majoration_pct":20,"prix_net_unitaire":12,"montant":12.00,"nature":"frais"},
      {"article":"998001","designation":"Rabais","quantite":1,"prix_net_unitaire":-19.89,"montant":-19.89,"nature":"article"},
      {"designation":"Échantillon","quantite":1,"prix_net_unitaire":0,"montant":0,"nature":"gratuit"}]');
  assert j ->> 'action' = 'cree' and j ->> 'verdict' = 'juste' and (j ->> 'compte')::boolean, 'F1 : ' || j::text;
  assert (j ->> 'somme_des_lignes')::numeric = 300 and (j ->> 'ecart')::numeric = 0 and (j ->> 'nombre_lignes')::int = 5
     and (j ->> 'lignes_expliquees')::int = 1, 'F1 : somme, écart, lignes';
  insert into t_ids values ('F1', (j ->> 'id')::uuid);
  select * into d from public.prix_achat_documents where id = (j ->> 'id')::uuid;
  assert d.empreinte_fichier = 'e5a00000000000000000000000000001', 'empreinte en minuscules';
  assert d.depose_par = 'e5a00000-0000-4000-8000-00000000a001' and d.remplace_le is null, 'déposé par le membre';
  assert d.cle_fournisseur = 'essai bois du jorat sa' or d.cle_fournisseur like '%bois du jorat sa', 'clé du fournisseur : ' || d.cle_fournisseur;
  assert (select string_agg(controle, ',' order by rang) from public.prix_achat_lignes where document_id = d.id)
       = 'exact,écart expliqué,exact,exact,exact', 'contrôle des lignes';
  assert (select ecart from public.prix_achat_lignes where document_id = d.id and rang = 2) = 194.69 - 0.374 * 520, 'écart gardé';
  assert (select cle_article from public.prix_achat_lignes where document_id = d.id and rang = 3) = 'd:frais de port', 'clé sans numéro';

  -- Une deuxième facture du même article, plus tard ; l'article deux fois sur la facture ; un acompte (sans objet).
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","numero_document":"E-1002","date_document":"2026-08-01",
      "total_ht_imprime":120.00,"empreinte_fichier":"e5a00000000000000000000000000002"}',
    '[{"article":"ART-1","designation":"Vis à bois fraisée","complement":"tête Torx","quantite":500,"unite":"PCE","prix_net_unitaire":0.12,"montant":60.00,"nature":"article"},
      {"article":"ART-1","designation":"Vis à bois fraisée","quantite":500,"unite":"PCE","prix_net_unitaire":0.1,"montant":50.00,"nature":"article"},
      {"designation":"Acompte 1 %","quantite":1,"prix_net_unitaire":1000,"montant":10.00,"nature":"acompte"}]');
  assert j ->> 'action' = 'cree' and j ->> 'verdict' = 'juste', 'F2 : ' || j::text;
  insert into t_ids values ('F2', (j ->> 'id')::uuid);
  assert (select controle from public.prix_achat_lignes where document_id = (j ->> 'id')::uuid and rang = 3) = 'sans objet', 'acompte';

  -- Une offre : une variante hors total (comptée dans les prix proposés, pas dans la somme).
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"offre","numero_document":"O-77","version":"1","date_document":"2026-09-01",
      "total_ht_imprime":100.00,"empreinte_fichier":"e5a00000000000000000000000000003"}',
    '[{"article":"ART-1","designation":"Vis à bois fraisée","quantite":100,"unite":"PCE","prix_net_unitaire":0.09,"montant":9.00,"nature":"article"},
      {"article":"ART-3","designation":"Variante mélèze","quantite":10,"unite":"M2","prix_net_unitaire":9.1,"montant":91.00,"nature":"article","hors_total":true},
      {"article":"ART-4","designation":"Lame sapin","quantite":1,"unite":"M2","prix_net_unitaire":91,"montant":91.00,"nature":"article"}]');
  assert j ->> 'verdict' = 'juste' and (j ->> 'somme_des_lignes')::numeric = 100, 'offre : variante hors somme ' || j::text;
  insert into t_ids values ('O1', (j ->> 'id')::uuid);

  -- Un avoir : un retour de l'article (ni prix payé, ni prix proposé).
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"avoir","numero_document":"A-5","date_document":"2026-09-15",
      "total_ht_imprime":-11.32,"empreinte_fichier":"e5a00000000000000000000000000004"}',
    '[{"article":"ART-1","designation":"Vis à bois fraisée","quantite":-100,"unite":"PCE","prix_net_unitaire":0.1132,"montant":-11.32,"nature":"article"}]');
  assert j ->> 'verdict' = 'juste', 'avoir : ' || j::text;

  -- Non lu : sans numéro, sans total, sans ligne ; l'explication est gardée.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","explication":"[Essai] image sans texte",
      "empreinte_fichier":"e5a00000000000000000000000000000e5a00000000000000000000000000005"}', '[]');
  assert j ->> 'verdict' = 'non lu' and (j ->> 'nombre_lignes')::int = 0 and not (j ->> 'compte')::boolean, 'non lu : ' || j::text;
  assert (select a_regarder from public.prix_achat_documents where id = (j ->> 'id')::uuid), 'non lu : à regarder';
  assert (select explication from public.prix_achat_documents where id = (j ->> 'id')::uuid) = '[Essai] image sans texte', 'explication';
  -- Un second illisible, autre fichier : pas pris pour un double (sans numéro, la clé du contenu ne vaut pas).
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","empreinte_fichier":"e5a00000000000000000000000000006"}', '[]');
  assert j ->> 'action' = 'cree', 'deux illisibles : ' || j::text;

  -- En francs, l'arrondi aux 5 centimes est juste ; en euros, c'est un écart ; un centime sans arrondi, un écart.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Quincaillerie de l''Écluse","type_document":"facture","numero_document":"Q-1","date_document":"2026-07-10",
      "total_ht_imprime":10.05,"empreinte_fichier":"e5a00000000000000000000000000007"}',
    '[{"designation":"Colle PU 310 ml","quantite":1,"unite":"pce","prix_net_unitaire":10.03,"montant":10.03,"nature":"article"}]');
  assert j ->> 'verdict' = 'juste' and (j ->> 'ecart')::numeric = 0.02, 'arrondi suisse : ' || j::text;
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Quincaillerie de l''Écluse","type_document":"facture","numero_document":"Q-2","date_document":"2026-07-20",
      "monnaie":"EUR","total_ht_imprime":10.05,"empreinte_fichier":"e5a00000000000000000000000000008"}',
    '[{"designation":"Colle PU 310 ml","quantite":2,"unite":"PCE","prix_net_unitaire":5.015,"montant":10.03,"nature":"article"}]');
  assert j ->> 'verdict' = 'écart' and not (j ->> 'compte')::boolean, 'euros, pas d''arrondi : ' || j::text;
  insert into t_ids values ('Q2', (j ->> 'id')::uuid);
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Quincaillerie de l''Écluse","type_document":"facture","numero_document":"Q-3","date_document":"2026-07-25",
      "total_ht_imprime":10.04,"lignes_non_lues":1,"explication":"[Essai] une ligne non lue","empreinte_fichier":"e5a00000000000000000000000000009"}',
    '[{"designation":"Colle PU 310 ml","quantite":1,"unite":"Pce ","prix_net_unitaire":10.03,"montant":10.03,"nature":"article"}]');
  assert j ->> 'verdict' = 'écart' and (j ->> 'ecart')::numeric = 0.01, 'un centime : ' || j::text;
  -- Une ligne mise de côté donnée par son nombre seul (sans la ligne, donc sans montant) : rien n'explique l'écart, les
  -- prix ne comptent pas d'office.
  assert not (j ->> 'compte')::boolean, 'le nombre seul : ne compte pas';
  assert (select a_regarder and lignes_de_cote = '[]'::jsonb from public.prix_achat_documents where id = (j ->> 'id')::uuid),
    'le nombre seul : à regarder';
  insert into t_ids values ('Q3', (j ->> 'id')::uuid);
  assert (select lignes_non_lues from public.prix_achat_documents where id = (j ->> 'id')::uuid) = 1, 'lignes non lues';
end;
$$;

-- =====================================================================================================================
-- 3. Les refus : rien n'est écrit.
do $$
declare
  n_docs bigint := (select count(*) from public.prix_achat_documents);
  n_lignes bigint := (select count(*) from public.prix_achat_lignes);
  doc constant text := '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","numero_document":"E-9","total_ht_imprime":529.98,"empreinte_fichier":"e5a000000000000000000000000000ff"}';
  r text;
begin
  -- La ligne fausse, sans explication : tout le document est refusé, la ligne et les deux nombres sont dits.
  r := pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":1.019,"prix_net_unitaire":520,"montant":529.98,"nature":"article"}]'));
  assert r like '22023 Ligne 1 : quantité × prix net par unité = 529.8800 ≠ montant 529.98%', 'ligne fausse : ' || r;
  -- Une deuxième ligne fausse après une juste : c'est la ligne 2 qui est dite.
  r := pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":1,"prix_net_unitaire":500,"montant":500,"nature":"article"},
      {"designation":"Liteau","quantite":3,"prix_net_unitaire":10,"montant":29.98,"nature":"frais"}]'));
  assert r like '22023 Ligne 2 :%', 'ligne 2 : ' || r;
  -- Une explication vide ne compte pas.
  r := pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":1.019,"prix_net_unitaire":520,"montant":529.98,"nature":"article","explication":"  "}]'));
  assert r like '22023 Ligne 1 :%', 'explication vide : ' || r;
  -- La tolérance : 0,005 + 0,00005 par unité de quantité (ici 150.48 × 18.282 = 2751.07536 ; écart 0.00536 < 0.0125).
  r := pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$,
    replace(replace(doc, '529.98', '2751.07'), 'ff"', 'fe"'),
    '[{"designation":"Lambris","quantite":150.48,"prix_net_unitaire":18.282,"montant":2751.07,"nature":"article"}]'));
  assert r = '', 'dans la tolérance : ' || r;
  perform public.prix_achat_retirer((select id from public.prix_achat_documents where empreinte_fichier = 'e5a000000000000000000000000000fe'));

  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":1,"prix_net_unitaire":529.98,"montant":529.98,"nature":"article","prix":1}]')) like '22023 Ligne 1 : clé inconnue « prix »%', 'clé de ligne';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '"fournisseur"', '"fournisseur_nom"')))
    like '22023 Document : clé inconnue%', 'clé du document';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":1,"prix_net_unitaire":529.98,"montant":529.98,"nature":"remise"}]')) like '22023 Ligne 1 : nature%', 'nature';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":1,"prix_net_unitaire":529.985,"montant":529.985,"nature":"article"}]')) like '22023 Ligne 1 : montant%', 'centimes';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":"1","prix_net_unitaire":529.98,"montant":529.98,"nature":"article"}]')) like '22023 Ligne 1 : « quantite » doit être un nombre%', 'nombre en texte';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","prix_net_unitaire":529.98,"montant":529.98,"nature":"article"}]')) like '22023 Ligne 1 : quantité, prix%', 'quantité absente';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"  ","quantite":1,"prix_net_unitaire":529.98,"montant":529.98,"nature":"article"}]')) like '22023 Ligne 1 : il faut une désignation%', 'désignation';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":1,"prix_net_unitaire":529.98,"montant":529.98,"nature":"article","prix_pour":0}]')) like '22023 Ligne 1 : « prix_pour »%', 'prix pour';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc, '{"lignes":[]}')) like '22023 Lignes illisibles%', 'pas un tableau';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '"empreinte_fichier":"e5a000000000000000000000000000ff"', '"empreinte_fichier":"facture.pdf"')))
    like '22023 Document : l''empreinte%', 'empreinte illisible';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, ',"empreinte_fichier":"e5a000000000000000000000000000ff"', '')))
    like '22023 Document : l''empreinte%', 'empreinte absente';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"chemin_fichier":"Facture Dupont.pdf"}')))
    like '22023 Document : le chemin%', 'chemin avec un nom';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"chemin_fichier":"e5a000000000000000000000000000aa.pdf"}')))
    like '22023 Document : le chemin%', 'chemin d''un autre fichier';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"date_document":"31.07.2026"}')))
    like '22023 Document : date%', 'date suisse';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"date_document":"2026-02-30"}')))
    like '22023 Document : date « 2026-02-30 » impossible%', 'date impossible';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '"facture"', '"bon"')))
    like '22023 Document : type%', 'type';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"monnaie":"chf"}')))
    like '22023 Document : monnaie%', 'monnaie';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"company_id":"00000000-0000-4000-8000-0000000a0fff"}')))
    like '22023 Document : entreprise introuvable%', 'entreprise';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '"[Essai] Bois du Jorat SA"', '" "')))
    like '22023 Document : le fournisseur%', 'fournisseur';
  assert pg_temp.erreur($q$select public.prix_achat_enregistrer(null, '[]')$q$) like '22023 Document illisible%', 'document nul';

  -- Un « prix pour 100 » mal divisé : refusé, même avec une explication.
  r := pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, replace(doc, '529.98', '11.32'),
    '[{"designation":"Vis","quantite":100,"prix_net":11.32,"prix_pour":100,"prix_net_unitaire":0.001132,"montant":11.32,
       "nature":"article","explication":"[Essai] tout va bien"}]'));
  assert r like '22023 Ligne 1 : prix net par unité 0.001132 × prix pour 100 = 0.1132 ≠ prix net 11.32%', 'prix pour 100 : ' || r;
  -- À 1 % près (1 centime au moins) : 4.727 × 1 pour un prix net imprimé 4.70, accepté (écart 0,027 < 0,047).
  r := pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$,
    replace(replace(doc, '529.98', '47.27'), 'ff"', 'fd"'),
    '[{"designation":"Lambris","quantite":10,"prix_net":4.70,"prix_pour":1,"prix_net_unitaire":4.727,"montant":47.27,"nature":"article"}]'));
  assert r = '', 'prix net à 1 % près : ' || r;
  perform public.prix_achat_retirer((select id from public.prix_achat_documents where empreinte_fichier = 'e5a000000000000000000000000000fd'));
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":1,"rabais_pct":25,"prix_net_unitaire":529.98,"montant":529.98,"nature":"article"}]'))
    like '22023 Ligne 1 : rabais 25 : un rabais s''écrit négatif (-25 pour 25 % de moins)%', 'rabais positif';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, doc,
    '[{"designation":"Poutre","quantite":1,"majoration_pct":-5,"prix_net_unitaire":529.98,"montant":529.98,"nature":"article"}]'))
    like '22023 Ligne 1 : majoration -5 : une majoration s''écrit positive%', 'majoration négative';
  -- Lignes non lues : un entier de 0 à 10000, contrôlé avant d'être rangé.
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"lignes_non_lues":1.5}')))
    like '22023 Document : « lignes_non_lues » doit être un nombre entier de 0 à 10000 (reçu : 1.5)%', 'lignes non lues : 1,5';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"lignes_non_lues":-1}')))
    like '22023 Document : « lignes_non_lues »%', 'lignes non lues : -1';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"lignes_non_lues":99999999999}')))
    like '22023 Document : « lignes_non_lues »%', 'lignes non lues : trop';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$, replace(doc, '}', ',"lignes_non_lues":"2"}')))
    like '22023 Document : « lignes_non_lues » doit être un nombre%', 'lignes non lues : texte';

  assert (select count(*) from public.prix_achat_documents) = n_docs and (select count(*) from public.prix_achat_lignes) = n_lignes,
    'rien n''est écrit par un refus';
end;
$$;

-- =====================================================================================================================
-- 4. Rejouer.
do $$
declare
  f1 uuid := (select id from t_ids where cle = 'F1');
  n_docs bigint := (select count(*) from public.prix_achat_documents);
  j jsonb;
  r text;
begin
  -- Même fichier, relu : même identifiant, lignes remplacées, aucun doublon ; le chemin connu est gardé.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","numero_document":"E-1001","date_document":"2026-07-01",
      "total_ht_imprime":301.80,"empreinte_fichier":"e5a00000000000000000000000000001"}',
    '[{"article":"ART-1","designation":"Vis à bois fraisée","quantite":1000,"unite":"PCE","prix_net_unitaire":0.115,"montant":115.00,"nature":"article"},
      {"article":"ART-2","designation":"Équerre renforcée","quantite":0.374,"unite":"KG","prix_net_unitaire":520.0,"montant":194.69,"nature":"article","explication":"quantité imprimée arrondie"},
      {"designation":"Frais de port","quantite":1,"prix_net_unitaire":12,"montant":12.00,"nature":"frais"},
      {"article":"998001","designation":"Rabais","quantite":1,"prix_net_unitaire":-19.89,"montant":-19.89,"nature":"article"}]');
  assert j ->> 'action' = 'remplace' and (j ->> 'id')::uuid = f1 and j ->> 'verdict' = 'juste', 'remplacé : ' || j::text;
  assert (select count(*) from public.prix_achat_documents) = n_docs, 'aucun doublon';
  assert (select count(*) from public.prix_achat_lignes where document_id = f1) = 4, 'lignes remplacées';
  assert (select prix_net_unitaire from public.prix_achat_lignes where document_id = f1 and rang = 1) = 0.115, 'nouvelle lecture';
  assert (select chemin_fichier = 'e5a00000000000000000000000000001.pdf'
                 and remplace_le is not null and depose_par = 'e5a00000-0000-4000-8000-00000000a001'
          from public.prix_achat_documents where id = f1), 'chemin et dépôt gardés';

  -- Un autre fichier au même contenu : « double », rien n'est écrit.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[ESSAI] bois du jorat sa ","type_document":"facture","numero_document":"E-1001","date_document":"2026-07-01",
      "total_ht_imprime":301.8,"empreinte_fichier":"e5a00000000000000000000000000011","nom_fichier":"[Essai] facture 1 (1).pdf"}',
    '[{"article":"ART-1","designation":"Vis a bois fraisee","complement":"autre complément","quantite":1000.0,"unite":"PCE","prix_net_unitaire":0.1150,"montant":115,"nature":"article"},
      {"article":"ART-2","designation":"Équerre renforcée","quantite":0.374,"unite":"KG","prix_net_unitaire":520,"montant":194.69,"nature":"article","explication":"quantité imprimée arrondie"},
      {"designation":"Frais de port","quantite":1,"prix_net_unitaire":12,"montant":12,"nature":"frais"},
      {"article":"998001","designation":"Rabais","quantite":1,"prix_net_unitaire":-19.89,"montant":-19.89,"nature":"article"}]');
  assert j ->> 'action' = 'double' and (j ->> 'id')::uuid = f1, 'double : ' || j::text;
  assert (select count(*) from public.prix_achat_documents) = n_docs
     and not exists (select 1 from public.prix_achat_documents where empreinte_fichier = 'e5a00000000000000000000000000011'), 'double : rien d''écrit';

  -- La même facture (même fournisseur, même numéro), lue autrement depuis un autre fichier : « double », rien d'écrit.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","numero_document":" E-1001 ","date_document":"2026-07-02",
      "total_ht_imprime":12.00,"empreinte_fichier":"e5a00000000000000000000000000012"}',
    '[{"designation":"Frais de port, autre lecture","quantite":1,"prix_net_unitaire":12,"montant":12.00,"nature":"frais"}]');
  assert j ->> 'action' = 'double' and (j ->> 'id')::uuid = f1, 'facture au même numéro : ' || j::text;
  assert (select count(*) from public.prix_achat_documents) = n_docs, 'facture au même numéro : rien d''écrit';
  -- Une facture d'un autre fournisseur au même numéro, ou une offre au même numéro : d'autres documents.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Quincaillerie de l''Écluse","type_document":"facture","numero_document":"E-1001","total_ht_imprime":12.00,
      "empreinte_fichier":"e5a00000000000000000000000000014"}',
    '[{"designation":"Frais de port","quantite":1,"prix_net_unitaire":12,"montant":12.00,"nature":"frais"}]');
  assert j ->> 'action' = 'cree', 'autre fournisseur, même numéro : ' || j::text;

  -- Même numéro d'offre, même date, sans version, contenu différent (une offre revue) : un second document.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"offre","numero_document":"O-77","version":"1","date_document":"2026-09-01",
      "total_ht_imprime":12.00,"empreinte_fichier":"e5a00000000000000000000000000015"}',
    '[{"article":"ART-4","designation":"Lame sapin","quantite":1,"unite":"M2","prix_net_unitaire":12,"montant":12.00,"nature":"article"}]');
  assert j ->> 'action' = 'cree' and (j ->> 'id')::uuid <> (select id from t_ids where cle = 'O1'), 'offre revue : ' || j::text;
  insert into t_ids values ('O1b', (j ->> 'id')::uuid);

  -- Ce second fichier, relu avec le contenu du premier : refusé (il faut d'abord retirer l'un des deux).
  r := pg_temp.erreur($q$select public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"offre","numero_document":"O-77","version":"1","date_document":"2026-09-01",
      "total_ht_imprime":100.00,"empreinte_fichier":"e5a00000000000000000000000000015"}',
    '[{"article":"ART-1","designation":"Vis à bois fraisée","quantite":100,"unite":"PCE","prix_net_unitaire":0.09,"montant":9.00,"nature":"article"},
      {"article":"ART-3","designation":"Variante mélèze","quantite":10,"unite":"M2","prix_net_unitaire":9.1,"montant":91.00,"nature":"article","hors_total":true},
      {"article":"ART-4","designation":"Lame sapin","quantite":1,"unite":"M2","prix_net_unitaire":91,"montant":91.00,"nature":"article"}]')$q$);
  assert r like '23505 Cette nouvelle lecture du fichier a le même contenu%', 'relecture qui rejoint un autre contenu : ' || r;
  assert (select total_ht_imprime from public.prix_achat_documents where id = (select id from t_ids where cle = 'O1b')) = 12, 'rien de changé';

  -- Le fichier de la facture E-1002, relu avec le numéro E-1001 : refusé.
  r := pg_temp.erreur($q$select public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","numero_document":"E-1001","date_document":"2026-08-01",
      "total_ht_imprime":120.00,"empreinte_fichier":"e5a00000000000000000000000000002"}',
    '[{"designation":"Frais de port","quantite":1,"prix_net_unitaire":120,"montant":120.00,"nature":"frais"}]')$q$);
  assert r like '23505 Cette nouvelle lecture du fichier porte le numéro d''une autre facture du même fournisseur%', 'relecture au numéro d''une autre : ' || r;
  assert (select numero_document from public.prix_achat_documents where id = (select id from t_ids where cle = 'F2')) = 'E-1002', 'E-1002 inchangée';

  -- Départage du dernier prix : deux factures du même jour, déposées dans la même transaction (même heure) ; la plus
  -- grande par numéro gagne, quel que soit l'ordre du dépôt.
  perform public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","numero_document":"T-2","date_document":"2026-10-01",
      "total_ht_imprime":2.00,"empreinte_fichier":"e5a00000000000000000000000000016"}',
    '[{"article":"ART-9","designation":"Cheville","quantite":1,"unite":"PCE","prix_net_unitaire":2,"montant":2.00,"nature":"article"}]');
  perform public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Bois du Jorat SA","type_document":"facture","numero_document":"T-1","date_document":"2026-10-01",
      "total_ht_imprime":1.00,"empreinte_fichier":"e5a00000000000000000000000000017"}',
    '[{"article":"ART-9","designation":"Cheville","quantite":1,"unite":"PCE","prix_net_unitaire":1,"montant":1.00,"nature":"article"}]');
end;
$$;

-- =====================================================================================================================
-- 4b. Garder quand même.
do $$
declare
  q2 uuid := (select id from t_ids where cle = 'Q2');
  j jsonb;
begin
  assert (select not compte and a_regarder and garde_le is null from public.prix_achat_documents where id = q2), 'Q-2 : ne compte pas';
  assert not exists (select 1 from public.prix_achat_articles(null, 'factures', 1000, 0) x
                     where x.fournisseur like '[Essai]%' and x.monnaie = 'EUR'), 'ses prix ne sont pas lus';
  assert public.prix_achat_garder(q2) = '{"action": "garde"}', 'gardé';
  assert (select compte and not a_regarder and garde_par = 'e5a00000-0000-4000-8000-00000000a001' and garde_le is not null
          from public.prix_achat_documents where id = q2), 'qui et quand';
  assert exists (select 1 from public.prix_achat_articles(null, 'factures', 1000, 0) x
                 where x.fournisseur like '[Essai]%' and x.monnaie = 'EUR'), 'ses prix sont lus';
  assert public.prix_achat_garder(q2) = '{"action": "deja"}', 'deux fois : sans effet';
  assert public.prix_achat_garder('00000000-0000-4000-8000-0000000a0fff') = '{"action": "absent"}', 'absent';
  assert pg_temp.erreur($q$select public.prix_achat_garder(null)$q$) like '22023%', 'document obligatoire';
  -- Une relecture du même fichier repart de zéro : le « Garder » de l'ancienne lecture ne vaut plus.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Quincaillerie de l''Écluse","type_document":"facture","numero_document":"Q-2","date_document":"2026-07-20",
      "monnaie":"EUR","total_ht_imprime":10.05,"empreinte_fichier":"e5a00000000000000000000000000008"}',
    '[{"designation":"Colle PU 310 ml","quantite":2,"unite":"PCE","prix_net_unitaire":5.015,"montant":10.03,"nature":"article"}]');
  assert j ->> 'action' = 'remplace' and not (j ->> 'compte')::boolean, 'relu : ' || j::text;
  assert (select not compte and garde_par is null and garde_le is null and a_regarder from public.prix_achat_documents where id = q2),
    'relu : à regarder de nouveau';
  assert public.prix_achat_garder(q2) ->> 'action' = 'garde', 'gardé de nouveau';
  assert public.prix_achat_garder((select id from t_ids where cle = 'Q3')) ->> 'action' = 'garde', 'Q-3 gardé';

  -- Le doute de la lecture : un total juste ne suffit pas ; « Garder » le lève, le texte reste.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Quincaillerie de l''Écluse","type_document":"facture","numero_document":"Q-9","date_document":"2026-07-21",
      "total_ht_imprime":8.00,"doute":"  [Essai] une lecture y voit une vente  ","empreinte_fichier":"e5a00000000000000000000000000031"}',
    '[{"designation":"Mastic acrylique","quantite":1,"prix_net_unitaire":8,"montant":8.00,"nature":"article"}]');
  assert j ->> 'verdict' = 'juste' and not (j ->> 'compte')::boolean, 'doute : juste mais ne compte pas ' || j::text;
  assert (select doute = '[Essai] une lecture y voit une vente' and a_regarder from public.prix_achat_documents where id = (j ->> 'id')::uuid),
    'doute gardé, à regarder';
  assert not exists (select 1 from public.prix_achat_articles('ecluse mastic', 'factures', 1000, 0)), 'doute : prix non lus';
  assert public.prix_achat_garder((j ->> 'id')::uuid) ->> 'action' = 'garde', 'doute levé';
  assert (select compte and not a_regarder and doute is not null and garde_le is not null
          from public.prix_achat_documents where id = (j ->> 'id')::uuid), 'doute : trace gardée';
  assert exists (select 1 from public.prix_achat_articles('ecluse mastic', 'factures', 1000, 0)), 'doute levé : prix lus';
  -- Relu sans doute : repart de zéro (plus de doute, plus de « Garder », compte selon le verdict).
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Quincaillerie de l''Écluse","type_document":"facture","numero_document":"Q-9","date_document":"2026-07-21",
      "total_ht_imprime":8.00,"empreinte_fichier":"e5a00000000000000000000000000031"}',
    '[{"designation":"Mastic acrylique","quantite":1,"prix_net_unitaire":8,"montant":8.00,"nature":"article"}]');
  assert j ->> 'action' = 'remplace' and (j ->> 'compte')::boolean, 'relu sans doute : ' || j::text;
  assert (select doute is null and garde_le is null from public.prix_achat_documents where id = (j ->> 'id')::uuid), 'relu : le doute est levé par la lecture';
  -- Un doute vide ne compte pas ; trop long ou pas un texte : refusé.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Quincaillerie de l''Écluse","type_document":"facture","numero_document":"Q-9","date_document":"2026-07-21",
      "total_ht_imprime":8.00,"doute":"   ","empreinte_fichier":"e5a00000000000000000000000000031"}',
    '[{"designation":"Mastic acrylique","quantite":1,"prix_net_unitaire":8,"montant":8.00,"nature":"article"}]');
  assert (j ->> 'compte')::boolean, 'doute vide : ignoré';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, '[]')$q$,
    '{"fournisseur":"[Essai] x","type_document":"facture","empreinte_fichier":"e5a00000000000000000000000000032","doute":"' || repeat('d', 201) || '"}'))
    like '22023 Document : « doute » dépasse 200 caractères%', 'doute trop long';
  assert pg_temp.erreur($q$select public.prix_achat_enregistrer('{"fournisseur":"[Essai] x","type_document":"facture","empreinte_fichier":"e5a00000000000000000000000000032","doute":true}', '[]')$q$)
    like '22023 Document : « doute » doit être un texte%', 'doute : un texte';
end;
$$;

-- =====================================================================================================================
-- 5. La lecture par article.
do $$
declare
  a record;
  n integer;
  n_essai integer;
  n_tout integer;
begin
  create temp table t_fact on commit drop as
    select * from public.prix_achat_articles(null, 'factures', 1000, 0) x where x.fournisseur like '[Essai]%';
  create temp table t_off on commit drop as
    select * from public.prix_achat_articles(null, 'offres', 1000, 0) x where x.fournisseur like '[Essai]%';
  -- Prix payés : factures, nature article, quantité et prix positifs, hors variantes.
  select * into a from t_fact x where x.cle_article = 'n:ART-1';
  -- F1 (relue) : 0.115 × 1000 le 1.7 ; F2 : 0.12 × 500 et 0.10 × 500 le 1.8 ; l'avoir et l'offre ne comptent pas.
  assert a.dernier_prix = 0.1 and a.dernier_le = '2026-08-01' and a.dernier_document_id = (select id from t_ids where cle = 'F2')
     and a.dernier_type = 'facture' and a.dernier_numero = 'E-1002', 'ART-1 : dernier prix ' || row(a)::text;
  assert a.prix_min = 0.1 and a.prix_max = 0.12 and a.achats = 2 and a.lignes = 3 and a.quantite_totale = 2000,
    'ART-1 : plus bas, plus haut, achats ' || row(a)::text;
  assert a.fournisseur = '[Essai] Bois du Jorat SA' and a.unite = 'PCE' and a.cle_unite = 'pce' and a.monnaie = 'CHF', 'ART-1 : libellés';
  assert not exists (select 1 from t_fact x where x.article = '998001'), 'le rabais n''est pas un prix';
  assert not exists (select 1 from t_fact x where x.cle_article = 'd:frais de port'), 'les frais non plus';
  assert (select dernier_prix = 2 and dernier_numero = 'T-2' from t_fact x where x.cle_article = 'n:ART-9'), 'départage : le plus grand numéro';
  select * into a from t_fact x where x.cle_article = 'n:ART-2';
  assert a.lignes_expliquees = 1 and a.dernier_prix = 520, 'ART-2 : écart expliqué signalé';
  -- Sans numéro d'article : la désignation ; « pce », « PCE », « Pce  » ensemble ; francs et euros à part.
  assert (select lignes from t_fact x where x.cle_article = 'd:colle pu 310 ml' and x.monnaie = 'CHF') = 2, 'colle en francs, deux lignes';
  assert (select dernier_prix from t_fact x where x.cle_article = 'd:colle pu 310 ml' and x.monnaie = 'EUR') = 5.015, 'colle en euros à part';
  assert (select count(*) from t_fact) = 6, 'six articles payés d''essai (le mastic de la partie 4b compris) : ' || (select string_agg(cle_article, ', ') from t_fact);

  -- Prix proposés : offres et confirmations, variantes comprises ; l'offre revue (O-77, même jour) donne ART-4 à 12 ou 91 :
  -- le départage la prend par l'identifiant, le même à chaque lecture.
  assert (select string_agg(x.article || '=' || x.dernier_prix, ',' order by x.article) from t_off x where x.article <> 'ART-4')
       = 'ART-1=0.09,ART-3=9.1', 'offres';
  assert (select achats = 2 and prix_min = 12 and prix_max = 91 from t_off x where x.article = 'ART-4'), 'offre revue comptée';
  assert (select dernier_document_id from t_off x where x.article = 'ART-4')
       = (select dernier_document_id from public.prix_achat_articles('lame sapin', 'offres', 1000, 0) x where x.fournisseur like '[Essai]%'),
    'départage stable';

  -- Recherche par mots : sans accents ni majuscules, dans le désordre, le fournisseur compris ; tous les mots. Chaque
  -- recherche porte aussi « jorat » ou « ecluse », les noms des fournisseurs d'essai.
  assert (select count(*) from public.prix_achat_articles('VIS fraisee jorat', 'factures', 1000, 0)) = 1, 'recherche : vis';
  assert (select count(*) from public.prix_achat_articles('torx jorat', 'factures', 1000, 0)) = 1, 'recherche : complément d''une ligne ancienne';
  assert (select count(*) from public.prix_achat_articles('écluse colle', 'factures', 1000, 0)) = 2, 'recherche : fournisseur et mot';
  assert (select count(*) from public.prix_achat_articles('[essai] du jorat', 'factures', 1000, 0)) = 3, 'recherche : un fournisseur';
  assert (select count(*) from public.prix_achat_articles('vis colle jorat', 'factures', 1000, 0)) = 0, 'recherche : tous les mots';
  assert (select count(*) from public.prix_achat_articles('jorat 100%', 'factures', 1000, 0)) = 0, '% pris tel quel';
  select count(*) into n_tout from public.prix_achat_articles(null, 'factures', 1000, 0);
  assert (select count(*) from public.prix_achat_articles('   ', 'factures', 1000, 0)) = n_tout, 'recherche vide : tout';

  -- Pages (sur les articles d'essai d'un fournisseur) : le total ne dépend pas de la page.
  select count(*) into n_essai from t_fact x where x.fournisseur = '[Essai] Bois du Jorat SA';
  assert n_essai = 3, 'trois articles payés chez [Essai] Bois du Jorat SA';
  select count(*) into n from public.prix_achat_articles('[essai] bois du jorat', 'factures', 2, 0) x;
  assert n = 2, 'page de 2';
  assert (select max(x.total) from public.prix_achat_articles('[essai] bois du jorat', 'factures', 2, 2) x) = 3
     and (select count(*) from public.prix_achat_articles('[essai] bois du jorat', 'factures', 2, 2)) = 1
     and (select count(*) from public.prix_achat_articles('[essai] bois du jorat', 'factures', 2, 4)) = 0, 'pages et total';

  assert pg_temp.erreur($q$select * from public.prix_achat_articles(null, 'devis', 10, 0)$q$) like '22023%', 'sorte';
  assert pg_temp.erreur($q$select * from public.prix_achat_articles(null, 'factures', 0, 0)$q$) like '22023%', 'limite 0';
  assert pg_temp.erreur($q$select * from public.prix_achat_articles(null, 'factures', 1001, 0)$q$) like '22023%', 'limite 1001';
  assert pg_temp.erreur($q$select * from public.prix_achat_articles(null, 'factures', 10, -1)$q$) like '22023%', 'décalage';
  assert (select count(*) from public.prix_achat_articles()) = least(200, n_tout), 'valeurs par défaut (200 au plus)';
end;
$$;

-- =====================================================================================================================
-- 5b. Les lignes mises de côté.
do $$
declare
  doc constant text := '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","numero_document":"B-1","date_document":"2026-11-02",
    "total_ht_imprime":100.00,"empreinte_fichier":"e5a00000000000000000000000000021",
    "lignes_de_cote":[{"texte":"[Essai] 0996890001 090 1 2 1 -247.15","raison":"montant ≠ quantité × prix","montant":25.00},
                      {"texte":"[Essai] Planche ch?ne 27 mm","raison":"prix illisible","montant":15}]}';
  lignes constant text := '[{"article":"BR-5","designation":"Liteau sapin","quantite":1,"unite":"PCE","prix_net_unitaire":60,"montant":60.00,"nature":"article"}]';
  n_docs bigint := (select count(*) from public.prix_achat_documents);
  b1 uuid;
  j jsonb;
  r text;
begin
  -- Les refus : rien n'est écrit.
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, replace(doc, '"lignes_de_cote"', '"lignes_non_lues":3,"lignes_de_cote"'), lignes))
    like '22023 Document : « lignes_non_lues » (3) ne s''accorde pas avec les 2 ligne(s) mise(s) de côté%', 'nombre qui ne s''accorde pas';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$,
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","total_ht_imprime":1,"empreinte_fichier":"e5a00000000000000000000000000022","lignes_non_lues":1,"lignes_de_cote":[]}', lignes))
    like '22023 Document : « lignes_non_lues » (1) ne s''accorde pas avec les 0%', 'tableau vide et un nombre';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, replace(doc, '"raison":"prix illisible"', '"raison":"  "'), lignes))
    like '22023 Ligne de côté 2 : la raison%', 'raison vide';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, replace(doc, '"texte":"[Essai] Planche ch?ne 27 mm"', '"texte":""'), lignes))
    like '22023 Ligne de côté 2 : le texte%', 'texte vide';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, replace(doc, '"raison":"prix illisible"', '"raison":"x","etat":"saisie"'), lignes))
    like '22023 Ligne de côté 2 : clé inconnue « etat »%', 'l''état est posé par la base';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, replace(doc, '"montant":15}', '"montant":"15"}'), lignes))
    like '22023 Ligne de côté 2 : le montant doit être un nombre%', 'montant en texte';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$, replace(doc, '"montant":15}', '"montant":15.001}'), lignes))
    like '22023 Ligne de côté 2 : montant 15.001 illisible%', 'montant aux millièmes';
  assert pg_temp.erreur(format($q$select public.prix_achat_enregistrer(%L, %L)$q$,
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","empreinte_fichier":"e5a00000000000000000000000000022","lignes_de_cote":"une ligne"}', '[]'))
    like '22023 Document : « lignes_de_cote » doit être un tableau%', 'pas un tableau';
  assert (select count(*) from public.prix_achat_documents) = n_docs, 'refus : rien d''écrit';

  -- Enregistré : les lignes lues entrent ; l'écart (40) égale les montants des lignes de côté (25 + 15) : les prix
  -- comptent ; à regarder (deux lignes à voir).
  j := public.prix_achat_enregistrer(doc::jsonb, lignes::jsonb);
  assert j ->> 'verdict' = 'écart' and (j ->> 'compte')::boolean and (j ->> 'ecart')::numeric = 40, 'B-1 : ' || j::text;
  b1 := (j ->> 'id')::uuid;
  insert into t_ids values ('B1', b1);
  assert (select lignes_non_lues = 2 and a_regarder and lignes_de_cote =
            '[{"rang":1,"texte":"[Essai] 0996890001 090 1 2 1 -247.15","raison":"montant ≠ quantité × prix","montant":25.00,"etat":"a_voir"},
              {"rang":2,"texte":"[Essai] Planche ch?ne 27 mm","raison":"prix illisible","montant":15,"etat":"a_voir"}]'::jsonb
          from public.prix_achat_documents where id = b1), 'B-1 : lignes de côté numérotées, avec leur montant, à voir';
  assert exists (select 1 from public.prix_achat_articles('broye liteau', 'factures', 1000, 0) x where x.dernier_prix = 60), 'les autres lignes entrent';

  -- Les refus de la décision : rien ne change.
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, 1, 'oublier')$q$, b1)) like '22023 Action « oublier » inconnue%', 'action';
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, 9, 'laisser')$q$, b1)) like '22023 Ligne mise de côté n° 9 introuvable%', 'rang absent';
  assert pg_temp.erreur($q$select public.prix_achat_ligne_de_cote('00000000-0000-4000-8000-0000000a0fff', 1, 'laisser')$q$)
    like '22023 Document introuvable%', 'document absent';
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, null, 'laisser')$q$, b1)) like '22023%', 'rang obligatoire';
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, 1, 'laisser', '{}')$q$, b1)) like '22023 Laisser de côté : aucune ligne%', 'laisser sans ligne';
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, 2, 'saisir')$q$, b1)) like '22023 Taper le prix : la ligne tapée est obligatoire%', 'saisir sans ligne';
  -- La ligne tapée passe les mêmes contrôles qu'une ligne lue.
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, 2, 'saisir', %L)$q$, b1,
    '{"designation":"Planche chêne 27 mm","quantite":2,"prix_net_unitaire":20,"montant":45.00,"nature":"article"}'))
    like '22023 Ligne saisie : quantité × prix net par unité = 40.0000 ≠ montant 45.00%', 'saisie fausse';
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, 2, 'saisir', %L)$q$, b1,
    '{"designation":"Planche","quantite":2,"prix_net_unitaire":20,"montant":40.00,"nature":"article","prix":1}'))
    like '22023 Ligne saisie : clé inconnue « prix »%', 'saisie : clé';
  assert (select nombre_lignes = 1 and lignes_de_cote @> '[{"rang":2,"etat":"a_voir"}]' from public.prix_achat_documents where id = b1),
    'refus : rien de changé';

  -- Laisser de côté la première.
  j := public.prix_achat_ligne_de_cote(b1, 1, 'laisser');
  assert j = '{"action": "laissee", "verdict": "écart", "ecart": 40.00}', 'laissée : ' || j::text;
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, 1, 'saisir', %L)$q$, b1,
    '{"designation":"x","quantite":1,"prix_net_unitaire":1,"montant":1,"nature":"article"}'))
    like '22023 Ligne mise de côté n° 1 : déjà décidée (laissée de côté)%', 'déjà décidée';
  assert (select a_regarder from public.prix_achat_documents where id = b1), 'encore une ligne à voir';

  -- Taper le prix de la seconde : la ligne entre, le total devient juste, plus rien à regarder.
  j := public.prix_achat_ligne_de_cote(b1, 2, 'saisir',
    '{"article":"BR-6","designation":"Planche chêne 27 mm","quantite":2,"unite":"PCE","prix_net_unitaire":20,"montant":40.00,"nature":"article"}');
  assert j = '{"action": "saisie", "verdict": "juste", "ecart": 0.00}', 'saisie : ' || j::text;
  assert (select compte and not a_regarder and verdict = 'juste' and somme_des_lignes = 100 and nombre_lignes = 2
                 and lignes_de_cote @> '[{"rang":1,"etat":"laissee"},{"rang":2,"etat":"saisie"}]'
          from public.prix_achat_documents where id = b1), 'B-1 : juste, rien à regarder';
  assert (select saisie_main and rang = 2 and controle = 'exact' from public.prix_achat_lignes where document_id = b1 and article = 'BR-6'),
    'la ligne tapée, marquée';
  assert not (select saisie_main from public.prix_achat_lignes where document_id = b1 and rang = 1), 'la ligne lue, non marquée';
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, 2, 'laisser')$q$, b1))
    like '22023 Ligne mise de côté n° 2 : déjà décidée (prix tapé)%', 'déjà tapée';
  assert exists (select 1 from public.prix_achat_articles('broye chene', 'factures', 1000, 0) x where x.dernier_prix = 20), 'le prix tapé compte';

  -- Sans lignes_non_lues : il vaut le nombre de lignes de côté. Une saisie qui laisse un écart ne remet pas compte à faux.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","numero_document":"B-2","total_ht_imprime":50.00,
      "empreinte_fichier":"e5a00000000000000000000000000023","lignes_de_cote":[{"texte":"[Essai] ???","raison":"illisible","montant":20}]}',
    '[{"designation":"Liteau sapin","quantite":1,"prix_net_unitaire":30,"montant":30.00,"nature":"article"}]');
  assert (select lignes_non_lues = 1 and compte from public.prix_achat_documents where id = (j ->> 'id')::uuid), 'B-2 : un, compte';
  j := public.prix_achat_ligne_de_cote((j ->> 'id')::uuid, 1, 'saisir',
    '{"designation":"Liteau","quantite":1,"prix_net_unitaire":15,"montant":15.00,"nature":"article"}');
  assert j ->> 'verdict' = 'écart' and (j ->> 'ecart')::numeric = 5, 'B-2 : écart restant ' || j::text;
  assert (select compte from public.prix_achat_documents where numero_document = 'B-2' and fournisseur = '[Essai] Scierie de la Broye'),
    'compte jamais remis à faux';

  -- Les deux défauts relevés à la relecture : une ligne de côté ne suffit pas à faire compter les prix.
  -- Total 10 000, deux lignes lues (150), une ligne de côté de 2 : l'écart (9 850) n'est pas expliqué.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","numero_document":"B-3","total_ht_imprime":10000.00,
      "empreinte_fichier":"e5a00000000000000000000000000024","lignes_de_cote":[{"texte":"[Essai] Vis 2.-","raison":"illisible","montant":2}]}',
    '[{"designation":"Liteau sapin","quantite":1,"prix_net_unitaire":100,"montant":100.00,"nature":"article"},
      {"designation":"Planche","quantite":1,"prix_net_unitaire":50,"montant":50.00,"nature":"article"}]');
  assert j ->> 'verdict' = 'écart' and not (j ->> 'compte')::boolean, 'défaut 1 : ne compte pas ' || j::text;
  -- Total 10, une ligne lue de 1 000, une ligne de côté (sans montant, puis avec un montant) : ne compte pas.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","numero_document":"B-4","total_ht_imprime":10.00,
      "empreinte_fichier":"e5a00000000000000000000000000025","lignes_de_cote":[{"texte":"[Essai] ???","raison":"illisible"}]}',
    '[{"designation":"Poutre","quantite":1,"prix_net_unitaire":1000,"montant":1000.00,"nature":"article"}]');
  assert j ->> 'verdict' = 'écart' and not (j ->> 'compte')::boolean, 'défaut 2, sans montant : ' || j::text;
  assert (select lignes_de_cote = '[{"rang":1,"texte":"[Essai] ???","raison":"illisible","etat":"a_voir"}]'::jsonb
          from public.prix_achat_documents where id = (j ->> 'id')::uuid), 'sans montant : pas de clé montant';
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","numero_document":"B-4","total_ht_imprime":10.00,
      "empreinte_fichier":"e5a00000000000000000000000000025","lignes_de_cote":[{"texte":"[Essai] ???","raison":"illisible","montant":5}]}',
    '[{"designation":"Poutre","quantite":1,"prix_net_unitaire":1000,"montant":1000.00,"nature":"article"}]');
  assert j ->> 'action' = 'remplace' and not (j ->> 'compte')::boolean, 'défaut 2, avec un montant : ' || j::text;
  assert not exists (select 1 from public.prix_achat_articles('broye poutre', 'factures', 1000, 0)), 'défaut 2 : prix non lus';
  -- À 0,05 près : 40 d'écart pour 39,95 de lignes de côté, compte ; pour 39,94, ne compte pas.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","numero_document":"B-5","total_ht_imprime":100.00,
      "empreinte_fichier":"e5a00000000000000000000000000026","lignes_de_cote":[{"texte":"[Essai] a","raison":"r","montant":20},{"texte":"[Essai] b","raison":"r","montant":19.95}]}',
    '[{"designation":"Liteau","quantite":1,"prix_net_unitaire":60,"montant":60.00,"nature":"article"}]');
  assert (j ->> 'compte')::boolean, 'à 0,05 près : compte';
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","numero_document":"B-6","total_ht_imprime":100.00,
      "empreinte_fichier":"e5a00000000000000000000000000027","lignes_de_cote":[{"texte":"[Essai] a","raison":"r","montant":20},{"texte":"[Essai] b","raison":"r","montant":19.94}]}',
    '[{"designation":"Liteau","quantite":1,"prix_net_unitaire":60,"montant":60.00,"nature":"article"}]');
  assert not (j ->> 'compte')::boolean, 'à 0,06 : ne compte pas';
  -- Une ligne de côté sur deux sans montant : ne compte pas, même si l'autre explique tout l'écart.
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","numero_document":"B-7","total_ht_imprime":100.00,
      "empreinte_fichier":"e5a00000000000000000000000000028","lignes_de_cote":[{"texte":"[Essai] a","raison":"r","montant":40},{"texte":"[Essai] b","raison":"r"}]}',
    '[{"designation":"Liteau","quantite":1,"prix_net_unitaire":60,"montant":60.00,"nature":"article"}]');
  assert not (j ->> 'compte')::boolean, 'un montant manquant : ne compte pas';
  -- Taper le prix de la ligne qui manquait : le total devient juste, compte passe à vrai.
  j := public.prix_achat_ligne_de_cote((j ->> 'id')::uuid, 2, 'saisir',
    '{"designation":"Liteau b","quantite":1,"prix_net_unitaire":40,"montant":40.00,"nature":"article"}');
  assert j ->> 'verdict' = 'juste', 'B-7 : juste ' || j::text;
  assert (select compte and a_regarder from public.prix_achat_documents where numero_document = 'B-7' and fournisseur = '[Essai] Scierie de la Broye'),
    'B-7 : compte ; la ligne 1 reste à voir';

  -- Un doute ne se lève que par « Garder quand même » : un total devenu juste par une ligne tapée n'y suffit pas
  -- (rejeu de la seconde relecture : total 150, une ligne lue de 100, une ligne de côté ; on tape 5 × 10 = 50).
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Scierie de la Broye","type_document":"facture","numero_document":"B-8","total_ht_imprime":150.00,
      "doute":"[Essai] une lecture y voit une vente","empreinte_fichier":"e5a00000000000000000000000000029",
      "lignes_de_cote":[{"texte":"[Essai] Lambourde 5 x 10.-","raison":"illisible"}]}',
    '[{"designation":"Lambourde mélèze","quantite":1,"prix_net_unitaire":100,"montant":100.00,"nature":"article"}]');
  assert not (j ->> 'compte')::boolean, 'B-8 : doute, ne compte pas';
  b1 := (j ->> 'id')::uuid;
  j := public.prix_achat_ligne_de_cote(b1, 1, 'saisir',
    '{"designation":"Lambourde mélèze 5","quantite":5,"prix_net_unitaire":10,"montant":50.00,"nature":"article"}');
  assert j ->> 'verdict' = 'juste', 'B-8 : juste ' || j::text;
  assert (select not compte and a_regarder and doute is not null from public.prix_achat_documents where id = b1),
    'B-8 : juste, mais le doute tient : ne compte pas, à regarder';
  assert not exists (select 1 from public.prix_achat_articles('broye lambourde', 'factures', 1000, 0)), 'B-8 : prix non lus';
  assert public.prix_achat_garder(b1) ->> 'action' = 'garde', 'B-8 : gardé';
  assert (select compte and not a_regarder and doute is not null from public.prix_achat_documents where id = b1), 'B-8 : doute levé, trace gardée';
  assert (select count(*) from public.prix_achat_articles('broye lambourde', 'factures', 1000, 0)) = 2, 'B-8 : prix lus';
end;
$$;

-- =====================================================================================================================
-- 6. Les droits sous les rôles de l'API.
-- L'équipe n'écrit pas directement.
do $$
begin
  assert pg_temp.erreur($q$insert into public.prix_achat_documents (fournisseur, type_document, verdict, empreinte_fichier, cle_contenu)
    values ('[Essai] x', 'facture', 'juste', 'e5a000000000000000000000000000aa', 'e5a000000000000000000000000000aa')$q$) like '42501%', 'équipe : insert';
  assert pg_temp.erreur($q$update public.prix_achat_lignes set montant = 0$q$) like '42501%', 'équipe : update';
  assert pg_temp.erreur($q$delete from public.prix_achat_documents$q$) like '42501%', 'équipe : delete';
  -- Le stockage : un fichier nommé par son empreinte, oui ; un nom de personne, non.
  assert pg_temp.erreur($q$insert into storage.objects (bucket_id, name) values ('achats', 'e5a00000000000000000000000000001.pdf')$q$) = '',
    'stockage : dépôt';
  assert pg_temp.erreur($q$insert into storage.objects (bucket_id, name) values ('achats', 'Facture Dupont.pdf')$q$) like '42501%',
    'stockage : nom refusé';
  assert (select count(*) from storage.objects where bucket_id = 'achats' and name = 'e5a00000000000000000000000000001.pdf') = 1,
    'stockage : lecture';
end;
$$;

-- Hors de l'équipe (connecté, sans profil) : rien à lire, rien à écrire.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000a00ff","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert not exists (select 1 from public.prix_achat_documents) and not exists (select 1 from public.prix_achat_lignes), 'hors équipe : rien à lire';
  assert (select count(*) from public.prix_achat_articles()) = 0, 'hors équipe : lecture vide';
  assert (select count(*) from storage.objects where bucket_id = 'achats' and name = 'e5a00000000000000000000000000001.pdf') = 0,
    'hors équipe : aucun fichier';
  assert pg_temp.erreur($q$select public.prix_achat_enregistrer('{"fournisseur":"[Essai] x","type_document":"facture","empreinte_fichier":"e5a000000000000000000000000000ab"}', '[]')$q$)
    like '42501%', 'hors équipe : enregistrer refusé';
  assert pg_temp.erreur(format($q$select public.prix_achat_retirer(%L)$q$, (select id from t_ids where cle = 'F1'))) like '42501%', 'hors équipe : retirer refusé';
  assert pg_temp.erreur(format($q$select public.prix_achat_garder(%L)$q$, (select id from t_ids where cle = 'F1'))) like '42501%', 'hors équipe : garder refusé';
  assert pg_temp.erreur(format($q$select public.prix_achat_ligne_de_cote(%L, 1, 'laisser')$q$, (select id from t_ids where cle = 'B1'))) like '42501%',
    'hors équipe : ligne de côté refusée';
  assert pg_temp.erreur($q$select public.prix_achat_verdict(1, 1, 1, 'CHF')$q$) like '42501%', 'hors équipe : aide privée';
  assert pg_temp.erreur($q$insert into storage.objects (bucket_id, name) values ('achats', 'e5a00000000000000000000000000002.pdf')$q$) like '42501%',
    'hors équipe : pas de dépôt';
end;
$$;
reset role;

-- anon : rien.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true) \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select count(*) from public.prix_achat_documents$q$) like '42501%', 'anon : documents';
  assert pg_temp.erreur($q$select count(*) from public.prix_achat_lignes$q$) like '42501%', 'anon : lignes';
  assert pg_temp.erreur($q$select * from public.prix_achat_articles()$q$) like '42501%', 'anon : lecture';
  assert pg_temp.erreur($q$select public.prix_achat_enregistrer('{}', '[]')$q$) like '42501%', 'anon : enregistrer';
  assert pg_temp.erreur($q$select public.prix_achat_retirer(gen_random_uuid())$q$) like '42501%', 'anon : retirer';
  assert pg_temp.erreur($q$select public.prix_achat_garder(gen_random_uuid())$q$) like '42501%', 'anon : garder';
  assert pg_temp.erreur($q$select public.prix_achat_ligne_de_cote(gen_random_uuid(), 1, 'laisser')$q$) like '42501%', 'anon : ligne de côté';
  assert pg_temp.erreur($q$select public.prix_achat_ligne_controler('{}', 'x')$q$) like '42501%', 'anon : aide privée';
  assert (select count(*) from storage.objects where bucket_id = 'achats' and name = 'e5a00000000000000000000000000001.pdf') = 0,
    'anon : aucun fichier';
end;
$$;
reset role;

-- Le serveur : lit et passe par la fonction (sans auteur), jamais d'écriture directe.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  j jsonb;
begin
  assert (select count(*) from public.prix_achat_documents) >= 10, 'serveur : lecture';
  assert pg_temp.erreur($q$delete from public.prix_achat_lignes$q$) like '42501%', 'serveur : pas de delete direct';
  assert pg_temp.erreur($q$select public.prix_achat_ligne_ecrire(gen_random_uuid(), 1, '{}', true)$q$) like '42501%', 'serveur : aide privée';
  assert public.prix_achat_garder(gen_random_uuid()) ->> 'action' = 'absent', 'serveur : garder';
  assert pg_temp.erreur($q$insert into public.prix_achat_lignes (document_id, rang, designation, quantite, prix_net_unitaire, montant, nature, controle)
    select id, 99, '[Essai] x', 1, 1, 1, 'article', 'exact' from public.prix_achat_documents limit 1$q$) like '42501%', 'serveur : pas d''insert direct';
  j := public.prix_achat_enregistrer(
    '{"fournisseur":"[Essai] Transports du Gros-de-Vaud","type_document":"confirmation de commande","numero_document":"C-1",
      "date_document":"2026-10-01","total_ht_imprime":270,"empreinte_fichier":"e5a00000000000000000000000000013"}',
    '[{"designation":"Benne 10 m3","quantite":1,"unite":"PCE","prix_net_unitaire":270,"montant":270,"nature":"article"}]');
  assert j ->> 'action' = 'cree' and (select depose_par is null from public.prix_achat_documents where id = (j ->> 'id')::uuid), 'serveur : enregistré, sans auteur';
  assert exists (select 1 from public.prix_achat_articles(null, 'offres', 200, 0) x where x.dernier_type = 'confirmation de commande'), 'confirmation : prix proposé';
end;
$$;
reset role;

-- =====================================================================================================================
-- 7. Retirer, en membre de l'équipe.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a00000-0000-4000-8000-00000000a001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  f1 uuid := (select id from t_ids where cle = 'F1');
  f2 uuid := (select id from t_ids where cle = 'F2');
begin
  assert public.prix_achat_retirer(f1) = 'e5a00000000000000000000000000001.pdf', 'retirer : le chemin rendu';
  assert public.prix_achat_retirer(f2) = '', 'retirer : sans fichier';
  assert not exists (select 1 from public.prix_achat_documents where id in (f1, f2)), 'documents retirés';
  assert not exists (select 1 from public.prix_achat_lignes where document_id in (f1, f2)), 'lignes emportées';
  assert public.prix_achat_retirer(f1) is null, 'retirer deux fois : sans effet';
  assert pg_temp.erreur($q$select public.prix_achat_retirer(null)$q$) like '22023%', 'retirer : document obligatoire';
  -- Le fichier du seau reste : l'application le supprime par l'API du stockage (la base ne le peut pas).
  assert (select count(*) from storage.objects where bucket_id = 'achats' and name = 'e5a00000000000000000000000000001.pdf') = 1, 'fichier encore là';
  -- Après le retrait, ART-1 n'a plus que l'offre et les lignes F2 sont parties : plus de prix payé.
  assert not exists (select 1 from public.prix_achat_articles(null, 'factures', 1000, 0) x
                     where x.cle_article = 'n:ART-1' and x.fournisseur like '[Essai]%'), 'ART-1 : plus de facture';
end;
$$;
reset role;

-- =====================================================================================================================
-- 8. La charge : 250 documents de 20 lignes (5000 lignes, environ dix fois le dossier), par la fonction.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  i integer;
  t0 timestamptz;
  ms_tout numeric;
  ms_mot numeric;
  ms_offres numeric;
  n_avant bigint := (select count(*) from public.prix_achat_lignes);
begin
  t0 := clock_timestamp();
  for i in 1 .. 250 loop
    perform public.prix_achat_enregistrer(
      jsonb_build_object('fournisseur', '[Essai] Fournisseur ' || (i % 8), 'type_document', case when i % 5 = 0 then 'offre' else 'facture' end,
        'numero_document', 'CH-' || i, 'date_document', (date '2026-01-01' + i)::text, 'total_ht_imprime', 20 * 12.5,
        'empreinte_fichier', md5('[Essai] charge ' || i)),
      (select jsonb_agg(jsonb_build_object('article', 'K-' || ((i * 7 + k) % 600), 'designation', '[Essai] article ' || ((i * 7 + k) % 600) || ' sapin raboté',
         'quantite', 5, 'unite', 'PCE', 'prix_net_unitaire', 2.5, 'montant', 12.5, 'nature', 'article'))
       from generate_series(1, 20) k));
  end loop;
  raise warning 'charge : 250 documents enregistrés en % ms', round(extract(epoch from clock_timestamp() - t0) * 1000);
  assert (select count(*) from public.prix_achat_lignes) = n_avant + 5000, '5000 lignes de plus';

  t0 := clock_timestamp();
  perform count(*) from public.prix_achat_articles(null, 'factures', 1000, 0);
  ms_tout := round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
  t0 := clock_timestamp();
  perform count(*) from public.prix_achat_articles('sapin rabote 12', 'factures', 200, 0);
  ms_mot := round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
  t0 := clock_timestamp();
  perform count(*) from public.prix_achat_articles(null, 'offres', 200, 0);
  ms_offres := round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
  raise warning 'charge : lecture de % lignes : tout % ms, recherche % ms, offres % ms', n_avant + 5000, ms_tout, ms_mot, ms_offres;
  -- Large marge (sur le Mac quelques dizaines de ms au plus ; la production est environ quatre fois plus lente).
  assert ms_tout < 500 and ms_mot < 500 and ms_offres < 500, 'lecture légère';
  raise warning 'charge : % articles payés', (select max(total) from public.prix_achat_articles(null, 'factures', 1000, 0));
end;
$$;
reset role;

-- =====================================================================================================================
-- 9. La bibliothèque de prix n'a pas bougé.
do $$
begin
  assert (select n = (select count(*) from public.price_items)
             and empreinte = (select md5(coalesce(string_agg(p::text, '|' order by p.id), '')) from public.price_items p)
          from t_prix), 'price_items inchangée';
  assert not exists (select 1 from pg_trigger where tgrelid = 'public.price_items'::regclass and tgname like '%achat%'), 'aucun déclencheur ajouté';
end;
$$;

-- Le type de tâche « achats » : accepté, et chacun des types d'avant aussi ; un type inconnu, refusé.
do $$
declare
  t text;
  r text;
begin
  foreach t in array array['collect','dossier','draft','drafts','daily','followups','architects','digest','estimate','quote','contact','achats'] loop
    r := pg_temp.erreur(format($q$insert into public.jobs (type, status, payload) values (%L, 'done', '{"essai":"[Essai]"}')$q$, t));
    assert r = '', 'type de tâche ' || t || ' : ' || r;
  end loop;
  assert pg_temp.erreur($q$insert into public.jobs (type) values ('achat')$q$) like '23514%', 'type inconnu refusé';
  -- Un même fichier : une tâche en file ; la seconde est refusée (23505) tant que la première est en file ou en cours.
  insert into public.jobs (type, status, payload) values ('achats', 'queued', '{"essai":"[Essai]","md5":"e5a000000000000000000000000000f1","ext":"pdf","nom":"[Essai] f.pdf"}');
  r := pg_temp.erreur($q$insert into public.jobs (type, payload) values ('achats', '{"essai":"[Essai]","md5":"e5a000000000000000000000000000f1","ext":"pdf","nom":"[Essai] f (1).pdf"}')$q$);
  assert r like '23505%jobs_achats_un_fichier_unique%', 'second dépôt du même fichier : ' || r;
  update public.jobs set status = 'running' where payload ->> 'md5' = 'e5a000000000000000000000000000f1';
  assert pg_temp.erreur($q$insert into public.jobs (type, payload) values ('achats', '{"essai":"[Essai]","md5":"e5a000000000000000000000000000f1"}')$q$) like '23505%',
    'en cours : refusé aussi';
  -- Un autre fichier, oui ; et le même une fois la lecture finie (faite ou en échec).
  assert pg_temp.erreur($q$insert into public.jobs (type, payload) values ('achats', '{"essai":"[Essai]","md5":"e5a000000000000000000000000000f2"}')$q$) = '', 'autre fichier';
  update public.jobs set status = 'error' where payload ->> 'md5' = 'e5a000000000000000000000000000f1';
  assert pg_temp.erreur($q$insert into public.jobs (type, payload) values ('achats', '{"essai":"[Essai]","md5":"e5a000000000000000000000000000f1"}')$q$) = '', 'relu après un échec';
  -- Et après une lecture faite (done) : la tâche relancée est en file ; une troisième, refusée ; la première finie, une
  -- nouvelle entre.
  assert pg_temp.erreur($q$insert into public.jobs (type, status, payload) values ('achats', 'queued', '{"essai":"[Essai]","md5":"e5a000000000000000000000000000f1"}')$q$)
    like '23505%', 'une seule en file';
  update public.jobs set status = 'done' where payload ->> 'md5' = 'e5a000000000000000000000000000f1' and status = 'queued';
  assert pg_temp.erreur($q$insert into public.jobs (type, payload) values ('achats', '{"essai":"[Essai]","md5":"e5a000000000000000000000000000f1"}')$q$) = '', 'relu après une lecture faite';
  assert (select count(*) from public.jobs where payload ->> 'md5' = 'e5a000000000000000000000000000f1' and type = 'achats') = 3
     and (select count(*) from public.jobs where payload ->> 'md5' = 'e5a000000000000000000000000000f1' and type = 'achats'
          and status in ('queued', 'running')) = 1, 'trois lectures du fichier, une seule en file';
  -- Les autres types ne sont pas concernés, même avec une clé md5.
  assert pg_temp.erreur($q$insert into public.jobs (type, payload) values ('collect', '{"essai":"[Essai]","md5":"e5a000000000000000000000000000f1"}')$q$) = ''
     and pg_temp.erreur($q$insert into public.jobs (type, payload) values ('collect', '{"essai":"[Essai]","md5":"e5a000000000000000000000000000f1"}')$q$) = '', 'autres types';
  delete from public.jobs where payload ->> 'essai' = '[Essai]';
end;
$$;

rollback;

\echo 'prix_achat : tous les essais passent'
