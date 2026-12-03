-- Essais de la migration 20261205100000 (« le répertoire officiel des localités ») sur la base locale, sans rien y laisser :
-- lecture seule, sauf la partie 5 (bureaux « [Essai] »), le tout dans une transaction annulée.
--   1. Le chargement : 4233 lignes, 3177 numéros postaux, une seule source et un seul état (1.12.2026), les 26 cantons,
--      aucun numéro du Liechtenstein, parts des adresses entre 0 et 100, rien d'autre dans la table.
--   2. Des numéros connus : 1700 → FR, 1003 → VD, 1201 → GE, 2000 → NE, 3280 → FR (plusieurs localités, un canton),
--      1797 Münchenwiler → BE (enclave bernoise dans Fribourg).
--   3. Les numéros à plusieurs cantons, jamais devinés : 1595 sans localité ou avec une localité inconnue → aucun canton ;
--      1595 Faoug → VD, 1595 Clavaleyres → FR (la localité tranche). Depuis 20261206100000 : une localité à cheval prend le
--      canton qui a au moins 95 % de ses adresses (Le Landeron NE 98,1 %, Domdidier FR 99,9 %, Lignières NE 95,07 %), et
--      reste sans canton en dessous (Couvet NE 94,5 %, Oleyres VD 84,5 %) ; canton_de_adresse_detail le dit (a_cheval, part).
--      La précision entre parenthèses (Chapelle (Glâne), Môtier (Vully)) ; « 1000 Lausanne 12 ».
--   4. Les numéros absents (cases postales d'entreprise, 2001 Neuchâtel) et l'étranger → aucun canton.
--   5. Un bureau créé par la collecte prend son canton ; un canton « main » reste après le recalcul.
--   6. Les bureaux : aucun canton « adresse » qui ne soit celui que l'adresse donne aujourd'hui (le recalcul est à jour).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/repertoire_des_localites.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- =====================================================================================================================
-- 1. Le chargement.
do $$
declare
  s constant text := 'swisstopo, Répertoire officiel des localités (ortschaftenverzeichnis_plz_2056.csv.zip), état du 1.12.2026';
begin
  assert (select count(*) from public.npa_localites where source = s) = 4233, 'lignes : ' || (select count(*) from public.npa_localites where source = s);
  assert (select count(distinct npa) from public.npa_localites where source = s) = 3177, 'numéros postaux';
  assert not exists (select 1 from public.npa_localites where source <> s), 'rien d''autre dans la table';
  assert (select bool_and(etat_du = date '2026-12-01') from public.npa_localites), 'état du 1.12.2026';
  assert (select count(distinct canton) from public.npa_localites) = 26, 'les 26 cantons';
  assert not exists (select 1 from public.npa_localites where npa between 9485 and 9498), 'pas de Liechtenstein';
  assert (select bool_and(part_adresses between 0 and 100) from public.npa_localites), 'parts entre 0 et 100';
  assert (select count(*) from (select npa from public.npa_localites group by npa having count(distinct canton) > 1) x) = 170,
    'numéros à plusieurs cantons : 170';
  assert (select relrowsecurity from pg_class where oid = 'public.npa_localites'::regclass)
     and not has_table_privilege('anon', 'public.npa_localites', 'select')
     and not has_table_privilege('authenticated', 'public.npa_localites', 'insert'), 'droits inchangés';
end;
$$;

-- =====================================================================================================================
-- 2. à 4. Le canton d'une adresse.
do $$
begin
  assert public.canton_de_adresse('Rue de Romont 1, 1700 Fribourg') = 'FR', '1700';
  assert public.canton_de_adresse('Avenue de la Gare 1, 1003 Lausanne') = 'VD', '1003';
  assert public.canton_de_adresse('Rue du Rhône 1, 1201 Genève') = 'GE', '1201';
  assert public.canton_de_adresse('Faubourg du Lac 1, 2000 Neuchâtel') = 'NE', '2000';
  assert public.canton_de_adresse('Hauptgasse 1, 3280 Murten') = 'FR' and public.canton_de_adresse('Dorf 1, 3280 Greng') = 'FR', '3280';
  assert public.canton_de_adresse('Dorf 1, 1797 Münchenwiler') = 'BE', '1797 : enclave bernoise';
  assert public.canton_de_adresse('CH-1700 Fribourg') = 'FR', 'CH-';

  assert public.canton_de_adresse('Route 1, 1595 Faoug') = 'VD' and public.canton_de_adresse('Route 1, 1595 Clavaleyres') = 'FR',
    '1595 : la localité tranche';
  assert public.canton_de_adresse('Route 1, 1595 Ailleurs') is null, '1595 : localité inconnue, aucun canton';
  assert public.canton_de_adresse('Route 1, 1595') is null, '1595 sans localité : aucun canton';
  -- Localités à cheval (20261206100000) : un canton à 95 % des adresses ou plus la prend ; en dessous, aucun canton.
  assert public.canton_de_adresse('Route 1, 2525 Le Landeron') = 'NE', '2525 Le Landeron : NE 98,1 %';
  assert public.canton_de_adresse_detail('Route 1, 1564 Domdidier')
         @> '{"canton": "FR", "raison": "localite_majoritaire", "a_cheval": true, "part": 99.889, "npa": 1564}', 'Domdidier : FR 99,9 %, à cheval';
  assert public.canton_de_adresse_detail('Route 1, 2523 Lignières') @> '{"canton": "NE", "a_cheval": true, "part": 95.073}', 'Lignières : NE 95,07 %, juste au-dessus';
  assert public.canton_de_adresse_detail('Route 1, 2108 Couvet')
         @> '{"canton": null, "raison": "localite_partagee", "a_cheval": true, "part": 94.500}', 'Couvet : NE 94,5 %, aucun canton';
  assert public.canton_de_adresse_detail('Route 1, 1580 Oleyres') @> '{"canton": null, "a_cheval": true}', 'Oleyres : VD 84,5 %, aucun canton';
  assert public.canton_de_adresse_detail('Route 1, 1595 Faoug') @> '{"canton": "VD", "raison": "localite_un_canton", "a_cheval": false}', 'Faoug : un canton, pas à cheval';
  assert public.canton_de_adresse_detail('Rue 1, 1700 Fribourg') @> '{"canton": "FR", "raison": "numero_un_canton", "a_cheval": false}', '1700 : un canton';
  -- La précision entre parenthèses du répertoire (une seule localité possible pour le numéro).
  assert public.canton_de_adresse_detail('Route 1, 1608 Chapelle') @> '{"canton": "FR", "localite": "Chapelle (Glâne)"}', 'Chapelle (Glâne) : FR';
  assert public.canton_de_adresse_detail('Route 1, 1787 Môtier') @> '{"canton": "FR", "localite": "Môtier (Vully)"}', 'Môtier (Vully) : FR';
  assert public.canton_de_adresse('Route 1, 1787 Mur') is null, '1787 Mur : « Mur (Vully) FR » et « Mur (Vully) VD », aucun canton';
  -- Les cases postales : « 1000 Lausanne 12 » se lit tel quel.
  assert public.canton_de_adresse_detail('Case postale 7, 1000 Lausanne 12') @> '{"canton": "VD", "npa": 1000, "localite_lue": "Lausanne 12"}', '1000 Lausanne 12';
  -- 1211 (cases postales de Genève) n'est pas dans le répertoire : lu, mais aucun canton (jamais deviné).
  assert public.canton_de_adresse_detail('CP 7, CH-1211 Genève 4') @> '{"canton": null, "raison": "numero_inconnu", "localite_lue": "Genève 4"}', '1211 Genève 4';
  assert public.canton_de_adresse('Rue 1, 1000 12') is null, 'pas de localité (que des chiffres)';
  -- Les raisons sans canton.
  assert public.canton_de_adresse_detail(null) ->> 'raison' = 'sans_adresse' and public.canton_de_adresse_detail(' ') ->> 'raison' = 'sans_adresse', 'sans adresse';
  assert public.canton_de_adresse_detail('Fribourg') ->> 'raison' = 'sans_numero_postal', 'sans numéro postal';
  assert public.canton_de_adresse_detail('Case postale 1, 2001 Neuchâtel') ->> 'raison' = 'numero_inconnu', 'numéro inconnu';
  assert public.canton_de_adresse_detail('Route 1, 1595 Ailleurs') ->> 'raison' = 'localite_inconnue', 'localité inconnue';

  assert public.canton_de_adresse('Case postale 1, 2001 Neuchâtel') is null, '2001 : absent du répertoire';
  assert public.canton_de_adresse('Hauptstrasse 1, D-79539 Lörrach') is null, 'Allemagne';
  assert public.canton_de_adresse('Rue 1, 74100 Annemasse, France') is null, 'France';
  assert public.canton_de_adresse('Landstrasse 1, 9490 Vaduz') is null, 'Liechtenstein';
end;
$$;

-- =====================================================================================================================
-- 5. Les bureaux d'essai.
insert into public.architects (name, name_key, address) values
  ('[Essai] Bureau Romont', 'essai bureau romont', 'Grand-Rue 1, 1680 Romont'),
  ('[Essai] Bureau Main', 'essai bureau main', 'Grand-Rue 1, 1680 Romont');
update public.architects set canton = 'VD' where name_key = 'essai bureau main';
do $$
begin
  assert (select canton || ' ' || canton_source from public.architects where name_key = 'essai bureau romont') = 'FR adresse', 'collecte : FR';
  perform public.architectes_canton_recalculer();
  assert (select canton || ' ' || canton_source from public.architects where name_key = 'essai bureau main') = 'VD main', 'main : reste';
end;
$$;

-- =====================================================================================================================
-- 6. Le recalcul est à jour.
do $$
begin
  assert not exists (select 1 from public.architects
                     where canton_source is distinct from 'main' and canton is distinct from public.canton_de_adresse(address)),
    'des cantons « adresse » ne sont pas à jour';
end;
$$;

rollback;

\echo 'repertoire_des_localites : tous les essais passent'
