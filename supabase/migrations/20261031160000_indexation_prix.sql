-- Mise à jour annuelle des prix : toute la bibliothèque d'une entreprise varie d'un pourcentage (par exemple l'indice
-- suisse des prix de la construction de l'OFS) en une seule requête. Security invoker : les règles « Équipe : … » de
-- price_items s'appliquent comme pour une modification faite à la main. Les devis ne changent pas : leurs prix y sont copiés.
create or replace function public.index_price_items(p_company_id uuid, p_percent numeric)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  note text;
  updated integer;
begin
  if p_percent is null or p_percent < -50 or p_percent > 100 or p_percent = 0 or p_percent <> round(p_percent, 2) then
    raise exception 'Variation invalide : %', p_percent using errcode = '22023';
  end if;

  note := format(
    'Indexé de %s%s %% le %s.',
    case when p_percent > 0 then '+' else '' end,
    trim_scale(p_percent),
    to_char(now() at time zone 'Europe/Zurich', 'DD.MM.YYYY')
  );

  -- Prix arrondi au centime, ou à la précision d'origine (4 décimales au plus) pour une petite fourniture à 0.024 CHF/kg :
  -- un arrondi aux 5 centimes mettrait les plus petits prix à 0 ou les ferait varier dans le mauvais sens. La note
  -- d'origine est raccourcie si besoin pour que la mention de l'indexation tienne dans les 1000 caractères des notes.
  update public.price_items
  set
    unit_price = greatest(0, round(unit_price * (1 + p_percent / 100), greatest(2, least(scale(unit_price), 4)))),
    notes = case
      when nullif(btrim(notes), '') is null then note
      else left(btrim(notes), 1000 - length(note) - 1) || ' ' || note
    end
  where company_id = p_company_id;

  get diagnostics updated = row_count;
  return updated;
end;
$$;

revoke execute on function public.index_price_items(uuid, numeric) from public, anon;
grant execute on function public.index_price_items(uuid, numeric) to authenticated;
