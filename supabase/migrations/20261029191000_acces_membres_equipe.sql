-- Accès réservé aux membres de l'équipe : un compte retiré perd tout de suite l'accès à l'API et au stockage,
-- même si son jeton d'accès (valable une heure) n'a pas encore expiré. Le profil disparaît avec le compte.
create or replace function public.is_team_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()));
$$;

revoke execute on function public.is_team_member() from public, anon;
grant execute on function public.is_team_member() to authenticated, service_role;

-- Toutes les règles « Équipe : … » (tables et stockage) exigent désormais un profil, en plus de leur condition actuelle.
-- « (select …) » : la fonction est évaluée une fois par requête, pas une fois par ligne.
do $$
declare
  p record;
  member constant text := '(select public.is_team_member())';
begin
  for p in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage') and policyname like 'Équipe : %'
  loop
    execute format(
      'alter policy %I on %I.%I%s%s',
      p.policyname,
      p.schemaname,
      p.tablename,
      case
        when p.qual is null then ''
        when p.qual = 'true' then format(' using (%s)', member)
        else format(' using (%s and (%s))', member, p.qual)
      end,
      case
        when p.with_check is null then ''
        when p.with_check = 'true' then format(' with check (%s)', member)
        else format(' with check (%s and (%s))', member, p.with_check)
      end
    );
  end loop;
end;
$$;
