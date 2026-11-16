-- Lot 10 : la suppression d'une entreprise est réservée aux administrateurs (16.11.2026). La règle d'accès
-- « Équipe : suppression des entreprises » laissait tout membre supprimer une entreprise (et, en cascade, ses devis,
-- lettres, prix, documents) en passant à côté de l'application ; le serveur, lui, exige un administrateur.
--
--   - « Administrateurs : suppression des entreprises » : is_team_member() et is_admin(), comme les règles de
--     company_signatures. Un membre qui supprime par l'API : 0 ligne, sans erreur.
--   - Lecture, création et modification de companies : inchangées (l'équipe).
--
-- Aucune donnée écrite. Part avec le code qui vérifie l'administrateur avant de retirer les fichiers de l'entreprise
-- (sinon l'ancien code d'un membre retire documents et logo, puis la suppression ne se fait pas). Défaire :
-- docs/defaire/20261117110000_suppression_entreprise_admin.sql.

drop policy "Équipe : suppression des entreprises" on public.companies;
create policy "Administrateurs : suppression des entreprises" on public.companies
  for delete to authenticated using ((select public.is_team_member()) and (select public.is_admin()));
