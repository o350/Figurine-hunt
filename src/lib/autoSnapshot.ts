import { priceToPln, sanitizeExternalUrl } from './liveMarket';
import type { CurrencyCode, LiveListing, PriceSnapshot } from './types';

export const AUTO_SNAPSHOT_ID_PREFIX = 'auto:';

export function isAutoSnapshot(snapshot: Pick<PriceSnapshot, 'id'>): boolean {
  return snapshot.id.startsWith(AUTO_SNAPSHOT_ID_PREFIX);
}

export function buildAutoSnapshotId(date: string, figureId: string, storeId: string): string {
  return `${AUTO_SNAPSHOT_ID_PREFIX}${date}:${figureId}:${storeId}`;
}

/**
 * Selects the single lowest PLN-equivalent IN-STOCK listing per connected store
 * for a given figure and UTC date. Sold-out reference listings are excluded so
 * unavailable prices do not distort medians or forecasts.
 */
export function pickDailySnapshotCandidates(
  listings: LiveListing[],
  figureId: string,
  date: string,
  rates: Record<CurrencyCode, number>,
  nowIso = new Date().toISOString(),
): PriceSnapshot[] {
  const bestByStore = new Map<string, { listing: LiveListing; pricePln: number }>();

  for (const item of listings) {
    if (!item.inStock) continue;
    if (!Number.isFinite(item.price) || item.price <= 0) continue;
    const pricePln = priceToPln(item.price, item.currency, rates);
    if (pricePln <= 0) continue;

    const existing = bestByStore.get(item.storeId);
    if (!existing || pricePln < existing.pricePln) {
      bestByStore.set(item.storeId, { listing: item, pricePln });
    }
  }

  const jpyRate = rates.JPY > 0 ? rates.JPY : 0.0258;
  const out: PriceSnapshot[] = [];

  for (const [storeId, { listing, pricePln }] of bestByStore.entries()) {
    const priceJpy =
      listing.currency === 'JPY'
        ? Math.round(listing.price)
        : Math.round(pricePln / jpyRate);

    if (!Number.isFinite(priceJpy) || priceJpy <= 0) continue;

    const noteParts = [`Auto daily snapshot`, listing.variantLabel];
    if (listing.isReissue) noteParts.push('Reissue');
    if (listing.isPreOrder) noteParts.push('Pre-order');

    out.push({
      id: buildAutoSnapshotId(date, figureId, storeId),
      figureId,
      date,
      price: listing.price,
      currency: listing.currency,
      priceJpy,
      source: listing.storeName,
      condition: listing.condition,
      notes: noteParts.join(' · ').slice(0, 240),
      url: sanitizeExternalUrl(listing.url),
      isBaseline: false,
      isSample: false,
      createdAt: nowIso,
    });
  }

  return out;
}

/**
 * Merges auto-captured daily snapshots into existing history without creating
 * duplicates for the same (date, figureId, store) and without touching manual
 * user entries or sample entries.
 */
export function mergeDailySnapshots(
  existing: PriceSnapshot[],
  incoming: PriceSnapshot[],
): { next: PriceSnapshot[]; addedCount: number } {
  const existingAutoKeys = new Set<string>();
  const existingIds = new Set<string>();

  for (const snap of existing) {
    existingIds.add(snap.id);
    if (isAutoSnapshot(snap)) {
      existingAutoKeys.add(`${snap.date}|${snap.figureId}|${snap.source}`);
    }
  }

  const toAdd: PriceSnapshot[] = [];
  for (const candidate of incoming) {
    const key = `${candidate.date}|${candidate.figureId}|${candidate.source}`;
    if (existingIds.has(candidate.id) || existingAutoKeys.has(key)) {
      continue;
    }
    existingIds.add(candidate.id);
    existingAutoKeys.add(key);
    toAdd.push(candidate);
  }

  if (toAdd.length === 0) {
    return { next: existing, addedCount: 0 };
  }

  const next = [...toAdd, ...existing].sort((a, b) => {
    const dateDiff = b.date.localeCompare(a.date);
    if (dateDiff !== 0) return dateDiff;
    return b.createdAt.localeCompare(a.createdAt);
  });

  return { next, addedCount: toAdd.length };
}

export function hasAutoSnapshotForDate(
  snapshots: PriceSnapshot[],
  date: string,
  figureIds: string[],
): boolean {
  if (figureIds.length === 0) return true;
  const covered = new Set(
    snapshots
      .filter((s) => s.date === date && isAutoSnapshot(s))
      .map((s) => s.figureId),
  );
  return figureIds.every((id) => covered.has(id));
}
