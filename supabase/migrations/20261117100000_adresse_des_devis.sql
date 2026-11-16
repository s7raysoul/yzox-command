-- Lot 10 « chaque devis à l'image de son entreprise » : l'adresse des liens de devis, par entreprise (décision du patron,
-- 15.11.2026 : le client ne voit rien d'Erigo ; repli sur l'adresse de l'application tant qu'un domaine manque).
--
--   - companies.quote_domain : le nom d'hôte réservé aux liens de devis de l'entreprise (« devis.son-entreprise.ch »),
--     nul par défaut. En minuscules, un nom d'hôte seul (ni « https:// », ni chemin, ni port, ni espace, ni point final),
--     au plus 253 caractères, au moins un point, des étiquettes valides (1 à 63 caractères, lettres, chiffres et tirets,
--     ni tiret au bord), la dernière commence par une lettre (pas d'adresse IP). Un nom accentué s'écrit en punycode
--     (« xn--… »). La base ne normalise pas : majuscules et point final sont refusés. Vide (ou que des blancs) : nul.
--     Un domaine pour une seule entreprise (index unique). Refusés, car réservés à l'application : localhost et
--     *.localhost, netlify.app et tout *.netlify.app, erigo.ch et ses sous-domaines.
--   - companies.quote_domain_verified_at : quand le serveur a vérifié que le domaine mène bien à l'application. Seul le
--     serveur (clé de service) la pose ; un membre peut l'effacer, jamais la poser ni la changer. Elle repasse à nul dès
--     que le domaine change, même si la même écriture la pose aussi : on vérifie un domaine déjà enregistré.
--   - company_quote_domains_anciens : les anciens domaines vérifiés de chaque entreprise, pour que les liens déjà
--     envoyés continuent de s'ouvrir. Remplie par la base : un domaine vérifié changé, retiré ou dont la date est effacée
--     y entre ; il en sort quand la même entreprise a de nouveau ce domaine vérifié. Un ancien domaine n'appartient qu'à
--     son entreprise : une autre ne peut le prendre (23505). Lue et écrite par le serveur seulement.
--
-- L'équipe écrit quote_domain par la règle d'accès existante de companies ; rien de nouveau pour anon (aucune ligne de
-- companies ne lui est visible, avant comme après). Aucune donnée écrite. Peut partir avant le code : l'ancien code ne
-- lit ni n'écrit ces colonnes, et le code du lot 10 tient sans la table. Défaire :
-- docs/defaire/20261117100000_adresse_des_devis.sql.

alter table public.companies
  add column quote_domain text,
  add column quote_domain_verified_at timestamptz,
  add constraint companies_quote_domain_format_check check (
    quote_domain is null or (
      char_length(quote_domain) <= 253
      and quote_domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])$'
    )
  ),
  add constraint companies_quote_domain_reserve_check check (
    quote_domain is null or not (
      quote_domain = 'localhost' or quote_domain like '%.localhost'
      or quote_domain = 'netlify.app' or quote_domain like '%.netlify.app'
      or quote_domain = 'erigo.ch' or quote_domain like '%.erigo.ch'
    )
  ),
  add constraint companies_quote_domain_verified_at_check check (quote_domain_verified_at is null or quote_domain is not null);

create unique index companies_quote_domain_key on public.companies (quote_domain);

comment on column public.companies.quote_domain is
  'Adresse (nom d''hôte seul) des liens de devis de l''entreprise, par ex. devis.son-entreprise.ch ; nulle : l''adresse de l''application.';
comment on column public.companies.quote_domain_verified_at is
  'Quand le serveur a vérifié que quote_domain mène à l''application ; posée par la clé de service seulement, remise à nul si le domaine change.';

-- Les anciens domaines vérifiés : un domaine n'appartient qu'à une entreprise (clé primaire).
create table public.company_quote_domains_anciens (
  domaine text primary key check (
    char_length(domaine) <= 253
    and domaine ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])$'
  ),
  company_id uuid not null references public.companies (id) on delete cascade,
  -- La première date de vérification connue de ce domaine pour l'entreprise.
  verifie_le timestamptz not null,
  -- Quand il a cessé d'être son domaine vérifié (la dernière fois).
  retire_le timestamptz not null default now()
);
create index company_quote_domains_anciens_company_id_idx on public.company_quote_domains_anciens (company_id);
comment on table public.company_quote_domains_anciens is
  'Anciens domaines vérifiés des liens de devis de chaque entreprise (les liens déjà envoyés s''y ouvrent encore) ; remplie par la base, lue par le serveur.';
alter table public.company_quote_domains_anciens enable row level security;
revoke all on public.company_quote_domains_anciens from public, anon, authenticated;
grant select, insert, update, delete on public.company_quote_domains_anciens to service_role;

-- Avant l'écriture, avec les droits de qui écrit : le vide, la date que seul le serveur pose, la date qui tombe quand
-- le domaine change.
create function public.companies_quote_domain()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Vide (ou que des blancs) : pas de domaine.
  if new.quote_domain is not null and new.quote_domain ~ '^\s*$' then
    new.quote_domain := null;
  end if;
  -- Un membre (ou anon) ne pose ni ne change la date de vérification ; il peut l'effacer.
  if current_user in ('authenticated', 'anon') and new.quote_domain_verified_at is not null
     and (tg_op = 'INSERT' or new.quote_domain_verified_at is distinct from old.quote_domain_verified_at) then
    raise exception 'La vérification du domaine des devis se fait par le serveur.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    -- Par l'API (équipe ou serveur), une entreprise naît sans vérification ; une restauration de la base garde sa date.
    if current_user in ('authenticated', 'anon', 'service_role') then
      new.quote_domain_verified_at := null;
    end if;
    return new;
  end if;
  -- Le domaine change : la vérification d'avant ne vaut plus, même si la même écriture la pose.
  if new.quote_domain is distinct from old.quote_domain then
    new.quote_domain_verified_at := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.companies_quote_domain() from public, anon, authenticated, service_role;
create trigger companies_quote_domain
  before insert or update of quote_domain, quote_domain_verified_at on public.companies
  for each row execute function public.companies_quote_domain();

-- Verrou d'un domaine (le même des deux côtés : companies et company_quote_domains_anciens).
create function public.quote_domain_verrou(p_domaine text)
returns void
language sql
set search_path = ''
as $$
  select pg_advisory_xact_lock(7315, hashtext(p_domaine));
$$;
revoke execute on function public.quote_domain_verrou(text) from public, anon, authenticated, service_role;

-- Après l'écriture, avec les droits du propriétaire (la table des anciens domaines est fermée à l'équipe) : refuser
-- l'ancien domaine d'une autre entreprise, noter l'ancien domaine vérifié, le retirer quand il est de nouveau vérifié.
create function public.companies_quote_domain_ancien()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ancien text := case when tg_op = 'UPDATE' then old.quote_domain end;
  v_verifie timestamptz := case when tg_op = 'UPDATE' then old.quote_domain_verified_at end;
begin
  -- Les deux domaines touchés, toujours dans le même ordre (pas d'interblocage entre deux écritures croisées).
  perform public.quote_domain_verrou(d)
  from (select distinct x from unnest(array[v_ancien, new.quote_domain]) x where x is not null) t(d)
  order by hashtext(d), d;
  if new.quote_domain is not null and new.quote_domain is distinct from v_ancien
     and exists (select 1 from public.company_quote_domains_anciens a
                 where a.domaine = new.quote_domain and a.company_id <> new.id) then
    raise exception 'Ce domaine des devis a déjà servi à une autre entreprise.'
      using errcode = '23505', constraint = 'company_quote_domains_anciens_pkey';
  end if;
  -- Un domaine vérifié qui change, part, ou perd sa date : il devient un ancien domaine de l'entreprise.
  if v_verifie is not null and (new.quote_domain is distinct from v_ancien or new.quote_domain_verified_at is null) then
    insert into public.company_quote_domains_anciens as a (domaine, company_id, verifie_le, retire_le)
    values (v_ancien, new.id, v_verifie, now())
    on conflict (domaine) do update
      set verifie_le = least(a.verifie_le, excluded.verifie_le), retire_le = excluded.retire_le
      where a.company_id = excluded.company_id;
  end if;
  -- De nouveau vérifié pour la même entreprise : ce n'est plus un ancien domaine.
  if new.quote_domain is not null and new.quote_domain_verified_at is not null then
    delete from public.company_quote_domains_anciens a where a.domaine = new.quote_domain and a.company_id = new.id;
  end if;
  return null;
end;
$$;
revoke execute on function public.companies_quote_domain_ancien() from public, anon, authenticated, service_role;
create trigger companies_quote_domain_ancien
  after insert or update of quote_domain, quote_domain_verified_at on public.companies
  for each row execute function public.companies_quote_domain_ancien();

-- L'autre sens : un ancien domaine ne s'écrit pas pour une entreprise si c'est le domaine courant d'une autre.
create function public.company_quote_domains_anciens_garde()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.quote_domain_verrou(new.domaine);
  if exists (select 1 from public.companies c where c.quote_domain = new.domaine and c.id <> new.company_id) then
    raise exception 'Ce domaine des devis est celui d''une autre entreprise.'
      using errcode = '23505', constraint = 'companies_quote_domain_key';
  end if;
  return new;
end;
$$;
revoke execute on function public.company_quote_domains_anciens_garde() from public, anon, authenticated, service_role;
create trigger company_quote_domains_anciens_garde
  before insert or update of domaine, company_id on public.company_quote_domains_anciens
  for each row execute function public.company_quote_domains_anciens_garde();
