-- Défaire la migration 20261117480000_devis_gagne_l_emporte, en une seule transaction : outcome_stats reprend sa
-- définition de 20261117440000 (un devis gagné jamais envoyé ne compte pas ; l'envoi n'est écarté que par un devis gagné
-- envoyé) ; puis la migration quitte supabase_migrations.schema_migrations.
--
-- Rien n'est perdu (une lecture). Ordre : d'abord (la plus récente), puis 20261117470000. Quand : à tout moment.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117480000_devis_gagne_l_emporte.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117480000_devis_gagne_l_emporte.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117480000') then
    raise exception 'une migration plus récente que 20261117480000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117480000') then
    raise exception '20261117480000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION public.outcome_stats(p_since timestamp with time zone)
 RETURNS TABLE(dimension text, key text, prepared bigint, sent bigint, replies bigint, quotes bigint, won bigint, lost bigint, won_amount numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with items as (
    select
      false as is_plan_quote,
      d.group_member,
      d.company_id,
      p.canton,
      p.source,
      d.created_at,
      -- 20261117440000 : parti (envoyé) ou déposé : la première des deux dates.
      least(case when d.status = 'envoye' then d.sent_at end, d.depose_le) >= p_since as is_sent,
      d.replied_at,
      d.quoted_at,
      d.outcome,
      d.outcome_amount,
      -- 20261117440000 : un gain par chantier et par entreprise : un devis gagné suivi (envoyé) de la même entreprise sur le
      -- même chantier compte à la place de l'envoi.
      d.outcome = 'gagne' and not exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = d.company_id and gq.sent_at is not null) as is_won
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    union all
    -- Devis sur plans : préparé à sa création, envoyé à sent_at ; seuls les devis envoyés au client sont suivis.
    select
      true,
      false,
      q.company_id,
      null,
      'devis_plans',
      q.created_at,
      q.sent_at >= p_since,
      q.replied_at,
      q.quoted_at,
      q.outcome,
      -- 20261117440000 : le montant de won_wall (le HT signé de la version envoyée, sinon le montant noté, sinon le total).
      case when q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version then coalesce(q.accepted_net, q.outcome_amount, q.total, 0)
        else coalesce(q.outcome_amount, q.total, 0) end,
      q.outcome = 'gagne'
    from public.quotes q
    where q.sent_at is not null
  )
  select
    k.dimension,
    k.key,
    count(*) filter (where i.created_at >= p_since),
    count(*) filter (where i.is_sent),
    count(*) filter (where i.is_sent and i.replied_at is not null),
    count(*) filter (where i.is_sent and i.quoted_at is not null),
    count(*) filter (where i.is_sent and i.is_won),
    count(*) filter (where i.is_sent and i.outcome = 'perdu'),
    coalesce(sum(i.outcome_amount) filter (where i.is_sent and i.is_won), 0)
  from items i
  cross join lateral (values ('company', i.company_id::text), ('canton', i.canton), ('source', i.source)) as k (dimension, key)
  -- Seuls les groupes avec au moins un élément préparé ou envoyé sur la période ; pas de canton pour les devis sur plans.
  where (i.created_at >= p_since or i.is_sent)
    and not (i.is_plan_quote and k.dimension = 'canton')
    and not (i.group_member and k.dimension <> 'company')
  group by k.dimension, k.key
  order by k.dimension, k.key
$function$;


delete from supabase_migrations.schema_migrations where version = '20261117480000';

commit;
