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

export class StorageLockedError extends Error {
  readonly storageLocked = true;
  constructor(message: string) {
    super(message);
    this.name = 'StorageLockedError';
  }
}

export async function fetchSnapshots(): Promise<PriceSnapshot[]> {
  const res = await fetch('/api/snapshots');
  const data = (await res.json().catch(() => ({}))) as {
    snapshots?: PriceSnapshot[];
    error?: string;
    storageLocked?: boolean;
  };
  if (!res.ok) {
    const msg = data.error ?? 'Could not load price snapshots.';
    throw data.storageLocked ? new StorageLockedError(msg) : new Error(msg);
  }
  return Array.isArray(data.snapshots) ? data.snapshots : [];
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
  const data = (await res.json().catch(() => ({}))) as {
    snapshot?: PriceSnapshot;
    error?: string;
    storageLocked?: boolean;
  };
  if (!res.ok || !data.snapshot) {
    const msg = data.error ?? 'Could not save snapshot.';
    throw data.storageLocked ? new StorageLockedError(msg) : new Error(msg);
  }
  return data.snapshot;
}

export async function deleteSnapshot(id: string): Promise<void> {
  const res = await fetch(`/api/snapshots/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; storageLocked?: boolean };
    const msg = data.error ?? 'Could not delete snapshot.';
    throw data.storageLocked ? new StorageLockedError(msg) : new Error(msg);
  }
}

export async function resetSnapshots(): Promise<PriceSnapshot[]> {
  const res = await fetch('/api/snapshots/reset', { method: 'POST' });
  const data = (await res.json().catch(() => ({}))) as {
    snapshots?: PriceSnapshot[];
    error?: string;
    storageLocked?: boolean;
  };
  if (!res.ok) {
    const msg = data.error ?? 'Could not reset sample snapshots.';
    throw data.storageLocked ? new StorageLockedError(msg) : new Error(msg);
  }
  return Array.isArray(data.snapshots) ? data.snapshots : [];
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

export async function fetchAutoSnapshotStatus(): Promise<import('./types').AutoSnapshotStatus> {
  const res = await fetch('/api/auto-snapshots/status');
  const data = (await res.json().catch(() => ({}))) as {
    status?: import('./types').AutoSnapshotStatus;
    error?: string;
  };
  if (!res.ok || !data.status) {
    throw new Error(data.error ?? 'Could not load daily auto-snapshot status.');
  }
  return data.status;
}

export async function runDailyAutoSnapshots(): Promise<{
  addedCount: number;
  skippedAlreadyComplete: boolean;
  status: import('./types').AutoSnapshotStatus;
  snapshots: PriceSnapshot[];
}> {
  const res = await fetch('/api/auto-snapshots/run', { method: 'POST' });
  const data = (await res.json().catch(() => ({}))) as {
    addedCount?: number;
    skippedAlreadyComplete?: boolean;
    status?: import('./types').AutoSnapshotStatus;
    snapshots?: PriceSnapshot[];
    error?: string;
    storageLocked?: boolean;
  };
  if (!res.ok || !data.status || !Array.isArray(data.snapshots)) {
    const msg = data.error ?? 'Could not run daily snapshot capture.';
    throw data.storageLocked ? new StorageLockedError(msg) : new Error(msg);
  }
  return {
    addedCount: Number(data.addedCount ?? 0),
    skippedAlreadyComplete: Boolean(data.skippedAlreadyComplete),
    status: data.status,
    snapshots: data.snapshots,
  };
}


