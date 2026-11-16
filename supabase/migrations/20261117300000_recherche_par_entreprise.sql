-- Lot 7 « les outils » : Chercher, la liste d'une commune et la Carte, par entreprise (16.11.2026, relecture des écrans
-- Chercher, Délais, Carte). Formes lues par le code : maquettes/lot-7-outils/formes-recherche.md.
--
--   - recherche_generale(p_q, p_limite, p_companies) : les clients, lettres et devis se filtrent par entreprise AVANT le
--     classement (avant : les 20 plus récents toutes entreprises mêlées, filtrés ensuite par l'écran, qui répondait
--     « Rien » ou ouvrait le devis d'une autre entreprise) ; un client ne compte et ne rend que les devis des entreprises
--     choisies. Deux colonnes de plus : commune (chantier, lettre) et total (le nombre de résultats de la famille avant la
--     limite). L'ancienne signature (text, integer) est remplacée : un appel { p_q, p_limite } marche toujours.
--   - chantiers_page(…, p_cles, p_commune, p_canton) : plusieurs chantiers d'un coup (1 à 100 clés p:…), et la liste
--     d'une commune d'un canton (commune_cle rapproche « Carouge » et « Carouge (GE) » sans réécrire les données). Les
--     neuf paramètres d'avant gardent nom, ordre et défaut : tout appel d'avant marche tel quel.
--   - map_points(p_since, p_companies, p_canton, p_kind, p_note_min, p_liste) : la note sur 5 et l'étape pour les
--     entreprises choisies. p_companies sans défaut : l'ancienne map_points (score de pertinence), que le code de la v3.5
--     et de refonte-v4 appelle encore sans p_companies, reste telle quelle et ne se confond jamais avec elle.
--   - commune_cle(text) : la clé d'une commune (suffixe de canton entre parenthèses retiré, puis cle_texte).
--
-- Aucune donnée écrite. Peut partir avant le code (les appels d'avant marchent). Défaire :
-- docs/defaire/20261117300000_recherche_par_entreprise.sql.

-- La clé d'une commune : un code de canton entre parenthèses à la fin retiré (« Carouge (GE) » → « Carouge » ;
-- « Forel (Lavaux) » le garde), puis cle_texte (minuscules, accents, tirets et apostrophes effacés).
create function public.commune_cle(p_commune text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select public.cle_texte(regexp_replace(p_commune,
    '\s*\((AG|AI|AR|BE|BL|BS|FR|GE|GL|GR|JU|LU|NE|NW|OW|SG|SH|SO|SZ|TG|TI|UR|VD|VS|ZG|ZH)\)\s*$', '', 'i'));
$$;
revoke execute on function public.commune_cle(text) from public, anon;
grant execute on function public.commune_cle(text) to authenticated, service_role;

drop function public.recherche_generale(text, integer);

create function public.recherche_generale(p_q text, p_limite integer default 5, p_companies uuid[] default null)
returns table(famille text, id uuid, project_id uuid, titre text, detail text, sorte text, canton text, quand date,
              company_ids uuid[], commune text, total integer)
language sql
stable
set search_path = ''
as $$
  with t as (
    select
      x.k,
      (select array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%')
       from (select w from regexp_split_to_table(x.k, ' ') with ordinality as s(w, o) where w <> '' order by o limit 10) m) as motifs,
      replace(replace(replace(split_part(x.k, ' ', 1), '\', '\\'), '%', '\%'), '_', '\_') || '%' as debut,
      least(greatest(coalesce(p_limite, 5), 1), 20) as n
    from (select public.cle_texte(left(p_q, 100)) as k) x
    where char_length(x.k) >= 2
  ),
  chantiers as (
    select 'chantier'::text as famille, p.id, p.id as project_id,
      coalesce(p.title, a.summary, p.description, p.nature, 'Projet sans titre') as titre,
      concat_ws(' · ', nullif(btrim(p.commune), ''), nullif(btrim(p.address), ''), p.source_ref) as detail,
      p.kind as sorte, p.canton, coalesce(p.published_on, (p.created_at at time zone 'Europe/Zurich')::date) as quand,
      null::uuid[] as company_ids,
      nullif(btrim(p.commune), '') as commune,
      row_number() over (
        order by (public.cle_texte(p.commune) like t.debut) desc, p.published_on desc nulls last, p.created_at desc, p.id
      ) as o
    from public.projects p
    cross join t
    left join public.project_analyses a on a.project_id = p.id
    cross join lateral (select coalesce(p.cle_recherche, '') || ' ' || coalesce(a.cle_resume, '') as texte) s
    where (select bool_and(s.texte like m) from unnest(t.motifs) m)
  ),
  architectes as (
    select 'architecte'::text, ar.id, null::uuid,
      ar.name,
      concat_ws(' · ', nullif(btrim(ar.address), ''), ar.email),
      null::text, null::text, (select max(p.published_on) from public.projects p where p.architect_id = ar.id),
      null::uuid[], null::text,
      row_number() over (order by (public.cle_texte(ar.name) like t.debut) desc, ar.name, ar.id)
    from public.architects ar
    cross join t
    cross join lateral (select coalesce(public.cle_texte(ar.name || ' ' || coalesce(ar.address, '') || ' ' || coalesce(ar.email, '')), '') as texte) s
    where (select bool_and(s.texte like m) from unnest(t.motifs) m)
  ),
  clients as (
    select 'client'::text, c.dernier, null::uuid,
      c.nom, concat_ws(' · ', c.localite, c.n || ' devis'), null::text, null::text, c.quand, c.company_ids, null::text,
      row_number() over (order by c.au_debut desc, c.quand desc nulls last, c.nom, c.dernier)
    from (
      select
        (array_agg(q.client_name order by q.created_at desc))[1] as nom,
        -- Localité seule (après le NPA), jamais la rue : un client est souvent un particulier.
        (array_agg(public.localite_adresse(q.client_address) order by q.created_at desc)
          filter (where public.localite_adresse(q.client_address) is not null))[1] as localite,
        (array_agg(q.id order by q.created_at desc))[1] as dernier,
        max((q.created_at at time zone 'Europe/Zurich')::date) as quand,
        count(*) as n,
        array_agg(distinct q.company_id) as company_ids,
        bool_or(public.cle_texte(q.client_name) like t.debut) as au_debut
      from public.quotes q
      cross join t
      -- Nom et localité seulement : chercher une rue ne doit pas trouver le client qui y habite.
      cross join lateral (select coalesce(public.cle_texte(
        q.client_name || ' ' || coalesce(public.localite_adresse(q.client_address), '')), '') as texte) s
      where nullif(btrim(q.client_name), '') is not null
        -- 20261117300000 : seuls les devis des entreprises choisies, avant le regroupement (compte, dernier devis).
        and (p_companies is null or q.company_id = any (p_companies))
        and (select bool_and(s.texte like m) from unnest(t.motifs) m)
      -- Deux homonymes ne sont pas fusionnés : même nom ET même e-mail, ou même adresse sans e-mail ; sans l'un ni l'autre,
      -- chaque devis reste seul.
      group by public.cle_texte(q.client_name),
        coalesce('e:' || public.cle_texte(nullif(btrim(q.client_email), '')), 'a:' || public.cle_texte(nullif(btrim(q.client_address), '')), 'q:' || q.id)
    ) c
  ),
  lettres as (
    select 'lettre'::text, l.id, l.project_id, l.titre, l.detail, l.sorte, l.canton, l.quand, l.company_ids, l.commune,
      row_number() over (order by l.quand desc nulls last, l.id)
    from (
      -- Brouillons seuls (une ligne d'un message commun est trouvée par son message).
      select d.id, d.project_id,
        coalesce(nullif(btrim(d.content ->> 'email_subject'), ''), p.title, a.summary, p.description, 'Lettre') as titre,
        concat_ws(' · ', nullif(btrim(p.commune), ''), d.recipient_email) as detail,
        d.kind as sorte, p.canton, (coalesce(d.sent_at, d.updated_at) at time zone 'Europe/Zurich')::date as quand,
        array[d.company_id] as company_ids,
        nullif(btrim(p.commune), '') as commune,
        coalesce(public.cle_texte(coalesce(d.recipient_email, '') || ' ' || coalesce(d.content ->> 'email_subject', '')), '')
          || ' ' || coalesce(p.cle_recherche, '') || ' ' || coalesce(a.cle_resume, '') as texte
      from public.offer_drafts d
      join public.projects p on p.id = d.project_id
      left join public.project_analyses a on a.project_id = p.id
      where d.status <> 'ignore'
        and d.contact_id is null
        and (p_companies is null or d.company_id = any (p_companies))
      union all
      select pc.id, pc.project_id,
        coalesce(nullif(btrim(pc.content ->> 'email_subject'), ''), p.title, a.summary, p.description, 'Message'),
        concat_ws(' · ', nullif(btrim(p.commune), ''), nullif(btrim(pc.recipient_name), ''), pc.recipient_email),
        'message_commun', p.canton, (coalesce(pc.sent_at, pc.updated_at) at time zone 'Europe/Zurich')::date,
        pc.company_ids,
        nullif(btrim(p.commune), ''),
        coalesce(public.cle_texte(coalesce(pc.recipient_name, '') || ' ' || coalesce(pc.recipient_email, '') || ' '
          || coalesce(pc.content ->> 'email_subject', '')), '')
          || ' ' || coalesce(p.cle_recherche, '') || ' ' || coalesce(a.cle_resume, '')
      from public.project_contacts pc
      join public.projects p on p.id = pc.project_id
      left join public.project_analyses a on a.project_id = p.id
      where pc.status <> 'ignore'
        -- Un message commun : au moins une des entreprises choisies.
        and (p_companies is null or pc.company_ids && p_companies)
    ) l
    cross join t
    where (select bool_and(l.texte like m) from unnest(t.motifs) m)
  ),
  devis as (
    select 'devis'::text, q.id, q.project_id,
      q.title, concat_ws(' · ', q.number, nullif(btrim(q.client_name), '')), q.status, null::text,
      (q.created_at at time zone 'Europe/Zurich')::date, array[q.company_id], null::text,
      row_number() over (order by (public.cle_texte(q.number) like t.debut) desc, q.created_at desc, q.id)
    from public.quotes q
    cross join t
    cross join lateral (select coalesce(public.cle_texte(q.number || ' ' || coalesce(q.client_name, '') || ' ' || q.title), '') as texte) s
    where (p_companies is null or q.company_id = any (p_companies))
      and (select bool_and(s.texte like m) from unnest(t.motifs) m)
  ),
  tout as (
    select 1 as f, x.* from chantiers x
    union all select 2, x.* from architectes x
    union all select 3, x.* from clients x
    union all select 4, x.* from lettres x
    union all select 5, x.* from devis x
  ),
  -- Le nombre de résultats de chaque famille, avant la limite (« 20 sur 57 »).
  comptes as (
    select tt.f, count(*)::integer as total from tout tt group by tt.f
  )
  select tt.famille, tt.id, tt.project_id, tt.titre, tt.detail, tt.sorte, tt.canton, tt.quand, tt.company_ids,
    tt.commune, c.total
  from tout tt
  cross join t
  join comptes c on c.f = tt.f
  where tt.o <= t.n
  order by tt.f, tt.o;
$$;
revoke execute on function public.recherche_generale(text, integer, uuid[]) from public, anon;
grant execute on function public.recherche_generale(text, integer, uuid[]) to authenticated, service_role;

drop function public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text);

create function public.chantiers_page(p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0, p_note_min integer DEFAULT NULL::integer, p_cle text DEFAULT NULL::text, p_chiffres boolean DEFAULT true, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone, p_apres_cle text DEFAULT NULL::text, p_cles text[] DEFAULT NULL::text[], p_commune text DEFAULT NULL::text, p_canton text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 -- 20261117300000 : un plan par appel (comme chantiers_rail_partiel) : le plan générique, choisi après cinq appels d'une
 -- même séance, lisait le rail entier trois fois plus lentement.
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  v_cles constant text[] := array[
    'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients',
    'nouveau', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve',
    -- Hors de listes (colonnes du rail) : plus loin pour une entreprise, encore à trier pour une autre ; appel d'offres
    -- qui se termine d'ici 7 jours ; Nouveau arrivé depuis la dernière collecte.
    'encore_a_trier', 'fin_proche', 'nouveaux_du_matin'];
  v_notes constant int[] := array[5, 4, 3, 2, 1, 0];
  -- Listes qui ne contiennent jamais une ligne seulement Nouveau.
  v_avancees constant text[] := array[
    'a_relire', 'questions_a_envoyer', 'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances',
    'offres_gardees_a_rendre', 'messages_clients', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve', 'encore_a_trier'];
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_projets uuid[];
  v_groupe uuid;
  v_avances boolean := false;
  v_note_min integer := p_note_min;
  v_resultat jsonb;
  -- 20261115270000 : la place d'ordre d'où reprendre (p_apres_cle, clé opaque lue en quatre parts).
  v_suite text[];
  v_k1 integer;
  v_k2 numeric;
  v_k3 numeric;
  v_k4 text;
  -- 20261115280000 : l'empreinte de la liste, des entreprises et des filtres, portée par la clé de suite.
  v_fp text;
begin
  if p_liste is not null and not (p_liste = any (v_cles)) then
    raise exception 'chantiers_page : liste inconnue « % »', p_liste using errcode = '22023';
  end if;
  if p_limite is null or p_limite not between 0 and 500 then
    raise exception 'chantiers_page : de 0 à 500 lignes par page' using errcode = '22023';
  end if;
  if p_apres is null or p_apres < 0 then
    raise exception 'chantiers_page : position de départ négative' using errcode = '22023';
  end if;
  if p_note_min is not null and p_note_min not between 0 and 5 then
    raise exception 'chantiers_page : note minimale de 0 à 5' using errcode = '22023';
  end if;
  if p_cle is not null and (p_liste is not null or p_cle !~ '^[pq]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'chantiers_page : un chantier (p:… ou q:…) sans liste' using errcode = '22023';
  end if;
  -- 20261117300000 : plusieurs chantiers d'un coup (p_cles : 1 à 100 clés p:…), seuls.
  if p_cles is not null and (p_cle is not null or p_liste is not null or p_apres_cle is not null
      or p_commune is not null or p_canton is not null or cardinality(p_cles) not between 1 and 100
      or exists (select 1 from unnest(p_cles) k
                 where k is null or k !~ '^p:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) then
    raise exception 'chantiers_page : de 1 à 100 chantiers (p:…), sans chantier seul, liste, suite ni commune' using errcode = '22023';
  end if;
  -- 20261117300000 : la liste d'une commune (p_commune et p_canton ensemble), sans chantier seul.
  if (p_commune is null) <> (p_canton is null)
     or (p_commune is not null and (p_cle is not null or public.commune_cle(p_commune) is null)) then
    raise exception 'chantiers_page : une commune et son canton, ensemble, sans chantier seul' using errcode = '22023';
  end if;
  v_fp := left(md5(coalesce(p_liste, '') || '|'
    || coalesce((select string_agg(distinct x::text, ',' order by x::text) from unnest(p_companies) as x), case when p_companies is null then '*' else '' end)
    || '|' || coalesce(p_note_min::text, '') || '|' || coalesce(extract(epoch from p_depuis)::text, '')
    -- 20261117300000 : la commune entre dans l'empreinte (rien ne change sans commune : les clés d'avant restent bonnes).
    || case when p_commune is not null then '|c:' || p_canton || ':' || public.commune_cle(p_commune) else '' end), 12);
  if p_apres_cle is not null then
    if p_cle is not null or p_apres <> 0 then
      raise exception 'chantiers_page : une clé de suite, sans chantier ni position' using errcode = '22023';
    end if;
    -- 20261115280000 : lecture et conversions dans le même bloc (une clé forgée rend 22023, jamais 22003).
    begin
      v_suite := regexp_match(convert_from(decode(translate(p_apres_cle, '-_', '+/')
        || repeat('=', (4 - length(p_apres_cle) % 4) % 4), 'base64'), 'UTF8'),
        '^v2\|([0-9a-f]{12})\|(-?[0-9]+)\|(-?[0-9]+(?:\.[0-9]+)?|Infinity)\|(-?[0-9]+(?:\.[0-9]+)?|Infinity)\|([pq]:[0-9a-f-]{36})$');
      v_k1 := v_suite[2]::integer;
      v_k2 := v_suite[3]::numeric;
      v_k3 := v_suite[4]::numeric;
      v_k4 := v_suite[5];
    exception when others then
      v_suite := null;
    end;
    if v_suite is null then
      raise exception 'chantiers_page : clé de suite illisible' using errcode = '22023';
    end if;
    if v_suite[1] <> v_fp then
      raise exception 'chantiers_page : clé de suite d''une autre liste (liste, entreprises ou filtres différents)' using errcode = '22023';
    end if;
  end if;
  if p_chiffres is null then
    raise exception 'chantiers_page : chiffres vrai ou faux' using errcode = '22023';
  end if;
  if p_cle like 'p:%' then
    v_projets := array[substring(p_cle from 3)::uuid];
    v_note_min := null;
  elsif p_cle like 'q:%' then
    v_groupe := substring(p_cle from 3)::uuid;
    v_note_min := null;
  elsif p_cles is not null then
    v_projets := array(select distinct substring(k from 3)::uuid from unnest(p_cles) k);
    v_note_min := null;
  elsif p_commune is not null then
    -- Même canton, même clé de commune (commune_cle : « Carouge (GE) » et « Carouge » se rejoignent).
    v_projets := array(select p.id from public.projects p
                       where p.canton = p_canton and public.commune_cle(p.commune) = public.commune_cle(p_commune));
  elsif not p_chiffres and p_liste = any (v_avancees) then
    v_avances := true;
  end if;

  with
  -- Les lignes du choix, sans les Nouveau notés sous p_note_min ; « encore à trier » éteint sous elle.
  r as materialized (
    select x.*,
      x.encore_a_trier and (v_note_min is null or x.note_tri is null or x.note_tri >= v_note_min) as encore
    from public.chantiers_rail_partiel(p_companies, v_projets, v_groupe, v_avances, p_depuis) x
    -- Un avis pas encore lu par l'IA (sans note) reste visible, compté dans nouveau_sans_note.
    where (v_note_min is null or x.rang <> 1 or x.note_tri is null or x.note_tri >= v_note_min)
      -- 20261117300000 : plusieurs chantiers ou une commune : seulement leurs lignes (pas un devis sans chantier).
      and (p_cles is null and p_commune is null or x.project_id = any (v_projets))
  ),
  comptes as (
    select k, (select count(*) from r where case k
      when 'encore_a_trier' then r.encore
      when 'fin_proche' then r.fin_proche
      when 'nouveaux_du_matin' then r.nouveau_du_matin
      else k = any (r.listes) end) as n
    from unnest(v_cles) k
  ),
  liste as (
    select r.* from r
    where case
      when p_cle is not null then r.cle = p_cle
      when p_cles is not null then r.cle = any (p_cles)
      -- 20261117300000 : une commune sans liste : tous ses chantiers, sur le rail ou hors du rail.
      when p_liste is null and p_commune is not null then r.etape is not null or r.hors_rail is not null
      when p_liste is null then r.etape is not null
      when p_liste = 'encore_a_trier' then r.encore
      when p_liste = 'fin_proche' then r.fin_proche
      when p_liste = 'nouveaux_du_matin' then r.nouveau_du_matin
      else p_liste = any (r.listes)
    end
  ),
  -- 20261115240000 : après la note, la vraie échéance de l'avis, la plus proche d'abord, à la même échelle de temps :
  -- l'heure limite de l'offre d'un appel d'offres, la fin de la journée de fin d'enquête (minuit à Zurich, le lendemain)
  -- d'une enquête ; sans échéance (enquête sans fin publiée, devis sans projet) en dernier ; puis l'entrée la plus récente,
  -- puis la clé (unique : ordre total, la pagination ne saute ni ne répète aucune ligne). echeance_* (la prochaine
  -- échéance, questions comprises) ne sert plus à l'ordre.
  -- 20261115270000 : le même ordre en quatre parts sans nul (k1 : la note, la plus haute d'abord, sans note en dernier ; k2 :
  -- l'échéance en secondes, sans échéance en dernier ; k3 : l'entrée, la plus récente d'abord ; puis la clé), pour reprendre
  -- une liste à une place d'ordre (p_apres_cle), même si la ligne de cette place n'y est plus.
  choix as (
    select l.*, o.k1, o.k2, o.k3, row_number() over (order by o.k1, o.k2, o.k3, l.cle) as ord
    from liste l
    cross join lateral (
      select coalesce(-l.note_tri, 1) as k1,
        coalesce(extract(epoch from case l.sorte
          when 'appel_offres' then l.offer_deadline
          when 'enquete' then (l.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich'
        end), 'Infinity'::numeric) as k2,
        coalesce(-extract(epoch from l.entre_le), 'Infinity'::numeric) as k3
    ) o
  ),
  -- La page et une ligne de plus (qui dit s'il y a une suite) : choix n'est lu qu'une fois.
  page_plus as (
    select c.* from choix c
    where case when p_apres_cle is null then c.ord > p_apres and c.ord <= p_apres + p_limite + 1
      else (c.k1, c.k2, c.k3, c.cle) > (v_k1, v_k2, v_k3, v_k4) end
    order by c.ord
    limit p_limite + 1
  ),
  page as (
    select c.* from page_plus c order by c.ord limit p_limite
  ),
  -- 20261115280000 : la règle unique (tri_a_trier) : les entreprises qui ont chaque chantier de la page à trier
  -- (nouveaux_par_entreprise, lue une fois), revenu : avec un « plus tard » revenu.
  a_trier as materialized (
    select n.project_id, n.company_id, n.revenu from public.nouveaux_par_entreprise n
    where n.project_id = any (array(select pg.project_id from page pg where pg.project_id is not null))
  ),
  -- Toutes les entreprises que le chantier concerne, quel que soit le choix d'entreprises (une décision vaut pour tout le
  -- chantier) : celles que l'analyse juge pertinentes (score 1 à 3, entreprises actives), plus celles qui y ont un brouillon,
  -- un message commun, un devis ou une décision « garder » à elle. cochee : celles que le Tri coche par défaut (actives, score 2 ou
  -- plus). Lues pour les seules lignes de la page.
  concernees as (
    select pg.cle, e.company_id, max(e.score)::int as score, bool_or(e.objet) as objet
    from page pg
    cross join lateral (
      select m.company_id, m.score, false as objet from public.project_matches m where m.project_id = pg.project_id
      union all
      select d.company_id, null, true from public.offer_drafts d where d.project_id = pg.project_id and d.status <> 'ignore'
      union all
      select x.cid, null, true from public.project_contacts pc cross join unnest(pc.company_ids) as x(cid)
      where pc.project_id = pg.project_id and pc.status <> 'ignore'
      union all
      select t.company_id, null, true from public.project_company_triage t
      where t.project_id = pg.project_id and t.company_id is not null and t.decision = 'garder'
      union all
      -- Une entreprise dont le « plus tard » est revenu (à trier pour ce chantier : a_trier) figure, sans décision.
      select a.company_id, null, false from a_trier a where a.project_id = pg.project_id and a.revenu
      union all
      select q.company_id, null, true from public.quotes q
      where q.project_id = pg.project_id
         or (pg.project_id is null and (q.id = pg.quote_id
           or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    ) e
    group by pg.cle, e.company_id
  ),
  -- Pourquoi une entreprise n'est pas cochée (nul : cochée) : inactive ; deja_envoye (elle a déjà un envoi confirmé sur ce
  -- chantier) ; hors_metier (appel d'offres dont les lots officiels, tous du bâtiment, ne correspondent à aucun de ses
  -- métiers) ; peu_pertinente (score sous 2, ou aucun). decision : la décision du Tri qui vaut pour elle (la sienne, sinon
  -- celle de tout le chantier si elle est pertinente ; non_retenue : chantier gardé par l'ancien chemin pour d'autres
  -- entreprises cochées), geste : de quoi l'annuler. Inchangé (lot 11), sauf l'envoi pas encore confirmé.
  raisons as (
    select c.cle, c.company_id, c.score, c.objet, co.name, co.is_active,
      -- Lot 13 : la décision qui vaut pour elle (tri_decision_de : une ancienne décision pour tout le chantier vaut pour
      -- toutes les entreprises actives, un ancien « garder » pour celles qu'il retenait) ; nulle : rien de décidé pour elle.
      -- 20261115270000 : un « plus tard » échu ne vaut plus (même règle que tri_report_echu) : rien de décidé pour elle.
      case when not ex.echu then dz.decision end as decision,
      case when not ex.echu then dz.geste end as geste,
      case
        when not co.is_active then 'inactive'
        when exists (select 1 from public.offer_drafts d where d.project_id = pg.project_id and d.company_id = c.company_id
                       and d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours')
          then 'deja_envoye'
        when pr.kind = 'appel_offres' and cardinality(pr.lots_cfc) > 0
          and not exists (select 1 from unnest(pr.lots_cfc) as l(code) where left(l.code, 1) <> '2')
          and not exists (
            select 1
            from unnest(pr.lots_cfc) as lot(code)
            cross join unnest(co.cfc_codes) as metier(code)
            cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as d
            where length(d.m) >= 2 and (d.l like d.m || '%' or d.m like d.l || '%')
          ) then 'hors_metier'
        when coalesce(c.score, 0) < 2 then 'peu_pertinente'
      end as non_cochee
    from concernees c
    join public.companies co on co.id = c.company_id
    join page pg on pg.cle = c.cle
    left join public.projects pr on pr.id = pg.project_id
    left join lateral public.tri_decision_de(pg.project_id, c.company_id) dz on true
    cross join lateral (
      select exists (select 1 from a_trier a where a.project_id = pg.project_id and a.company_id = c.company_id and a.revenu) as echu
    ) ex
  ),
  entreprises as (
    select r.cle,
      jsonb_agg(jsonb_build_object(
        'id', r.company_id,
        'score', r.score,
        'pertinence', case r.score when 3 then 'tres_pertinent' when 2 then 'pertinent' when 1 then 'possible' end,
        'active', r.is_active,
        'cochee', r.non_cochee is null,
        'non_cochee', r.non_cochee,
        'objet', r.objet,
        'decision', r.decision,
        'geste', r.geste
      ) order by r.score desc nulls last, r.name, r.company_id) as liste,
      max(r.score) as pertinence_max
    from raisons r
    group by r.cle
  ),
  -- Lot 13 : la note de chaque entreprise active (toutes, choisies ou non : choisie le dit), dans l'ordre des entreprises,
  -- avec sa raison ; lue pour les seuls chantiers de la page.
  notes as (
    select n.project_id,
      jsonb_agg(jsonb_build_object(
        'entreprise', n.company_id,
        'nom_court', n.nom_court,
        'note', n.note,
        'raison', n.raison,
        'hors_zone', n.hors_zone,
        'hors_choix', n.hors_choix,
        'choisie', p_companies is null or n.company_id = any (p_companies)
      ) order by n.ordre) as liste
    from public.notes_des_chantiers(array(select pg.project_id from page pg where pg.project_id is not null)) n
    group by n.project_id
  ),
  -- Les décisions du chantier : la ligne pour tout le chantier (entreprise nulle) d'abord, puis chaque entreprise (nom).
  decisions as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'entreprise', l.company_id,
        'pour_tout_le_chantier', l.company_id is null,
        'decision', l.decision,
        'motif', l.reason,
        'precision', l.note,
        'jusqu_au', l.snooze_until,
        'au_permis', l.snooze_until_permit,
        'cochees', l.cochees,
        'origine', l.origine,
        'geste', l.geste,
        'decide_le', l.decided_at,
        -- 20261115280000 : un « plus tard » revenu : l'entreprise a de nouveau l'avis à trier (a_trier, la vue de Nouveau) ;
        -- pour la ligne de tout le chantier, revenu pour au moins une entreprise sans ligne à elle.
        'revenu', l.decision = 'plus_tard' and exists (
          select 1 from a_trier a
          where a.project_id = l.project_id and a.revenu
            and (a.company_id = l.company_id
              or (l.company_id is null and not exists (select 1 from public.project_company_triage o
                                                       where o.project_id = l.project_id and o.company_id = a.company_id))))
      ) order by l.company_id is not null, co.name, l.company_id) as liste
    from page pg
    join public.project_company_triage l on l.project_id = pg.project_id
    left join public.companies co on co.id = l.company_id
    group by pg.cle
  ),
  -- Les lettres et offres du chantier, une par entreprise (offer_drafts : une au plus par chantier et entreprise), écartées
  -- comprises ; envoi_en_cours : partie sans confirmation (elle ne compte pas comme envoyée).
  brouillons as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'id', d.id,
        'entreprise', d.company_id,
        'sorte', d.kind,
        'statut', d.status,
        -- 20261115240000 : comment la lettre part (offer_drafts.channel : email, telephone, courrier ; nul : pas choisi).
        'canal', d.channel,
        'envoi_en_cours', d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours',
        'cree_le', d.created_at,
        'envoye_le', d.sent_at
      ) order by co.name, d.company_id, d.created_at, d.id) as liste
    from page pg
    join public.offer_drafts d on d.project_id = pg.project_id
    left join public.companies co on co.id = d.company_id
    group by pg.cle
  ),
  -- Les devis sur plans du chantier (ou du groupe de devis d'une ligne sans projet).
  devis as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'id', q.id,
        'entreprise', q.company_id,
        'numero', q.number,
        'statut', q.status,
        'issue', q.outcome,
        'envoye_le', q.sent_at,
        'accepte_le', q.accepted_at,
        'total', q.total
      ) order by q.created_at, q.id) as liste
    from page pg
    join public.quotes q on q.project_id = pg.project_id
      or (pg.project_id is null and (q.id = pg.quote_id
        or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    group by pg.cle
  ),
  -- Répartition par note du tri (5 à 0) des lignes Nouveau notées ; un avis pas encore lu par l'IA n'a pas de note : il
  -- est compté à part (sans_note), et le geste en bloc ne le vise jamais.
  par_note as (
    select
      jsonb_object_agg(n::text, (select count(*) from r where r.rang = 1 and r.note_tri = n)) as nouveau,
      jsonb_object_agg(n::text, (select count(*) from r where r.nouveau_du_matin and r.note_tri = n)) as du_matin,
      (select count(*) from r where r.rang = 1 and r.note_tri is null) as sans_note,
      (select count(*) from r where r.nouveau_du_matin and r.note_tri is null) as du_matin_sans_note,
      -- 20261115240000 : les appels d'offres qui finissent dans 7 jours encore Nouveau (la liste fin_proche, lignes Nouveau).
      jsonb_object_agg(n::text, (select count(*) from r where r.fin_proche and r.rang = 1 and r.note_tri = n)) as fin_proche_nouveau,
      (select count(*) from r where r.fin_proche and r.rang = 1 and r.note_tri is null) as fin_proche_nouveau_sans_note,
      -- 20261116200000 : les appels d'offres à décider (liste offres_a_decider), par note et sans note.
      jsonb_object_agg(n::text, (select count(*) from r where 'offres_a_decider' = any (r.listes) and r.note_tri = n)) as a_decider,
      (select count(*) from r where 'offres_a_decider' = any (r.listes) and r.note_tri is null) as a_decider_sans_note
    from unnest(v_notes) n
  )
  select jsonb_build_object(
    -- Pas de nombres pour un seul chantier, ni quand on ne les demande pas (p_chiffres faux).
    'chiffres', case when p_cle is null and p_cles is null and p_chiffres then (
      select jsonb_object_agg(c.k, c.n) from comptes c
      where c.k not in ('nouveau', 'garde', 'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte',
        'plus_tard', 'hors_metier', 'clos', 'reserve')
    ) || jsonb_build_object(
      'etapes', (select jsonb_object_agg(c.k, c.n) from comptes c where c.k in ('nouveau', 'garde', 'contacte', 'devis', 'signe')),
      'hors_rail', (select jsonb_object_agg(c.k, c.n) from comptes c
        where c.k in ('perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve')),
      -- Plus de groupes du Tri (lot 13) : toujours 0 et vide, gardés pour les écrans actuels.
      'groupes', 0,
      'groupes_detail', '[]'::jsonb,
      'questions_prochain_delai', (select min(r.questions_on) from r where r.questions_a_envoyer),
      'messages_clients_depuis', (select min(r.message_client_depuis) from r where r.message_client),
      -- Lot 13 : Nouveau par note du tri, et sans note (pas encore lu par l'IA) : la somme est etapes.nouveau ; de même
      -- pour les arrivés depuis la collecte du matin (somme : nouveaux_du_matin) ; la note minimale appliquée.
      'nouveau_par_note', (select pn.nouveau from par_note pn),
      'nouveaux_du_matin_par_note', (select pn.du_matin from par_note pn),
      'nouveau_sans_note', (select pn.sans_note from par_note pn),
      'nouveaux_du_matin_sans_note', (select pn.du_matin_sans_note from par_note pn),
      -- 20261115240000 : appels d'offres qui finissent dans 7 jours, encore Nouveau, par note et sans note (leur somme : les
      -- lignes Nouveau de la liste fin_proche), pour la pastille.
      'fin_proche_a_decider_par_note', (select pn.fin_proche_nouveau from par_note pn),
      'fin_proche_a_decider_sans_note', (select pn.fin_proche_nouveau_sans_note from par_note pn),
      'offres_a_decider_par_note', (select pn.a_decider from par_note pn),
      'offres_a_decider_sans_note', (select pn.a_decider_sans_note from par_note pn),
      -- 20261115240000 : l'état de la collecte complète de ce matin (faite, arretee, en_erreur, pas_encore), et p_depuis
      -- (nul : « du matin » suit la collecte de ce matin).
      'collecte_du_matin', (select c.etat from public.collecte_du_matin() c),
      'depuis', p_depuis,
      'note_min', v_note_min,
      -- La dernière collecte complète du matin (debut_derniere_collecte) : son instant et son jour à Zurich (« arrivés à la
      -- collecte du 6 novembre »), nuls sans collecte du matin.
      'derniere_collecte', public.debut_derniere_collecte(),
      'derniere_collecte_jour', (public.debut_derniere_collecte() at time zone 'Europe/Zurich')::date
    ) end,
    'jour', v_jour,
    'liste', p_liste,
    'cle', p_cle,
    -- 20261117300000 : les chantiers demandés, et la commune demandée (avec le nombre de ses avis connus).
    'cles', to_jsonb(p_cles),
    'commune', case when p_commune is not null then jsonb_build_object('commune', p_commune, 'canton', p_canton,
      'chantiers', cardinality(v_projets)) end,
    'note_min', v_note_min,
    'total', (select count(*) from liste),
    'apres', p_apres,
    'suite', (select count(*) from page_plus) > p_limite,
    -- 20261115270000 : de quoi reprendre juste après la dernière ligne de la page (p_apres_cle) ; page vide : la clé reçue.
    'suite_cle', coalesce((
      select translate(rtrim(encode(convert_to('v2|' || v_fp || '|' || c.k1 || '|' || c.k2 || '|' || c.k3 || '|' || c.cle, 'UTF8'), 'base64'), '='),
        E'+/\n', '-_')
      from page c order by c.ord desc limit 1), p_apres_cle),
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(pg) - 'ord' - 'encore' - 'k1' - 'k2' - 'k3' || jsonb_build_object(
        'encore_a_trier', pg.encore,
        'encore_a_trier_pour', case when pg.encore then to_jsonb(pg.encore_a_trier_pour) else '[]'::jsonb end,
        'titre_court', public.titre_court(an.summary, pg.commune),
        'lots', case when pg.sorte = 'appel_offres' then public.lots_en_clair(pr.raw) end,
        'logements', public.logements_du_texte(an.summary),
        'entreprises_chantier', coalesce(en.liste, '[]'::jsonb),
        'pertinence_max', en.pertinence_max,
        'notes', coalesce(nt.liste, '[]'::jsonb),
        'decisions', coalesce(de.liste, '[]'::jsonb),
        'brouillons', coalesce(br.liste, '[]'::jsonb),
        'devis', coalesce(dv.liste, '[]'::jsonb)) order by pg.ord)
      from page pg
      left join entreprises en on en.cle = pg.cle
      left join notes nt on nt.project_id = pg.project_id
      left join decisions de on de.cle = pg.cle
      left join brouillons br on br.cle = pg.cle
      left join devis dv on dv.cle = pg.cle
      left join public.projects pr on pr.id = pg.project_id
      left join public.project_analyses an on an.project_id = pg.project_id
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end;
$function$
;
revoke execute on function public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text) from public, anon;
grant execute on function public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text) to authenticated, service_role;

-- La carte avec la note sur 5 et l'étape, pour les entreprises choisies. p_companies sans défaut (null : toutes) :
-- l'ancienne map_points(p_since, p_company, p_min_score, p_canton, p_kind, p_limit) reste pour le code qui l'appelle.
create function public.map_points(p_since date, p_companies uuid[], p_canton text default null, p_kind text default null,
                                  p_note_min integer default null, p_liste text default null)
returns table(id uuid, lat double precision, lon double precision, commune text, canton text, kind text, note integer,
              etape text, hors_rail text, fin date)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_listes constant text[] := array[
    'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients',
    'nouveau', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve',
    'encore_a_trier', 'fin_proche', 'nouveaux_du_matin'];
  v_projets uuid[];
begin
  if p_since is null then
    raise exception 'map_points : une date de départ' using errcode = '22023';
  end if;
  if p_note_min is not null and p_note_min not between 0 and 5 then
    raise exception 'map_points : note minimale de 0 à 5' using errcode = '22023';
  end if;
  if p_liste is not null and not (p_liste = any (v_listes)) then
    raise exception 'map_points : liste inconnue « % »', p_liste using errcode = '22023';
  end if;
  v_projets := array(
    select p.id from public.projects p
    where p.lat is not null and p.published_on >= p_since
      and (p_canton is null or p.canton = p_canton)
      and (p_kind is null or p.kind = p_kind));
  return query
  with
  -- L'étape de chaque chantier pour les entreprises choisies (la même ligne que les listes).
  rail as materialized (
    select x.project_id, x.etape, x.hors_rail, x.listes, x.encore_a_trier, x.fin_proche, x.nouveau_du_matin
    from public.chantiers_rail_partiel(p_companies, v_projets, null, false) x
    where x.project_id is not null and x.cle like 'p:%'
  ),
  -- La meilleure note sur 5 parmi les entreprises choisies (notes_par_entreprise : entreprises actives).
  notes as materialized (
    select n.project_id, max(n.note)::integer as note
    from public.notes_par_entreprise n
    where n.project_id = any (v_projets) and (p_companies is null or n.company_id = any (p_companies))
    group by n.project_id
  )
  select p.id, p.lat, p.lon, nullif(btrim(p.commune), ''), p.canton, p.kind, nt.note, rl.etape, rl.hors_rail,
    case when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date else p.inquiry_end end
  from public.projects p
  left join notes nt on nt.project_id = p.id
  left join rail rl on rl.project_id = p.id
  where p.id = any (v_projets)
    -- Un chantier pas encore lu par l'IA (sans note) reste, comme dans les listes.
    and (p_note_min is null or nt.note is null or nt.note >= p_note_min)
    and (p_liste is null or coalesce(case p_liste
      when 'encore_a_trier' then rl.encore_a_trier
      when 'fin_proche' then rl.fin_proche
      when 'nouveaux_du_matin' then rl.nouveau_du_matin
      else p_liste = any (rl.listes) end, false))
  order by p.published_on desc, p.id;
end;
$$;
revoke execute on function public.map_points(date, uuid[], text, text, integer, text) from public, anon;
grant execute on function public.map_points(date, uuid[], text, text, integer, text) to authenticated, service_role;
