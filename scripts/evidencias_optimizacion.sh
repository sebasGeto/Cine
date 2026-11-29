#!/usr/bin/env bash
# Evidencias de optimización: carga volumen sintético en PostgreSQL y MongoDB, mide consultas
# reales de la aplicación sin y con su índice (plan de ejecución y tiempos) y borra el volumen.
# La salida completa queda en docs/optimizacion/resultados.txt.
#
# Requisitos: contenedores arriba (docker compose up -d) y el archivo .env en la raíz.
# Uso: ./scripts/evidencias_optimizacion.sh
set -euo pipefail
cd "$(dirname "$0")/.."

set -a
source .env
set +a

OUT=docs/optimizacion/resultados.txt
mkdir -p docs/optimizacion

{
  echo "Evidencias de optimización CineConecta — $(date '+%Y-%m-%d %H:%M')"
  echo "PostgreSQL: $(docker exec cineconecta-postgres postgres --version)"
  echo

  docker exec -i -e PGPASSWORD="$PG_ADMIN_PASSWORD" cineconecta-postgres \
    psql -U "$PG_ADMIN_USER" -d "$PG_DB" -X -q < scripts/optimizacion/postgres.sql

  echo
  docker cp scripts/optimizacion/mongo.js cineconecta-mongo:/tmp/evidencias_mongo.js > /dev/null
  docker exec -e MONGO_DB="$MONGO_DB" cineconecta-mongo \
    mongosh --quiet -u "$MONGO_ADMIN_USER" -p "$MONGO_ADMIN_PASSWORD" --authenticationDatabase admin \
    --file /tmp/evidencias_mongo.js
} 2>&1 | tee "$OUT"

echo
echo "Resultados guardados en $OUT"
