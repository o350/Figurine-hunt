import type {
  CurrencyCode,
  FxRatesResponse,
  ItemCondition,
  MarketLookupResult,
  PhotoInspectionResult,
  PriceSnapshot,
  SnapshotSource,
} from './types';

export async function fetchFxRates(refresh = false): Promise<FxRatesResponse> {
  const res = await fetch(`/api/fx-rates${refresh ? '?refresh=1' : ''}`);
  if (!res.ok) {
    throw new Error('Could not load exchange rates.');
  }
  return (await res.json()) as FxRatesResponse;
}

export async function fetchSnapshots(): Promise<PriceSnapshot[]> {
  const res = await fetch('/api/snapshots');
  if (!res.ok) {
    throw new Error('Could not load price snapshots.');
  }
  const data = (await res.json()) as { snapshots: PriceSnapshot[] };
  return data.snapshots;
}

export interface CreateSnapshotPayload {
  figureId: string;
  date: string;
  price: number;
  currency: CurrencyCode;
  source: SnapshotSource;
  condition: ItemCondition;
  notes: string;
  url?: string;
}

export async function createSnapshot(payload: CreateSnapshotPayload): Promise<PriceSnapshot> {
  const res = await fetch('/api/snapshots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { snapshot?: PriceSnapshot; error?: string };
  if (!res.ok || !data.snapshot) {
    throw new Error(data.error ?? 'Could not save snapshot.');
  }
  return data.snapshot;
}

export async function deleteSnapshot(id: string): Promise<void> {
  const res = await fetch(`/api/snapshots/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? 'Could not delete snapshot.');
  }
}

export async function resetSnapshots(): Promise<PriceSnapshot[]> {
  const res = await fetch('/api/snapshots/reset', { method: 'POST' });
  if (!res.ok) {
    throw new Error('Could not reset reference snapshots.');
  }
  const data = (await res.json()) as { snapshots: PriceSnapshot[] };
  return data.snapshots;
}

export async function runMarketLookup(figureId: string): Promise<MarketLookupResult> {
  const res = await fetch('/api/market-lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ figureId }),
  });
  const data = (await res.json()) as Partial<MarketLookupResult> & { error?: string };
  if (!res.ok || !data.summary) {
    throw new Error(data.error ?? 'Live market lookup failed.');
  }
  return data as MarketLookupResult;
}

export async function runPhotoInspection(
  figureId: string,
  mimeType: string,
  imageBase64: string,
): Promise<PhotoInspectionResult> {
  const res = await fetch('/api/inspect-photo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ figureId, mimeType, imageBase64 }),
  });
  const data = (await res.json()) as { result?: PhotoInspectionResult; error?: string };
  if (!res.ok || !data.result) {
    throw new Error(data.error ?? 'Listing photo inspection failed.');
  }
  return data.result;
}

export async function fetchLiveListings(
  figureId: string,
  refresh = false,
): Promise<import('./types').LiveMarketResponse> {
  const params = new URLSearchParams({ figureId });
  if (refresh) params.set('refresh', '1');
  const res = await fetch(`/api/live-listings?${params.toString()}`);
  const data = (await res.json()) as Partial<import('./types').LiveMarketResponse> & { error?: string };
  if (!res.ok || !Array.isArray(data.listings) || !Array.isArray(data.sources)) {
    throw new Error(data.error ?? 'Could not fetch live store feeds.');
  }
  return data as import('./types').LiveMarketResponse;
}

