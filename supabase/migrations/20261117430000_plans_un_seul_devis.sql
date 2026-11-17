-- Lot 5, devis sur plans : un dossier de plans n'est jamais lu pour deux devis à la fois (17.11.2026, demande du
-- développeur du devis, « Partir des plans » dans le nouveau devis, branche devis-sur-plans).
--
-- quotes.plans_folder (plans/<entreprise>/<uuid>) est posé quand une lecture de plans part (joindrePlans, l'ancien
-- « Nouveau devis ») et remis à nul quand elle finit, échoue ou s'arrête (runQuote, arreterLecture, reprendreApresEchec,
-- le rattrapage du jour). Le code refuse déjà des plans pris par un autre devis (PLANS_DEJA_LUS), mais entre sa lecture et
-- son écriture, deux appuis simultanés peuvent encore passer tous les deux. L'index unique partiel ferme cette fenêtre : la
-- seconde écriture attend la première, puis est refusée.
--
-- Aucun geste voulu ne partage un dossier : plusieurs entreprises d'un même dépôt lisent chacune sa copie, dans un dossier
-- neuf (copierLesPlans, startQuotes) ; une copie de devis (copierDevis) ne reprend pas plans_folder ; un renvoi ne le
-- touche pas ; un même devis qui reprend son propre dossier n'entre pas en conflit avec lui-même.
--
-- Le refus : la violation d'unicité brute, SQLSTATE 23505 (PostgREST : HTTP 409, code « 23505 »), sur l'index
-- quotes_plans_folder_key (le message le nomme ; details : « Key (plans_folder)=(…) already exists. »). Aucune fonction,
-- aucun 55000 ni P0002.
--
-- Données : aucune écriture. Elle s'arrête avant tout si des devis partagent déjà un dossier (à régler à la main).
-- Défaire : docs/defaire/20261117430000_plans_un_seul_devis.sql.

do $$
declare
  v_doublons integer;
begin
  select count(*) into v_doublons
  from (select q.plans_folder from public.quotes q where q.plans_folder is not null group by q.plans_folder having count(*) > 1) d;
  if v_doublons > 0 then
    raise exception 'plans un seul devis : % dossier(s) de plans déjà pris par plusieurs devis ; réglez-les avant cette migration', v_doublons;
  end if;
end;
$$;

create unique index quotes_plans_folder_key on public.quotes (plans_folder) where plans_folder is not null;
comment on index public.quotes_plans_folder_key is
  'Un dossier de plans n''est lu que pour un seul devis à la fois (20261117430000) : un second devis qui le prend est refusé (23505).';
