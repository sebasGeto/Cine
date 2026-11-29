// =====================================================================
// Evidencias de optimización en MongoDB (lo ejecuta scripts/evidencias_optimizacion.sh).
//
// 1. Carga volumen sintético en viewingSessions: 5.000 perfiles con 60 sesiones cada uno
//    (300.000 documentos) repartidos entre 2024 y 2025, sobre los contenidos reales del catálogo.
// 2. Mide dos consultas reales de la aplicación, SIN y CON su índice:
//      Q3 historial de un perfil (RF-31)            -> ix_sessions_profile_started
//      Q4 informe de consumo por plan y tipo (RF-36) -> ix_sessions_report
//    "Sin índice" se logra con hideIndex: el índice sigue existiendo, pero el planificador
//    no lo puede usar. unhideIndex lo devuelve sin reconstruirlo.
// 3. Borra el volumen sintético: la colección vuelve a tener solo las sesiones del seed.
// =====================================================================
const appDb = db.getSiblingDB(process.env.MONGO_DB || 'cineconecta');
const sessions = appDb.viewingSessions;
const FIRST_PROFILE = 100001;
const PROFILES = 5000;
const PER_PROFILE = 60;

// --- Carga de volumen ------------------------------------------------
print(`MongoDB: ${appDb.version()}`);
print('');
print('=== MongoDB: carga de volumen ===');
const contents = appDb.contents.find({ type: { $ne: 'series' } }, { type: 1, durationSec: 1 }).toArray();
const from = new Date('2024-01-01T00:00:00Z').getTime();
const span = 730 * 24 * 3600 * 1000;
let t0 = Date.now();
let batch = [];
for (let p = 0; p < PROFILES; p++) {
  for (let i = 0; i < PER_PROFILE; i++) {
    const n = p * PER_PROFILE + i;
    const c = contents[n % contents.length];
    const started = new Date(from + ((n * 7919) % 1000003) / 1000003 * span);
    const watched = Math.floor((n * 37) % c.durationSec);
    batch.push({
      accountId: NumberInt(FIRST_PROFILE + p), profileId: NumberInt(FIRST_PROFILE + p),
      subscriptionId: NumberInt(900000 + p), planId: NumberInt(1 + (p % 3)),
      contentId: c._id, contentType: c.type, durationSec: c.durationSec,
      startedAt: started, endedAt: new Date(started.getTime() + watched * 1000), status: 'closed',
      watchedSec: watched, lastPositionSec: watched, completed: watched >= 0.9 * c.durationSec,
      lastActionAt: new Date(started.getTime() + watched * 1000),
    });
    if (batch.length === 20000) { sessions.insertMany(batch, { ordered: false }); batch = []; }
  }
}
if (batch.length) sessions.insertMany(batch, { ordered: false });
print(`Insertados ${PROFILES * PER_PROFILE} documentos en ${Date.now() - t0} ms`);
print('');
print('--- Volumen de datos ---');
print(`viewingSessions: ${sessions.countDocuments()} documentos`);

// --- Utilidades para leer el explain ---------------------------------
function findKey(node, key) {
  if (!node || typeof node !== 'object') return undefined;
  if (key in node) return node[key];
  for (const v of Object.values(node)) {
    const found = findKey(v, key);
    if (found !== undefined) return found;
  }
  return undefined;
}
function stages(plan, out = []) {
  if (!plan || typeof plan !== 'object') return out;
  if (plan.stage) out.push(plan.indexName ? `${plan.stage}(${plan.indexName})` : plan.stage);
  if (plan.inputStage) stages(plan.inputStage, out);
  (plan.inputStages || []).forEach((s) => stages(s, out));
  if (plan.queryPlan) stages(plan.queryPlan, out);
  return out;
}
function report(title, explain, run) {
  const stats = findKey(explain, 'executionStats') || {};
  const winning = findKey(explain, 'winningPlan');
  const times = [];
  for (let i = 0; i < 5; i++) { const s = Date.now(); run(); times.push(Date.now() - s); }
  print(`\n=== ${title} ===`);
  print(`Plan ganador:        ${stages(winning).join(' <- ')}`);
  print(`Documentos devueltos: ${stats.nReturned}`);
  print(`Claves de índice examinadas:   ${stats.totalKeysExamined}`);
  print(`Documentos examinados:         ${stats.totalDocsExamined}`);
  print(`executionTimeMillis (explain): ${stats.executionTimeMillis}`);
  print(`Tiempo medido, 5 ejecuciones (ms): ${times.join(', ')} -> promedio ${(times.reduce((a, b) => a + b) / 5).toFixed(1)}`);
}

// --- Q3. Historial de un perfil (ViewingSessionRepository.findByProfileIdOrderByStartedAtDesc)
const profile = NumberInt(FIRST_PROFILE + 1234);
const history = () => sessions.find({ profileId: profile }).sort({ startedAt: -1 }).limit(20).toArray();
const historyExplain = () => sessions.find({ profileId: profile }).sort({ startedAt: -1 }).limit(20).explain('executionStats');

// --- Q4. Informe de consumo de marzo de 2025 (ConsumptionReportRepository)
const pipeline = [
  { $match: { startedAt: { $gte: new Date('2025-03-01T00:00:00Z'), $lt: new Date('2025-04-01T00:00:00Z') } } },
  { $group: { _id: { planId: '$planId', contentType: '$contentType' }, watchedSec: { $sum: '$watchedSec' }, profiles: { $addToSet: '$profileId' } } },
  { $project: { _id: 0, planId: '$_id.planId', contentType: '$_id.contentType', minutes: { $round: [{ $divide: ['$watchedSec', 60] }, 1] }, profiles: { $size: '$profiles' } } },
  { $sort: { planId: 1, contentType: 1 } },
];
const consumption = () => sessions.aggregate(pipeline).toArray();
const consumptionExplain = () => sessions.explain('executionStats').aggregate(pipeline);

try {
  sessions.hideIndex('ix_sessions_profile_started');
  report('Q3 historial de un perfil (RF-31): SIN ix_sessions_profile_started', historyExplain(), history);
  sessions.unhideIndex('ix_sessions_profile_started');
  report('Q3 historial de un perfil (RF-31): CON ix_sessions_profile_started', historyExplain(), history);

  sessions.hideIndex('ix_sessions_report');
  report('Q4 informe de consumo (RF-36): SIN ix_sessions_report', consumptionExplain(), consumption);
  sessions.unhideIndex('ix_sessions_report');
  report('Q4 informe de consumo (RF-36): CON ix_sessions_report', consumptionExplain(), consumption);
  print('\n--- Q4 resultado ---');
  consumption().forEach((r) => print(JSON.stringify(r)));
} finally {
  // Pase lo que pase, los índices quedan visibles y el volumen se borra
  sessions.unhideIndex('ix_sessions_profile_started');
  sessions.unhideIndex('ix_sessions_report');
  print('\n=== Limpieza del volumen sintético ===');
  const removed = sessions.deleteMany({ profileId: { $gte: FIRST_PROFILE } }).deletedCount;
  print(`Borrados ${removed} documentos; quedan ${sessions.countDocuments()} sesiones del seed`);
}
