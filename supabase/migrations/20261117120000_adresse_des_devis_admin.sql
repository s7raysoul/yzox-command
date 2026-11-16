-- Lot 10 : l'adresse des devis d'une entreprise se règle par un administrateur (16.11.2026). Le serveur exige un
-- administrateur pour saisir, changer, retirer ou vérifier le domaine des devis ; la règle d'accès de companies laissait
-- tout membre écrire quote_domain en passant à côté de l'application.
--
--   - companies_quote_domain (déclencheur de 20261117100000) : un membre qui n'est pas administrateur et qui change
--     quote_domain (saisir, changer, retirer) ou quote_domain_verified_at (l'effacer) est refusé : 42501, « L'adresse
--     des devis se règle par un administrateur. ». Réécrire la même valeur passe (une fiche renvoyée telle quelle).
--   - Un administrateur passe (il ne pose toujours pas la date : le serveur seul) ; le serveur (clé de service) passe.
--   - Les autres colonnes de la fiche ne changent pas de règle (l'équipe).
--
-- Aucune donnée écrite. Part avec le code qui réserve l'adresse des devis aux administrateurs (ou après lui) ; l'ancien
-- code ne l'écrit pas. Défaire : docs/defaire/20261117120000_adresse_des_devis_admin.sql.

create or replace function public.companies_quote_domain()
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
  -- 20261117120000 : saisir, changer ou retirer le domaine, ou effacer sa date : un administrateur seulement.
  if current_user in ('authenticated', 'anon') and not coalesce((select public.is_admin()), false)
     and ((tg_op = 'INSERT' and new.quote_domain is not null)
       or (tg_op = 'UPDATE' and (new.quote_domain is distinct from old.quote_domain
                                 or new.quote_domain_verified_at is distinct from old.quote_domain_verified_at))) then
    raise exception 'L''adresse des devis se règle par un administrateur.' using errcode = '42501';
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
