-- Défaire 20270101100000_type_chantiers après avoir remis le code précédent. Exécuter le fichier entier
-- dans le SQL Editor de Supabase. Une erreur annule tout. Au second passage, les anciennes signatures sont en place.
-- La page et l'écran retrouvent leurs définitions de 20261119100000 et de 20261122100000, ainsi que leurs droits.
-- Aucune donnée métier, note, fonction du rail ou de la file commune ne change.

begin;
set local lock_timeout = '5s';

do $inverse$
declare
  v_corps text;
begin
  if to_regprocedure('public.chantiers_page_sur(public.ligne_du_rail[], uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text)') is not null
     and to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text)') is not null
     and to_regprocedure('public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz)') is not null then
    return;
  end if;

  -- Enlever les ajouts et contrôler le corps retrouvé contre celui de 20261119100000, avant tout retrait.
  select replace(p.prosrc, E'\r\n', E'\n') into strict v_corps from pg_catalog.pg_proc p
  where p.oid = 'public.chantiers_page_sur(public.ligne_du_rail[], uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'::regprocedure;
  v_corps := replace(v_corps, $ajout$  if p_sorte not in ('appel_offres', 'enquete') then
    raise exception 'chantiers_page : type de chantier inconnu « % »', p_sorte using errcode = '22023';
  end if;
$ajout$, '');
  v_corps := replace(v_corps, $ajout$ and p_liste <> 'suivis_devis'$ajout$, '');
  v_corps := replace(v_corps, $ajout$ || coalesce('|s:' || p_sorte, '')$ajout$, '');
  v_corps := replace(v_corps, ' and (p_sorte is null or p.kind = p_sorte)', '');
  v_corps := replace(v_corps, $ajout$(p_sorte is null or x.sorte = p_sorte)
      and $ajout$, '');
  v_corps := replace(v_corps, $ajout$    'suivis_devis',
$ajout$, '');
  v_corps := replace(v_corps, $ajout$      when p_liste = 'suivis_devis' then r.etape = 'devis' and r.sous_etat in ('devis_note', 'offre_deposee')
$ajout$, '');
  v_corps := replace(v_corps, $ajout$  select (
    select jsonb_strip_nulls(jsonb_build_object(
      'total', count(*),
      'offres_deposees', case when p_liste in ('devis', 'suivis_devis')
        then count(*) filter (where l.sous_etat = 'offre_deposee') end,
      'premier_rang', case when p_apres_cle is not null then (select min(pg.ord) from page pg) end
    )) from liste l
  ) || jsonb_build_object(
$ajout$, $avant$  select jsonb_build_object(
$avant$);
  v_corps := replace(v_corps, $ajout$    'apres', p_apres,$ajout$, $avant$    'total', (select count(*) from liste),
    'apres', p_apres,$avant$);
  if md5(v_corps) is distinct from 'f9dc460c4f6c6d3b7407a2d6c305f1d4' then
    raise exception 'Impossible de retrouver chantiers_page_sur de 20261119100000. Retour en arrière annulé.';
  end if;

  drop function public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz, text, text, boolean);
  drop function public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text);
  drop function public.chantiers_page_sur(public.ligne_du_rail[], uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text);

  execute format($ddl$
    create function public.chantiers_page_sur(p_rail public.ligne_du_rail[], p_companies uuid[] default null,
      p_liste text default null, p_limite integer default 300, p_apres integer default 0, p_note_min integer default null,
      p_cle text default null, p_chiffres boolean default true, p_depuis timestamptz default null, p_apres_cle text default null,
      p_cles text[] default null, p_commune text default null, p_canton text default null)
    returns jsonb language plpgsql stable security invoker
    set search_path = '' set plan_cache_mode = 'force_custom_plan'
    as %L
  $ddl$, v_corps);

  create function public.chantiers_page(p_companies uuid[] default null, p_liste text default null,
    p_limite integer default 300, p_apres integer default 0, p_note_min integer default null, p_cle text default null,
    p_chiffres boolean default true, p_depuis timestamptz default null, p_apres_cle text default null,
    p_cles text[] default null, p_commune text default null, p_canton text default null)
  returns jsonb language sql stable security invoker
  set search_path = '' set plan_cache_mode = 'force_custom_plan'
  as $page$
  -- 20261119100000 : la définition est dans chantiers_page_sur (qui sait aussi partir d'un rail déjà lu).
  select public.chantiers_page_sur(null, p_companies, p_liste, p_limite, p_apres, p_note_min, p_cle, p_chiffres, p_depuis, p_apres_cle, p_cles, p_commune, p_canton);
$page$;

  create function public.chantiers_ecran(p_companies uuid[] default null, p_limite integer default 50,
    p_apres integer default 0, p_note_min integer default null, p_apres_cle text default null, p_limite_etapes integer default 300,
    p_par_entreprise boolean default false, p_decomptes boolean default false, p_decomptes_entreprise uuid default null,
    p_depuis timestamptz default null)
  returns jsonb language plpgsql stable security invoker
  set search_path = '' set plan_cache_mode = 'force_custom_plan'
  as $ecran$
-- 20261122100000 : ce que l'écran Chantiers lisait en plusieurs appels, en une lecture : le rail des chantiers est calculé
-- une seule fois (pour le choix p_companies, et pour chaque entreprise active quand p_companies est nul et p_par_entreprise
-- vrai), puis chaque partie en est tirée par les fonctions des appels d'avant. Chaque clé rend exactement ce que rendait
-- l'appel qu'elle remplace (essai : supabase/tests/chantiers_ecran.sql) :
--   jour            date (AAAA-MM-JJ), le jour de Zurich du calcul.
--   nouveau         jsonb : chantiers_page(p_companies, 'nouveau', p_limite, p_apres, p_note_min, p_chiffres => true,
--                   p_depuis => p_depuis, p_apres_cle => p_apres_cle), nombres compris (ce que lit lancerChantiers en
--                   premier). Une clé de suite illisible ou d'une autre liste lève 22023, comme chantiers_page, avant tout
--                   calcul du rail.
--   sans_filtre     jsonb : avec une note minimale, chantiers_chiffres(p_companies, null, p_depuis) (les nombres sans
--                   filtre) ; null sans note minimale (ceux de nouveau sont déjà sans filtre).
--   etapes          jsonb : { garde, contacte, devis, signe } : chacune chantiers_page(p_companies, étape, p_limite_etapes,
--                   0, p_chiffres => false, p_depuis => p_depuis), ou null quand nouveau -> chiffres -> etapes la dit
--                   vide (la règle de lancerChantiers, « une étape vide n'est pas lue »).
--   par_entreprise  jsonb : chantiers_chiffres_par_entreprise(null, p_depuis) ({ "<id de l'entreprise>": nombres } pour
--                   chaque entreprise active), quand p_companies est nul et p_par_entreprise vrai ; null sinon (rien
--                   n'est calculé pour lui).
--   day_counts      jsonb : day_counts(jour, p_decomptes_entreprise) quand p_decomptes est vrai (les décomptes de la coque :
--                   p_decomptes_entreprise est l'entreprise choisie sur l'appareil, nulle pour toutes, qui peut différer
--                   de celle de la page, ?entreprise=) ; null sinon (rien n'est calculé pour eux).
-- Les nombres par entreprise et les décomptes ne sont calculés que sur demande (p_par_entreprise, p_decomptes : faux par
-- défaut).
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_actives uuid[];
  v_n integer;
  v_rail public.ligne_du_rail[];
  v_l text;
  v_nouveau jsonb;
  v_sans_filtre jsonb;
  v_etapes jsonb := '{}'::jsonb;
  v_par jsonb;
begin
  if p_limite_etapes is null or p_limite_etapes not between 0 and 500 then
    raise exception 'chantiers_ecran : de 0 à 500 lignes par étape' using errcode = '22023';
  end if;
  if p_par_entreprise is null or p_decomptes is null then
    raise exception 'chantiers_ecran : par_entreprise et decomptes vrais ou faux' using errcode = '22023';
  end if;
  -- Avec une clé de suite, les réglages de Nouveau sont vérifiés d'abord, sur un rail vide (environ 6 ms, aucun calcul du
  -- rail) : une clé refusée (22023 : une page gardée d'avant, une autre liste) l'est avant que le rail ne soit lu, comme par
  -- chantiers_page. Sans clé, les mêmes contrôles sont faits par la lecture de Nouveau, plus bas.
  if p_apres_cle is not null then
    perform public.chantiers_page_sur('{}'::public.ligne_du_rail[], p_companies, 'nouveau', p_limite, p_apres, p_note_min, null,
      false, p_depuis, p_apres_cle);
  end if;

  if p_companies is null and p_par_entreprise then
    v_actives := array(select c.id from public.companies c where c.is_active order by c.id);
    v_par := '{}'::jsonb;
  end if;

  for v_n, v_rail in
    with r as materialized (
      select x.choix, x.ligne from public.chantiers_rail_choix(true, p_companies, v_actives, null, null, false, p_depuis) x
    ),
    choix as (
      select 0 as n
      union all
      select g from generate_series(1, coalesce(cardinality(v_actives), 0)) g
    )
    select ch.n, coalesce(array_agg(r.ligne) filter (where r.choix is not null), '{}'::public.ligne_du_rail[])
    from choix ch left join r on r.choix = ch.n
    group by ch.n
    order by ch.n
  loop
    if v_n = 0 then
      v_nouveau := public.chantiers_page_sur(v_rail, p_companies, 'nouveau', p_limite, p_apres, p_note_min, null, true, p_depuis,
        p_apres_cle);
      if p_note_min is not null then
        v_sans_filtre := public.chantiers_page_sur(v_rail, p_companies, null, 0, 0, null, null, true, p_depuis) -> 'chiffres';
      end if;
      foreach v_l in array array['garde', 'contacte', 'devis', 'signe'] loop
        v_etapes := v_etapes || jsonb_build_object(v_l,
          case when coalesce((v_nouveau -> 'chiffres' -> 'etapes' ->> v_l)::integer, 0) > 0
            then public.chantiers_page_sur(v_rail, p_companies, v_l, p_limite_etapes, 0, null, null, false, p_depuis) end);
      end loop;
    else
      v_par := v_par || jsonb_build_object(v_actives[v_n]::text,
        public.chantiers_page_sur(v_rail, array[v_actives[v_n]], null, 0, 0, null, null, true, p_depuis) -> 'chiffres');
    end if;
  end loop;

  return jsonb_build_object(
    'jour', v_jour,
    'nouveau', v_nouveau,
    'sans_filtre', v_sans_filtre,
    'etapes', v_etapes,
    'par_entreprise', v_par,
    'day_counts', case when p_decomptes then public.day_counts(v_jour, p_decomptes_entreprise) end);
end;
$ecran$;

  revoke execute on function public.chantiers_page_sur, public.chantiers_page, public.chantiers_ecran from public, anon;
  grant execute on function public.chantiers_page_sur, public.chantiers_page, public.chantiers_ecran to authenticated, service_role;
  notify pgrst, 'reload schema';
end;
$inverse$;

delete from supabase_migrations.schema_migrations where version = '20270101100000';
commit;
