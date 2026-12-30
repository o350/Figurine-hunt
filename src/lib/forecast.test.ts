import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessPriceAnomaly,
  buildReissueForecast,
  computeMedian,
  computeSnapshotStats,
  snapshotsToCsv,
} from './forecast';
import { FIGURE_CATALOG, SEED_SNAPSHOTS } from '../data/catalog';

test('computeMedian handles odd and even arrays cleanly', () => {
  assert.equal(computeMedian([]), 0);
  assert.equal(computeMedian([30000, 10000, 20000]), 20000);
  assert.equal(computeMedian([10000, 20000, 30000, 40000]), 25000);
});

test('computeSnapshotStats computes min, max, median, latest, and drift', () => {
  const sample = SEED_SNAPSHOTS.filter((s) => s.figureId === 'hdge-12-calra');
  const stats = computeSnapshotStats(sample);
  assert.equal(stats.count, sample.length);
  assert.ok(stats.minJpy <= stats.medianJpy && stats.medianJpy <= stats.maxJpy);
  assert.equal(stats.latestJpy, 25900);
});

test('buildReissueForecast reflects scheduled July 2027 reissue shock for Ca Calra', () => {
  const figure = FIGURE_CATALOG.find((f) => f.id === 'hdge-12-calra')!;
  const points = buildReissueForecast(figure, SEED_SNAPSHOTS, { horizonMonths: 12 }, '2026-12');
  const reissuePt = points.find((p) => p.date === '2027-07');
  assert.ok(reissuePt, 'Expected 2027-07 reissue point in forecast');
  assert.equal(reissuePt.eventLabel, '2nd Reissue (Scheduled)');
  // Reissue should keep projection close to MSRP (~22,880–25,500 JPY), not runaway high
  assert.ok(reissuePt.projectedJpy <= figure.msrpJpy * 1.15);
  assert.ok(reissuePt.lowJpy <= reissuePt.projectedJpy && reissuePt.projectedJpy <= reissuePt.highJpy);
});

test('assessPriceAnomaly flags suspiciously low bootleg pricing', () => {
  assert.equal(assessPriceAnomaly(5000, 28000).status, 'suspicious');
  assert.equal(assessPriceAnomaly(18000, 28000).status, 'caution');
  assert.equal(assessPriceAnomaly(26500, 28000).status, 'normal');
});

test('snapshotsToCsv properly escapes commas and quotes', () => {
  const csv = snapshotsToCsv([
    {
      id: 't1',
      figureId: 'hdge-12-calra',
      date: '2026-12-01',
      price: 25000,
      currency: 'JPY',
      priceJpy: 25000,
      source: 'Mercari JP',
      condition: 'Sealed (Mint)',
      notes: 'Grade "A", minor corner wear',
      isBaseline: false,
      createdAt: '2026-12-01T00:00:00Z',
    },
  ]);
  assert.ok(csv.includes('"Grade ""A"", minor corner wear"'));
});

test('snapshotsToCsv neutralizes spreadsheet formula prefixes in text cells', () => {
  const csv = snapshotsToCsv([
    {
      id: 't2',
      figureId: 'hdge-12-calra',
      date: '2026-12-01',
      price: 25000,
      currency: 'JPY',
      priceJpy: 25000,
      source: 'Mercari JP',
      condition: 'Sealed (Mint)',
      notes: '=SUM(A1:A2)',
      url: 'https://example.com/item',
      isBaseline: false,
      createdAt: '2026-12-01T00:00:00Z',
    },
  ]);
  assert.ok(csv.includes("'=SUM(A1:A2)"));
  assert.ok(csv.includes(',25000,'));
});
