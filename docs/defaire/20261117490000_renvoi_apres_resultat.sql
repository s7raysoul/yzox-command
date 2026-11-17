-- Défaire la migration 20261117490000_renvoi_apres_resultat, en une seule transaction : follow_ups_suivi_termine reprend sa
-- définition de 20261117460000 (un renvoi n'est arrêté que par le code) et son déclencheur ne part plus quand sent_at change ;
-- puis la migration quitte supabase_migrations.schema_migrations.
--
-- Rien n'est perdu. Ordre : d'abord (la plus récente), puis 20261117480000. Quand : à tout moment.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117490000_renvoi_apres_resultat.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117490000_renvoi_apres_resultat.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117490000') then
    raise exception 'une migration plus récente que 20261117490000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117490000') then
    raise exception '20261117490000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

CREATE OR REPLACE FUNCTION public.follow_ups_suivi_termine()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_outcome text;
  v_ecarte boolean;
begin
  if new.draft_id is null or new.status not in ('a_valider', 'envoye') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.draft_id is not distinct from old.draft_id then
    return new;
  end if;
  -- La ligne de l'envoi, verrouillée : un résultat noté en même temps attend la fin de cette écriture, ou est attendu.
  select d.outcome, exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'ecarter')
  into v_outcome, v_ecarte
  from public.offer_drafts d
  where d.id = new.draft_id
  for share;
  if v_outcome in ('gagne', 'perdu') or v_ecarte then
    -- Une réservation qui échoue (rien n'est parti) sur un envoi au suivi terminé : écartée, pas remise à valider.
    if tg_op = 'UPDATE' and old.status = 'envoye' and new.status = 'a_valider' then
      new.status := 'ignore';
      return new;
    end if;
    -- La tâche du matin ne prépare pas de relance pour un chantier écarté : rien n'est écrit, sans erreur.
    if tg_op = 'INSERT' and v_outcome is distinct from 'gagne' and v_outcome is distinct from 'perdu' then
      return null;
    end if;
    perform public.refuser('55000', case v_outcome
      when 'gagne' then 'Ce chantier est signé : il n''y a plus de relance à prévoir.'
      when 'perdu' then 'Ce chantier est perdu : il n''y a plus de relance à prévoir.'
      else 'Ce chantier est écarté : il n''y a plus de relance à prévoir.' end, 409);
  end if;
  return new;
end;
$function$;


drop trigger follow_ups_suivi_termine on public.follow_ups;
create trigger follow_ups_suivi_termine
  before insert or update of status, draft_id on public.follow_ups
  for each row execute function public.follow_ups_suivi_termine();

delete from supabase_migrations.schema_migrations where version = '20261117490000';

commit;
