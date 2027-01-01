-- Chantiers par type (20270101100000). Sans p_sorte, « Tout » garde aussi les devis sur plans et les clés de suite
-- existantes. Les deux filtres portent sur la sorte de la ligne, une fois l'étape et la note des entreprises choisies
-- déterminées. Les décomptes de la coque restent ceux de l'appareil.
-- Quand « Tout » affiche les devis par état, etapes.devis pagine les suivis hors du tableau (devis notés sur une
-- lettre et offres déposées). Les nombres de l'étape restent ceux du rail entier.
-- Un seul bloc pour remplacer les trois signatures ensemble, même en lecture directe du fichier. Aucun changement
-- des données, du calcul du rail, des notes ou de la file commune.
-- Essais dans supabase/tests/type_chantiers.sql. Inverse dans docs/defaire/20270101100000_type_chantiers.sql.

do $migration$
declare
  v_corps text;
begin
  set local lock_timeout = '5s';

  -- La page commune (20261119100000) dépasse 500 lignes. Insertions dans son corps seulement à la migration.
  -- Vérifier le résultat entier avant de toucher aux fonctions, y compris les parties qui doivent rester identiques.
  select replace(p.prosrc, E'\r\n', E'\n') into strict v_corps from pg_catalog.pg_proc p
  where p.oid = 'public.chantiers_page_sur(public.ligne_du_rail[], uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text)'::regprocedure;

  v_corps := replace(v_corps, '  if p_liste is not null and not', $ajout$  if p_sorte not in ('appel_offres', 'enquete') then
    raise exception 'chantiers_page : type de chantier inconnu « % »', p_sorte using errcode = '22023';
  end if;
  if p_liste is not null and p_liste <> 'suivis_devis' and not$ajout$);
  -- L'empreinte garde exactement ses octets d'avant pour « Tout ».
  v_corps := replace(v_corps, 'md5(coalesce(p_liste, '''')', $ajout$md5(coalesce(p_liste, '') || coalesce('|s:' || p_sorte, '')$ajout$);
  -- v_projets donne aussi le nombre d'avis de la commune et les « terminés » absents du rail.
  v_corps := replace(v_corps, 'where p.canton = p_canton', 'where p.canton = p_canton and (p_sorte is null or p.kind = p_sorte)');
  -- Dans r, en amont des listes, des comptes et de la page, que le rail soit fourni ou calculé ici.
  v_corps := replace(v_corps, 'where (v_note_min is null or x.rang', $ajout$where (p_sorte is null or x.sorte = p_sorte)
      and (v_note_min is null or x.rang$ajout$);
  -- Liste dérivée, absente de v_cles (compteurs) et de r.listes. Comme « devis », sa suite sans chiffres
  -- peut se limiter aux chantiers avancés. Le rail donne déjà la priorité au devis actif et conserve les suivis
  -- associés à un devis perdu.
  v_corps := replace(v_corps, 'v_avancees constant text[] := array[', $ajout$v_avancees constant text[] := array[
    'suivis_devis',$ajout$);
  v_corps := replace(v_corps, '      else p_liste = any (r.listes)',
    $ajout$      when p_liste = 'suivis_devis' then r.etape = 'devis' and r.sous_etat in ('devis_note', 'offre_deposee')
      else p_liste = any (r.listes)$ajout$);
  -- Compter les dépôts avec le total, sur la liste filtrée avant la limite. Pour une suite par clé, le premier
  -- rang vient de l'ordre actuel, même si un avis précédent a disparu. Seuls les champs facultatifs nuls
  -- de ce petit objet sont omis. Les autres champs de la page, dont « apres », gardent leur sens.
  v_corps := replace(v_corps, $avant$    'total', (select count(*) from liste),
$avant$, '');
  v_corps := replace(v_corps, $avant$  select jsonb_build_object(
$avant$, $ajout$  select (
    select jsonb_strip_nulls(jsonb_build_object(
      'total', count(*),
      'offres_deposees', case when p_liste in ('devis', 'suivis_devis')
        then count(*) filter (where l.sous_etat = 'offre_deposee') end,
      'premier_rang', case when p_apres_cle is not null then (select min(pg.ord) from page pg) end
    )) from liste l
  ) || jsonb_build_object(
$ajout$);
  if md5(v_corps) is distinct from '7b5411ed39019fb1b91479684f392a0f' then
    raise exception 'chantiers_page_sur diffère de la version attendue après les ajouts. Migration annulée.';
  end if;

  drop function public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz);
  drop function public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text);
  drop function public.chantiers_page_sur(public.ligne_du_rail[], uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text);

  execute format($ddl$
    create function public.chantiers_page_sur(p_rail public.ligne_du_rail[], p_companies uuid[] default null,
      p_liste text default null, p_limite integer default 300, p_apres integer default 0, p_note_min integer default null,
      p_cle text default null, p_chiffres boolean default true, p_depuis timestamptz default null, p_apres_cle text default null,
      p_cles text[] default null, p_commune text default null, p_canton text default null, p_sorte text default null)
    returns jsonb language plpgsql stable security invoker
    set search_path = '' set plan_cache_mode = 'force_custom_plan'
    as %L
  $ddl$, v_corps);

  create function public.chantiers_page(p_companies uuid[] default null, p_liste text default null,
    p_limite integer default 300, p_apres integer default 0, p_note_min integer default null, p_cle text default null,
    p_chiffres boolean default true, p_depuis timestamptz default null, p_apres_cle text default null,
    p_cles text[] default null, p_commune text default null, p_canton text default null, p_sorte text default null)
  returns jsonb language sql stable security invoker
  set search_path = '' set plan_cache_mode = 'force_custom_plan'
  as $page$
    select public.chantiers_page_sur(null, p_companies, p_liste, p_limite, p_apres, p_note_min, p_cle, p_chiffres,
      p_depuis, p_apres_cle, p_cles, p_commune, p_canton, p_sorte);
  $page$;

  create function public.chantiers_ecran(p_companies uuid[] default null, p_limite integer default 50,
    p_apres integer default 0, p_note_min integer default null, p_apres_cle text default null, p_limite_etapes integer default 300,
    p_par_entreprise boolean default false, p_decomptes boolean default false, p_decomptes_entreprise uuid default null,
    p_depuis timestamptz default null, p_sorte text default null, p_depart_note text default null,
    p_devis_par_etat boolean default false)
  returns jsonb language plpgsql stable security invoker
  set search_path = '' set plan_cache_mode = 'force_custom_plan'
  as $ecran$
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_actives uuid[];
  v_n integer;
  v_rail public.ligne_du_rail[];
  v_apres integer := p_apres;
  v_l text;
  v_nouveau jsonb;
  v_sans_filtre jsonb;
  v_etapes jsonb := '{}'::jsonb;
  v_par jsonb;
begin
  if p_sorte not in ('appel_offres', 'enquete') then
    raise exception 'chantiers_ecran : type de chantier inconnu « % »', p_sorte using errcode = '22023';
  end if;
  if p_devis_par_etat is null or (p_devis_par_etat and p_sorte is not null) then
    raise exception 'chantiers_ecran : devis_par_etat vrai ou faux, vrai seulement dans « Tout »' using errcode = '22023';
  end if;
  if p_depart_note is not null and (p_depart_note not in ('4', '3', '2', 'sans')
      or p_apres is distinct from 0 or p_apres_cle is not null) then
    raise exception 'chantiers_ecran : départ à 4, 3, 2 ou sans note, sans position ni clé de suite' using errcode = '22023';
  end if;
  if p_limite_etapes is null or p_limite_etapes not between 0 and 500 then
    raise exception 'chantiers_ecran : de 0 à 500 lignes par étape' using errcode = '22023';
  end if;
  if p_par_entreprise is null or p_decomptes is null then
    raise exception 'chantiers_ecran : par_entreprise et decomptes vrais ou faux' using errcode = '22023';
  end if;
  -- Comme en 20261122100000, refuser la clé sur un rail vide avant tout calcul lourd.
  if p_apres_cle is not null then
    perform public.chantiers_page_sur('{}'::public.ligne_du_rail[], p_companies, 'nouveau', p_limite, p_apres, p_note_min, null,
      false, p_depuis, p_apres_cle, p_sorte => p_sorte);
  end if;

  if p_companies is null and p_par_entreprise then
    v_actives := array(select c.id from public.companies c where c.is_active order by c.id);
    v_par := '{}'::jsonb;
  end if;

  -- Une lecture commune à tous les choix. Écarter les autres types avant de constituer les tableaux, sans perdre
  -- les entreprises dont le rail est vide. Les pages reçoivent aussi la sorte pour leurs clés de suite.
  for v_n, v_rail in
    with r as materialized (
      select x.choix, x.ligne from public.chantiers_rail_choix(true, p_companies, v_actives, null, null, false, p_depuis) x
      where p_sorte is null or (x.ligne).sorte = p_sorte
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
      -- Ancien lien dn (departDepuisNote). Compter les Nouveau mieux notés qui passent le seuil. Pour « sans »,
      -- tous les avis notés retenus précèdent le premier sans note, y compris ceux à zéro en l'absence de seuil.
      if p_depart_note is not null then
        select count(*) into v_apres from unnest(v_rail) r
        where r.rang = 1 and (p_note_min is null or r.note_tri >= p_note_min)
          and r.note_tri > case when p_depart_note = 'sans' then -1 else p_depart_note::integer end;
      end if;
      v_nouveau := public.chantiers_page_sur(v_rail, p_companies, 'nouveau', p_limite, v_apres, p_note_min, null, true, p_depuis,
        p_apres_cle, p_sorte => p_sorte);
      if p_note_min is not null then
        v_sans_filtre := public.chantiers_page_sur(v_rail, p_companies, null, 0, 0, null, null, true, p_depuis) -> 'chiffres';
      end if;
      foreach v_l in array array['garde', 'contacte', 'devis', 'signe'] loop
        v_etapes := v_etapes || jsonb_build_object(v_l,
          case when coalesce((v_nouveau -> 'chiffres' -> 'etapes' ->> v_l)::integer, 0) > 0
            then public.chantiers_page_sur(v_rail, p_companies,
              case when p_devis_par_etat and v_l = 'devis' then 'suivis_devis' else v_l end,
              p_limite_etapes, 0, null, null, false, p_depuis, p_sorte => p_sorte) end);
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

  -- Un nom sans signature ne se résout que si la fonction est unique, comme l'exige l'API.
  revoke execute on function public.chantiers_page_sur, public.chantiers_page, public.chantiers_ecran from public, anon;
  grant execute on function public.chantiers_page_sur, public.chantiers_page, public.chantiers_ecran to authenticated, service_role;
  notify pgrst, 'reload schema';
end;
$migration$;
