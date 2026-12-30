import { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  LineChart,
  Menu,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  DEFAULT_FALLBACK_RATES,
  FIGURE_CATALOG,
  SHIPPING_PRESETS,
} from './data/catalog';
import {
  fetchAutoSnapshotStatus,
  fetchFxRates,
  fetchSnapshots,
  runDailyAutoSnapshots,
  StorageLockedError,
} from './lib/api';
import { computeSnapshotStats } from './lib/forecast';
import { formatJpy } from './lib/format';
import { convertBetweenCurrencies } from './lib/importCalc';
import type {
  AutoSnapshotStatus,
  CurrencyCode,
  FxRatesResponse,
  PriceSnapshot,
  SelectedFinding,
} from './lib/types';
import { CalculatorView, type CalculatorState } from './components/CalculatorView';
import { TrackerView } from './components/TrackerView';
import { ForecastView } from './components/ForecastView';
import { InspectorView } from './components/InspectorView';

type TabId = 'calculator' | 'tracker' | 'forecast' | 'inspector';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Calculator }> = [
  { id: 'calculator', label: 'Calculator', icon: Calculator },
  { id: 'tracker', label: 'Price Tracker', icon: LineChart },
  { id: 'forecast', label: 'Forecast', icon: TrendingUp },
  { id: 'inspector', label: 'Authenticity', icon: ShieldCheck },
];

const CALC_STORAGE_KEY = 'calne_ca_calc_state_v1';

function buildDefaultCalcState(figureId: string): CalculatorState {
  const figure = FIGURE_CATALOG.find((f) => f.id === figureId) ?? FIGURE_CATALOG[0]!;
  const emsPreset = SHIPPING_PRESETS.find((p) => p.id === 'ems')!;
  return {
    currency: 'JPY',
    itemPrice: figure.msrpJpy,
    shippingMethod: 'ems',
    shippingPrice: emsPreset.defaultJpyByWeight(figure.boxedWeightKg),
    insurancePrice: 0,
    proxyFeeJpy: 0,
    cardFxSpreadPct: 0.5,
    hsCode: figure.hsCodeDefault,
    customDutyRatePct: 0,
    applyEuVat: true,
    vatRatePct: 23,
    applyEu2026FlatDutyUnder150: true,
    applyEu2026HandlingFee: true,
    itemCategoryCount: 1,
    carrierClearance: 'ems_poczta',
    customClearanceFeePln: 0,
  };
}

function loadSavedCalcState(): CalculatorState {
  try {
    const raw = localStorage.getItem(CALC_STORAGE_KEY);
    if (!raw) return buildDefaultCalcState(FIGURE_CATALOG[0]!.id);
    const parsed = JSON.parse(raw) as Partial<CalculatorState>;
    return {
      ...buildDefaultCalcState(FIGURE_CATALOG[0]!.id),
      ...parsed,
    };
  } catch {
    return buildDefaultCalcState(FIGURE_CATALOG[0]!.id);
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('calculator');
  const [selectedFigureId, setSelectedFigureId] = useState<string>(FIGURE_CATALOG[0]!.id);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [fx, setFx] = useState<FxRatesResponse>({
    base: 'PLN',
    rates: { ...DEFAULT_FALLBACK_RATES },
    source: 'Reference fallback (offline)',
    effectiveDate: 'loading',
    fetchedAt: '',
    stale: true,
  });
  const [fxRefreshing, setFxRefreshing] = useState(false);
  const [snapshots, setSnapshots] = useState<PriceSnapshot[]>([]);
  const [storageError, setStorageError] = useState('');
  const [storageLocked, setStorageLocked] = useState(false);
  const [autoSnapshotStatus, setAutoSnapshotStatus] = useState<AutoSnapshotStatus | null>(null);
  const [runningDailySnapshot, setRunningDailySnapshot] = useState(false);
  const [dailySnapshotMessage, setDailySnapshotMessage] = useState('');
  const [calcState, setCalcState] = useState<CalculatorState>(loadSavedCalcState);
  const [selectedFinding, setSelectedFinding] = useState<SelectedFinding | null>(null);

  const activeFigure = useMemo(
    () => FIGURE_CATALOG.find((f) => f.id === selectedFigureId) ?? FIGURE_CATALOG[0]!,
    [selectedFigureId],
  );

  const activeFigureStats = useMemo(
    () => computeSnapshotStats(snapshots.filter((s) => s.figureId === activeFigure.id)),
    [snapshots, activeFigure.id],
  );

  const loadSnapshots = async () => {
    try {
      const rows = await fetchSnapshots();
      setSnapshots(rows);
      setStorageError('');
      setStorageLocked(false);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not read saved snapshots from data/snapshots.json.';
      setStorageError(msg);
      setStorageLocked(true);
    }
  };

  // Initial load of live NBP rates, persisted snapshots, and daily auto-snapshot status
  useEffect(() => {
    fetchFxRates(false)
      .then((data) => setFx(data))
      .catch(() => {
        /* fallback rates stay active */
      });

    void loadSnapshots();
    fetchAutoSnapshotStatus()
      .then((status) => setAutoSnapshotStatus(status))
      .catch(() => {
        /* status stays hidden if unreachable */
      });
  }, []);

  // Persist calculator preferences
  useEffect(() => {
    try {
      localStorage.setItem(CALC_STORAGE_KEY, JSON.stringify(calcState));
    } catch {
      /* ignore quota errors */
    }
  }, [calcState]);

  const handleSelectFigure = (figureId: string) => {
    const nextFigure = FIGURE_CATALOG.find((f) => f.id === figureId);
    if (!nextFigure) return;
    setSelectedFigureId(figureId);
    setSelectedFinding(null);

    const shippingPreset = SHIPPING_PRESETS.find((p) => p.id === calcState.shippingMethod);
    const hasPreset = Boolean(shippingPreset && shippingPreset.id !== 'custom');
    const nextShipJpy = hasPreset
      ? shippingPreset!.defaultJpyByWeight(nextFigure.boxedWeightKg)
      : 0;

    setCalcState((prev) => ({
      ...prev,
      hsCode: nextFigure.hsCodeDefault,
      shippingPrice: hasPreset
        ? prev.currency === 'JPY'
          ? nextShipJpy
          : Number(convertBetweenCurrencies(nextShipJpy, 'JPY', prev.currency, fx.rates).toFixed(2))
        : prev.shippingPrice,
    }));
  };

  const handleRefreshFx = async () => {
    setFxRefreshing(true);
    try {
      const next = await fetchFxRates(true);
      setFx(next);
    } catch {
      /* keep current rates */
    } finally {
      setFxRefreshing(false);
    }
  };

  const handleRunDailySnapshots = async () => {
    if (storageLocked || runningDailySnapshot) return;
    setRunningDailySnapshot(true);
    setDailySnapshotMessage('');
    try {
      const res = await runDailyAutoSnapshots();
      setSnapshots(res.snapshots);
      setAutoSnapshotStatus(res.status);
      setDailySnapshotMessage(
        res.addedCount > 0
          ? `Captured ${res.addedCount} new in-stock listing${res.addedCount === 1 ? '' : 's'} for ${res.status.lastRunDate ?? 'today'}.`
          : `Today's snapshot is already up to date (${res.status.lastRunDate ?? 'UTC'}) — no duplicates added.`,
      );
    } catch (err) {
      if (err instanceof StorageLockedError) {
        setStorageError(err.message);
        setStorageLocked(true);
      } else {
        setDailySnapshotMessage(
          err instanceof Error ? err.message : 'Could not run daily snapshot capture.',
        );
      }
      fetchAutoSnapshotStatus()
        .then((status) => setAutoSnapshotStatus(status))
        .catch(() => {});
    } finally {
      setRunningDailySnapshot(false);
    }
  };

  const handleSendToCalculator = (price: number, currency: CurrencyCode) => {
    setCalcState((prev) => {
      if (prev.currency === currency) {
        return {
          ...prev,
          itemPrice: price,
          currency,
        };
      }
      const roundByCur = (val: number) =>
        currency === 'JPY' ? Math.round(val) : Number(val.toFixed(2));
      return {
        ...prev,
        itemPrice: price,
        currency,
        shippingPrice: roundByCur(
          convertBetweenCurrencies(prev.shippingPrice, prev.currency, currency, fx.rates),
        ),
        insurancePrice: roundByCur(
          convertBetweenCurrencies(prev.insurancePrice, prev.currency, currency, fx.rates),
        ),
      };
    });
    setActiveTab('calculator');
  };

  const handleCalculateFinding = (finding: SelectedFinding) => {
    setSelectedFinding(finding);
    handleSendToCalculator(finding.price, finding.currency);
  };

  const handleAuthenticateFinding = (finding: SelectedFinding) => {
    setSelectedFinding(finding);
    setActiveTab('inspector');
  };

  const activeNavTitle = NAV_ITEMS.find((item) => item.id === activeTab)?.label ?? 'Calculator';

  return (
    <div className="min-h-screen bg-[#0e1117] text-[#fafafa] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 shrink-0 bg-[#11161f] border-r border-[#1e2635]">
        <div className="h-16 px-5 flex items-center border-b border-[#1e2635]">
          <button
            type="button"
            onClick={() => setActiveTab('calculator')}
            className="font-display text-base font-bold tracking-tight text-[#fafafa] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Calne Ca Tracker
          </button>
        </div>

        <nav aria-label="Primary navigation" className="p-3 space-y-1 flex-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#1a2433] text-[#00d1c1]'
                    : 'text-[#9aa6b8] hover:text-[#fafafa] hover:bg-[#161d29]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </button>
            );
          })}
        </nav>

        {/* Live NBP FX Summary in Sidebar Footer */}
        <div className="p-4 border-t border-[#1e2635] space-y-2 text-xs">
          <div className="flex items-center justify-between text-[#8a96a8]">
            <span>FX rates (PLN)</span>
            <span className="font-mono text-[11px]">{fx.effectiveDate}</span>
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono tabular-nums text-[11px] text-[#cbd5e1]">
            <span>100 JPY</span>
            <span className="text-right">{(fx.rates.JPY * 100).toFixed(2)}</span>
            <span>1 EUR</span>
            <span className="text-right">{fx.rates.EUR.toFixed(4)}</span>
            <span>1 USD</span>
            <span className="text-right">{fx.rates.USD.toFixed(4)}</span>
          </div>
          <div className="text-[11px] text-[#6e7b8f] pt-1 truncate" title={fx.source}>
            {fx.source}
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60"
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] bg-[#11161f] border-r border-[#1e2635] flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#1e2635]">
              <span className="font-display text-base font-bold text-[#fafafa]">Calne Ca Tracker</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-[#9aa6b8] hover:text-[#fafafa]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="p-3 space-y-1 flex-1">
              {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
                const isActive = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActiveTab(id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-[#1a2433] text-[#00d1c1]'
                        : 'text-[#9aa6b8] hover:text-[#fafafa]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {label}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract (single compact row) */}
        <header className="sticky top-0 z-30 h-16 px-4 sm:px-6 bg-[#0e1117]/95 backdrop-blur border-b border-[#1e2635] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-[#cbd5e1] hover:text-[#fafafa] shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-semibold text-[#fafafa] truncate">
              {activeNavTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <label htmlFor="active-figure-select" className="sr-only">
              Select Calne Ca figure
            </label>
            <select
              id="active-figure-select"
              value={selectedFigureId}
              onChange={(e) => handleSelectFigure(e.target.value)}
              className="h-9 max-w-[165px] sm:max-w-[230px] px-2.5 rounded-lg bg-[#131822] border border-[#2a3446] text-xs sm:text-sm text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1] truncate"
            >
              {FIGURE_CATALOG.map((fig) => (
                <option key={fig.id} value={fig.id}>
                  {fig.shortName}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleRefreshFx}
              disabled={fxRefreshing}
              aria-label="Refresh live NBP exchange rates"
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#131822] border border-[#2a3446] hover:bg-[#1a2230] text-xs font-medium text-[#e2e8f0] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${fxRefreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh FX</span>
            </button>
          </div>
        </header>

        {/* Workspace Content */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-6 space-y-5">
          {/* Quiet Contextual Figure Subtitle */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8a96a8]">
            <div>
              <span className="text-[#cbd5e1] font-medium">{activeFigure.name}</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span>{`${activeFigure.scale} · ${activeFigure.boxedWeightKg.toFixed(2)} kg boxed`}</span>
              <span className="mx-2 hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline font-mono tabular-nums">
                {`MSRP ${formatJpy(activeFigure.msrpJpy)}`}
              </span>
            </div>
            <div className="font-mono tabular-nums">
              {`100 JPY = ${(fx.rates.JPY * 100).toFixed(2)} PLN · ${fx.source}`}
            </div>
          </div>

          {storageError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-[#2a1a1d] border border-[#6e303a] flex flex-wrap items-center justify-between gap-3 text-xs text-[#fecaca]"
            >
              <span>{storageError}</span>
              <button
                type="button"
                onClick={() => void loadSnapshots()}
                className="px-3 py-1.5 rounded-lg border border-[#7f3945] bg-[#1b1114] text-[#fafafa] font-medium hover:bg-[#332025] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Retry Load
              </button>
            </div>
          )}

          {activeTab === 'calculator' && (
            <CalculatorView
              figure={activeFigure}
              trackedMedianJpy={activeFigureStats.medianJpy}
              fx={fx}
              state={calcState}
              onChange={setCalcState}
              onReset={() => {
                setCalcState(buildDefaultCalcState(activeFigure.id));
                setSelectedFinding(null);
              }}
              onOpenLiveFeed={() => setActiveTab('tracker')}
              selectedFinding={selectedFinding}
              onClearFinding={() => setSelectedFinding(null)}
              onVerifyFinding={() => setActiveTab('inspector')}
            />
          )}

          {activeTab === 'tracker' && (
            <TrackerView
              figure={activeFigure}
              snapshots={snapshots}
              fx={fx}
              storageLocked={storageLocked}
              autoSnapshotStatus={autoSnapshotStatus}
              runningDailySnapshot={runningDailySnapshot}
              dailySnapshotMessage={dailySnapshotMessage}
              onRunDailySnapshots={handleRunDailySnapshots}
              onStorageError={(msg) => {
                setStorageError(msg);
                setStorageLocked(true);
              }}
              onSnapshotsChange={setSnapshots}
              onSendToCalculator={handleCalculateFinding}
              onAuthenticateFinding={handleAuthenticateFinding}
            />
          )}

          {activeTab === 'forecast' && (
            <ForecastView
              figure={activeFigure}
              snapshots={snapshots}
              fx={fx}
              onUseForecastPrice={(jpy) => handleSendToCalculator(jpy, 'JPY')}
            />
          )}

          {activeTab === 'inspector' && (
            <InspectorView
              figure={activeFigure}
              snapshots={snapshots}
              fx={fx}
              selectedFinding={selectedFinding}
              onSelectFinding={setSelectedFinding}
              onCalculateFinding={handleCalculateFinding}
            />
          )}
        </main>

        <footer className="border-t border-[#1e2635] px-4 sm:px-6 py-4 text-xs text-[#6e7b8f]">
          <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>Calne Ca Tracker · Poland &amp; EU Import Landed Cost Suite</span>
            <span>FX via NBP Table A · Live store feeds: Solaris Japan, Ninoma, Animota, Kappa Hobby, ExFigure</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
