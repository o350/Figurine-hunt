import { useMemo, useState, type FormEvent } from 'react';
import {
  Clock,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { isAutoSnapshot } from '../lib/autoSnapshot';
import {
  computeSnapshotStats,
  isSampleSnapshot,
  snapshotsToCsv,
} from '../lib/forecast';
import {
  createSnapshot,
  deleteSnapshot,
  resetSnapshots,
  runMarketLookup,
  StorageLockedError,
} from '../lib/api';
import { formatCurrency, formatJpy, formatPln } from '../lib/format';
import type {
  AutoSnapshotStatus,
  CurrencyCode,
  FigureSpec,
  FxRatesResponse,
  ItemCondition,
  LiveListing,
  MarketLookupResult,
  PriceSnapshot,
  SelectedFinding,
  SnapshotSource,
} from '../lib/types';
import { FigureThumb } from './FigureThumb';
import { LiveMarketPanel } from './LiveMarketPanel';
import { PriceChart } from './PriceChart';

const SOURCES: SnapshotSource[] = [
  'Solaris Japan',
  'Ninoma',
  'Animota',
  'Kappa Hobby',
  'ExFigure',
  'AmiAmi Pre-owned',
  'Mandarake',
  'Mercari JP',
  'Yahoo Auctions JP',
  'Suruga-ya',
  'eBay',
  'Vinted PL/EU',
  'Other',
];

const CONDITIONS: ItemCondition[] = [
  'Sealed (Mint)',
  'Opened (Near Mint)',
  'Box Damage',
  'No Box (Loose)',
];

const CURRENCIES: CurrencyCode[] = ['JPY', 'EUR', 'USD', 'GBP', 'CNY'];

function safeHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return 'Source';
  }
}

interface TrackerViewProps {
  figure: FigureSpec;
  snapshots: PriceSnapshot[];
  fx: FxRatesResponse;
  storageLocked?: boolean;
  autoSnapshotStatus?: AutoSnapshotStatus | null;
  runningDailySnapshot?: boolean;
  dailySnapshotMessage?: string;
  onRunDailySnapshots?: () => Promise<void>;
  onStorageError?: (message: string) => void;
  onSnapshotsChange: (next: PriceSnapshot[]) => void;
  onSendToCalculator: (finding: SelectedFinding) => void;
  onAuthenticateFinding: (finding: SelectedFinding) => void;
}

export function TrackerView({
  figure,
  snapshots,
  fx,
  storageLocked = false,
  autoSnapshotStatus = null,
  runningDailySnapshot = false,
  dailySnapshotMessage = '',
  onRunDailySnapshots,
  onStorageError,
  onSnapshotsChange,
  onSendToCalculator,
  onAuthenticateFinding,
}: TrackerViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [conditionFilter, setConditionFilter] = useState<'all' | ItemCondition>('all');
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  // Form state
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('JPY');
  const [source, setSource] = useState<SnapshotSource>('Mercari JP');
  const [condition, setCondition] = useState<ItemCondition>('Sealed (Mint)');
  const [notes, setNotes] = useState('');
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Optional live web market lookup
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResult, setLookupResult] = useState<MarketLookupResult | null>(null);

  const figureSnapshots = useMemo(
    () =>
      snapshots
        .filter((s) => s.figureId === figure.id)
        .sort((a, b) => b.date.localeCompare(a.date)),
    [snapshots, figure.id],
  );

  const filteredSnapshots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return figureSnapshots.filter((s) => {
      if (conditionFilter !== 'all' && s.condition !== conditionFilter) return false;
      if (!q) return true;
      return (
        s.source.toLowerCase().includes(q) ||
        s.notes.toLowerCase().includes(q) ||
        s.date.includes(q)
      );
    });
  }, [figureSnapshots, searchQuery, conditionFilter]);

  const realFigureSnapshots = useMemo(
    () => figureSnapshots.filter((s) => !isSampleSnapshot(s)),
    [figureSnapshots],
  );

  const sampleCountForFigure = figureSnapshots.length - realFigureSnapshots.length;
  const totalRealCount = useMemo(
    () => snapshots.filter((s) => !isSampleSnapshot(s)).length,
    [snapshots],
  );

  const stats = useMemo(() => computeSnapshotStats(figureSnapshots), [figureSnapshots]);

  const chartPoints = useMemo(() => {
    const byMonth = new Map<string, number[]>();
    for (const s of realFigureSnapshots) {
      const ym = s.date.slice(0, 7);
      const list = byMonth.get(ym) ?? [];
      list.push(s.priceJpy);
      byMonth.set(ym, list);
    }
    return Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, prices]) => {
        const sorted = [...prices].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        const med =
          sorted.length % 2 === 1
            ? (sorted[mid] ?? 0)
            : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
        const parts = ym.split('-').map(Number);
        const d = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, 1));
        return {
          date: ym,
          label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
          actualMedianJpy: Math.round(med),
          projectedJpy: Math.round(med),
          lowJpy: Math.round(med),
          highJpy: Math.round(med),
        };
      });
  }, [realFigureSnapshots]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    const numPrice = Number(price);
    if (!Number.isFinite(numPrice) || numPrice <= 0) {
      setFormError('Enter a valid positive listing price.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError('Pick a valid observation date.');
      return;
    }
    setSaving(true);
    try {
      const created = await createSnapshot({
        figureId: figure.id,
        date,
        price: numPrice,
        currency,
        source,
        condition,
        notes,
        url: url.trim() || undefined,
      });
      onSnapshotsChange([created, ...snapshots]);
      setPrice('');
      setNotes('');
      setUrl('');
    } catch (err) {
      if (err instanceof StorageLockedError) {
        onStorageError?.(err.message);
      }
      setFormError(err instanceof Error ? err.message : 'Failed to save snapshot.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (storageLocked) return;
    try {
      await deleteSnapshot(id);
      onSnapshotsChange(snapshots.filter((s) => s.id !== id));
    } catch (err) {
      if (err instanceof StorageLockedError) {
        onStorageError?.(err.message);
      }
      setFormError(err instanceof Error ? err.message : 'Failed to delete snapshot.');
    }
  };

  const handleConfirmRestoreSamples = async () => {
    if (storageLocked) return;
    setRestoring(true);
    try {
      const fresh = await resetSnapshots();
      onSnapshotsChange(fresh);
      setFormError('');
      setConfirmRestoreOpen(false);
    } catch (err) {
      if (err instanceof StorageLockedError) {
        onStorageError?.(err.message);
      }
      setFormError(err instanceof Error ? err.message : 'Failed to restore sample data.');
      setConfirmRestoreOpen(false);
    } finally {
      setRestoring(false);
    }
  };

  const handleExportCsv = () => {
    const csv = snapshotsToCsv(figureSnapshots);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = `${figure.id}-snapshots.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  };

  const handleMarketLookup = async () => {
    setLookupLoading(true);
    setLookupError('');
    setLookupResult(null);
    try {
      const result = await runMarketLookup(figure.id);
      setLookupResult(result);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Market lookup failed.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleLogLiveListing = async (listing: LiveListing) => {
    const today = new Date().toISOString().slice(0, 10);
    const noteParts = [listing.variantLabel];
    if (listing.isReissue) noteParts.push('Reissue');
    if (listing.isPreOrder) noteParts.push('Pre-order');
    if (!listing.inStock) noteParts.push('Sold out reference');
    try {
      const created = await createSnapshot({
        figureId: figure.id,
        date: today,
        price: listing.price,
        currency: listing.currency,
        source: listing.storeName,
        condition: listing.condition,
        notes: noteParts.join(' · ').slice(0, 240),
        url: listing.url,
      });
      onSnapshotsChange([created, ...snapshots]);
    } catch (err) {
      if (err instanceof StorageLockedError) {
        onStorageError?.(err.message);
      }
      throw err;
    }
  };

  return (
    <div className="space-y-6">
      {/* Figure Spotlight Strip */}
      <section className="bg-[#131822] border border-[#232b3a] rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
        <div className="md:col-span-3 aspect-[4/3] md:aspect-auto bg-[#0e1117]">
          <FigureThumb src={figure.imageUrl} alt={figure.name} className="w-full h-full md:max-h-[190px]" />
        </div>
        <div className="md:col-span-9 p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="text-xs text-[#8a96a8]">
              {`${figure.manufacturer} · ${figure.scale} · ${figure.heightMm} mm · JAN ${figure.janCode}`}
            </div>
            <h2 className="text-xl font-display font-bold text-[#fafafa] mt-1">{figure.name}</h2>
            <p className="text-xs text-[#94a3b8] mt-1">
              {`${figure.series} · ${figure.accentLabel}`}
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-[#1e2635]">
            <div>
              <div className="text-[11px] text-[#7d8a9d]">Tracked Median</div>
              <div className="font-mono tabular-nums text-base font-semibold text-[#00d1c1]">
                {stats.count > 0 ? formatJpy(stats.medianJpy) : '—'}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#7d8a9d]">
                {stats.count > 0 ? formatPln(stats.medianJpy * fx.rates.JPY) : 'Log real sales'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#7d8a9d]">Latest Day Median</div>
              <div className="font-mono tabular-nums text-base font-semibold text-[#fafafa]">
                {stats.count > 0 ? formatJpy(stats.latestJpy) : '—'}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#7d8a9d]">
                {stats.count > 0
                  ? `${stats.changePctFromFirst >= 0 ? '+' : ''}${stats.changePctFromFirst}% vs earliest`
                  : 'Samples excluded'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#7d8a9d]">Observed Range</div>
              <div className="font-mono tabular-nums text-sm font-semibold text-[#fafafa] mt-0.5">
                {stats.count > 0 ? `${formatJpy(stats.minJpy)} – ${formatJpy(stats.maxJpy)}` : '—'}
              </div>
              <div className="text-[11px] text-[#7d8a9d]">
                {sampleCountForFigure > 0
                  ? `${stats.count} real · ${sampleCountForFigure} sample`
                  : `${stats.count} real snapshots`}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#7d8a9d]">Launch MSRP</div>
              <div className="font-mono tabular-nums text-base font-semibold text-[#fafafa]">
                {formatJpy(figure.msrpJpy)}
              </div>
              <div className="text-[11px] text-[#7d8a9d]">{`Year ${figure.msrpYear}`}</div>
            </div>
          </div>
        </div>
      </section>

      {/* Real-Time Public Store Feeds */}
      <LiveMarketPanel
        figure={figure}
        fx={fx}
        storageLocked={storageLocked}
        onSendToCalculator={onSendToCalculator}
        onAuthenticateListing={onAuthenticateFinding}
        onLogListing={handleLogLiveListing}
      />

      {/* Price History Chart + Optional Live Market Lookup */}
      <section className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-display font-semibold text-[#fafafa]">
              Aftermarket Price History
            </h3>
            <p className="text-xs text-[#8a96a8] mt-0.5">
              Monthly median in JPY across your logged listings only (sample rows are excluded).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleMarketLookup}
              disabled={lookupLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#2a3446] bg-[#18202e] hover:bg-[#222d40] text-[#e2e8f0] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {lookupLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
              {lookupLoading ? 'Checking Web…' : 'AI Web Summary'}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#2a3446] bg-[#18202e] hover:bg-[#222d40] text-[#e2e8f0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#0e1117] border border-[#232b3a] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 min-w-0">
            <Clock className="w-3.5 h-3.5 text-[#00d1c1] mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-[#e2e8f0] font-medium">
                {storageLocked
                  ? 'Daily auto-snapshot · Paused (storage locked)'
                  : 'Daily auto-snapshot · Active (UTC)'}
              </div>
              <div className="text-[11px] text-[#7d8a9d] mt-0.5">
                {autoSnapshotStatus?.lastError
                  ? autoSnapshotStatus.lastError
                  : dailySnapshotMessage
                    ? dailySnapshotMessage
                    : autoSnapshotStatus?.lastRunAt
                      ? `Last checked ${new Date(autoSnapshotStatus.lastRunAt).toLocaleString()} · added ${autoSnapshotStatus.lastAddedCount} new in-stock listing${autoSnapshotStatus.lastAddedCount === 1 ? '' : 's'} (5 live stores)`
                      : 'Captures the lowest in-stock price per connected store once per UTC day while the server is running.'}
              </div>
            </div>
          </div>
          {onRunDailySnapshots && (
            <button
              type="button"
              onClick={() => void onRunDailySnapshots()}
              disabled={storageLocked || runningDailySnapshot || Boolean(autoSnapshotStatus?.running)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#2a3446] bg-[#18202e] hover:bg-[#222d40] text-[#00d1c1] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${runningDailySnapshot || autoSnapshotStatus?.running ? 'animate-spin' : ''}`}
              />
              {runningDailySnapshot || autoSnapshotStatus?.running
                ? 'Capturing…'
                : 'Run Daily Snapshot'}
            </button>
          )}
        </div>

        <PriceChart
          points={chartPoints}
          events={figure.events}
          msrpJpy={figure.msrpJpy}
          plnPerJpy={fx.rates.JPY}
        />

        {lookupError && (
          <div className="mt-4 p-3 rounded-lg bg-[#2a1a1d] border border-[#5c2b33] text-xs text-[#fca5a5]">
            {lookupError}
          </div>
        )}

        {lookupResult && (
          <div className="mt-4 p-4 rounded-lg bg-[#0e1117] border border-[#2a3446] space-y-2.5 text-xs">
            <div className="flex items-center justify-between text-[#8a96a8]">
              <span className="font-medium text-[#e2e8f0]">Live Web Market Summary</span>
              <span>{new Date(lookupResult.queriedAt).toLocaleString()}</span>
            </div>
            <p className="text-[#cbd5e1] whitespace-pre-line leading-relaxed">{lookupResult.summary}</p>
            {lookupResult.sources.length > 0 && (
              <div className="pt-2 border-t border-[#1e2635] flex flex-wrap gap-x-4 gap-y-1.5">
                {lookupResult.sources.map((src) => (
                  <a
                    key={src.url}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#00d1c1] hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {src.title ?? safeHostname(src.url)}
                  </a>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Log New Price Snapshot Form */}
      <section className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h3 className="text-base font-display font-semibold text-[#fafafa]">
            Log New Price Snapshot
          </h3>
          <button
            type="button"
            disabled={storageLocked || restoring}
            onClick={() => setConfirmRestoreOpen(true)}
            className="inline-flex items-center gap-1.5 text-xs text-[#8a96a8] hover:text-[#fafafa] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restore Sample Data
          </button>
        </div>

        {confirmRestoreOpen && (
          <div
            role="alertdialog"
            aria-label="Confirm restoring sample data"
            className="mb-4 p-3.5 rounded-lg bg-[#292115] border border-[#6e5225] flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <p className="text-[#fde68a]">
              {`This will replace all saved entries (${totalRealCount} real snapshot${totalRealCount === 1 ? '' : 's'}) with the default sample set. Continue?`}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setConfirmRestoreOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-[#5a421f] bg-[#1a150e] text-[#e2e8f0] hover:bg-[#2a2115] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => void handleConfirmRestoreSamples()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f59e0b] text-[#0b0f14] font-semibold hover:bg-[#fbbf24] disabled:opacity-60 cursor-pointer"
              >
                {restoring && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {restoring ? 'Restoring…' : 'Yes, Replace All'}
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <div>
            <label htmlFor="snap-date" className="block text-xs font-medium text-[#9aa6b8] mb-1">
              Date
            </label>
            <input
              id="snap-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full h-10 px-2.5 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs font-mono text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
            />
          </div>

          <div>
            <label htmlFor="snap-source" className="block text-xs font-medium text-[#9aa6b8] mb-1">
              Source
            </label>
            <select
              id="snap-source"
              value={source}
              onChange={(e) => setSource(e.target.value as SnapshotSource)}
              className="w-full h-10 px-2.5 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
            >
              {SOURCES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="snap-condition" className="block text-xs font-medium text-[#9aa6b8] mb-1">
              Condition
            </label>
            <select
              id="snap-condition"
              value={condition}
              onChange={(e) => setCondition(e.target.value as ItemCondition)}
              className="w-full h-10 px-2.5 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
            >
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="snap-currency" className="block text-xs font-medium text-[#9aa6b8] mb-1">
              Currency
            </label>
            <select
              id="snap-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="w-full h-10 px-2.5 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs font-mono text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
            >
              {CURRENCIES.map((cur) => (
                <option key={cur} value={cur}>
                  {cur}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="snap-price" className="block text-xs font-medium text-[#9aa6b8] mb-1">
              Price
            </label>
            <input
              id="snap-price"
              type="number"
              min={currency === 'JPY' ? 1 : 0.01}
              step={currency === 'JPY' ? 1 : 'any'}
              placeholder={currency === 'JPY' ? '26500' : '180'}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="w-full h-10 px-2.5 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs font-mono tabular-nums text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={saving || storageLocked}
              className="w-full h-10 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#00d1c1] text-[#091016] text-xs font-semibold hover:bg-[#1de3d4] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {storageLocked ? 'Storage Locked' : saving ? 'Saving…' : 'Save Snapshot'}
            </button>
          </div>

          <div className="sm:col-span-1 lg:col-span-3">
            <label htmlFor="snap-notes" className="block text-xs font-medium text-[#9aa6b8] mb-1">
              Notes (optional)
            </label>
            <input
              id="snap-notes"
              type="text"
              maxLength={240}
              placeholder="e.g. Box grade A, sealed tape intact"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full h-10 px-2.5 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
            />
          </div>

          <div className="sm:col-span-1 lg:col-span-3">
            <label htmlFor="snap-url" className="block text-xs font-medium text-[#9aa6b8] mb-1">
              Listing URL (optional)
            </label>
            <input
              id="snap-url"
              type="url"
              placeholder="https://..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full h-10 px-2.5 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
            />
          </div>
        </form>

        {formError && <p className="mt-3 text-xs text-[#fca5a5]">{formError}</p>}
      </section>

      {/* Filterable Snapshot Table */}
      <section className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h3 className="text-base font-display font-semibold text-[#fafafa]">
            Recorded Snapshots
            <span className="ml-2 text-xs font-normal text-[#8a96a8] tabular-nums">
              {`(${filteredSnapshots.length})`}
            </span>
          </h3>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748b] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Filter snapshots by source or note"
                placeholder="Search source or note"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 pl-8 pr-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
              />
            </div>

            <select
              aria-label="Filter by condition"
              value={conditionFilter}
              onChange={(e) => setConditionFilter(e.target.value as 'all' | ItemCondition)}
              className="h-9 px-2.5 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
            >
              <option value="all">All conditions</option>
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#232b3a] text-[#8a96a8] text-left">
                <th className="py-2.5 pr-3 font-medium">Date</th>
                <th className="py-2.5 px-2 font-medium">Source &amp; Notes</th>
                <th className="py-2.5 px-2 font-medium">Condition</th>
                <th className="py-2.5 px-2 font-medium text-right">Listed Price</th>
                <th className="py-2.5 px-2 font-medium text-right">PLN Base</th>
                <th className="py-2.5 pl-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d2534]">
              {filteredSnapshots.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-xs text-[#8a96a8]">
                    No snapshots match the current filter.
                  </td>
                </tr>
              ) : (
                filteredSnapshots.map((s) => {
                  const isSample = isSampleSnapshot(s);
                  const isAuto = !isSample && isAutoSnapshot(s);
                  return (
                  <tr key={s.id} className={`hover:bg-[#1a2230] transition-colors ${isSample ? 'opacity-75' : ''}`}>
                    <td className="py-3 pr-3 font-mono tabular-nums text-[#cbd5e1] whitespace-nowrap">
                      {s.date}
                    </td>
                    <td className="py-3 px-2">
                      <div className="font-medium text-[#e2e8f0] flex flex-wrap items-center gap-1.5">
                        {s.source}
                        {isSample && (
                          <span className="text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#232b3a] text-[#9aa6b8]">
                            Sample
                          </span>
                        )}
                        {isAuto && (
                          <span className="text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#103034] text-[#00d1c1]">
                            Auto
                          </span>
                        )}
                        {s.url && (
                          <a
                            href={s.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open listing on ${s.source}`}
                            className="text-[#00d1c1] hover:opacity-80"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      {s.notes && <div className="text-[11px] text-[#7d8a9d] mt-0.5">{s.notes}</div>}
                    </td>
                    <td className="py-3 px-2 text-[#9aa6b8] whitespace-nowrap">{s.condition}</td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-[#fafafa] whitespace-nowrap">
                      {formatCurrency(s.price, s.currency)}
                    </td>
                    <td className="py-3 px-2 text-right font-mono tabular-nums text-[#94a3b8] whitespace-nowrap">
                      {formatPln(s.priceJpy * fx.rates.JPY)}
                    </td>
                    <td className="py-3 pl-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        {s.url && (
                          <a
                            href={s.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#00d1c1] hover:underline"
                          >
                            Buy
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onAuthenticateFinding({
                              title: s.notes || `${figure.shortName} (${s.source})`,
                              source: s.source,
                              url: s.url,
                              price: s.price,
                              currency: s.currency,
                            })
                          }
                          className="text-xs text-[#cbd5e1] hover:text-[#fafafa] cursor-pointer"
                        >
                          Auth
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSendToCalculator({
                              title: s.notes || `${figure.shortName} (${s.source})`,
                              source: s.source,
                              url: s.url,
                              price: s.price,
                              currency: s.currency,
                            })
                          }
                          className="text-xs font-medium text-[#00d1c1] hover:underline cursor-pointer"
                        >
                          Calculate
                        </button>
                        <button
                          type="button"
                          disabled={storageLocked}
                          onClick={() => handleDelete(s.id)}
                          aria-label={`Delete snapshot from ${s.source} on ${s.date}`}
                          className="p-1 text-[#7d8a9d] hover:text-[#f87171] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
