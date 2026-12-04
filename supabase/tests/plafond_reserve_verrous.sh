#!/bin/sh
# Essai à plusieurs sessions de coordonnees_reserver (migration 20261209100000) : de vraies sessions psql en parallèle,
# comme des processus différents chez l'hébergeur (le bouton d'une fiche, la tâche du matin), chacune dans sa transaction.
#   1. Cinq réservations en même temps, cinq fiches, un reste qui n'en couvre qu'une : une seule est accordée, les quatre
#      autres sont refusées « plafond_atteint » ; une seule ligne « en cours » au registre.
#   2. Le verrou attend : une session réserve puis garde sa transaction 2 s ; une seconde, partie 0,3 s après, ne rend sa
#      réponse qu'après la fin de la première.
#   3. Double appui : deux réservations en même temps pour la même fiche : une accordée, une refusée « deja_en_cours ».
# Écrit sur la base locale partagée (postgres) des fiches « [Essai] Verrou … », leurs lignes au registre et un plafond
# provisoire ; tout est retiré à la fin, même en cas d'échec (le plafond d'avant est remis). Durée : environ 10 s.
#
#   sh supabase/tests/plafond_reserve_verrous.sh

CONTENEUR=${CONTENEUR:-supabase_db_yzox-command}
PSQL="docker exec -i $CONTENEUR psql -U postgres -d postgres -X -q -At -v ON_ERROR_STOP=1"
DIR=$(mktemp -d)
ECHECS=0
echec() { echo "ÉCHEC : $1"; ECHECS=$((ECHECS + 1)); }
ok() { echo "ok : $1"; }

# Le plafond d'avant, pour le remettre.
AVANT=$($PSQL -c "select coalesce(coordonnees_budget_usd::text, '0') || '|' || coalesce(coordonnees_budget_change_le::text, '') || '|' || coalesce(coordonnees_budget_change_par::text, '') from public.app_settings where id")
BUDGET_AVANT=$(echo "$AVANT" | cut -d'|' -f1)
LE_AVANT=$(echo "$AVANT" | cut -d'|' -f2)
PAR_AVANT=$(echo "$AVANT" | cut -d'|' -f3)
nul() { if [ -z "$1" ]; then echo "null"; else echo "'$1'"; fi; }

fin() {
  $PSQL <<SQL
delete from public.architectes_recherches where architect_id in (select id from public.architects where name like '[Essai] Verrou %');
delete from public.architects where name like '[Essai] Verrou %';
update public.app_settings set coordonnees_budget_usd = $BUDGET_AVANT, coordonnees_budget_change_le = $(nul "$LE_AVANT"),
  coordonnees_budget_change_par = $(nul "$PAR_AVANT") where id;
SQL
  rm -rf "$DIR"
  RESTE=$($PSQL -c "select (select count(*) from public.architects where name like '[Essai]%') || ' ' || (select count(*) from public.architectes_recherches where modele = '[Essai] verrou')")
  echo "après nettoyage : fiches « [Essai] » et lignes d'essai au registre : $RESTE"
}
trap fin EXIT

$PSQL <<'SQL' || exit 1
insert into public.architects (name, name_key)
  select '[Essai] Verrou ' || g || ' SA', 'essai verrou ' || g from generate_series(1, 7) g;
SQL

# Dépensé ce mois (pour poser un plafond relatif).
DEPENSE=$($PSQL -c "select coalesce(sum(cout_usd), 0) from public.architectes_recherches where cherche_le >= date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich'")
plafond() { $PSQL -c "update public.app_settings set coordonnees_budget_usd = $DEPENSE + $1 where id" > /dev/null; }

# Une réservation dans sa propre session : $1 numéro de la fiche, $2 coût au pire, $3 secondes gardées après, $4 fichier.
reserver() {
  $PSQL > "$4" <<SQL
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
set local role service_role;
select 'depart ' || (extract(epoch from clock_timestamp()) * 1000)::bigint;
select 'reponse ' || (j ->> 'accorde') || ' ' || coalesce(j ->> 'raison', '-') || ' ' || (extract(epoch from clock_timestamp()) * 1000)::bigint
from (select public.coordonnees_reserver((select id from public.architects where name_key = 'essai verrou $1'), $2, 'essai', '[Essai] verrou') as j) x;
select pg_sleep($3);
commit;
SQL
}

# 1. Cinq en même temps, le reste en couvre une.
plafond 1.5
for i in 1 2 3 4 5; do reserver "$i" 1 1 "$DIR/un_$i" & done
wait
ACCORDEES=$(cat "$DIR"/un_* | grep -c '^reponse true')
REFUSEES=$(cat "$DIR"/un_* | grep -c '^reponse false plafond_atteint')
EN_COURS=$($PSQL -c "select count(*) from public.architectes_recherches where modele = '[Essai] verrou' and etat = 'en_cours'")
if [ "$ACCORDEES" = 1 ] && [ "$REFUSEES" = 4 ] && [ "$EN_COURS" = 1 ]; then
  ok "cinq en même temps, reste pour une : 1 accordée, 4 refusées, 1 ligne en cours"
else
  echec "cinq en même temps : $ACCORDEES accordées, $REFUSEES refusées, $EN_COURS en cours"; cat "$DIR"/un_*
fi

# 2. Le verrou attend.
plafond 100
reserver 6 1 2 "$DIR/deux_a" &
sleep 0.3
reserver 7 1 0 "$DIR/deux_b" &
wait
DEPART_A=$(grep '^depart' "$DIR/deux_a" | cut -d' ' -f2)
REPONSE_B=$(grep '^reponse' "$DIR/deux_b" | cut -d' ' -f4)
ATTENTE=$((REPONSE_B - DEPART_A))
if grep -q '^reponse true' "$DIR/deux_a" && grep -q '^reponse true' "$DIR/deux_b" && [ "$ATTENTE" -ge 1900 ]; then
  ok "le verrou attend : la seconde a répondu $ATTENTE ms après le départ de la première (qui gardait 2 s)"
else
  echec "le verrou : attente $ATTENTE ms"; cat "$DIR"/deux_*
fi

# 3. Double appui : même fiche, en même temps (une fiche d'essai sans ligne en cours).
LIBRE=$($PSQL -c "select substring(a.name_key from 'essai verrou (.*)') from public.architects a where a.name_key like 'essai verrou %' and not exists (select 1 from public.architectes_recherches r where r.architect_id = a.id and r.etat = 'en_cours') order by a.name_key limit 1")
reserver "$LIBRE" 1 1 "$DIR/trois_a" &
reserver "$LIBRE" 1 1 "$DIR/trois_b" &
wait
A1=$(cat "$DIR"/trois_* | grep -c '^reponse true')
A2=$(cat "$DIR"/trois_* | grep -c '^reponse false deja_en_cours')
if [ "$A1" = 1 ] && [ "$A2" = 1 ]; then
  ok "double appui sur la fiche $LIBRE : 1 accordée, 1 refusée « déjà en cours »"
else
  echec "double appui : $A1 accordées, $A2 refusées"; cat "$DIR"/trois_*
fi

if [ "$ECHECS" -gt 0 ]; then
  echo "plafond_reserve_verrous : $ECHECS échec(s)"
  exit 1
fi
echo "plafond_reserve_verrous : tous les essais passent"
