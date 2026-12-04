-- Défaire la migration 20261207100000_architectes_personnes, en une seule transaction. À passer APRÈS
-- docs/defaire/20261209100000_plafond_reserve.sql puis docs/defaire/20261208100000_coordonnees_architectes.sql (si elles
-- sont appliquées).
--   0. Refus, sans rien changer :
--      - s'il existe des fiches d'origine « annuaire » ou des cantons de source « annuaire » : les règles d'avant ne les
--        connaissent pas ; les traiter d'abord (les supprimer, ou passer leur origine à « avis » et leur canton à « main »),
--        en connaissance de cause ;
--      - s'il existe une marque « ne plus contacter », ou une ligne du journal de 20261209100000 : la preuve d'une demande
--        ne se jette pas ; la relever et la garder ailleurs d'abord.
--   1. La garde « ne plus contacter » (déclencheurs sur offer_drafts, project_contacts, follow_ups) est retirée.
--   2. architecte_ajouter et architectes_chercher reprennent leur version de 20261204100000 (corps recopiés tels quels) :
--      l'appel avec p_nature, p_bureau_id, p_ne_plus_contacter ne marche plus ; les appels d'avant, si.
--   3. architects_canton et architectes_canton_recalculer reprennent leur version de 20261204100000 (sans « annuaire »).
--   4. Les déclencheurs architects_nature et architects_ne_plus_contacter, et les fonctions nature_de_nom,
--      architects_nature, architects_ne_plus_contacter, garde_ne_plus_contacter sont retirés.
--   5. Les colonnes nature, bureau_id, ne_plus_contacter, ne_plus_contacter_le, ne_plus_contacter_par,
--      ne_plus_contacter_raison, source_nom, source_id, source_url, source_lu_le sont retirées, avec leurs contrôles et
--      index. PERDU : quelle fiche est un bureau ou une personne, les rattachements, et SURTOUT les marques « ne plus
--      contacter » (une obligation légale : les relever avant et les garder ailleurs) :
--        select id, name, nature, bureau_id, ne_plus_contacter_le, ne_plus_contacter_raison from public.architects
--        where nature is not null or bureau_id is not null or ne_plus_contacter;
--   6. Les contrôles d'origine et de source du canton reviennent à leurs valeurs d'avant.
--   7. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : les lettres, les fiches et leurs autres colonnes, 20261204100000 à 20261206100000, les notes, price_items
-- et public.file_commune() restent.
-- Ordre : remettre d'abord le code d'avant s'il appelle ces paramètres ou lit ces colonnes ; puis ce script.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261207100000_architectes_personnes.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261207100000_architectes_personnes.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 0.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'architects' and column_name = 'nature') then
    if exists (select 1 from public.architects where origine = 'annuaire' or canton_source = 'annuaire') then
      raise exception 'Défaire 20261207100000 : des fiches viennent de l''annuaire (origine ou canton « annuaire »). Les traiter d''abord ; rien n''a changé.';
    end if;
    -- Une marque « ne plus contacter » est une demande reçue (loi sur la protection des données) : elle ne se jette pas.
    if exists (select 1 from public.architects where ne_plus_contacter) then
      raise exception 'Défaire 20261207100000 : des fiches sont marquées « ne plus contacter ». Relever les marques et les garder ailleurs d''abord ; rien n''a changé.';
    end if;
  end if;
  -- Le journal (20261209100000), s'il est encore là : sa preuve ne se jette pas non plus.
  if to_regclass('public.architectes_ne_plus_contacter_journal') is not null then
    if exists (select 1 from public.architectes_ne_plus_contacter_journal) then
      raise exception 'Défaire 20261207100000 : le journal de « ne plus contacter » n''est pas vide. Le relever et le garder d''abord ; rien n''a changé.';
    end if;
  end if;
end;
$$;

-- 1.
drop trigger if exists offer_drafts_ne_plus_contacter on public.offer_drafts;
drop trigger if exists project_contacts_ne_plus_contacter on public.project_contacts;
drop trigger if exists follow_ups_ne_plus_contacter on public.follow_ups;

-- 2.
drop function if exists public.architecte_ajouter(text, text, text, text, text, text, text, text, text, uuid);
drop function if exists public.architecte_ajouter(text, text, text, text, text, text, text, text);
drop function if exists public.architectes_chercher(text, text, text, text, integer, integer, text, boolean);
drop function if exists public.architectes_chercher(text, text, text, text, integer, integer);

create function public.architecte_ajouter(
  p_nom text,
  p_cle text,
  p_canton text default null,
  p_adresse text default null,
  p_email text default null,
  p_telephone text default null,
  p_site text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
-- Ajoute un bureau (origine « main »). p_cle : le nom normalisé, calculé par l'application avec architectNameKey
-- (src/architects/normalize.ts) — la même règle que la collecte, en un seul endroit ; la base vérifie seulement sa forme.
-- Vérifie l'appelant (équipe ou serveur) et les entrées ; les messages d'erreur (code 22023) sont faits pour l'écran.
-- Le site : l'application vérifie d'abord que l'adresse est publique (isSafePublicUrl) ; ici, la forme seulement, et
-- « https:// » est ajouté devant « www.bureau.ch ».
-- Rend { action, message, bureau } :
--   action « cree » : le bureau ajouté ;
--   action « existe » : un bureau a déjà ce nom normalisé, rien n'est écrit ; bureau : celui-là (l'écran y mène).
--   bureau : { id, name, name_key, canton, canton_source, origine, address, email, phone, website, ajoute_le }.
declare
  v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
  v_cle text := btrim(coalesce(p_cle, ''));
  v_canton text := nullif(upper(btrim(coalesce(p_canton, ''))), '');
  v_adresse text := nullif(btrim(regexp_replace(coalesce(p_adresse, ''), '\s+', ' ', 'g')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_tel text := nullif(btrim(regexp_replace(coalesce(p_telephone, ''), '\s+', ' ', 'g')), '');
  v_site text := nullif(btrim(coalesce(p_site, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_ligne public.architects;
  v_action text := 'cree';
begin
  if not ((select public.is_team_member()) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if char_length(v_nom) < 2 then
    raise exception 'Le nom du bureau est obligatoire.' using errcode = '22023';
  end if;
  if char_length(v_nom) > 200 then
    raise exception 'Le nom du bureau est trop long (200 caractères au maximum).' using errcode = '22023';
  end if;
  if v_nom ~ '[[:cntrl:]]' then
    raise exception 'Le nom du bureau contient des caractères illisibles.' using errcode = '22023';
  end if;
  if v_cle !~ '^[a-z0-9]+( [a-z0-9]+)*$' or char_length(v_cle) < 3 or char_length(v_cle) > 200 then
    raise exception 'Ce nom ne désigne pas un bureau : donnez son nom complet (au moins trois lettres hors forme juridique).'
      using errcode = '22023';
  end if;
  if v_canton is not null and not (v_canton = any (public.cantons_suisses())) then
    raise exception 'Canton inconnu : choisissez un canton suisse (sigle de deux lettres, par exemple VD).' using errcode = '22023';
  end if;
  if char_length(v_adresse) > 300 or v_adresse ~ '[[:cntrl:]]' then
    raise exception 'L''adresse est trop longue (300 caractères au maximum).' using errcode = '22023';
  end if;
  if v_email is not null and (char_length(v_email) > 254 or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$') then
    raise exception 'L''adresse e-mail n''est pas valide.' using errcode = '22023';
  end if;
  if char_length(v_tel) > 40 or v_tel ~ '[[:cntrl:]]' then
    raise exception 'Le numéro de téléphone est trop long (40 caractères au maximum).' using errcode = '22023';
  end if;
  if v_site is not null then
    if v_site !~* '^https?://' then
      v_site := 'https://' || v_site;
    end if;
    if char_length(v_site) > 300 or v_site !~* '^https?://[^\s/?#@]+\.[^\s/?#@]+([/?#]\S*)?$' then
      raise exception 'Le site web doit être une adresse internet valide (https://…).' using errcode = '22023';
    end if;
  end if;
  if char_length(v_notes) > 5000 then
    raise exception 'Les notes sont trop longues (5000 caractères au maximum).' using errcode = '22023';
  end if;

  insert into public.architects as a (name, name_key, canton, address, email, phone, website, notes, origine, ajoute_par, ajoute_le,
                                      email_confidence)
  values (v_nom, v_cle, v_canton, v_adresse, v_email, v_tel, v_site, v_notes, 'main', (select auth.uid()), now(),
          case when v_email is not null then 'manuel' end)
  on conflict (name_key) do nothing
  returning a.* into v_ligne;

  if v_ligne.id is null then
    v_action := 'existe';
    select a.* into v_ligne from public.architects a where a.name_key = v_cle;
  end if;

  return jsonb_build_object(
    'action', v_action,
    'message', case v_action when 'cree' then 'Bureau ajouté.' else 'Ce bureau est déjà dans le carnet.' end,
    'bureau', jsonb_build_object(
      'id', v_ligne.id, 'name', v_ligne.name, 'name_key', v_ligne.name_key, 'canton', v_ligne.canton,
      'canton_source', v_ligne.canton_source, 'origine', v_ligne.origine, 'address', v_ligne.address, 'email', v_ligne.email,
      'phone', v_ligne.phone, 'website', v_ligne.website, 'ajoute_le', v_ligne.ajoute_le));
end;
$$;

comment on function public.architecte_ajouter(text, text, text, text, text, text, text, text) is
  'Ajoute un bureau d''architectes à la main (origine « main »), ou rend celui qui a déjà ce nom normalisé (action « existe »). p_cle : architectNameKey(p_nom) de src/architects/normalize.ts (20261204100000).';

revoke all on function public.architecte_ajouter(text, text, text, text, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.architecte_ajouter(text, text, text, text, text, text, text, text) to authenticated, service_role;

create function public.architectes_chercher(
  p_canton text default null,
  p_cle text default null,
  p_origine text default null,
  p_tri text default 'activite',
  p_limite integer default 50,
  p_apres integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
-- Un plan par appel : après quelques appels dans une même session (les connexions de l'API sont réutilisées), PostgreSQL
-- garde sinon un plan « générique » qui ignore les filtres reçus ; mesuré : 1,2 s au lieu de 70 ms avec 3400 bureaux.
set plan_cache_mode = 'force_custom_plan'
as $$
-- La liste de l'écran Architectes, en une lecture.
--   p_canton : un sigle (« VD »), « inconnu » (les bureaux sans canton), ou null / '' (tous).
--   p_cle : la recherche par nom, déjà passée par searchKey (src/architects/normalize.ts), comparée à name_key (contient).
--   p_origine : « avis », « main », ou null (toutes).
--   p_tri : « activite » (chantiers pour vos métiers des 90 derniers jours, puis tous les chantiers, puis le nom : l'ordre
--     d'avant) ou « nom » (alphabétique, sans accents ni forme juridique).
--   p_limite (1 à 200), p_apres (bureaux sautés, 0 à 100000) : les pages.
-- Rend { total, avec_email, par_canton, bureaux } :
--   total, avec_email : les bureaux qui répondent à tous les filtres (et parmi eux ceux qui ont un e-mail) ;
--   par_canton : [{ canton, n }] pour les pastilles, avec la recherche et l'origine mais SANS le filtre du canton ; canton
--     null = sans canton ; dans l'ordre officiel des cantons, « sans canton » à la fin ; seuls les cantons présents ;
--   bureaux : la page, chacun { id, name, address, email, phone, website, canton, canton_source, origine, ajoute_le,
--     ajoute_par_nom, projects_total, relevant_90d, last_project_on, cantons_chantiers } ; cantons_chantiers : les cantons
--     de ses chantiers (indication, pas le canton du bureau).
declare
  v_canton text := nullif(btrim(coalesce(p_canton, '')), '');
  v_cle text := nullif(btrim(coalesce(p_cle, '')), '');
  v_motif text;
  v_tri text := coalesce(nullif(btrim(p_tri), ''), 'activite');
  v_limite integer := coalesce(p_limite, 50);
  v_apres integer := coalesce(p_apres, 0);
  v_sans_canton boolean := false;
  v_resultat jsonb;
begin
  if v_canton is not null then
    if lower(v_canton) = 'inconnu' then
      v_sans_canton := true;
      v_canton := null;
    else
      v_canton := upper(v_canton);
      if not (v_canton = any (public.cantons_suisses())) then
        raise exception 'Canton inconnu : choisissez un canton suisse (sigle de deux lettres, par exemple VD).' using errcode = '22023';
      end if;
    end if;
  end if;
  if char_length(v_cle) > 100 then
    raise exception 'La recherche est trop longue (100 caractères au maximum).' using errcode = '22023';
  end if;
  if v_cle is not null then
    v_motif := '%' || replace(replace(replace(v_cle, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  if p_origine is not null and p_origine not in ('avis', 'main') then
    raise exception 'Origine inconnue (avis ou main).' using errcode = '22023';
  end if;
  if v_tri not in ('activite', 'nom') then
    raise exception 'Tri inconnu (activite ou nom).' using errcode = '22023';
  end if;
  if v_limite < 1 or v_limite > 200 or v_apres < 0 or v_apres > 100000 then
    raise exception 'Page demandée hors limites.' using errcode = '22023';
  end if;

  with base as (
    select a.id, a.canton, a.email
    from public.architects a
    where (v_motif is null or a.name_key like v_motif)
      and (p_origine is null or a.origine = p_origine)
  ),
  par_canton as (
    select b.canton, count(*)::integer as n
    from base b
    group by b.canton
  ),
  choisis as (
    select b.id, b.email
    from base b
    where (v_canton is null or b.canton = v_canton)
      and (not v_sans_canton or b.canton is null)
  ),
  relevant as (
    select distinct m.project_id
    from public.project_matches m
    where m.score >= 2 and m.published_on >= current_date - 90
  ),
  activite as (
    select p.architect_id,
      count(*)::integer as projects_total,
      count(r.project_id)::integer as relevant_90d,
      max(p.published_on) as last_project_on,
      array_agg(distinct p.canton order by p.canton) as cantons_chantiers
    from public.projects p
    join choisis c on c.id = p.architect_id
    left join relevant r on r.project_id = p.id
    group by p.architect_id
  ),
  page as (
    select a.id, a.name, a.name_key, a.address, a.email, a.phone, a.website, a.canton, a.canton_source, a.origine, a.ajoute_le,
      pr.full_name as ajoute_par_nom,
      coalesce(x.projects_total, 0) as projects_total,
      coalesce(x.relevant_90d, 0) as relevant_90d,
      x.last_project_on,
      coalesce(x.cantons_chantiers, '{}'::text[]) as cantons_chantiers,
      row_number() over (order by
        case when v_tri = 'activite' then coalesce(x.relevant_90d, 0) end desc nulls last,
        case when v_tri = 'activite' then coalesce(x.projects_total, 0) end desc nulls last,
        case when v_tri = 'activite' then a.name end,
        a.name_key, a.id) as o
    from choisis c
    join public.architects a on a.id = c.id
    left join activite x on x.architect_id = a.id
    left join public.profiles pr on pr.id = a.ajoute_par
  )
  select jsonb_build_object(
    'total', (select count(*)::integer from choisis),
    'avec_email', (select count(*)::integer from choisis where email is not null),
    'par_canton', coalesce((
      select jsonb_agg(jsonb_build_object('canton', pc.canton, 'n', pc.n)
                       order by array_position(public.cantons_suisses(), pc.canton) nulls last)
      from par_canton pc), '[]'::jsonb),
    'bureaux', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id, 'name', g.name, 'address', g.address, 'email', g.email, 'phone', g.phone, 'website', g.website,
        'canton', g.canton, 'canton_source', g.canton_source, 'origine', g.origine, 'ajoute_le', g.ajoute_le,
        'ajoute_par_nom', g.ajoute_par_nom, 'projects_total', g.projects_total, 'relevant_90d', g.relevant_90d,
        'last_project_on', g.last_project_on, 'cantons_chantiers', to_jsonb(g.cantons_chantiers))
        order by g.o)
      from page g
      where g.o > v_apres and g.o <= v_apres + v_limite), '[]'::jsonb))
  into v_resultat;

  return v_resultat;
end;
$$;

comment on function public.architectes_chercher(text, text, text, text, integer, integer) is
  'La liste de l''écran Architectes en une lecture : filtre canton (sigle, « inconnu » ou tous), nom (searchKey), origine ; tri « activite » ou « nom » ; pages ; total, avec_email, nombre par canton (20261204100000).';

revoke all on function public.architectes_chercher(text, text, text, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.architectes_chercher(text, text, text, text, integer, integer) to authenticated, service_role;

-- 3.
create or replace function public.architects_canton()
returns trigger
language plpgsql
set search_path = ''
as $$
-- Avant création, et avant modification de l'adresse, du canton ou de sa source (voir l'en-tête de 20261204100000).
declare
  v_deduit text;
begin
  new.canton := nullif(upper(btrim(new.canton)), '');
  if tg_op = 'INSERT' then
    if new.canton is not null then
      new.canton_source := coalesce(new.canton_source, 'main');
      return new;
    end if;
  elsif new.canton is distinct from old.canton then
    if new.canton is not null then
      -- Une source donnée avec le canton est gardée (architectes_canton_recalculer passe par la branche « adresse »).
      if new.canton_source is not distinct from old.canton_source then
        new.canton_source := 'main';
      end if;
      return new;
    end if;
    -- Canton effacé : l'adresse reprend la main.
  elsif new.canton_source is not distinct from 'main' then
    return new;
  end if;
  v_deduit := public.canton_de_adresse(new.address);
  new.canton := v_deduit;
  new.canton_source := case when v_deduit is null then null else 'adresse' end;
  return new;
end;
$$;

create or replace function public.architectes_canton_recalculer()
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
-- Les bureaux dont le canton suit l'adresse (pas « main ») et n'est plus celui que l'adresse donne : remis à jour par le
-- déclencheur architects_canton (branche « adresse »). Rend le nombre de bureaux changés.
declare
  v_n integer;
begin
  update public.architects a
  set canton_source = a.canton_source
  where a.canton_source is distinct from 'main'
    and a.canton is distinct from public.canton_de_adresse(a.address);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- 4.
drop trigger if exists architects_nature on public.architects;
drop trigger if exists architects_ne_plus_contacter on public.architects;
drop function if exists public.architects_nature();
drop function if exists public.architects_ne_plus_contacter();
drop function if exists public.garde_ne_plus_contacter();
drop function if exists public.nature_de_nom(text);

-- 5.
alter table public.architects
  drop column if exists bureau_id,
  drop column if exists nature,
  drop column if exists ne_plus_contacter,
  drop column if exists ne_plus_contacter_le,
  drop column if exists ne_plus_contacter_par,
  drop column if exists ne_plus_contacter_raison,
  drop column if exists source_nom,
  drop column if exists source_id,
  drop column if exists source_url,
  drop column if exists source_lu_le;

-- 6.
alter table public.architects
  drop constraint if exists architects_origine_valeur,
  add constraint architects_origine_valeur check (origine in ('avis', 'main')),
  drop constraint if exists architects_canton_source_valeur,
  add constraint architects_canton_source_valeur check (canton_source in ('adresse', 'main'));

-- 7.
delete from supabase_migrations.schema_migrations where version = '20261207100000';

notify pgrst, 'reload schema';

commit;
