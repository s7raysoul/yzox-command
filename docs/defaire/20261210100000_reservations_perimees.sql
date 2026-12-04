-- Défaire la migration 20261210100000_reservations_perimees, en une seule transaction. À passer EN PREMIER (avant celui de
-- 20261209100000).
--   1. coordonnees_reserver, coordonnees_budget et coordonnees_a_chercher reprennent leur version de 20261209100000 (corps
--      recopiés tels quels) : une réservation restée « en cours » bloque de nouveau sa fiche jusqu'à un solde à la main.
--   2. coordonnees_solder_perimees, recherche_en_cours et coordonnees_delai_perime sont retirées.
--   3. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : les lignes du registre (y compris celles soldées d'office) restent telles quelles.
-- Avant : solder les réservations périmées si besoin (select public.coordonnees_solder_perimees();), sinon elles
-- resteront « en cours » sous la version d'avant.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261210100000_reservations_perimees.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261210100000_reservations_perimees.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
create or replace function public.coordonnees_reserver(
  p_fiche uuid,
  p_cout_au_pire numeric,
  p_declenchee_par text,
  p_modele text,
  p_demande text[] default array['email', 'telephone']
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Rend { accorde, raison, message, recherche_id, budget_usd, depense_usd, en_cours_usd, reste_usd } ; raison (refus) :
-- « plafond_a_zero », « plafond_atteint », « deja_en_cours », « ne_plus_contacter ». reste_usd : avant la réservation
-- (refus) ou après (accord). Les paramètres faux sont refusés par une erreur 22023.
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_depense numeric;
  v_en_cours numeric;
  v_reste numeric;
  v_fiche public.architects;
  v_id uuid;
  v_refus text;
begin
  if (select auth.role()) in ('anon', 'authenticated') then
    raise exception 'Réservé au serveur.' using errcode = '42501';
  end if;
  if p_fiche is null then
    raise exception 'La fiche est obligatoire.' using errcode = '22023';
  end if;
  if p_cout_au_pire is null or p_cout_au_pire <= 0 or p_cout_au_pire > 100 then
    raise exception 'Le coût au pire est un montant de plus de 0 à 100 dollars.' using errcode = '22023';
  end if;
  if p_declenchee_par is null or p_declenchee_par not in ('matin', 'bouton', 'essai') then
    raise exception 'Déclencheur inconnu (matin, bouton ou essai).' using errcode = '22023';
  end if;
  if nullif(btrim(p_modele), '') is null or char_length(p_modele) > 100 then
    raise exception 'Le modèle est obligatoire (100 caractères au plus).' using errcode = '22023';
  end if;
  if p_demande is null or cardinality(p_demande) not between 1 and 3 or not (p_demande <@ array['email', 'telephone', 'site']) then
    raise exception 'La demande est une liste parmi email, telephone, site.' using errcode = '22023';
  end if;
  select a.* into v_fiche from public.architects a where a.id = p_fiche;
  if v_fiche.id is null then
    raise exception 'Fiche introuvable.' using errcode = 'P0002';
  end if;

  -- Le verrou : une réservation à la fois, tous processus confondus, jusqu'à la fin de la transaction.
  select s.coordonnees_budget_usd into v_budget from public.app_settings s where s.id for update;
  v_budget := coalesce(v_budget, 0);
  select coalesce(sum(r.cout_usd), 0), coalesce(sum(r.cout_usd) filter (where r.etat = 'en_cours'), 0)
  into v_depense, v_en_cours
  from public.architectes_recherches r where r.cherche_le >= v_debut;
  v_reste := greatest(v_budget - v_depense, 0);

  v_refus := case
    when v_fiche.ne_plus_contacter then 'ne_plus_contacter'
    when exists (select 1 from public.architectes_recherches r where r.architect_id = p_fiche and r.etat = 'en_cours') then 'deja_en_cours'
    when v_budget <= 0 then 'plafond_a_zero'
    when v_reste < p_cout_au_pire then 'plafond_atteint'
  end;
  if v_refus is not null then
    return jsonb_build_object('accorde', false, 'raison', v_refus,
      'message', case v_refus
        when 'ne_plus_contacter' then 'Cette fiche est marquée « ne plus contacter » : ses coordonnées ne sont pas cherchées.'
        when 'deja_en_cours' then 'Une recherche est déjà en cours pour cette fiche.'
        when 'plafond_a_zero' then 'Le plafond de la recherche des coordonnées est à 0 $ : rien ne part.'
        else 'Le plafond du mois ne couvre pas une recherche de plus.' end,
      'recherche_id', null, 'budget_usd', v_budget, 'depense_usd', round(v_depense, 6), 'en_cours_usd', round(v_en_cours, 6),
      'reste_usd', round(v_reste, 6));
  end if;

  insert into public.architectes_recherches (architect_id, declenchee_par, demande, etat, resultat, cout_usd, cout_reserve_usd, modele)
  values (p_fiche, p_declenchee_par, p_demande, 'en_cours', null, p_cout_au_pire, p_cout_au_pire, btrim(p_modele))
  returning id into v_id;

  return jsonb_build_object('accorde', true, 'raison', null, 'message', 'Recherche réservée.', 'recherche_id', v_id,
    'budget_usd', v_budget, 'depense_usd', round(v_depense + p_cout_au_pire, 6), 'en_cours_usd', round(v_en_cours + p_cout_au_pire, 6),
    'reste_usd', round(v_reste - p_cout_au_pire, 6));
end;
$$;

create or replace function public.coordonnees_budget()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
-- Le plafond du mois en cours (mois civil, heure de Zurich) : { budget_usd, periode_debut, periode_fin, depense_usd,
-- reste_usd, recherches, en_cours, en_cours_usd, en_cours_depuis, change_le, change_par }. Dépensé : la somme des coûts du
-- registre depuis le début du mois, réservations en cours comprises à leur coût au pire (montrées à part : en_cours,
-- en_cours_usd, en_cours_depuis = la plus ancienne). Security definer : app_settings est fermée à l'équipe.
declare
  v_debut timestamptz := date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich';
  v_fin timestamptz := (date_trunc('month', now() at time zone 'Europe/Zurich') + interval '1 month') at time zone 'Europe/Zurich';
  v_budget numeric;
  v_le timestamptz;
  v_par uuid;
  v_depense numeric;
  v_n integer;
  v_en_cours integer;
  v_en_cours_usd numeric;
  v_depuis timestamptz;
begin
  if not ((select public.is_team_member()) or (select auth.role()) = 'service_role') then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  select s.coordonnees_budget_usd, s.coordonnees_budget_change_le, s.coordonnees_budget_change_par
  into v_budget, v_le, v_par
  from public.app_settings s where s.id;
  select coalesce(sum(r.cout_usd), 0), count(*)::integer,
         count(*) filter (where r.etat = 'en_cours')::integer, coalesce(sum(r.cout_usd) filter (where r.etat = 'en_cours'), 0),
         min(r.cherche_le) filter (where r.etat = 'en_cours')
  into v_depense, v_n, v_en_cours, v_en_cours_usd, v_depuis
  from public.architectes_recherches r where r.cherche_le >= v_debut and r.cherche_le < v_fin;
  v_budget := coalesce(v_budget, 0);
  return jsonb_build_object(
    'budget_usd', v_budget, 'periode_debut', v_debut, 'periode_fin', v_fin,
    'depense_usd', round(v_depense, 4), 'reste_usd', round(greatest(v_budget - v_depense, 0), 4), 'recherches', v_n,
    'en_cours', v_en_cours, 'en_cours_usd', round(v_en_cours_usd, 4), 'en_cours_depuis', v_depuis,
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
      and not exists (select 1 from public.architectes_recherches r where r.architect_id = a.id and r.etat = 'en_cours')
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

-- 2.
drop function if exists public.coordonnees_solder_perimees();
drop function if exists public.recherche_en_cours(text, timestamptz);
drop function if exists public.coordonnees_delai_perime();

-- 3.
delete from supabase_migrations.schema_migrations where version = '20261210100000';

notify pgrst, 'reload schema';

commit;
