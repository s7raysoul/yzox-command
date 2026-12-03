-- Les fiches d'architectes : bureaux ET personnes, « ne plus contacter », préparation de l'annuaire (20261207100000).
-- Demande élargie du patron (4.12.2026) : « trouve aussi les architectes, pas que les bureaux » ; la loi sur la protection
-- des données (docs/sources.md, « Annuaire des architectes par canton ») : une marque « ne plus contacter » par fiche, et
-- l'outil sert à écrire à un architecte à la fois.
--
-- 1. La nature d'une fiche : nature « bureau », « personne », ou vide (on ne sait pas) ; bureau_id : pour une personne, le
--    bureau où elle travaille (facultatif ; une fiche « bureau », jamais elle-même ni une personne). Un bureau qui a des
--    personnes rattachées ne peut pas changer de nature avant qu'on les détache.
--    public.nature_de_nom(nom) : « bureau » quand le nom porte une forme juridique (les mêmes que
--    src/architects/normalize.ts : s a r l, s a, et cie, sarl, sa, gmbh, ag, sagl, snc, cie, ltd) ou un mot sans ambiguïté
--    (architectes, architekten, architecture, architektur, atelier, ateliers, bureau, studio, associes, partenaires,
--    partner, partners) ; sinon vide. Jamais « personne » : un nom de personne ne se reconnaît pas sans deviner (et le
--    singulier « architecte » se trouve aussi bien après un nom de personne). Appliquée une fois à l'existant (sans toucher
--    updated_at), puis à chaque création sans nature donnée (déclencheur architects_nature).
-- 2. « Ne plus contacter » : ne_plus_contacter (faux par défaut), ne_plus_contacter_le, ne_plus_contacter_par,
--    ne_plus_contacter_raison (300 caractères au plus, facultative). Posée et retirée par un membre par une simple mise à
--    jour (règles d'accès d'architects inchangées) ; la date et l'auteur sont posés par le déclencheur
--    architects_ne_plus_contacter, la raison s'efface quand la marque est retirée.
--    La garde (déclencheur garde_ne_plus_contacter sur offer_drafts, project_contacts et follow_ups) : une adresse e-mail
--    qui est celle d'une fiche marquée ne peut plus être POSÉE comme destinataire (création, ou changement d'adresse) ;
--    refus par public.refuser : code YZ020, message lisible, statut 409. Elle ne change rien aux lettres qui portent déjà cette adresse (l'application doit
--    les arrêter avant d'envoyer : send.ts envoie avant de noter « envoyé », une garde sur le statut viendrait trop tard).
-- 3. L'annuaire à venir (registre du commerce) : origine « annuaire » et source de canton « annuaire » permises ;
--    source_nom, source_id (par exemple le numéro IDE), source_url, source_lu_le ; (source_nom, source_id) unique. Le
--    canton : « main » l'emporte sur « annuaire », qui l'emporte sur « adresse » (déclencheur architects_canton) ; un membre
--    qui donne un canton le donne toujours « main ». architectes_canton_recalculer ne touche plus que les cantons
--    « adresse » ou vides.
-- 4. architecte_ajouter : deux paramètres facultatifs de plus, à la fin (p_nature, p_bureau_id) ; architectes_chercher :
--    deux filtres facultatifs de plus, à la fin (p_nature, p_ne_plus_contacter) et des champs de plus par fiche. L'ancienne
--    version de chacune est retirée dans la même transaction (pas d'appel ambigu par l'API) ; un appel par noms qui marchait
--    marche toujours de la même façon.
--
-- Compatible avec le code déjà en ligne : il n'écrit aucune de ces colonnes ; aucune fiche n'est marquée « ne plus
-- contacter » à la mise en ligne, la garde ne refuse donc rien tant qu'un membre n'a rien marqué. Aucune fonction de note
-- touchée. Essais : supabase/tests/architectes_personnes.sql. Défaire : docs/defaire/20261207100000_architectes_personnes.sql
-- (après celui de 20261208100000).

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Les colonnes.

alter table public.architects
  drop constraint architects_origine_valeur,
  add constraint architects_origine_valeur check (origine in ('avis', 'main', 'annuaire')),
  drop constraint architects_canton_source_valeur,
  add constraint architects_canton_source_valeur check (canton_source in ('adresse', 'annuaire', 'main')),
  add column nature text constraint architects_nature_valeur check (nature in ('bureau', 'personne')),
  add column bureau_id uuid references public.architects (id) on delete set null,
  add constraint architects_bureau_pas_soi check (bureau_id <> id),
  add constraint architects_bureau_personne check (bureau_id is null or nature = 'personne'),
  add column ne_plus_contacter boolean not null default false,
  add column ne_plus_contacter_le timestamptz,
  add column ne_plus_contacter_par uuid references auth.users (id) on delete set null,
  add column ne_plus_contacter_raison text constraint architects_ne_plus_contacter_raison check (char_length(ne_plus_contacter_raison) <= 300),
  add constraint architects_ne_plus_contacter_date check (ne_plus_contacter = (ne_plus_contacter_le is not null)),
  add constraint architects_ne_plus_contacter_vide check (ne_plus_contacter or (ne_plus_contacter_par is null and ne_plus_contacter_raison is null)),
  add column source_nom text constraint architects_source_nom check (char_length(btrim(source_nom)) between 1 and 100),
  add column source_id text constraint architects_source_id check (char_length(btrim(source_id)) between 1 and 100),
  add column source_url text constraint architects_source_url check (char_length(source_url) <= 500 and source_url ~* '^https?://'),
  add column source_lu_le timestamptz,
  add constraint architects_source_unique unique (source_nom, source_id),
  add constraint architects_annuaire_source check (origine <> 'annuaire' or source_nom is not null);

create index architects_bureau_id_idx on public.architects (bureau_id) where bureau_id is not null;
create index architects_ne_plus_contacter_par_idx on public.architects (ne_plus_contacter_par) where ne_plus_contacter_par is not null;
-- La garde : les adresses des fiches marquées.
create index architects_ne_plus_contacter_email_idx on public.architects (lower(btrim(email))) where ne_plus_contacter;

comment on column public.architects.nature is
  '« bureau », « personne », ou null (on ne sait pas). Jamais deviné : « bureau » seulement pour une forme juridique ou un mot sans ambiguïté (public.nature_de_nom) ou quand on le dit (20261207100000).';
comment on column public.architects.bureau_id is
  'Pour une personne : le bureau où elle travaille (une fiche « bureau »), facultatif.';
comment on column public.architects.ne_plus_contacter is
  'La personne ou le bureau a demandé à ne plus être contacté (loi sur la protection des données, art. 30) : ne plus lui écrire, ne plus chercher ses coordonnées. Posée par un membre ; date et auteur par le déclencheur.';
comment on column public.architects.source_id is
  'Identifiant de la fiche dans sa source (par exemple le numéro IDE du registre du commerce) ; unique avec source_nom.';

-- =====================================================================================================================
-- 2. La nature d'après le nom.

create function public.nature_de_nom(p_nom text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  -- Le nom comme src/architects/normalize.ts le compare (minuscules, sans accents, « & » = « et », ponctuation en espaces),
  -- puis ses formes juridiques et des mots qui ne désignent qu'un bureau.
  select case
    when ' ' || btrim(regexp_replace(coalesce(public.cle_texte(replace(p_nom, '&', ' et ')), ''), '[^a-z0-9]+', ' ', 'g')) || ' '
         ~ ' (s a r l|s a|et cie|sarl|sa|gmbh|ag|sagl|snc|cie|ltd|architectes|architekten|architecture|architektur|atelier|ateliers|bureau|studio|associes|partenaires|partner|partners) '
    then 'bureau'
  end;
$$;

comment on function public.nature_de_nom(text) is
  '« bureau » si le nom porte une forme juridique (celles de src/architects/normalize.ts) ou un mot sans ambiguïté (architectes, atelier, bureau…), sinon null. Jamais « personne » (20261207100000).';

revoke all on function public.nature_de_nom(text) from public, anon, authenticated, service_role;
grant execute on function public.nature_de_nom(text) to authenticated, service_role;

-- L'existant, sans avancer updated_at (seule la nature change).
alter table public.architects disable trigger architects_updated_at;
update public.architects set nature = public.nature_de_nom(name) where nature is null and public.nature_de_nom(name) is not null;
alter table public.architects enable trigger architects_updated_at;

create function public.architects_nature()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.nature is null then
    new.nature := public.nature_de_nom(new.name);
  end if;
  if new.bureau_id is not null then
    if new.nature is distinct from 'personne' then
      raise exception 'Seule une personne se rattache à un bureau.' using errcode = '22023';
    end if;
    if new.bureau_id = new.id or not exists (select 1 from public.architects b where b.id = new.bureau_id and b.nature = 'bureau') then
      raise exception 'Le bureau de rattachement doit être une fiche « bureau ».' using errcode = '22023';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.nature = 'bureau' and new.nature is distinct from 'bureau'
     and exists (select 1 from public.architects p where p.bureau_id = new.id) then
    raise exception 'Des personnes sont rattachées à ce bureau : détachez-les d''abord.' using errcode = '22023';
  end if;
  return new;
end;
$$;

revoke all on function public.architects_nature() from public, anon, authenticated, service_role;

create trigger architects_nature
  before insert or update of nature, bureau_id on public.architects
  for each row execute function public.architects_nature();

-- =====================================================================================================================
-- 3. « Ne plus contacter ».

create function public.architects_ne_plus_contacter()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.ne_plus_contacter_raison := nullif(btrim(new.ne_plus_contacter_raison), '');
  if char_length(new.ne_plus_contacter_raison) > 300 then
    raise exception 'La raison est trop longue (300 caractères au maximum).' using errcode = '22023';
  end if;
  if new.ne_plus_contacter then
    if tg_op = 'INSERT' or not old.ne_plus_contacter then
      new.ne_plus_contacter_le := now();
      new.ne_plus_contacter_par := (select auth.uid());
    else
      new.ne_plus_contacter_le := old.ne_plus_contacter_le;
      new.ne_plus_contacter_par := old.ne_plus_contacter_par;
    end if;
  else
    new.ne_plus_contacter_le := null;
    new.ne_plus_contacter_par := null;
    new.ne_plus_contacter_raison := null;
  end if;
  return new;
end;
$$;

revoke all on function public.architects_ne_plus_contacter() from public, anon, authenticated, service_role;

create trigger architects_ne_plus_contacter
  before insert or update of ne_plus_contacter, ne_plus_contacter_le, ne_plus_contacter_par, ne_plus_contacter_raison
  on public.architects
  for each row execute function public.architects_ne_plus_contacter();

create function public.garde_ne_plus_contacter()
returns trigger
language plpgsql
set search_path = ''
as $$
-- Une adresse e-mail d'une fiche d'architecte marquée « ne plus contacter » ne peut pas être posée comme destinataire
-- (création, ou adresse changée). Les adresses déjà posées ne sont pas touchées : l'application les arrête avant d'envoyer.
begin
  if new.recipient_email is null or btrim(new.recipient_email) = '' then
    return new;
  end if;
  if tg_op = 'UPDATE' and lower(btrim(new.recipient_email)) is not distinct from lower(btrim(old.recipient_email)) then
    return new;
  end if;
  if exists (select 1 from public.architects a
             where a.ne_plus_contacter and lower(btrim(a.email)) = lower(btrim(new.recipient_email))) then
    -- Comme les autres refus lisibles de la base (public.refuser) : l'API rend code YZ020, ce message, statut 409.
    perform public.refuser('YZ020', 'Ce destinataire a demandé à ne plus être contacté (fiche d''architecte marquée « ne plus contacter »).', 409);
  end if;
  return new;
end;
$$;

revoke all on function public.garde_ne_plus_contacter() from public, anon, authenticated, service_role;

create trigger offer_drafts_ne_plus_contacter
  before insert or update of recipient_email on public.offer_drafts
  for each row execute function public.garde_ne_plus_contacter();
create trigger project_contacts_ne_plus_contacter
  before insert or update of recipient_email on public.project_contacts
  for each row execute function public.garde_ne_plus_contacter();
create trigger follow_ups_ne_plus_contacter
  before insert or update of recipient_email on public.follow_ups
  for each row execute function public.garde_ne_plus_contacter();

-- =====================================================================================================================
-- 4. Le canton : « main » > « annuaire » > « adresse ».

create or replace function public.architects_canton()
returns trigger
language plpgsql
set search_path = ''
as $$
-- Avant création, et avant modification de l'adresse, du canton ou de sa source (20261204100000, 20261207100000).
--   Un membre (rôle authenticated) qui donne un canton le donne « main ».
--   Un autre écrivain (clé de service, script) donne sa source ; sans source nouvelle, un canton « annuaire » reste
--   « annuaire », un autre devient « main ».
--   Une source plus faible ne remplace jamais une plus forte (main > annuaire > adresse) : le canton d'avant reste.
--   Un canton effacé, ou de source « adresse », suit l'adresse (déduit, ou vide).
declare
  v_role text := (select auth.role());
  v_src text;
  v_deduit text;
begin
  new.canton := nullif(upper(btrim(new.canton)), '');
  if tg_op = 'INSERT' then
    if new.canton is not null then
      new.canton_source := case when v_role = 'authenticated' then 'main' else coalesce(new.canton_source, 'main') end;
      if new.canton_source <> 'adresse' then
        return new;
      end if;
    end if;
  elsif new.canton is not null and new.canton is not distinct from old.canton then
    -- Canton inchangé : la source ne peut que monter.
    if (case new.canton_source when 'main' then 3 when 'annuaire' then 2 when 'adresse' then 1 else 0 end)
       < (case old.canton_source when 'main' then 3 when 'annuaire' then 2 when 'adresse' then 1 else 0 end) then
      new.canton_source := old.canton_source;
    end if;
    if v_role = 'authenticated' and new.canton_source is distinct from old.canton_source then
      new.canton_source := 'main';
    end if;
    if new.canton_source in ('main', 'annuaire') then
      return new;
    end if;
  elsif new.canton is not null then
    -- Canton changé.
    v_src := case
      when v_role = 'authenticated' then 'main'
      when new.canton_source is distinct from old.canton_source then coalesce(new.canton_source, 'main')
      when old.canton_source = 'annuaire' then 'annuaire'
      else 'main'
    end;
    if (case v_src when 'main' then 3 when 'annuaire' then 2 when 'adresse' then 1 else 0 end)
       < (case old.canton_source when 'main' then 3 when 'annuaire' then 2 when 'adresse' then 1 else 0 end) then
      new.canton := old.canton;
      new.canton_source := old.canton_source;
      return new;
    end if;
    new.canton_source := v_src;
    if v_src <> 'adresse' then
      return new;
    end if;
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
-- Les bureaux dont le canton suit l'adresse (source « adresse » ou vide ; jamais « main » ni « annuaire ») et n'est plus
-- celui que l'adresse donne : remis à jour par le déclencheur architects_canton. Rend le nombre de fiches changées.
declare
  v_n integer;
begin
  update public.architects a
  set canton_source = a.canton_source
  where (a.canton_source is null or a.canton_source = 'adresse')
    and a.canton is distinct from public.canton_de_adresse(a.address);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- =====================================================================================================================
-- 5. Ajouter une fiche (deux paramètres facultatifs de plus).

drop function public.architecte_ajouter(text, text, text, text, text, text, text, text);

create function public.architecte_ajouter(
  p_nom text,
  p_cle text,
  p_canton text default null,
  p_adresse text default null,
  p_email text default null,
  p_telephone text default null,
  p_site text default null,
  p_notes text default null,
  p_nature text default null,
  p_bureau_id uuid default null
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
-- Ajoute une fiche (origine « main ») : un bureau ou une personne. p_cle : architectNameKey(p_nom) de
-- src/architects/normalize.ts ; la base vérifie seulement sa forme. p_nature : « bureau », « personne », ou vide (alors
-- public.nature_de_nom(p_nom) : « bureau » ou rien). p_bureau_id : pour une personne, son bureau (une fiche « bureau ») ;
-- donné sans nature, la fiche est une personne.
-- Rend { action, message, bureau } (le nom « bureau » est gardé pour les appels d'avant ; c'est la fiche, bureau ou
-- personne) : action « cree », ou « existe » (même nom normalisé, rien n'est écrit, la fiche existante est rendue).
declare
  v_nom text := btrim(regexp_replace(coalesce(p_nom, ''), '\s+', ' ', 'g'));
  v_cle text := btrim(coalesce(p_cle, ''));
  v_canton text := nullif(upper(btrim(coalesce(p_canton, ''))), '');
  v_adresse text := nullif(btrim(regexp_replace(coalesce(p_adresse, ''), '\s+', ' ', 'g')), '');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_tel text := nullif(btrim(regexp_replace(coalesce(p_telephone, ''), '\s+', ' ', 'g')), '');
  v_site text := nullif(btrim(coalesce(p_site, '')), '');
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
  v_nature text := nullif(lower(btrim(coalesce(p_nature, ''))), '');
  v_ligne public.architects;
  v_action text := 'cree';
begin
  if not ((select public.is_team_member()) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if char_length(v_nom) < 2 then
    raise exception 'Le nom est obligatoire.' using errcode = '22023';
  end if;
  if char_length(v_nom) > 200 then
    raise exception 'Le nom est trop long (200 caractères au maximum).' using errcode = '22023';
  end if;
  if v_nom ~ '[[:cntrl:]]' then
    raise exception 'Le nom contient des caractères illisibles.' using errcode = '22023';
  end if;
  if v_cle !~ '^[a-z0-9]+( [a-z0-9]+)*$' or char_length(v_cle) < 3 or char_length(v_cle) > 200 then
    raise exception 'Ce nom ne désigne personne : donnez le nom complet (au moins trois lettres hors forme juridique).'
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
  if v_nature is not null and v_nature not in ('bureau', 'personne') then
    raise exception 'Nature inconnue : « bureau » ou « personne ».' using errcode = '22023';
  end if;
  if p_bureau_id is not null then
    if v_nature = 'bureau' then
      raise exception 'Seule une personne se rattache à un bureau.' using errcode = '22023';
    end if;
    v_nature := 'personne';
    if not exists (select 1 from public.architects b where b.id = p_bureau_id and b.nature = 'bureau') then
      raise exception 'Le bureau de rattachement doit être une fiche « bureau ».' using errcode = '22023';
    end if;
  end if;

  insert into public.architects as a (name, name_key, canton, address, email, phone, website, notes, origine, ajoute_par, ajoute_le,
                                      email_confidence, nature, bureau_id)
  values (v_nom, v_cle, v_canton, v_adresse, v_email, v_tel, v_site, v_notes, 'main', (select auth.uid()), now(),
          case when v_email is not null then 'manuel' end, v_nature, p_bureau_id)
  on conflict (name_key) do nothing
  returning a.* into v_ligne;

  if v_ligne.id is null then
    v_action := 'existe';
    select a.* into v_ligne from public.architects a where a.name_key = v_cle;
  end if;

  return jsonb_build_object(
    'action', v_action,
    'message', case
                 when v_action = 'cree' and v_ligne.nature = 'personne' then 'Personne ajoutée.'
                 when v_action = 'cree' then 'Bureau ajouté.'
                 when v_ligne.nature = 'personne' then 'Cette personne est déjà dans le carnet.'
                 else 'Ce bureau est déjà dans le carnet.'
               end,
    'bureau', jsonb_build_object(
      'id', v_ligne.id, 'name', v_ligne.name, 'name_key', v_ligne.name_key, 'canton', v_ligne.canton,
      'canton_source', v_ligne.canton_source, 'origine', v_ligne.origine, 'address', v_ligne.address, 'email', v_ligne.email,
      'phone', v_ligne.phone, 'website', v_ligne.website, 'ajoute_le', v_ligne.ajoute_le, 'nature', v_ligne.nature,
      'bureau_id', v_ligne.bureau_id, 'ne_plus_contacter', v_ligne.ne_plus_contacter));
end;
$$;

comment on function public.architecte_ajouter(text, text, text, text, text, text, text, text, text, uuid) is
  'Ajoute une fiche d''architecte à la main (bureau ou personne, origine « main »), ou rend celle qui a déjà ce nom normalisé (action « existe »). p_cle : architectNameKey(p_nom) de src/architects/normalize.ts (20261204100000, 20261207100000).';

revoke all on function public.architecte_ajouter(text, text, text, text, text, text, text, text, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.architecte_ajouter(text, text, text, text, text, text, text, text, text, uuid) to authenticated, service_role;

-- =====================================================================================================================
-- 6. Chercher (deux filtres facultatifs de plus, des champs de plus).

drop function public.architectes_chercher(text, text, text, text, integer, integer);

create function public.architectes_chercher(
  p_canton text default null,
  p_cle text default null,
  p_origine text default null,
  p_tri text default 'activite',
  p_limite integer default 50,
  p_apres integer default 0,
  p_nature text default null,
  p_ne_plus_contacter boolean default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
-- Un plan par appel (20261204100000 : le plan générique coûtait 1,2 s au lieu de 70 ms avec 3400 fiches).
set plan_cache_mode = 'force_custom_plan'
as $$
-- La liste de l'écran Architectes, en une lecture (20261204100000 ; 20261207100000 : personnes, « ne plus contacter »).
--   p_canton : un sigle (« VD »), « inconnu » (sans canton), ou null / '' (tous).
--   p_cle : la recherche par nom, déjà passée par searchKey (src/architects/normalize.ts), comparée à name_key (contient).
--   p_origine : « avis », « main », « annuaire », ou null (toutes).
--   p_tri : « activite » ou « nom ».
--   p_limite (1 à 200), p_apres (0 à 100000) : les pages.
--   p_nature : « bureau », « personne », « inconnue » (nature vide), ou null (toutes).
--   p_ne_plus_contacter : vrai (seulement les fiches marquées), faux (seulement les autres), null (toutes).
-- Rend { total, avec_email, par_canton, bureaux } comme avant ; par_canton tient compte de tous les filtres sauf le canton.
-- Chaque fiche de « bureaux » (le nom est gardé pour les appels d'avant ; bureaux et personnes) : les champs d'avant, plus
--   nature, bureau_id, bureau_nom (le bureau d'une personne), personnes (pour un bureau : le nombre de personnes
--   rattachées ; null sinon), ne_plus_contacter, ne_plus_contacter_le, ne_plus_contacter_raison, source_nom.
declare
  v_canton text := nullif(btrim(coalesce(p_canton, '')), '');
  v_cle text := nullif(btrim(coalesce(p_cle, '')), '');
  v_motif text;
  v_tri text := coalesce(nullif(btrim(p_tri), ''), 'activite');
  v_limite integer := coalesce(p_limite, 50);
  v_apres integer := coalesce(p_apres, 0);
  v_nature text := nullif(lower(btrim(coalesce(p_nature, ''))), '');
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
  if p_origine is not null and p_origine not in ('avis', 'main', 'annuaire') then
    raise exception 'Origine inconnue (avis, main ou annuaire).' using errcode = '22023';
  end if;
  if v_tri not in ('activite', 'nom') then
    raise exception 'Tri inconnu (activite ou nom).' using errcode = '22023';
  end if;
  if v_limite < 1 or v_limite > 200 or v_apres < 0 or v_apres > 100000 then
    raise exception 'Page demandée hors limites.' using errcode = '22023';
  end if;
  if v_nature is not null and v_nature not in ('bureau', 'personne', 'inconnue') then
    raise exception 'Nature inconnue (bureau, personne ou inconnue).' using errcode = '22023';
  end if;

  with base as (
    select a.id, a.canton, a.email
    from public.architects a
    where (v_motif is null or a.name_key like v_motif)
      and (p_origine is null or a.origine = p_origine)
      and (v_nature is null or (v_nature = 'inconnue' and a.nature is null) or a.nature = v_nature)
      and (p_ne_plus_contacter is null or a.ne_plus_contacter = p_ne_plus_contacter)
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
      a.ajoute_par, a.nature, a.bureau_id, a.ne_plus_contacter, a.ne_plus_contacter_le, a.ne_plus_contacter_raison, a.source_nom,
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
        'ajoute_par_nom', (select pr.full_name from public.profiles pr where pr.id = g.ajoute_par),
        'projects_total', g.projects_total, 'relevant_90d', g.relevant_90d,
        'last_project_on', g.last_project_on, 'cantons_chantiers', to_jsonb(g.cantons_chantiers),
        'nature', g.nature, 'bureau_id', g.bureau_id,
        'bureau_nom', (select b.name from public.architects b where b.id = g.bureau_id),
        'personnes', case when g.nature = 'bureau' then (select count(*)::integer from public.architects p where p.bureau_id = g.id) end,
        'ne_plus_contacter', g.ne_plus_contacter, 'ne_plus_contacter_le', g.ne_plus_contacter_le,
        'ne_plus_contacter_raison', g.ne_plus_contacter_raison, 'source_nom', g.source_nom)
        order by g.o)
      from page g
      where g.o > v_apres and g.o <= v_apres + v_limite), '[]'::jsonb))
  into v_resultat;

  return v_resultat;
end;
$$;

comment on function public.architectes_chercher(text, text, text, text, integer, integer, text, boolean) is
  'La liste de l''écran Architectes en une lecture : filtres canton, nom (searchKey), origine, nature, « ne plus contacter » ; tri « activite » ou « nom » ; pages ; total, avec_email, nombre par canton (20261204100000, 20261207100000).';

revoke all on function public.architectes_chercher(text, text, text, text, integer, integer, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.architectes_chercher(text, text, text, text, integer, integer, text, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
