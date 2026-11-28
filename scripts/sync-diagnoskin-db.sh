#!/usr/bin/env bash
# Copie la base Diagnoskin de Railway (prod) dans la base locale cockpit-diagnoskin-db.
#   ./scripts/sync-diagnoskin-db.sh
# Railway n'est que LU (mysqldump) ; la base locale est ÉCRASÉE à chaque lancement.
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE=../../Diagnoskin/server/.env
url=$(grep '^DATABASE_URL=' "$ENV_FILE" | cut -d= -f2- | tr -d '"')
read -r host port user pass db < <(node -e 'const u=new URL(process.argv[1]); console.log(u.hostname, u.port||3306, decodeURIComponent(u.username), decodeURIComponent(u.password), u.pathname.slice(1).split("?")[0])' "$url")

if ! docker ps --format '{{.Names}}' | grep -qx cockpit-diagnoskin-db; then
  echo "cockpit-diagnoskin-db ne tourne pas : docker compose -f docker-compose.local.yml up -d diagnoskin-db" >&2; exit 1
fi

until [ "$(docker inspect -f '{{.State.Health.Status}}' cockpit-diagnoskin-db)" = healthy ]; do sleep 2; done

dump=$(mktemp -t diagnoskin-dump).sql
trap 'rm -f "$dump"' EXIT
echo "[sync] lecture de Railway ($host:$port/$db)…"
docker run --rm -e MYSQL_PWD="$pass" mysql:8.4 \
  mysqldump -h "$host" -P "$port" -u "$user" --single-transaction --no-tablespaces --set-gtid-purged=OFF \
  --routines --triggers --get-server-public-key "$db" > "$dump"
echo "[sync] $(du -h "$dump" | cut -f1) lus, import dans la base locale…"
docker exec -i -e MYSQL_PWD=root cockpit-diagnoskin-db sh -c \
  'mysql -uroot -e "DROP DATABASE IF EXISTS diagnoskin; CREATE DATABASE diagnoskin CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON diagnoskin.* TO \"dev\"@\"%\";" && mysql -uroot diagnoskin' < "$dump"
echo "[sync] terminé. Redémarre le serveur : docker restart cockpit-diagnoskin"
