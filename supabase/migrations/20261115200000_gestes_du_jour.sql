-- Les décisions du jour du Tri, comme les compte le code (src/triage/gestes-du-jour.ts : le Mètre, le nombre « décidés
-- aujourd'hui » de la pastille et du compteur), pour que la base dise le même nombre : un geste par décision écrite par
-- la v4.0 dans project_company_triage (origine « entreprise »), hors mise de côté en bloc (visa : liasse non nulle),
-- décidée ce jour-là à Zurich. Un geste pour plusieurs entreprises compte une fois ; avec une entreprise, seulement les
-- gestes qui ont décidé pour elle. Un geste annulé n'a plus de ligne : il ne compte pas, et une annulation n'est pas une
-- décision ; une décision d'avant remise par l'annulation garde sa date. Un écart « sous telle note » est un geste.
--
-- day_counts.triage_decided_today (ancien résumé, project_triage) n'est plus lu par le code ; il n'est pas changé.
-- Lecture seule, droits de l'appelant (les règles de project_company_triage : l'équipe et le serveur).
--
-- Défaire : docs/defaire/20261115200000_gestes_du_jour.sql (avant 20261115190000).

create function public.tri_gestes_du_jour(p_jour date default null, p_entreprise uuid default null)
returns table (geste uuid, decision text, reason text, decided_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with bornes as (
    select j::timestamp at time zone 'Europe/Zurich' as debut, (j + 1)::timestamp at time zone 'Europe/Zurich' as fin
    from (select coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date) as j) x
  ),
  lignes as (
    select l.geste, l.decision, l.reason, l.decided_at,
      row_number() over (partition by l.geste order by l.decided_at, l.company_id) as n
    from public.project_company_triage l
    cross join bornes b
    where l.origine = 'entreprise' and l.liasse is null
      and l.decided_at >= b.debut and l.decided_at < b.fin
      and (p_entreprise is null or l.company_id = p_entreprise)
  )
  select l.geste, l.decision, l.reason, l.decided_at from lignes l where l.n = 1 order by l.decided_at, l.geste;
$$;

comment on function public.tri_gestes_du_jour(date, uuid) is
  'Les gestes du Tri d''un jour (aujourd''hui par défaut), un par décision, comme src/triage/gestes-du-jour.ts.';

revoke execute on function public.tri_gestes_du_jour(date, uuid) from public, anon;
grant execute on function public.tri_gestes_du_jour(date, uuid) to authenticated, service_role;
