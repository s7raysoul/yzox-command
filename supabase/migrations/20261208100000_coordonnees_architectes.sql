-- La recherche des coordonnées des architectes : le socle (20261208100000). Demande du patron (4.12.2026) : chercher
-- l'e-mail ET le téléphone de toutes les fiches qui n'en ont pas, par petits lots, avec un compteur de coût et un plafond
-- (essai accordé : 30 fiches, 5 dollars au plus ; au-delà, c'est lui qui fixe le budget). Le code de la recherche
-- (src/architects/find-email.ts, job.ts) viendra après : rien ici n'appelle l'IA.
--
-- 1. Le téléphone comme l'e-mail : phone_source_url (la page où il a été trouvé) et phone_confidence (« haute »,
--    « moyenne », « faible », « manuel »). Les dates restent COMMUNES et ce sont les colonnes d'aujourd'hui :
--    email_checked_at = date de la dernière recherche des coordonnées, email_search_failed_at = date du dernier échec.
--    Pourquoi : une seule recherche (un appel, une facture) demande l'e-mail et le téléphone ensemble ; deux dates
--    doubleraient les règles sans rien gagner, et le code d'aujourd'hui (job.ts : RECHECK_DAYS, RETRY_FAILED_DAYS) les lit
--    déjà. Leurs noms restent (le code en ligne les écrit) ; leur commentaire dit ce qu'elles valent désormais.
-- 2. public.architectes_recherches : le registre des recherches, une ligne par recherche (fiche, date, qui l'a lancée,
--    ce qui a été demandé, ce qui a été trouvé, recherches web, jetons d'entrée et de sortie, coût estimé en dollars,
--    modèle, erreur). Lu par l'équipe ; écrit par la clé de service seulement, jamais modifié ni effacé par l'API.
-- 3. Le plafond, dans la ligne unique des réglages (public.app_settings, fermée à l'équipe comme le reste de la table) :
--    coordonnees_budget_usd (0 par défaut : rien ne part tant que le patron ne l'a pas fixé), coordonnees_budget_change_le,
--    coordonnees_budget_change_par. La période : le mois civil, heure de Zurich.
--    public.regler_budget_coordonnees(p_budget_usd, p_auteur) : un administrateur (ou la clé de service au nom d'un
--    administrateur) ; public.coordonnees_budget() : budget, période, dépensé, reste, nombre de recherches.
-- 4. public.coordonnees_a_chercher(p_limite, p_revoir_jours, p_reessai_jours) : les prochaines fiches à chercher et le
--    nombre total en attente, dans cet ordre : une lettre attend un destinataire et la fiche n'a pas d'e-mail (comme
--    job.ts aujourd'hui, le plus de lettres d'abord) ; puis les fiches ajoutées à la main (les plus récentes d'abord) ; puis
--    les autres par activité (dernier chantier, nombre de chantiers). Seulement les fiches à qui il manque l'e-mail ou le
--    téléphone, pas marquées « ne plus contacter », pas cherchées depuis 90 jours ni en échec depuis 7 jours (les règles
--    d'aujourd'hui ; paramètres pour que le code passe ses constantes).
--
-- Compatible avec le code déjà en ligne : il n'écrit ni ne lit ces colonnes, cette table ni ces fonctions. Aucune donnée
-- écrite. Aucune fonction de note touchée. Essais : supabase/tests/coordonnees_architectes.sql.
-- Défaire : docs/defaire/20261208100000_coordonnees_architectes.sql (avant celui de 20261207100000).

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Le téléphone.

alter table public.architects
  add column phone_source_url text constraint architects_phone_source_url check (char_length(phone_source_url) <= 500),
  add column phone_confidence text constraint architects_phone_confidence check (phone_confidence in ('haute', 'moyenne', 'faible', 'manuel'));

comment on column public.architects.phone_source_url is 'Page où le téléphone a été trouvé par la recherche (20261208100000).';
comment on column public.architects.phone_confidence is 'Confiance dans le téléphone : « haute », « moyenne », « faible », « manuel » (saisi par un membre).';
comment on column public.architects.email_checked_at is
  'Date de la dernière recherche des coordonnées (e-mail et téléphone ensemble depuis 20261208100000), aussi quand rien n''a été trouvé.';
comment on column public.architects.email_search_failed_at is
  'Date du dernier échec de la recherche des coordonnées (refus, réponse coupée, erreur du service) ; vidée par une recherche réussie.';

-- =====================================================================================================================
-- 2. Le registre des recherches.

create table public.architectes_recherches (
  id uuid primary key default gen_random_uuid(),
  architect_id uuid references public.architects (id) on delete set null,
  cherche_le timestamptz not null default now(),
  declenchee_par text not null default 'matin'
    constraint architectes_recherches_declenchee check (declenchee_par in ('matin', 'bouton', 'essai')),
  demande text[] not null
    constraint architectes_recherches_demande check (cardinality(demande) between 1 and 3 and demande <@ array['email', 'telephone', 'site']),
  resultat text not null
    constraint architectes_recherches_resultat check (resultat in ('trouve', 'partiel', 'rien', 'echec')),
  email_trouve boolean not null default false,
  telephone_trouve boolean not null default false,
  site_trouve boolean not null default false,
  recherches_web integer not null default 0 constraint architectes_recherches_web check (recherches_web between 0 and 100),
  jetons_entree integer not null default 0 constraint architectes_recherches_entree check (jetons_entree >= 0),
  jetons_sortie integer not null default 0 constraint architectes_recherches_sortie check (jetons_sortie >= 0),
  cout_usd numeric(10, 6) not null default 0 constraint architectes_recherches_cout check (cout_usd between 0 and 100),
  modele text constraint architectes_recherches_modele check (char_length(modele) <= 100),
  erreur text constraint architectes_recherches_erreur check (char_length(erreur) <= 1000),
  -- Un échec dit pourquoi ; une recherche aboutie n'a pas d'erreur.
  constraint architectes_recherches_echec check ((resultat = 'echec') = (erreur is not null))
);

create index architectes_recherches_date_idx on public.architectes_recherches (cherche_le);
create index architectes_recherches_fiche_idx on public.architectes_recherches (architect_id, cherche_le desc) where architect_id is not null;

alter table public.architectes_recherches enable row level security;
revoke all on public.architectes_recherches from public, anon, authenticated, service_role;
grant select on public.architectes_recherches to authenticated;
grant select, insert on public.architectes_recherches to service_role;
create policy "Équipe : lecture des recherches de coordonnées" on public.architectes_recherches
  for select to authenticated using ((select public.is_team_member()));

comment on table public.architectes_recherches is
  'Registre des recherches de coordonnées des architectes (une ligne par recherche, avec son coût estimé) : lu par l''équipe, écrit par la clé de service seulement, jamais modifié ni effacé par l''API (20261208100000).';
comment on column public.architectes_recherches.cout_usd is
  'Coût estimé de la recherche en dollars (jetons et recherches web au tarif du modèle), calculé par l''application.';

-- =====================================================================================================================
-- 3. Le plafond.

alter table public.app_settings
  add column coordonnees_budget_usd numeric(10, 2) not null default 0
    constraint app_settings_coordonnees_budget check (coordonnees_budget_usd between 0 and 10000),
  add column coordonnees_budget_change_le timestamptz,
  add column coordonnees_budget_change_par uuid references auth.users (id) on delete set null;

comment on column public.app_settings.coordonnees_budget_usd is
  'Plafond de dépense de la recherche des coordonnées des architectes, en dollars par mois civil (heure de Zurich). 0 par défaut : rien ne part. Réglé par regler_budget_coordonnees (20261208100000).';

create function public.coordonnees_budget()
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

comment on function public.coordonnees_budget() is
  'Le plafond de la recherche des coordonnées pour le mois civil en cours : budget, dépensé (registre architectes_recherches), reste (20261208100000).';

revoke all on function public.coordonnees_budget() from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_budget() to authenticated, service_role;

create function public.regler_budget_coordonnees(p_budget_usd numeric, p_auteur uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Fixe le plafond mensuel (0 à 10 000 dollars, au centime). Un administrateur connecté (l'auteur est lui-même), ou la clé de
-- service au nom d'un administrateur (p_auteur obligatoire, vérifié). Rend coordonnees_budget().
declare
  v_auteur uuid;
begin
  if (select auth.role()) = 'service_role' then
    v_auteur := p_auteur;
    if v_auteur is null then
      raise exception 'L''auteur du réglage est obligatoire.' using errcode = '22023';
    end if;
    if not exists (select 1 from public.profiles p where p.id = v_auteur and p.role = 'admin') then
      raise exception 'Le plafond se règle par un administrateur.' using errcode = '42501';
    end if;
  else
    if not (select public.is_admin()) then
      raise exception 'Le plafond se règle par un administrateur.' using errcode = '42501';
    end if;
    v_auteur := (select auth.uid());
  end if;
  if p_budget_usd is null or p_budget_usd < 0 or p_budget_usd > 10000 or p_budget_usd <> round(p_budget_usd, 2) then
    raise exception 'Le plafond est un montant en dollars de 0 à 10 000, au centime.' using errcode = '22023';
  end if;
  update public.app_settings s
  set coordonnees_budget_usd = p_budget_usd, coordonnees_budget_change_le = now(), coordonnees_budget_change_par = v_auteur
  where s.id;
  if not found then
    insert into public.app_settings (id, coordonnees_budget_usd, coordonnees_budget_change_le, coordonnees_budget_change_par)
    values (true, p_budget_usd, now(), v_auteur)
    on conflict (id) do update set coordonnees_budget_usd = excluded.coordonnees_budget_usd,
      coordonnees_budget_change_le = excluded.coordonnees_budget_change_le, coordonnees_budget_change_par = excluded.coordonnees_budget_change_par;
  end if;
  return public.coordonnees_budget();
end;
$$;

comment on function public.regler_budget_coordonnees(numeric, uuid) is
  'Fixe le plafond mensuel de la recherche des coordonnées (dollars) : un administrateur, ou la clé de service au nom d''un administrateur (20261208100000).';

revoke all on function public.regler_budget_coordonnees(numeric, uuid) from public, anon, authenticated, service_role;
grant execute on function public.regler_budget_coordonnees(numeric, uuid) to authenticated, service_role;

-- =====================================================================================================================
-- 4. La file des fiches à chercher.

create function public.coordonnees_a_chercher(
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

comment on function public.coordonnees_a_chercher(integer, integer, integer) is
  'Les prochaines fiches d''architectes dont chercher l''e-mail ou le téléphone (lettre en attente, puis ajoutées à la main, puis par activité), hors « ne plus contacter », cherchées il y a plus de p_revoir_jours, pas en échec depuis p_reessai_jours ; et le total en attente (20261208100000).';

revoke all on function public.coordonnees_a_chercher(integer, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_a_chercher(integer, integer, integer) to authenticated, service_role;

notify pgrst, 'reload schema';
