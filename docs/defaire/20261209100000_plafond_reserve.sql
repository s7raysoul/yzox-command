-- Défaire la migration 20261209100000_plafond_reserve, en une seule transaction. À passer EN PREMIER (avant celui de
-- 20261208100000).
--   0. Refus, sans rien changer :
--      - s'il reste une recherche « en cours » au registre (la solder d'abord : docs/deploiement.md, « Solder à la main ») ;
--      - si le journal de « ne plus contacter » a une ligne : c'est la preuve des demandes reçues, respectées, levées ; elle
--        ne se jette pas. La relever et la garder ailleurs, puis la vider en connaissance de cause (en postgres :
--        delete from public.architectes_ne_plus_contacter_journal;), avant de repasser ce script.
--   1. coordonnees_reserver et coordonnees_solder sont retirées ; le registre redevient écrit en direct par la clé de
--      service (INSERT rendu) : remettre d'abord le code d'avant (src/architects/plafond.ts, noter).
--   2. coordonnees_budget, coordonnees_a_chercher et architecte_ajouter reprennent leur version de 20261207100000 et
--      20261208100000 (corps recopiés tels quels) : plus de réservations montrées à part, plus d'« existante » ni de
--      « conseil » au doublon, plus de téléphone « manuel » posé à l'ajout.
--   3. Le registre perd etat, cout_reserve_usd, solde_le et l'index « un seul en cours » ; resultat redevient obligatoire.
--   4. Le journal, son déclencheur et sa fonction sont retirés (vides : voir 0).
--   5. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : les lignes du registre restent ; les fiches, les marques « ne plus contacter », 20261204100000 à
-- 20261208100000, les notes, price_items et public.file_commune() restent.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261209100000_plafond_reserve.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261209100000_plafond_reserve.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 0.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'architectes_recherches' and column_name = 'etat') then
    if exists (select 1 from public.architectes_recherches where etat = 'en_cours') then
      raise exception 'Défaire 20261209100000 : une recherche est encore « en cours » au registre. La solder d''abord ; rien n''a changé.';
    end if;
  end if;
  if to_regclass('public.architectes_ne_plus_contacter_journal') is not null then
    if exists (select 1 from public.architectes_ne_plus_contacter_journal) then
      raise exception 'Défaire 20261209100000 : le journal de « ne plus contacter » n''est pas vide (la preuve des demandes). Le relever et le garder d''abord ; rien n''a changé.';
    end if;
  end if;
end;
$$;

-- 1.
drop function if exists public.coordonnees_reserver(uuid, numeric, text, text, text[]);
drop function if exists public.coordonnees_solder(uuid, text, numeric, integer, integer, integer, text, text, boolean, boolean, boolean);

-- 2.
create or replace function public.coordonnees_budget()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
-- Le plafond du mois en cours (mois civil, heure de Zurich) : { budget_usd, periode_debut, periode_fin, depense_usd,
-- reste_usd, recherches, change_le, change_par }. Dépensé : la somme des coûts du registre depuis le début du mois.
-- Security definer : app_settings est fermée à l'équipe ; seuls ces chiffres en sortent.
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_fin timestamptz := (date_trunc('month', now() at time zone 'Europe/Zurich') + interval '1 month') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_le timestamptz;
  v_par uuid;
  v_depense numeric;
  v_n integer;
begin
  if not ((select public.is_team_member()) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  select s.coordonnees_budget_usd, s.coordonnees_budget_change_le, s.coordonnees_budget_change_par
  into v_budget, v_le, v_par
  from public.app_settings s where s.id;
  select coalesce(sum(r.cout_usd), 0), count(*)::integer into v_depense, v_n
  from public.architectes_recherches r where r.cherche_le >= v_debut and r.cherche_le < v_fin;
  v_budget := coalesce(v_budget, 0);
  return jsonb_build_object(
    'budget_usd', v_budget, 'periode_debut', v_debut, 'periode_fin', v_fin,
    'depense_usd', round(v_depense, 4), 'reste_usd', round(greatest(v_budget - v_depense, 0), 4), 'recherches', v_n,
    'change_le', v_le, 'change_par', v_par);
end;
$$;

create or replace function public.coordonnees_a_chercher(
  p_limite integer default 30,
  p_revoir_jours integer default 90,
  p_reessai_jours integer default 7
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set plan_cache_mode = 'force_custom_plan'
as $$
-- Les prochaines fiches dont chercher les coordonnées, et combien attendent en tout (voir l'en-tête de 20261208100000).
-- Rend { total, avec_lettre, revoir_jours, reessai_jours, fiches } ; chaque fiche : { id, name, nature, bureau_id, address,
-- canton, website, email, phone, origine, manque (« email », « telephone »), rang (« lettre », « main », « activite »),
-- lettres_en_attente, dernier_chantier, chantiers }.
declare
  v_limite integer := coalesce(p_limite, 30);
  v_revoir integer := coalesce(p_revoir_jours, 90);
  v_reessai integer := coalesce(p_reessai_jours, 7);
  v_resultat jsonb;
begin
  if v_limite < 1 or v_limite > 500 then
    raise exception 'Nombre de fiches demandé hors limites (1 à 500).' using errcode = '22023';
  end if;
  if v_revoir < 1 or v_revoir > 3650 or v_reessai < 1 or v_reessai > 3650 then
    raise exception 'Délais hors limites (1 à 3650 jours).' using errcode = '22023';
  end if;

  with lettres as (
    -- Les prises de contact à valider sans destinataire, par architecte (comme architectesEnAttente de job.ts).
    select p.architect_id, count(*)::integer as n
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    where d.kind = 'prise_de_contact' and d.status in ('brouillon', 'pret') and d.recipient_email is null
      and p.architect_id is not null
    group by p.architect_id
  ),
  activite as (
    select p.architect_id, max(p.published_on) as dernier, count(*)::integer as n
    from public.projects p
    where p.architect_id is not null
    group by p.architect_id
  ),
  candidats as (
    select a.id, a.name, a.name_key, a.nature, a.bureau_id, a.address, a.canton, a.website, a.email, a.phone, a.origine, a.ajoute_le,
      coalesce(l.n, 0) as lettres, x.dernier, coalesce(x.n, 0) as chantiers,
      case when coalesce(l.n, 0) > 0 and a.email is null then 1 when a.origine = 'main' then 2 else 3 end as rang
    from public.architects a
    left join lettres l on l.architect_id = a.id
    left join activite x on x.architect_id = a.id
    where (a.email is null or a.phone is null)
      and not a.ne_plus_contacter
      and (a.email_checked_at is null or a.email_checked_at < now() - make_interval(days => v_revoir))
      and (a.email_search_failed_at is null or a.email_search_failed_at < now() - make_interval(days => v_reessai))
  ),
  tete as (
    select c.*, row_number() over (order by
      c.rang,
      case when c.rang = 1 then c.lettres end desc nulls last,
      case when c.rang = 2 then c.ajoute_le end desc nulls last,
      c.dernier desc nulls last, c.chantiers desc, c.name_key, c.id) as o
    from candidats c
  )
  select jsonb_build_object(
    'total', (select count(*)::integer from candidats),
    'avec_lettre', (select count(*)::integer from candidats where rang = 1),
    'revoir_jours', v_revoir, 'reessai_jours', v_reessai,
    'fiches', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'nature', t.nature, 'bureau_id', t.bureau_id, 'address', t.address, 'canton', t.canton,
        'website', t.website, 'email', t.email, 'phone', t.phone, 'origine', t.origine,
        'manque', to_jsonb(array_remove(array[case when t.email is null then 'email' end, case when t.phone is null then 'telephone' end], null)),
        'rang', case t.rang when 1 then 'lettre' when 2 then 'main' else 'activite' end,
        'lettres_en_attente', t.lettres, 'dernier_chantier', t.dernier, 'chantiers', t.chantiers)
        order by t.o)
      from tete t where t.o <= v_limite), '[]'::jsonb))
  into v_resultat;
  return v_resultat;
end;
$$;

create or replace function public.architecte_ajouter(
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

-- 3.
drop index if exists public.architectes_recherches_une_en_cours;
alter table public.architectes_recherches
  drop constraint if exists architectes_recherches_echec,
  drop column if exists etat,
  drop column if exists cout_reserve_usd,
  drop column if exists solde_le,
  alter column resultat set not null,
  add constraint architectes_recherches_echec check ((resultat = 'echec') = (erreur is not null));
grant insert on public.architectes_recherches to service_role;

-- 4.
drop trigger if exists architects_ne_plus_contacter_journal on public.architects;
drop function if exists public.architects_ne_plus_contacter_journal();
drop table if exists public.architectes_ne_plus_contacter_journal;

-- 5.
delete from supabase_migrations.schema_migrations where version = '20261209100000';

notify pgrst, 'reload schema';

commit;
