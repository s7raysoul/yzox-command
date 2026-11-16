-- Lot 10 « chaque devis à l'image de son entreprise » : l'adresse des liens de devis, par entreprise (décision du patron,
-- 15.11.2026 : le client ne voit rien d'Erigo ; repli sur l'adresse de l'application tant qu'un domaine manque).
--
--   - companies.quote_domain : le nom d'hôte réservé aux liens de devis de l'entreprise (« devis.son-entreprise.ch »),
--     nul par défaut. En minuscules, un nom d'hôte seul (ni « https:// », ni chemin, ni port, ni espace, ni point final),
--     au plus 253 caractères, au moins un point, des étiquettes valides (1 à 63 caractères, lettres, chiffres et tirets,
--     ni tiret au bord), la dernière commence par une lettre (pas d'adresse IP). Un nom accentué s'écrit en « xn--… ».
--     Vide (ou que des espaces) : nul. Un domaine pour une seule entreprise (index unique). Refusés, car réservés à
--     l'application : localhost, netlify.app et tout *.netlify.app, erigo.ch et ses sous-domaines.
--   - companies.quote_domain_verified_at : quand le serveur a vérifié que le domaine mène bien à l'application. Seul le
--     serveur (clé de service) la pose ; un membre peut l'effacer, jamais la poser ni la changer. Elle repasse à nul dès
--     que le domaine change, même si la même écriture la pose aussi : on vérifie un domaine déjà enregistré.
--
-- L'équipe écrit quote_domain par la règle d'accès existante de companies ; rien de nouveau pour anon (aucune ligne de
-- companies ne lui est visible, avant comme après). Aucune donnée écrite. Peut partir avant le code : l'ancien code ne
-- lit ni n'écrit ces colonnes. Défaire : docs/defaire/20261117100000_adresse_des_devis.sql.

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
