#!/bin/sh
# Essai à plusieurs sessions de la réservation du tri (migration 20261127100000), comme l'API le fait pour chaque appel de
# la clé de service : begin ; rôle service_role ; l'appel ; commit.
#   1. La course : huit tâches réservent en même temps, par lots de 7, jusqu'à ce qu'il ne reste rien : chaque avis est
#      rendu à une tâche et une seule, et tous le sont.
#   2. L'attente : une prise tenue ouverte 2 s ; une seconde, arrivée pendant ce temps, attend sa fin, puis reçoit d'autres
#      avis (aucun de la première).
#   3. La renonciation : une prise tenue ouverte 6 s ; une seconde renonce au bout de 5 s (55P03), sans rien réserver.
#   4. Une tâche coupée au milieu d'une prise (sa connexion tuée) ne retient rien : la suivante passe aussitôt et reçoit les
#      avis que la coupée avait choisis.
# Sur une base jetable du même serveur : deux tables réduites (projects, project_analyses), 300 avis « [Essai] », puis la
# migration telle quelle. La base est supprimée à la fin : rien ne reste, la base partagée n'est jamais touchée.
# Durée : environ 15 s.
#
#   sh supabase/tests/reservation_du_tri_verrous.sh

CONTENEUR=${CONTENEUR:-supabase_db_yzox-command}
ICI=$(cd "$(dirname "$0")" && pwd)
MIGRATION="$ICI/../migrations/20261127100000_reservation_du_tri.sql"
BASE="essai_reservation_du_tri_$$"
echo "base jetable : $BASE"
docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "create database $BASE" -c "alter database $BASE owner to postgres" || exit 1
DIR=$(mktemp -d)
fin() {
  rm -rf "$DIR"
  docker exec "$CONTENEUR" psql -U supabase_admin -d postgres -qAt -c "drop database if exists $BASE with (force)" > /dev/null
}
trap fin EXIT
PSQL="docker exec -i $CONTENEUR psql -U postgres -d $BASE -X -q -At"
ECHECS=0
echec() { echo "ÉCHEC : $1"; ECHECS=$((ECHECS + 1)); }
ok() { echo "ok : $1"; }

# Les droits par défaut de Supabase (chaque nouvelle table et fonction ouverte aux trois rôles de l'API), pour que la
# migration ait à les retirer comme sur la vraie base ; deux tables réduites ; 300 avis factices.
$PSQL -v ON_ERROR_STOP=1 <<'SQL' || exit 1
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create table public.projects (id uuid primary key default gen_random_uuid(), source text not null, source_ref text not null, published_on date);
create table public.project_analyses (project_id uuid primary key references public.projects (id) on delete cascade, model text not null);
insert into public.projects (source, source_ref, published_on)
select (array['simap', 'vd_camac', 'ge_sitg'])[1 + n % 3], '[Essai] réservation ' || n, case when n % 10 = 0 then null else date '2099-01-01' + (n % 40) end
from generate_series(1, 300) n;
SQL
$PSQL -1 -v ON_ERROR_STOP=1 < "$MIGRATION" 2>&1 | grep -v 'SET LOCAL can only be used' || true
$PSQL -c "select to_regprocedure('public.analyse_reserver(uuid, integer, text[])') is not null" | grep -q t || { echo "migration non appliquée"; exit 1; }

# Une prise de la clé de service : $1 tâche (uuid), $2 limite, $3 ce qui suit l'appel avant le commit (SQL, peut être vide).
prise() {
  $PSQL <<SQL
begin;
set local role service_role;
select 'arrivee ' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
select 'avis ' || id from public.analyse_reserver('$1', $2);
select 'rendue ' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
$3
commit;
SQL
}
heure() { grep "^$1 " "$2" | awk '{print $2}'; }
vider() { $PSQL -c "delete from public.analyse_reservations" > /dev/null; }
tache() { printf 'aaaaaaaa-0000-4000-8000-%012d' "$1"; }

# --- 1 : la course ------------------------------------------------------------------------------------------------------
for t in 1 2 3 4 5 6 7 8; do
  (
    while :; do
      prise "$(tache "$t")" 7 "" > "$DIR/c$t.tour" 2>&1
      if grep -q ERROR "$DIR/c$t.tour"; then cat "$DIR/c$t.tour" >> "$DIR/c$t.erreurs"; break; fi
      grep '^avis ' "$DIR/c$t.tour" >> "$DIR/c$t" || break
    done
  ) &
done
wait
cat "$DIR"/c?.erreurs 2> /dev/null
TOTAL=$(cat "$DIR"/c? 2> /dev/null | wc -l | tr -d ' ')
UNIQUES=$(cat "$DIR"/c? 2> /dev/null | sort -u | wc -l | tr -d ' ')
PARTS=$(for t in 1 2 3 4 5 6 7 8; do printf '%s ' "$(cat "$DIR/c$t" 2> /dev/null | wc -l | tr -d ' ')"; done)
EN_BASE=$($PSQL -c "select count(*) from public.analyse_reservations")
if [ "$TOTAL" = 300 ] && [ "$UNIQUES" = 300 ] && [ "$EN_BASE" = 300 ]; then
  ok "1 : 300 avis rendus à huit tâches en même temps, aucun deux fois (parts : $PARTS)"
else
  echec "1 : $TOTAL rendus, $UNIQUES différents, $EN_BASE réservations (parts : $PARTS)"
fi
PARTAGEE=$(for t in 1 2 3 4 5 6 7 8; do [ -s "$DIR/c$t" ] && echo "$t"; done | wc -l | tr -d ' ')
[ "$PARTAGEE" -ge 2 ] && ok "1 : le travail est partagé ($PARTAGEE tâches ont reçu des avis)" || echec "1 : une seule tâche a tout reçu"

# --- 2 : l'attente ------------------------------------------------------------------------------------------------------
vider
prise "$(tache 11)" 5 "select pg_sleep(2); select 'finie ' || (extract(epoch from clock_timestamp()) * 1000)::bigint;" > "$DIR/tenante2" 2>&1 &
sleep 0.4
prise "$(tache 12)" 5 "" > "$DIR/seconde2" 2>&1
wait
FIN=$(heure finie "$DIR/tenante2"); A=$(heure arrivee "$DIR/seconde2"); R=$(heure rendue "$DIR/seconde2")
COMMUNS=$(cat "$DIR/tenante2" "$DIR/seconde2" | grep '^avis ' | sort | uniq -d | wc -l | tr -d ' ')
N1=$(grep -c '^avis ' "$DIR/tenante2"); N2=$(grep -c '^avis ' "$DIR/seconde2")
if [ -n "$R" ] && [ "$R" -ge "$FIN" ] && [ "$N1" = 5 ] && [ "$N2" = 5 ] && [ "$COMMUNS" = 0 ]; then
  ok "2 : la seconde attend la fin de la première ($((R - A)) ms), puis reçoit 5 autres avis (0 en commun)"
else
  echec "2 : première $N1 avis, seconde $N2 avis, $COMMUNS en commun ; $(cat "$DIR/seconde2")"
fi

# --- 3 : la renonciation après 5 s --------------------------------------------------------------------------------------
vider
prise "$(tache 21)" 5 "select pg_sleep(6);" > "$DIR/tenante3" 2>&1 &
sleep 0.4
prise "$(tache 22)" 5 "" > "$DIR/seconde3" 2>&1
wait
RESTE=$($PSQL -c "select count(*) from public.analyse_reservations where tache = '$(tache 22)'")
if grep -q 'lock timeout' "$DIR/seconde3" && ! grep -q '^avis ' "$DIR/seconde3" && [ "$RESTE" = 0 ]; then
  ok "3 : la seconde renonce (55P03, lock timeout) sans rien réserver"
else
  echec "3 : $(cat "$DIR/seconde3")"
fi
[ "$(grep -c '^avis ' "$DIR/tenante3")" = 5 ] && ok "3 : la première garde ses 5 avis" || echec "3 : première $(cat "$DIR/tenante3")"

# --- 4 : une tâche coupée au milieu d'une prise ne retient rien ---------------------------------------------------------
vider
prise "$(tache 31)" 5 "select pg_sleep(10);" > "$DIR/coupee4" 2>&1 &
sleep 0.5
prise "$(tache 32)" 5 "" > "$DIR/suivante4" 2>&1 &
sleep 0.5
$PSQL -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = '$BASE' and query like '%pg_sleep(10)%' and pid <> pg_backend_pid()" > /dev/null
wait
A=$(heure arrivee "$DIR/suivante4"); R=$(heure rendue "$DIR/suivante4")
MEMES=$(cat "$DIR/coupee4" "$DIR/suivante4" | grep '^avis ' | sort | uniq -d | wc -l | tr -d ' ')
RESTE=$($PSQL -c "select count(*) from public.analyse_reservations where tache = '$(tache 31)'")
if [ -n "$R" ] && [ $((R - A)) -lt 2000 ] && [ "$(grep -c '^avis ' "$DIR/suivante4")" = 5 ] && [ "$RESTE" = 0 ]; then
  ok "4 : la coupée ne retient rien ; la suivante passe après $((R - A)) ms et reçoit les avis qu'elle avait choisis ($MEMES sur 5)"
else
  echec "4 : coupée $(cat "$DIR/coupee4") ; suivante $(cat "$DIR/suivante4") ; $RESTE réservations restent à la coupée"
fi

# Rien ne reste : aucun verrou de la réservation après les essais.
VERROUS=$($PSQL -c "select count(*) from pg_locks where locktype = 'advisory' and classid = 7322")
[ "$VERROUS" = 0 ] && ok "aucun verrou de la réservation ne reste" || echec "$VERROUS verrous de la réservation restent"

if [ "$ECHECS" -gt 0 ]; then echo "reservation_du_tri_verrous : $ECHECS échec(s)"; exit 1; fi
echo "reservation_du_tri_verrous : tous les essais passent (la base jetable est supprimée)"
