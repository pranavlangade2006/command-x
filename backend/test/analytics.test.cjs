const assert = require('node:assert/strict');
const { test } = require('node:test');
const { metrics, activeMs } = require('../dist/analytics/metrics.cjs');
const { ReflectionService } = require('../dist/analytics/reflection.service.cjs');

test('response time, median, participation and confidence bands use only observed values', () => {
  const rows = [0, 25, 50, 75, 100, null].map((confidence, i) =>
    ({ userId: String(i % 2), confidence, elapsedMs: [100, 150, 800, 900, null, null][i] }));
  const stats = metrics(3, rows, 1000, ['DELIVERED', 'MISSING', 'DELIVERED'], ['SIM_REPORT', 'SIM_REPORT']);
  assert.equal(stats.averageMs, 488);
  assert.equal(stats.medianMs, 475);
  assert.equal(stats.samples, 4);
  assert.equal(stats.participation, 66.7);
  assert.deepEqual(stats.confidence.map(b => b.count), [1, 1, 1, 2, 1]);
  assert.deepEqual(stats.deliveries, { DELIVERED: 2, MISSING: 1 });
  assert.equal(stats.simulationTypes.SIM_REPORT, 2);
});

test('missing historical values stay unavailable and empty rosters have no percentage', () => {
  const empty = metrics(0, [], null, [], []);
  assert.equal(empty.medianMs, null);
  assert.equal(empty.averageMs, null);
  assert.equal(empty.participation, null);
  assert.equal(activeMs({ startedAt: null, endedAt: null }, []), null);
  assert.equal(metrics(2, [], null, [], []).participation, 0);
  assert.equal(new ReflectionService().analyze([{ id: 'a', rationale: null }]).method, 'empty');
});

test('active duration uses the frozen clock or reconstructs legacy pauses, including completion on pause', () => {
  const legacy = { startedAt: new Date(0), endedAt: new Date(10000) };
  const events = [{ type: 'PAUSED', occurredAt: new Date(1000) }, { type: 'RESUMED', occurredAt: new Date(3000) },
    { type: 'PAUSED', occurredAt: new Date(5000) }];
  assert.equal(activeMs(legacy, events), 3000);
  assert.equal(activeMs(legacy, events.slice(1)), null);
  assert.equal(activeMs({ ...legacy, durationSeconds: 20, remainingMs: 13000 }, events), 7000);
});

test('impossible clock values and overlapping legacy pause intervals stay unavailable', () => {
  assert.equal(activeMs({ durationSeconds: 20, remainingMs: 21000 }, []), null);
  const legacy = { startedAt: new Date(0), endedAt: new Date(10000) };
  const events = [2000, 5000, 4000, 6000].map((ms, i) => ({
    type: i % 2 ? 'RESUMED' : 'PAUSED', occurredAt: new Date(ms),
  }));
  assert.equal(activeMs(legacy, events), null);
});

test('extractive reflection links exact original sentences, explicit uncertainty and repeated gap terms', () => {
  const service = new ReflectionService();
  const inputs = [{ id: 'a', rationale: 'I was unsure about the date. The opening time was missing.' },
    { id: 'b', rationale: 'The opening time was not provided. I was not unsure about the date.' }];
  const result = service.analyze(inputs);
  assert.deepEqual(result, service.analyze(inputs));
  assert.equal(result.method, 'extractive');
  assert.equal(result.uncertainties.length, 1);
  assert.equal(result.uncertainties[0].text, 'I was unsure about the date.');
  assert.deepEqual(result.gaps.find(t => t.term === 'opening').decisionIds, ['a', 'b']);
  assert.ok(result.keywords.length > 0 && result.questions.length > 0 && result.summary.length > 0);
  for (const q of result.summary) assert.ok(inputs.find(i => i.id === q.decisionId).rationale.includes(q.text));
});

test('local text analysis failure falls back to deterministic referenced excerpts', () => {
  const service = new ReflectionService();
  service.extract = () => { throw new Error('unavailable'); };
  const inputs = [{ id: 'a', rationale: 'Museum notes.' }];
  const result = service.analyze(inputs);
  assert.equal(result.method, 'fallback');
  assert.deepEqual(result.summary, [{ decisionId: 'a', text: 'Museum notes.' }]);
  assert.deepEqual(result, service.analyze(inputs));
});
