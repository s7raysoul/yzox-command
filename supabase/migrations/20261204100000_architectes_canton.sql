-- Les architectes par canton (20261204100000), première étape de la demande du patron du 4.12.2026 : « rechercher tous les
-- architectes par canton, car mes amis architectes n'apparaissent pas ». Cette migration donne à chaque bureau un canton et
-- une origine, permet d'en ajouter un soi-même et de chercher par canton. La seconde étape (importer l'annuaire officiel de
-- chaque canton) viendra plus tard : elle ajoutera l'origine « annuaire » (voir la fin de ce commentaire).
--
-- 1. public.cantons_suisses() : les sigles des 26 cantons (ordre officiel). Sert aux contrôles et à l'écran.
-- 2. public.npa_localites : le répertoire des localités (numéro postal, localité, canton), VIDE. Rien dans la base ne dit
--    aujourd'hui dans quel canton se trouve un numéro postal ; une table écrite à la main se tromperait (des numéros postaux
--    couvrent des localités de deux cantons : 1595, 3280…). Elle sera remplie par le répertoire officiel des localités
--    (swisstopo / la Poste, données ouvertes), après accord, par la clé de service ; puis
--    public.architectes_canton_recalculer() remplit le canton des bureaux. Tant qu'elle est vide, le canton se déduit de
--    rien et reste vide, sauf quand un membre le donne.
-- 3. public.architects reçoit :
--    - canton : le sigle du canton OÙ SE TROUVE le bureau (son adresse), jamais celui de ses chantiers ; vide quand on ne
--      sait pas. canton_source : « adresse » (déduit du numéro postal et de la localité de l'adresse par npa_localites),
--      « main » (donné par un membre) ; vide avec le canton. Le canton des chantiers d'un bureau est rendu à part par la
--      recherche (cantons_chantiers), à titre d'indication.
--    - origine : « avis » (créé par la collecte à partir des avis : tous les bureaux d'avant cette migration), « main »
--      (ajouté par un membre). ajoute_par, ajoute_le : qui l'a ajouté et quand (origine « main » seulement).
--    Déclencheurs :
--    - architects_canton (avant création, et avant modification de l'adresse ou du canton) : un canton donné par un membre
--      est gardé et marqué « main » ; sinon le canton suit l'adresse (déduit, ou vide). Un canton donné à la main ne bouge
--      plus quand l'adresse change ; l'effacer rend la main à l'adresse.
--    - architects_origine : un bureau créé par un membre (rôle authenticated, par la fonction ou en direct) est d'origine
--      « main », avec son auteur et la date ; l'origine, l'auteur et la date ne se changent plus ensuite (sauf par la clé de
--      service ou un script).
-- 4. public.architecte_ajouter(...) : ajoute un bureau à la main, ou rend le bureau qui a déjà ce nom (même name_key).
-- 5. public.architectes_chercher(...) : la liste de l'écran Architectes en une lecture (filtre canton, nom, origine ; tri ;
--    pages ; total ; nombre avec e-mail ; nombre par canton pour les pastilles).
-- 6. public.architectes_canton_recalculer() : après un remplissage de npa_localites (clé de service seulement).
--
-- La collecte (src/architects/link.ts, clé de service) crée les bureaux par upsert « ignoreDuplicates » sur name_key : un
-- bureau qui existe déjà (ajouté à la main compris) n'est ni écrasé ni supprimé ; ses chantiers lui sont simplement reliés
-- si les avis le citent sous le même nom normalisé. Elle n'écrit pas origine : le défaut « avis » vaut pour elle.
--
-- Les droits : rien de changé sur architects (l'équipe lit, crée, modifie, supprime, comme avant). npa_localites : lue par
-- l'équipe et le serveur, écrite par la clé de service seulement. Les fonctions : security invoker (les règles de la table
-- s'appliquent), search_path vide, fermées à anon ; architectes_canton_recalculer réservée à la clé de service.
-- architectes_chercher est légère (lecture d'architects et des chantiers reliés) : hors de public.file_commune().
--
-- Compatible avec le code déjà en ligne : il ne connaît pas ces colonnes ni ces fonctions ; ce qu'il écrit dans
-- architects (collecte, e-mail, téléphone, notes) passe les déclencheurs sans changement. architect_overview n'est pas
-- touchée (elle garde ses colonnes : a.* y a été figé à sa création). Aucune fonction de note touchée : pas de recalcul.
-- Essais : supabase/tests/architectes_canton.sql. Défaire : docs/defaire/20261204100000_architectes_canton.sql.
--
-- Pour la seconde étape (l'annuaire) : élargir les deux contrôles (architects_origine_valeur : « annuaire » ;
-- architects_canton_source_valeur : « annuaire ») ; garder la source (nom de l'annuaire, adresse de la page, date de
-- lecture) dans des colonnes à part ; écrire par la clé de service, sans écraser un bureau « main » ni ses champs remplis à
-- la main ; recalculer name_key par src/architects/normalize.ts comme la collecte.

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Les cantons.

create function public.cantons_suisses()
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select array['ZH','BE','LU','UR','SZ','OW','NW','GL','ZG','FR','SO','BS','BL','SH','AR','AI','SG','GR','AG','TG','TI','VD',
               'VS','NE','GE','JU']::text[];
$$;

comment on function public.cantons_suisses() is
  'Les sigles des 26 cantons suisses, dans l''ordre officiel (20261204100000).';

revoke all on function public.cantons_suisses() from public, anon, authenticated, service_role;
grant execute on function public.cantons_suisses() to authenticated, service_role;

-- =====================================================================================================================
-- 2. Le répertoire des localités (vide).

create table public.npa_localites (
  npa smallint not null constraint npa_localites_npa check (npa between 1000 and 9999),
  localite text not null constraint npa_localites_localite check (char_length(btrim(localite)) between 1 and 100),
  localite_cle text generated always as (public.cle_texte(localite)) stored,
  canton text not null constraint npa_localites_canton check (canton = any (public.cantons_suisses())),
  -- D'où vient la ligne (nom du répertoire et son état), pour la remplacer d'un bloc à la mise à jour suivante.
  source text not null constraint npa_localites_source check (char_length(btrim(source)) between 1 and 200),
  primary key (npa, localite, canton)
);

alter table public.npa_localites enable row level security;
revoke all on public.npa_localites from public, anon, authenticated, service_role;
grant select on public.npa_localites to authenticated;
grant select, insert, update, delete on public.npa_localites to service_role;
create policy "Équipe : lecture des localités" on public.npa_localites
  for select to authenticated using (true);

comment on table public.npa_localites is
  'Répertoire des localités suisses : numéro postal, localité, canton. Vide à la création (20261204100000) ; à remplir par le répertoire officiel des localités (swisstopo / la Poste), clé de service, puis select public.architectes_canton_recalculer(). Jamais écrit à la main.';

-- =====================================================================================================================
-- 3. Le canton d'une adresse.

create function public.canton_de_adresse(p_adresse text)
returns text
language plpgsql
stable
set search_path = ''
as $$
-- Le canton d'une adresse suisse, lu dans npa_localites, ou null. L'adresse finit par « 1700 Fribourg » (ou « CH-1700
-- Fribourg ») : c'est la forme de 404 adresses sur 408 dans la base locale le 4.12.2026. Un numéro postal d'un seul canton
-- suffit ; s'il en couvre plusieurs, la localité doit trancher (même clé public.cle_texte) ; sinon, null (jamais deviné).
declare
  v_m text[];
  v_npa integer;
  v_cle text;
  v_cantons text[];
begin
  if p_adresse is null then
    return null;
  end if;
  v_m := regexp_match(p_adresse, '(?:^|[\s,])(?:CH-?)?([1-9][0-9]{3})\s+([^,0-9]+?)\s*$', 'i');
  if v_m is null then
    return null;
  end if;
  v_npa := v_m[1]::integer;
  v_cle := public.cle_texte(v_m[2]);
  select array_agg(distinct n.canton) into v_cantons from public.npa_localites n where n.npa = v_npa;
  if cardinality(v_cantons) = 1 then
    return v_cantons[1];
  end if;
  if cardinality(v_cantons) > 1 then
    select array_agg(distinct n.canton) into v_cantons from public.npa_localites n where n.npa = v_npa and n.localite_cle = v_cle;
    if cardinality(v_cantons) = 1 then
      return v_cantons[1];
    end if;
  end if;
  return null;
end;
$$;

comment on function public.canton_de_adresse(text) is
  'Le canton d''une adresse qui finit par « NPA Localité », lu dans npa_localites ; null si le numéro postal est inconnu ou couvre plusieurs cantons sans que la localité tranche (20261204100000).';

revoke all on function public.canton_de_adresse(text) from public, anon, authenticated, service_role;
grant execute on function public.canton_de_adresse(text) to authenticated, service_role;

-- =====================================================================================================================
-- 4. Les colonnes des bureaux.

alter table public.architects
  add column canton text
    constraint architects_canton_valeur check (canton = any (public.cantons_suisses())),
  add column canton_source text
    constraint architects_canton_source_valeur check (canton_source in ('adresse', 'main')),
  add column origine text not null default 'avis'
    constraint architects_origine_valeur check (origine in ('avis', 'main')),
  add column ajoute_par uuid references auth.users (id) on delete set null,
  add column ajoute_le timestamptz,
  add constraint architects_canton_et_source check ((canton is null) = (canton_source is null)),
  add constraint architects_ajout_main check (
    (origine = 'main' and ajoute_le is not null) or (origine <> 'main' and ajoute_par is null and ajoute_le is null));

create index architects_canton_idx on public.architects (canton);
create index architects_ajoute_par_idx on public.architects (ajoute_par) where ajoute_par is not null;

comment on column public.architects.canton is
  'Le canton où se trouve le bureau (son adresse), sigle de deux lettres ; null si on ne sait pas. Jamais le canton de ses chantiers (20261204100000).';
comment on column public.architects.canton_source is
  '« adresse » : déduit de l''adresse (npa_localites), suit l''adresse ; « main » : donné par un membre, gardé. Null avec le canton.';
comment on column public.architects.origine is
  '« avis » : créé par la collecte à partir des avis ; « main » : ajouté par un membre (ajoute_par, ajoute_le).';

create function public.architects_canton()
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

revoke all on function public.architects_canton() from public, anon, authenticated, service_role;

create trigger architects_canton
  before insert or update of address, canton, canton_source on public.architects
  for each row execute function public.architects_canton();

create function public.architects_origine()
returns trigger
language plpgsql
set search_path = ''
as $$
-- Un bureau créé par un membre est « main », avec son auteur et la date ; ensuite l'origine ne change plus, sauf par la
-- clé de service ou un script (aucun rôle de l'API : auth.role() nul).
declare
  v_role text := (select auth.role());
begin
  if tg_op = 'INSERT' then
    if v_role = 'authenticated' then
      new.origine := 'main';
      new.ajoute_par := (select auth.uid());
      new.ajoute_le := now();
    elsif new.origine = 'main' then
      new.ajoute_le := coalesce(new.ajoute_le, now());
    else
      new.ajoute_par := null;
      new.ajoute_le := null;
    end if;
    return new;
  end if;
  if (new.origine, new.ajoute_par, new.ajoute_le) is distinct from (old.origine, old.ajoute_par, old.ajoute_le)
     and v_role in ('authenticated', 'anon') then
    raise exception 'L''origine d''un bureau ne se change pas.' using errcode = '42501';
  end if;
  -- Clé de service ou script : l'auteur et la date vont avec l'origine « main ».
  if new.origine = 'main' then
    new.ajoute_le := coalesce(new.ajoute_le, now());
  else
    new.ajoute_par := null;
    new.ajoute_le := null;
  end if;
  return new;
end;
$$;

revoke all on function public.architects_origine() from public, anon, authenticated, service_role;

create trigger architects_origine
  before insert or update of origine, ajoute_par, ajoute_le on public.architects
  for each row execute function public.architects_origine();

-- L'existant : tout vient des avis (défaut de la colonne) ; le canton se déduit de l'adresse (rien tant que npa_localites
-- est vide). Aucune ligne n'est écrite ici : la table des localités est vide, il n'y a rien à déduire.

-- =====================================================================================================================
-- 5. Ajouter un bureau à la main.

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

-- =====================================================================================================================
-- 6. Chercher par canton.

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

-- =====================================================================================================================
-- 7. Recalculer le canton des bureaux après un remplissage du répertoire des localités.

create function public.architectes_canton_recalculer()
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

comment on function public.architectes_canton_recalculer() is
  'Remet à jour le canton des bureaux qui suit leur adresse, après un remplissage de npa_localites. Clé de service ou script seulement (20261204100000).';

revoke all on function public.architectes_canton_recalculer() from public, anon, authenticated, service_role;
grant execute on function public.architectes_canton_recalculer() to service_role;

notify pgrst, 'reload schema';
