#!/bin/sh
# Essai à deux sessions des verrous de la suppression d'une entreprise (migration 20261115260000 appliquée). Une
# entreprise « [Essai] » a une ligne sur chaque chantier ; la session A prend le verrou du Tri du chantier au paquet le
# plus bas, puis écrit la ligne de l'entreprise sur ce chantier (comme tri_decider) ; la session B supprime l'entreprise
# pendant ce temps. Avant la correction, B effaçait d'abord les lignes en cascade (elle tenait celle de A), puis
# demandait les verrous : « deadlock detected ». Après, B prend les verrous d'abord, dans l'ordre de tri_verrouiller :
# elle attend A, A passe, puis B. Les deux sessions annulent ; l'entreprise d'essai est retirée à la fin.
#
#   sh supabase/tests/copies_protegees_verrous.sh            copie jetable de la base locale, créée puis supprimée
#   sh supabase/tests/copies_protegees_verrous.sh <base>     une base donnée du même serveur (jamais la base partagée par défaut)

# Jamais sur la base partagée (postgres) : ces essais valident des lignes « [Essai] » le temps de l'essai, ce qui fausse les
# relevés et les tests des autres pendant qu'elles existent. Sans argument, une copie jetable est faite (et supprimée).
if [ "$1" = postgres ]; then
  echo "refusé : jamais sur la base partagée (postgres) ; lancez sans argument pour une copie jetable"
  exit 1
fi
CONTENEUR=supabase_db_yzox-command
if [ -n "$1" ]; then
  BASE="$1"
else
  BASE="essai_verrous_$$"
  echo "copie jetable : $BASE"
  docker exec "$CONTENEUR" sh -c "pg_dump -U supabase_admin -d postgres -Fc -f /tmp/$BASE.dump \
    && psql -U supabase_admin -d postgres -qAt -c 'create database $BASE' -c 'alter database $BASE owner to postgres' \
    && pg_restore -U supabase_admin -d $BASE /tmp/$BASE.dump > /dev/null 2>&1; rm -f /tmp/$BASE.dump" || exit 1
  SUPPRIMER=1
fi
PSQL="docker exec -i $CONTENEUR psql -U postgres -d $BASE -X -q -At"
E=00000000-0000-4000-8000-0000000099a1
DIR=$(mktemp -d)
fin() {
  $PSQL -c "delete from public.companies where id = '$E'" > /dev/null 2>&1
  rm -rf "$DIR"
  if [ -n "$SUPPRIMER" ]; then docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE" > /dev/null; fi
}
trap fin EXIT

$PSQL -v ON_ERROR_STOP=1 <<SQL || exit 1
insert into public.companies (id, name, cfc_codes, cantons, is_active) values ('$E', '[Essai] Verrous', '{9981}', '{VD}', true);
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, geste, geste_n, origine, decided_at)
select p.id, '$E', 'plus_tard', current_date + 80, gen_random_uuid(), 1, 'entreprise', now() from public.projects p;
SQL
N=$($PSQL -c "select count(*) from public.project_company_triage where company_id = '$E'")
BAS=$($PSQL -c "select id from public.projects order by public.tri_paquet(id), id limit 1")

{
  cat <<SQL
begin;
select public.tri_verrouiller(array['$BAS'::uuid]);
select pg_sleep(2);
select 'B attend : ' || exists (select 1 from pg_locks l join pg_stat_activity a on a.pid = l.pid
                                where a.application_name = 'essai_b' and not l.granted);
update public.project_company_triage set reason = reason where project_id = '$BAS' and company_id = '$E';
select 'A : passé';
rollback;
SQL
} | $PSQL > "$DIR/a" 2>&1 &
A=$!
sleep 1
{
  cat <<SQL
set application_name = 'essai_b';
begin;
set local lock_timeout = '20s';
delete from public.companies where id = '$E';
select 'B : passé';
rollback;
SQL
} | $PSQL > "$DIR/b" 2>&1 &
B=$!
wait $A; wait $B
echo "--- session A"; cat "$DIR/a"; echo "--- session B"; cat "$DIR/b"
if grep -qi "deadlock" "$DIR/a" "$DIR/b"; then
  echo "copies_protegees_verrous : ÉCHEC, interblocage"; exit 1
fi
if ! grep -q "B attend : true" "$DIR/a"; then
  echo "copies_protegees_verrous : ÉCHEC, la session B n'attendait pas le verrou de A : le croisement n'est pas exercé"; exit 1
fi
if grep -q "A : passé" "$DIR/a" && grep -q "B : passé" "$DIR/b"; then
  echo "copies_protegees_verrous : tous les essais passent ($N lignes)"
else
  echo "copies_protegees_verrous : ÉCHEC, une session n'a pas fini"; exit 1
fi
