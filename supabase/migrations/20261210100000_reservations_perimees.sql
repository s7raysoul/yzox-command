-- Les réservations périmées (20261210100000). Seconde relecture du 4.12.2026 : une réservation restée « en cours »
-- (processus coupé, essai interrompu, solde refusé faute de place) bloquait la fiche pour toujours (coordonnees_reserver
-- répondait « deja_en_cours », coordonnees_a_chercher ne la rendait plus) et retenait son coût au pire tout le mois.
--
-- Le délai : 20 minutes (public.coordonnees_delai_perime()). Une recherche dure au plus 6 minutes côté code, et l'hébergeur
-- coupe la tâche à 15 minutes : passé 20 minutes sans solde, plus personne ne soldera la ligne.
--
-- 1. public.recherche_en_cours(etat, cherche_le) : LA définition d'une recherche en cours (etat « en_cours » et réservée
--    il y a moins de 20 minutes). Utilisée par les trois fonctions qui en parlent : c'est ce qui garantit qu'elles voient la
--    même chose.
-- 2. public.coordonnees_solder_perimees() : solde d'office en « echec », AU COÛT RÉSERVÉ (l'argent reste compté : prudent
--    et voulu), avec l'erreur « Recherche interrompue : soldée d'office après 20 minutes sans solde. », toute ligne
--    « en_cours » plus vieille que le délai, de toutes les fiches. Rend le nombre de lignes soldées. Clé de service (pour un
--    ménage à la main) et appelée par coordonnees_reserver.
-- 3. coordonnees_reserver : sous le verrou des réglages, AVANT de juger quoi que ce soit, appelle
--    coordonnees_solder_perimees() ; la fiche redevient réservable, le reste du plafond est juste.
-- 4. coordonnees_budget() et coordonnees_a_chercher() (lectures, qui ne peuvent rien écrire) : une ligne périmée n'est plus
--    « en cours » (recherche_en_cours) : elle n'est plus montrée en cours, la fiche est rendue par la file. Le dépensé ne
--    change pas : une ligne périmée compte à son coût réservé, avant comme après son solde d'office (cout_usd ne bouge pas).
-- 5. coordonnees_solder sur une ligne soldée d'office répond « Cette recherche est déjà soldée. » (55000) : attendu, le code
--    le traite comme un succès. Sur une ligne périmée PAS ENCORE soldée d'office, il solde au coût réel (c'est la vérité).
--
-- Solder à la main reste possible (SQL Editor, en postgres) :
--   select public.coordonnees_solder_perimees();   -- toutes les lignes périmées, au coût réservé
--   select public.coordonnees_solder('<id>', 'echec', (select cout_reserve_usd from public.architectes_recherches where id = '<id>'),
--                                    p_erreur => 'Soldée à la main');   -- une ligne précise, même récente
--
-- Aucune signature ne change ; aucune donnée écrite par la migration ; aucune fonction de note touchée.
-- Essais : supabase/tests/reservations_perimees.sql. Défaire : docs/defaire/20261210100000_reservations_perimees.sql (le
-- premier de la série).

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

create function public.coordonnees_delai_perime()
returns interval
language sql
immutable
parallel safe
set search_path = ''
as $$
  select interval '20 minutes';
$$;

comment on function public.coordonnees_delai_perime() is
  'Le délai après lequel une réservation de recherche sans solde est périmée : 20 minutes (20261210100000).';

revoke all on function public.coordonnees_delai_perime() from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_delai_perime() to authenticated, service_role;

create function public.recherche_en_cours(p_etat text, p_cherche_le timestamptz)
returns boolean
language sql
stable
parallel safe
set search_path = ''
as $$
  select p_etat = 'en_cours' and p_cherche_le >= now() - public.coordonnees_delai_perime();
$$;

comment on function public.recherche_en_cours(text, timestamptz) is
  'Une recherche est en cours : etat « en_cours » et réservée depuis moins de coordonnees_delai_perime(). La seule définition, utilisée par coordonnees_reserver, coordonnees_budget et coordonnees_a_chercher (20261210100000).';

revoke all on function public.recherche_en_cours(text, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.recherche_en_cours(text, timestamptz) to authenticated, service_role;

create function public.coordonnees_solder_perimees()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
-- Solde d'office, en échec et au coût réservé, les réservations périmées de toutes les fiches. Rend leur nombre.
declare
  v_n integer;
begin
  if (select auth.role()) in ('anon', 'authenticated') then
    raise exception 'Réservé au serveur.' using errcode = '42501';
  end if;
  update public.architectes_recherches r
  set etat = 'solde', solde_le = now(), resultat = 'echec',
      cout_usd = coalesce(r.cout_reserve_usd, r.cout_usd),
      erreur = 'Recherche interrompue : soldée d''office après 20 minutes sans solde.'
  where r.etat = 'en_cours' and not public.recherche_en_cours(r.etat, r.cherche_le);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

comment on function public.coordonnees_solder_perimees() is
  'Solde d''office en « echec », au coût réservé, les réservations « en_cours » de plus de 20 minutes (toutes les fiches). Appelée par coordonnees_reserver ; clé de service ou postgres pour un ménage à la main (20261210100000).';

revoke all on function public.coordonnees_solder_perimees() from public, anon, authenticated, service_role;
grant execute on function public.coordonnees_solder_perimees() to service_role;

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
  -- Avant de juger : les réservations périmées (plus de 20 minutes sans solde), de toutes les fiches, sont soldées d'office
  -- en échec, à leur coût réservé (20261210100000).
  perform public.coordonnees_solder_perimees();
  v_budget := coalesce(v_budget, 0);
  select coalesce(sum(r.cout_usd), 0), coalesce(sum(r.cout_usd) filter (where public.recherche_en_cours(r.etat, r.cherche_le)), 0)
  into v_depense, v_en_cours
  from public.architectes_recherches r where r.cherche_le >= v_debut;
  v_reste := greatest(v_budget - v_depense, 0);

  v_refus := case
    when v_fiche.ne_plus_contacter then 'ne_plus_contacter'
    when exists (select 1 from public.architectes_recherches r where r.architect_id = p_fiche and public.recherche_en_cours(r.etat, r.cherche_le)) then 'deja_en_cours'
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
-- en_cours_usd, en_cours_depuis = la plus ancienne). Une réservation périmée (plus de 20 minutes sans solde) n'est plus
-- « en cours » : elle compte à son coût réservé, comme une ligne soldée d'office (20261210100000). Security definer :
-- app_settings est fermée à l'équipe.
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
         count(*) filter (where public.recherche_en_cours(r.etat, r.cherche_le))::integer, coalesce(sum(r.cout_usd) filter (where public.recherche_en_cours(r.etat, r.cherche_le)), 0),
         min(r.cherche_le) filter (where public.recherche_en_cours(r.etat, r.cherche_le))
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

-- coordonnees_a_chercher : une réservation périmée ne retient plus la fiche (20261210100000).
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
      and not exists (select 1 from public.architectes_recherches r where r.architect_id = a.id and public.recherche_en_cours(r.etat, r.cherche_le))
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

notify pgrst, 'reload schema';
