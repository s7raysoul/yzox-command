-- Devis sur plans : numéro propre à chaque entreprise (« 2026-001 »), durée de validité et conditions de paiement réglées
-- sur la fiche de l'entreprise, imprimées dans le PDF et l'Excel.

alter table public.companies
  add column quote_validity_days int not null default 30 check (quote_validity_days between 1 and 365),
  -- Vide : aucune condition imprimée.
  add column quote_payment_terms text default 'Payable à 30 jours net.' check (char_length(quote_payment_terms) <= 500);

-- Dernier numéro attribué par entreprise et par année : un numéro n'est jamais réattribué, même après la suppression
-- d'un devis. Écrit seulement par le déclencheur ci-dessous (aucun droit pour l'équipe).
create table public.quote_counters (
  company_id uuid not null references public.companies (id) on delete cascade,
  year int not null,
  last_number int not null,
  primary key (company_id, year)
);

alter table public.quote_counters enable row level security;
revoke all on public.quote_counters from anon, authenticated;

-- Valeur par défaut seulement pour que l'insertion ne demande pas le numéro : le déclencheur la remplace toujours.
alter table public.quotes add column number text not null default '';

-- Devis existants : numérotés dans l'ordre de création, par entreprise et par année (heure suisse), sans toucher à updated_at.
alter table public.quotes disable trigger quotes_updated_at;
with numbered as (
  select
    id,
    company_id,
    extract(year from created_at at time zone 'Europe/Zurich')::int as year,
    row_number() over (
      partition by company_id, extract(year from created_at at time zone 'Europe/Zurich')
      order by created_at, id
    ) as n
  from public.quotes
)
update public.quotes q
set number = numbered.year || '-' || lpad(numbered.n::text, greatest(3, length(numbered.n::text)), '0')
from numbered
where numbered.id = q.id;
alter table public.quotes enable trigger quotes_updated_at;

insert into public.quote_counters (company_id, year, last_number)
select company_id, split_part(number, '-', 1)::int, max(split_part(number, '-', 2)::int)
from public.quotes
group by company_id, split_part(number, '-', 1)::int;

alter table public.quotes
  add constraint quotes_number_format check (number ~ '^[0-9]{4}-[0-9]{3,}$'),
  add constraint quotes_company_id_number_key unique (company_id, number);

-- Numéro attribué à chaque nouveau devis, quel que soit le numéro envoyé. L'upsert verrouille la ligne du compteur jusqu'à
-- la fin de la transaction : deux devis créés en même temps reçoivent deux numéros différents.
create function public.set_quote_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year int := extract(year from new.created_at at time zone 'Europe/Zurich')::int;
  v_next int;
begin
  insert into public.quote_counters as c (company_id, year, last_number)
  values (new.company_id, v_year, 1)
  on conflict (company_id, year) do update set last_number = c.last_number + 1
  returning c.last_number into v_next;
  new.number := v_year || '-' || lpad(v_next::text, greatest(3, length(v_next::text)), '0');
  return new;
end;
$$;

revoke execute on function public.set_quote_number() from public, anon, authenticated;

create trigger quotes_set_number before insert on public.quotes
  for each row execute function public.set_quote_number();

-- Le numéro ne se modifie pas : il n'entre pas dans les colonnes que l'équipe peut mettre à jour (droits inchangés).
