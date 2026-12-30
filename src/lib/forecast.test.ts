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

test('computeSnapshotStats excludes sample baseline rows and computes stats from real entries', () => {
  const sample = SEED_SNAPSHOTS.filter((s) => s.figureId === 'hdge-12-calra');
  const emptyStats = computeSnapshotStats(sample);
  assert.equal(emptyStats.count, 0);
  assert.equal(emptyStats.medianJpy, 0);

  const real = sample.map((s) => ({ ...s, isBaseline: false, isSample: false }));
  const stats = computeSnapshotStats(real);
  assert.equal(stats.count, real.length);
  assert.ok(stats.minJpy <= stats.medianJpy && stats.medianJpy <= stats.maxJpy);
  assert.equal(stats.latestJpy, 25900);
});

test('same-day multi-store auto-snapshots use daily/monthly medians without artificial jumps', () => {
  const figure = FIGURE_CATALOG.find((f) => f.id === 'hdge-12-calra')!;
  const sameDay = [22783, 22880, 28163, 38888].map((priceJpy, i) => ({
    id: `auto:2026-12-30:hdge-12-calra:store-${i}`,
    figureId: figure.id,
    date: '2026-12-30',
    price: priceJpy,
    currency: 'JPY' as const,
    priceJpy,
    source: 'Solaris Japan' as const,
    condition: 'Sealed (Mint)' as const,
    notes: 'Auto daily snapshot',
    isBaseline: false,
    isSample: false,
    createdAt: '2026-12-30T02:00:00Z',
  }));

  const stats = computeSnapshotStats(sameDay);
  assert.equal(stats.medianJpy, 25522);
  assert.equal(stats.latestJpy, 25522);
  assert.equal(stats.changePctFromFirst, 0);

  const forecast = buildReissueForecast(figure, sameDay, { horizonMonths: 6 }, '2026-12');
  const dec = forecast.find((p) => p.date === '2026-12');
  const jan = forecast.find((p) => p.date === '2027-01');
  assert.ok(dec && jan);
  assert.equal(dec.actualMedianJpy, 25522);
  assert.ok(
    Math.abs(jan.projectedJpy - dec.actualMedianJpy) / dec.actualMedianJpy < 0.03,
    `Expected smooth continuation from Dec median (${dec.actualMedianJpy}) to Jan (${jan.projectedJpy})`,
  );
});

test('buildReissueForecast excludes sample baseline rows and reflects scheduled July 2027 reissue shock', () => {
  const figure = FIGURE_CATALOG.find((f) => f.id === 'hdge-12-calra')!;
  const pointsFromSamplesOnly = buildReissueForecast(figure, SEED_SNAPSHOTS, { horizonMonths: 12 }, '2026-12');
  assert.equal(
    pointsFromSamplesOnly.filter((p) => typeof p.actualMedianJpy === 'number').length,
    0,
    'Sample entries must not appear as observed historical medians',
  );
  const reissuePt = pointsFromSamplesOnly.find((p) => p.date === '2027-07');
  assert.ok(reissuePt, 'Expected 2027-07 reissue point in forecast');
  assert.equal(reissuePt.eventLabel, '2nd Reissue (Scheduled)');
  assert.ok(reissuePt.projectedJpy <= figure.msrpJpy * 1.15);
  assert.ok(reissuePt.lowJpy <= reissuePt.projectedJpy && reissuePt.projectedJpy <= reissuePt.highJpy);

  const realHistory = SEED_SNAPSHOTS.filter((s) => s.figureId === 'hdge-12-calra').map((s) => ({
    ...s,
    isBaseline: false,
    isSample: false,
  }));
  const pointsWithReal = buildReissueForecast(figure, realHistory, { horizonMonths: 12 }, '2026-12');
  assert.ok(pointsWithReal.some((p) => typeof p.actualMedianJpy === 'number'));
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
