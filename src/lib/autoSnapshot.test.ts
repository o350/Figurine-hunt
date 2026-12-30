import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAutoSnapshotId,
  isAutoSnapshot,
  mergeDailySnapshots,
  pickDailySnapshotCandidates,
} from './autoSnapshot';
import { computeSnapshotStats } from './forecast';
import type { LiveListing, PriceSnapshot } from './types';

const TEST_RATES = {
  JPY: 0.025,
  EUR: 4.3,
  USD: 4.0,
  GBP: 5.0,
  CNY: 0.55,
};

function makeListing(overrides: Partial<LiveListing>): LiveListing {
  return {
    id: 'solaris:ca-calra:1',
    storeId: 'solaris',
    storeName: 'Solaris Japan',
    region: 'JP',
    title: 'Ca Calra',
    variantLabel: 'Brand New',
    condition: 'Sealed (Mint)',
    price: 150,
    currency: 'USD',
    inStock: true,
    url: 'https://solarisjapan.com/products/ca-calra',
    isPreOrder: false,
    isReissue: true,
    ...overrides,
  };
}

test('pickDailySnapshotCandidates picks lowest in-stock PLN offer per store and ignores sold-out', () => {
  const listings: LiveListing[] = [
    makeListing({ id: 'sol:1', variantLabel: 'Brand New', price: 165, inStock: true }),
    makeListing({ id: 'sol:2', variantLabel: 'Early Bird', price: 140, inStock: true }),
    makeListing({ id: 'sol:3', variantLabel: 'Pre Owned', price: 100, inStock: false }),
    makeListing({
      id: 'nin:1',
      storeId: 'ninoma',
      storeName: 'Ninoma',
      currency: 'JPY',
      price: 22880,
      inStock: true,
      url: 'https://ninoma.com/products/ca-calra',
    }),
    makeListing({
      id: 'ex:1',
      storeId: 'exfigure',
      storeName: 'ExFigure',
      currency: 'USD',
      price: 130,
      inStock: false,
      url: 'https://www.exfigure.com/products/ca-calra',
    }),
  ];

  const picked = pickDailySnapshotCandidates(
    listings,
    'hdge-12-calra',
    '2026-12-30',
    TEST_RATES,
    '2026-12-30T02:00:00Z',
  );

  assert.equal(picked.length, 2);

  const solaris = picked.find((s) => s.source === 'Solaris Japan');
  assert.ok(solaris);
  assert.equal(solaris.id, buildAutoSnapshotId('2026-12-30', 'hdge-12-calra', 'solaris'));
  assert.equal(solaris.price, 140);
  assert.equal(solaris.priceJpy, 22400); // (140 * 4.0) / 0.025
  assert.equal(solaris.isBaseline, false);
  assert.equal(solaris.isSample, false);
  assert.equal(isAutoSnapshot(solaris), true);

  const ninoma = picked.find((s) => s.source === 'Ninoma');
  assert.ok(ninoma);
  assert.equal(ninoma.priceJpy, 22880);

  // Real auto-snapshots must feed computeSnapshotStats (unlike sample entries)
  const stats = computeSnapshotStats(picked);
  assert.equal(stats.count, 2);
  assert.equal(stats.medianJpy, 22640);
});

test('mergeDailySnapshots deduplicates same-day captures while preserving manual entries and adding next day', () => {
  const manual: PriceSnapshot = {
    id: 'manual-1',
    figureId: 'hdge-12-calra',
    date: '2026-12-30',
    price: 25000,
    currency: 'JPY',
    priceJpy: 25000,
    source: 'Solaris Japan',
    condition: 'Sealed (Mint)',
    notes: 'Manual observation',
    isBaseline: false,
    isSample: false,
    createdAt: '2026-12-30T01:00:00Z',
  };

  const day1 = pickDailySnapshotCandidates(
    [makeListing({ price: 140 })],
    'hdge-12-calra',
    '2026-12-30',
    TEST_RATES,
    '2026-12-30T02:00:00Z',
  );

  const firstMerge = mergeDailySnapshots([manual], day1);
  assert.equal(firstMerge.addedCount, 1);
  assert.equal(firstMerge.next.length, 2);

  // Running again on same UTC date produces zero duplicates
  const duplicateMerge = mergeDailySnapshots(firstMerge.next, day1);
  assert.equal(duplicateMerge.addedCount, 0);
  assert.equal(duplicateMerge.next.length, 2);

  // Running on the following UTC day adds the new daily observation
  const day2 = pickDailySnapshotCandidates(
    [makeListing({ price: 145 })],
    'hdge-12-calra',
    '2026-12-31',
    TEST_RATES,
    '2026-12-31T02:00:00Z',
  );
  const nextDayMerge = mergeDailySnapshots(duplicateMerge.next, day2);
  assert.equal(nextDayMerge.addedCount, 1);
  assert.equal(nextDayMerge.next.length, 3);
  assert.equal(nextDayMerge.next[0]?.date, '2026-12-31');
});
