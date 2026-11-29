# Evidencias de optimización

Cuatro consultas reales de la aplicación, dos por motor, medidas **sin** y **con** el índice
diseñado para ellas, sobre un volumen de datos que hace visible la diferencia. La salida completa
(planes de ejecución, tiempos y resultados) está en [resultados.txt](resultados.txt).

## Cómo se midió

- **Script:** `scripts/evidencias_optimizacion.sh`, que usa `scripts/optimizacion/postgres.sql` y
  `scripts/optimizacion/mongo.js`. Carga el volumen, mide y al final lo borra; la base queda igual
  que el seed.
- **Entorno:** MacBook Air M4 con Docker; PostgreSQL 17.11 y MongoDB 8.3.13 (las imágenes del
  `docker-compose.yml`). Medición del 28 de noviembre de 2026.
- **Volumen sintético:**
  - PostgreSQL: 20.006 cuentas, **200.012 suscripciones** y **200.012 pagos**, en períodos de 30
    días entre 2023 y 2025.
  - MongoDB: **300.037 sesiones** en `viewingSessions` (5.000 perfiles con 60 sesiones cada uno,
    entre 2024 y 2025).
- **Cómo se quitó el índice para medir "sin":**
  - PostgreSQL: `DROP INDEX` dentro de una transacción que termina en `ROLLBACK`. Como el DDL es
    transaccional, el índice vuelve intacto.
  - MongoDB: `hideIndex`. El índice sigue existiendo, pero el planificador no lo puede usar.
    `unhideIndex` lo devuelve sin reconstruirlo.
- **Instrumentos:**
  - PostgreSQL: `EXPLAIN (ANALYZE, BUFFERS)`.
  - MongoDB: `explain("executionStats")` más el promedio de 5 ejecuciones reales.

  Los datos estaban en memoria (en PostgreSQL todos los *buffers* son `shared hit`), así que
  las diferencias se deben al trabajo que hace cada plan, no a lecturas de disco.

## Resumen

| # | Consulta | Índice | Sin índice | Con índice | Mejora |
|---|---|---|---|---|---|
| Q1 | Informe de ingresos por plan, un mes (RF-35) | `ix_payments_paid_at` | 21,0 ms · 3.151 bloques | 16,4 ms · 2.499 bloques | 1,3× |
| Q2 | Historial de una cuenta (RF-04) | `ix_subs_account_starts` | 4,58 ms · 200.012 filas leídas | 0,025 ms · 10 filas leídas | **183×** |
| Q3 | Historial de un perfil, 20 más recientes (RF-31) | `ix_sessions_profile_started` | 80,0 ms · 108.684 documentos examinados | 0,6 ms · 20 documentos examinados | **133×** |
| Q4 | Informe de consumo por plan y tipo, un mes (RF-36) | `ix_sessions_report` | 55,6 ms · 300.037 documentos (COLLSCAN) | 10,0 ms · 12.740 documentos | **5,6×** |

## PostgreSQL

### Q1. Informe de ingresos por plan (RF-35) — `ix_payments_paid_at`

La consulta es la misma de `RevenueReportRepository`: la vista `v_revenue_by_plan` filtrada por
`paidAt` (marzo de 2024) y agrupada por plan.

| | Sin índice | Con índice |
|---|---|---|
| Acceso a `payments` | `Parallel Seq Scan`: lee las 200.012 filas y descarta 188.202 | `Bitmap Index Scan` sobre `ix_payments_paid_at`, luego `Bitmap Heap Scan` de 994 bloques |
| Bloques leídos de `payments` | 1.667 | 1.015 (13 del índice) |
| Construcción del hash de pagos | 3,42 ms | 1,86 ms |
| Bloques totales | 3.151 | 2.499 |
| Tiempo de ejecución | **21,0 ms** | **16,4 ms** |

**Interpretación.** El índice hace lo que se esperaba en `payments`: en vez de recorrer toda la
tabla, ubica directamente los 11.810 pagos del mes y lee un 39 % menos de bloques de esa tabla. La
mejora total es moderada (22 %) porque la consulta une con `subscriptions`, y el planificador
escoge un *hash join* que recorre las 200.012 suscripciones (1.471 bloques). Ese recorrido es
igual en los dos planes y domina el tiempo.

Con un rango más corto o con más volumen, el planificador pasaría a un *nested loop* que usa la
clave primaria de `subscriptions`, y la ventaja del índice crecería. Para el informe tal como se
usa (meses de datos), el índice reduce el trabajo sobre la tabla que más crece, que es la de
pagos.

### Q2. Historial de una cuenta (RF-04) — `ix_subs_account_starts`

La consulta es la del historial de la cuenta: la vista `v_account_history` para una cuenta,
ordenada por `startsAt DESC`. Se midieron tres escenarios, porque se encontró que
`subscriptions` tiene **dos** índices que empiezan por `accountId`.

| | Sin ningún índice por cuenta | Solo el GiST de `ex_subs_no_overlap` | Con `ix_subs_account_starts` |
|---|---|---|---|
| Acceso a `subscriptions` | `Parallel Seq Scan`: lee 200.012 filas para quedarse con 10 | `Bitmap Index Scan` sobre el GiST | `Index Scan` sobre el B-tree |
| Ordenamiento | `Sort` + `Gather Merge` | `Sort` | **Ninguno**: el índice ya entrega `startsAt DESC` |
| Bloques | 1.527 | 50 | 50 |
| Tiempo de ejecución | **4,58 ms** | **0,049 ms** | **0,025 ms** |

**Interpretación.**
- Sin índice, buscar las 10 suscripciones de una cuenta obliga a leer toda la tabla. El costo
  crece con el número total de suscripciones, aunque la cuenta tenga siempre unas pocas.
- Con el índice, la búsqueda lee solo las filas de esa cuenta: **183 veces más rápida** y con
  30 veces menos bloques. Además, como la segunda columna del índice es `startsAt DESC`, el plan
  no necesita ordenar.
- Hallazgo: el índice GiST que crea la restricción `EXCLUDE` (no traslape de períodos) también
  sirve para buscar por `accountId`, así que sin el B-tree el planificador lo usa. El B-tree sigue
  siendo la mejor opción: es casi el doble de rápido que el GiST y elimina el `Sort`. Esta consulta se ejecuta en
  cada validación de suscripción vigente (al iniciar sesión, al elegir perfil y al reproducir),
  así que vale la pena.

## MongoDB

### Q3. Historial de un perfil (RF-31) — `ix_sessions_profile_started`

La consulta es la de `ViewingSessionRepository.findByProfileIdOrderByStartedAtDesc`:
`find({profileId}).sort({startedAt: -1}).limit(20)`.

| | Sin el índice | Con el índice |
|---|---|---|
| Plan ganador | `LIMIT ← FETCH ← IXSCAN(ix_sessions_report)` | `LIMIT ← FETCH ← IXSCAN(ix_sessions_profile_started)` |
| Claves examinadas | 108.684 | 20 |
| Documentos examinados | 108.684 | 20 |
| Documentos devueltos | 20 | 20 |
| Tiempo (promedio de 5) | **80,0 ms** | **0,6 ms** |

**Interpretación.** Sin el índice correcto, MongoDB usó otro índice, `ix_sessions_report`, solo
porque empieza por `startedAt`: así evita ordenar en memoria. Pero tiene que recorrer las sesiones
de **todos** los perfiles en orden de fecha y descartar las que no son del perfil buscado, hasta
reunir 20. Examinó 108.684 documentos para devolver 20 (más de 5.000 por cada uno útil).

El índice compuesto `{profileId: 1, startedAt: -1}` sigue la regla ESR: primero la igualdad
(`profileId`) y luego el orden (`startedAt`). Con él, MongoDB va directo a las sesiones del perfil
ya ordenadas y se detiene en la número 20: **un documento examinado por cada documento devuelto**
y **133 veces más rápido**.

### Q4. Informe de consumo por plan y tipo de contenido (RF-36) — `ix_sessions_report`

La consulta es la agregación de `ConsumptionReportRepository`: `$match` por rango de `startedAt`
(marzo de 2025), `$group` por plan y tipo, `$project` y `$sort`.

| | Sin el índice | Con el índice |
|---|---|---|
| Plan ganador | `GROUP ← COLLSCAN` | `GROUP ← FETCH ← IXSCAN(ix_sessions_report)` |
| Claves examinadas | 0 | 12.740 |
| Documentos examinados | 300.037 (toda la colección) | 12.740 (solo el mes pedido) |
| Grupos devueltos | 6 | 6 |
| Tiempo (promedio de 5) | **55,6 ms** | **10,0 ms** |

**Interpretación.** Sin índice, el `$match` obliga a leer la colección completa. Con
`ix_sessions_report`, el `$match` (que es la primera etapa, para que la pueda usar el índice) lee
solo el 4,2 % de los documentos, los del rango pedido: **5,6 veces más rápido**. El resultado es
idéntico en los dos casos.

La mejora es menor que en Q3 porque aquí sí hay que leer y agrupar los 12.740 documentos del mes.
El costo depende del tamaño del período consultado, no del tamaño total del historial, que es
justamente lo que se necesita en una colección que solo crece.

## Conclusiones

1. **Cada índice corresponde a una consulta concreta** de la aplicación, y en las cuatro el plan
   de ejecución cambió de recorrer toda la tabla o colección a leer solo lo necesario.
2. **Las mayores mejoras están en las búsquedas por cuenta o por perfil (Q2 y Q3, más de 100×).**
   Son las que se ejecutan en cada interacción del usuario, y sin índice su costo crecería con el
   total de datos de todos los usuarios.
3. **El orden de los campos en los índices compuestos importa.** `{profileId, startedAt}` resuelve
   el filtro y el orden a la vez, mientras que un índice que empieza por la fecha obligó a examinar
   miles de documentos inútiles (Q3). En PostgreSQL, `(accountId, startsAt DESC)` evita el
   ordenamiento (Q2).
4. **En los informes (Q1 y Q4) el índice acota el rango de fechas**, y el costo pasa a depender
   del período consultado y no del historial completo. En Q1 el beneficio está limitado por la
   unión con `subscriptions`, que el planificador resuelve recorriendo la tabla.

Para repetir la medición: `./scripts/evidencias_optimizacion.sh` (necesita los contenedores
arriba; no necesita el backend).
