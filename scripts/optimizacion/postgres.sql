-- =====================================================================
-- Evidencias de optimización en PostgreSQL (lo ejecuta scripts/evidencias_optimizacion.sh).
--
-- 1. Carga volumen sintético: 20.000 cuentas con 10 suscripciones de 30 días cada una
--    (200.000 suscripciones y 200.000 pagos), repartidas entre 2023 y 2025.
-- 2. Mide dos consultas reales de la aplicación, SIN y CON su índice:
--      Q1 informe de ingresos por plan (RF-35)    -> ix_payments_paid_at
--      Q2 historial de una cuenta (RF-04)          -> ix_subs_account_starts
--    "Sin índice" se logra con DROP INDEX (y, en Q2, también quitando la restricción de
--    exclusión, cuyo índice GiST incluye accountId) dentro de una transacción que termina en
--    ROLLBACK: en PostgreSQL el DDL es transaccional, así que todo vuelve intacto.
-- 3. Borra el volumen sintético: la base queda como el seed.
-- =====================================================================
\set ON_ERROR_STOP on
\pset pager off

\echo '=== PostgreSQL: carga de volumen ==='
\timing on

INSERT INTO accounts (fullName, email, passwordHash, createdAt)
SELECT 'Cuenta volumen ' || g,
       'vol' || g || '@volumen.test',
       '$2a$10$biLFCJcnxBFbhJLxUFWb6OYxz93JzqiBqlrc8eT9rACfhLNcDUnve',
       TIMESTAMP '2023-01-01'
FROM generate_series(1, 20000) AS g;

-- Cada cuenta empieza un día distinto del año y encadena 10 períodos de 30 días sin traslape
INSERT INTO subscriptions (accountId, planId, startsAt, endsAt)
SELECT a.accountId,
       1 + (a.accountId + k) % 3,
       TIMESTAMP '2023-01-01' + (a.accountId % 365) * INTERVAL '1 day' + (k - 1) * INTERVAL '30 days',
       TIMESTAMP '2023-01-01' + (a.accountId % 365) * INTERVAL '1 day' + k * INTERVAL '30 days'
FROM accounts a
CROSS JOIN generate_series(1, 10) AS k
WHERE a.email LIKE 'vol%@volumen.test';

INSERT INTO payments (subscriptionId, paidAt, amount, reference)
SELECT s.subscriptionId, s.startsAt, p.price, 'PAY-VOL-' || s.subscriptionId
FROM subscriptions s
JOIN accounts a ON a.accountId = s.accountId
JOIN plans p    ON p.planId = s.planId
WHERE a.email LIKE 'vol%@volumen.test';

ANALYZE accounts;
ANALYZE subscriptions;
ANALYZE payments;
\timing off

\echo ''
\echo '--- Volumen de datos ---'
SELECT (SELECT COUNT(*) FROM accounts)      AS accounts,
       (SELECT COUNT(*) FROM subscriptions) AS subscriptions,
       (SELECT COUNT(*) FROM payments)      AS payments;

SELECT accountId AS cuenta_de_prueba FROM accounts WHERE email = 'vol12345@volumen.test' \gset

-- ---------------------------------------------------------------------
-- Q1. Informe de ingresos por plan de marzo de 2024 (misma consulta que RevenueReportRepository)
-- ---------------------------------------------------------------------
\echo ''
\echo '=== Q1 informe de ingresos (RF-35): SIN ix_payments_paid_at ==='
BEGIN;
DROP INDEX ix_payments_paid_at;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT planId, planName, SUM(amount) AS total, COUNT(*) AS subscriptions
FROM v_revenue_by_plan
WHERE paidAt >= TIMESTAMP '2024-03-01' AND paidAt < TIMESTAMP '2024-04-01'
GROUP BY planId, planName
ORDER BY total DESC;
ROLLBACK;

\echo ''
\echo '=== Q1 informe de ingresos (RF-35): CON ix_payments_paid_at ==='
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT planId, planName, SUM(amount) AS total, COUNT(*) AS subscriptions
FROM v_revenue_by_plan
WHERE paidAt >= TIMESTAMP '2024-03-01' AND paidAt < TIMESTAMP '2024-04-01'
GROUP BY planId, planName
ORDER BY total DESC;

\echo ''
\echo '--- Q1 resultado ---'
SELECT planId, planName, SUM(amount) AS total, COUNT(*) AS subscriptions
FROM v_revenue_by_plan
WHERE paidAt >= TIMESTAMP '2024-03-01' AND paidAt < TIMESTAMP '2024-04-01'
GROUP BY planId, planName
ORDER BY total DESC;

-- ---------------------------------------------------------------------
-- Q2. Historial de suscripciones y pagos de una cuenta (misma consulta que el RF-04)
-- ---------------------------------------------------------------------
\echo ''
\echo '=== Q2 historial de una cuenta (RF-04): SIN ningún índice por cuenta ==='
\echo '(se quitan ix_subs_account_starts y también ex_subs_no_overlap, cuyo índice GiST incluye accountId)'
BEGIN;
DROP INDEX ix_subs_account_starts;
ALTER TABLE subscriptions DROP CONSTRAINT ex_subs_no_overlap;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT * FROM v_account_history WHERE accountId = :cuenta_de_prueba ORDER BY startsAt DESC;
ROLLBACK;

\echo ''
\echo '=== Q2 historial de una cuenta (RF-04): SIN ix_subs_account_starts (queda el GiST de ex_subs_no_overlap) ==='
BEGIN;
DROP INDEX ix_subs_account_starts;
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT * FROM v_account_history WHERE accountId = :cuenta_de_prueba ORDER BY startsAt DESC;
ROLLBACK;

\echo ''
\echo '=== Q2 historial de una cuenta (RF-04): CON ix_subs_account_starts ==='
EXPLAIN (ANALYZE, BUFFERS, COSTS OFF)
SELECT * FROM v_account_history WHERE accountId = :cuenta_de_prueba ORDER BY startsAt DESC;

-- ---------------------------------------------------------------------
-- Limpieza: la base vuelve a tener solo los datos del seed
-- ---------------------------------------------------------------------
\echo ''
\echo '=== Limpieza del volumen sintético ==='
DELETE FROM payments
WHERE subscriptionId IN (SELECT s.subscriptionId FROM subscriptions s
                         JOIN accounts a ON a.accountId = s.accountId
                         WHERE a.email LIKE 'vol%@volumen.test');
DELETE FROM subscriptions
WHERE accountId IN (SELECT accountId FROM accounts WHERE email LIKE 'vol%@volumen.test');
DELETE FROM accounts WHERE email LIKE 'vol%@volumen.test';
ANALYZE accounts;
ANALYZE subscriptions;
ANALYZE payments;
SELECT (SELECT COUNT(*) FROM accounts) AS accounts, (SELECT COUNT(*) FROM payments) AS payments;
