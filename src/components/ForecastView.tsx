import { useEffect, useMemo, useState } from 'react';
import { Calendar, TrendingDown, TrendingUp } from 'lucide-react';
import { SHIPPING_PRESETS } from '../data/catalog';
import { buildReissueForecast, computeSnapshotStats } from '../lib/forecast';
import { calculateLandedCost } from '../lib/importCalc';
import { formatJpy, formatPln } from '../lib/format';
import type { FigureSpec, FxRatesResponse, PriceSnapshot } from '../lib/types';
import { PriceChart } from './PriceChart';

function offsetYearMonth(baseYm: string, months: number): string {
  const parts = baseYm.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1 + months, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

interface ForecastViewProps {
  figure: FigureSpec;
  snapshots: PriceSnapshot[];
  fx: FxRatesResponse;
  onUseForecastPrice: (jpyPrice: number) => void;
}

export function ForecastView({
  figure,
  snapshots,
  fx,
  onUseForecastPrice,
}: ForecastViewProps) {
  const currentYm = useMemo(() => {
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  }, []);
  const minReissueYm = useMemo(() => offsetYearMonth(currentYm, 1), [currentYm]);

  const [horizonMonths, setHorizonMonths] = useState<6 | 12 | 24>(12);
  const [customReissueEnabled, setCustomReissueEnabled] = useState(false);
  const [customReissueYm, setCustomReissueYm] = useState(() => offsetYearMonth(currentYm, 6));
  const [customReissueMsrp, setCustomReissueMsrp] = useState(figure.msrpJpy);
  const [annualDriftPct, setAnnualDriftPct] = useState<number | null>(null);

  useEffect(() => {
    setCustomReissueMsrp(figure.msrpJpy);
  }, [figure.msrpJpy]);

  const figureSnaps = useMemo(
    () => snapshots.filter((s) => s.figureId === figure.id),
    [snapshots, figure.id],
  );
  const stats = useMemo(() => computeSnapshotStats(figureSnaps), [figureSnaps]);

  const points = useMemo(
    () =>
      buildReissueForecast(
        figure,
        snapshots,
        {
          horizonMonths,
          annualAppreciationPct: annualDriftPct ?? undefined,
          customReissue: customReissueEnabled
            ? { enabled: true, dateYm: customReissueYm, msrpJpy: customReissueMsrp }
            : undefined,
        },
        currentYm,
      ),
    [figure, snapshots, horizonMonths, annualDriftPct, customReissueEnabled, customReissueYm, customReissueMsrp, currentYm],
  );

  const projectedOnly = useMemo(
    () => points.filter((p) => typeof p.actualMedianJpy !== 'number'),
    [points],
  );

  const endPoint = projectedOnly[projectedOnly.length - 1];
  const lowestPoint = useMemo(() => {
    if (projectedOnly.length === 0) return undefined;
    return [...projectedOnly].sort((a, b) => a.projectedJpy - b.projectedJpy)[0];
  }, [projectedOnly]);

  const emsShippingJpy = useMemo(() => {
    const emsPreset = SHIPPING_PRESETS.find((p) => p.id === 'ems');
    return emsPreset ? emsPreset.defaultJpyByWeight(figure.boxedWeightKg) : 4800;
  }, [figure.boxedWeightKg]);

  const endLandedPln = useMemo(() => {
    if (!endPoint) return 0;
    return calculateLandedCost({
      currency: 'JPY',
      itemPrice: endPoint.projectedJpy,
      shippingPrice: emsShippingJpy,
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
      rates: fx.rates,
    }).totalLandedPln;
  }, [endPoint, emsShippingJpy, figure.hsCodeDefault, fx.rates]);

  const currentBase = stats.latestJpy || figure.msrpJpy;
  const endChangePct =
    endPoint && currentBase > 0
      ? Math.round(((endPoint.projectedJpy - currentBase) / currentBase) * 1000) / 10
      : 0;

  return (
    <div className="space-y-6">
      {/* KPI Forecast Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-3 border border-[#232b3a] bg-[#131822] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-[#232b3a]">
        <div className="p-5">
          <div className="text-xs font-medium text-[#8a96a8]">
            {`${horizonMonths}-Month Projection (JPY)`}
          </div>
          <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#38bdf8]">
            {endPoint ? formatJpy(endPoint.projectedJpy) : '—'}
          </div>
          <div className="mt-1 inline-flex items-center gap-1 text-xs tabular-nums text-[#94a3b8]">
            {endChangePct >= 0 ? (
              <TrendingUp className="w-3.5 h-3.5 text-[#fbbf24]" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-[#34d399]" />
            )}
            {`${endChangePct >= 0 ? '+' : ''}${endChangePct}% vs ${stats.count > 0 ? 'latest' : 'MSRP'} (${formatJpy(currentBase)})`}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#8a96a8]">Estimated Best Buy Window</div>
          <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#fafafa]">
            {lowestPoint ? lowestPoint.label : '—'}
          </div>
          <div className="mt-1 text-xs text-[#94a3b8] tabular-nums">
            {lowestPoint
              ? `Target ${formatJpy(lowestPoint.projectedJpy)}${lowestPoint.eventLabel ? ` · ${lowestPoint.eventLabel}` : ''}`
              : 'No data'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#8a96a8]">Projected Landed (PL via EMS)</div>
          <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#00d1c1]">
            {endPoint ? formatPln(endLandedPln) : '—'}
          </div>
          <div className="mt-1 text-xs text-[#94a3b8]">
            Includes 23% PL VAT, EU €2 fee &amp; Poczta clearance
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Chart */}
        <section className="lg:col-span-8 bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-display font-semibold text-[#fafafa]">
                Reissue-Aware Price Forecast
              </h2>
              <p className="text-xs text-[#8a96a8] mt-0.5">
                {stats.count > 0
                  ? 'Combines your logged monthly trend with scheduled or hypothetical Union Creative reissues.'
                  : 'No real sales logged yet — projecting from catalog MSRP and scheduled reissues (samples excluded).'}
              </p>
            </div>
            <div className="inline-flex p-1 bg-[#0e1117] border border-[#232b3a] rounded-lg">
              {([6, 12, 24] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => setHorizonMonths(h)}
                  className={`px-3 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    horizonMonths === h
                      ? 'bg-[#1e2736] text-[#fafafa]'
                      : 'text-[#8a96a8] hover:text-[#cbd5e1]'
                  }`}
                >
                  {`${h}M`}
                </button>
              ))}
            </div>
          </div>

          <PriceChart
            points={points}
            events={figure.events}
            msrpJpy={figure.msrpJpy}
            showForecastBand
            height={320}
            plnPerJpy={fx.rates.JPY}
          />

          {lowestPoint && (
            <div className="mt-4 pt-4 border-t border-[#1e2635] flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-[#94a3b8]">
                {`Lowest projected point: ${formatJpy(lowestPoint.projectedJpy)} in ${lowestPoint.label} (range ${formatJpy(lowestPoint.lowJpy)} – ${formatJpy(lowestPoint.highJpy)}).`}
              </span>
              <button
                type="button"
                onClick={() => onUseForecastPrice(lowestPoint.projectedJpy)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#2a3446] bg-[#18202e] hover:bg-[#222d40] text-[#00d1c1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Load into Calculator
              </button>
            </div>
          )}
        </section>

        {/* Scenario Controls */}
        <section className="lg:col-span-4 bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="text-base font-display font-semibold text-[#fafafa]">
              Scenario Controls
            </h3>
            <p className="text-xs text-[#8a96a8] mt-1">
              Test how a surprise reissue announcement or collector demand shift changes target prices.
            </p>
          </div>

          {/* Drift Slider */}
          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <label htmlFor="forecast-drift" className="font-medium text-[#cbd5e1]">
                Annual Aftermarket Drift
              </label>
              <span className="font-mono tabular-nums text-[#00d1c1]">
                {annualDriftPct === null ? 'Auto (from data)' : `${annualDriftPct >= 0 ? '+' : ''}${annualDriftPct}% / yr`}
              </span>
            </div>
            <input
              id="forecast-drift"
              type="range"
              min={-15}
              max={25}
              step={1}
              value={annualDriftPct ?? 7}
              onChange={(e) => setAnnualDriftPct(Number(e.target.value))}
              className="w-full"
            />
            {annualDriftPct !== null && (
              <button
                type="button"
                onClick={() => setAnnualDriftPct(null)}
                className="mt-1 text-[11px] text-[#7d8a9d] hover:text-[#cbd5e1] cursor-pointer"
              >
                Reset to inferred historical slope
              </button>
            )}
          </div>

          {/* Custom Reissue Toggle */}
          <div className="border-t border-[#1e2635] pt-4 space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={customReissueEnabled}
                onChange={(e) => setCustomReissueEnabled(e.target.checked)}
                className="mt-0.5 accent-[#00d1c1]"
              />
              <span className="text-xs font-medium text-[#e2e8f0]">
                Simulate custom reissue announcement
                <span className="block font-normal text-[#7d8a9d] mt-0.5">
                  Models aftermarket softening 2 months prior and snapping toward reissue MSRP.
                </span>
              </span>
            </label>

            {customReissueEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3 pt-1">
                <div>
                  <label htmlFor="custom-reissue-month" className="block text-xs text-[#9aa6b8] mb-1">
                    Reissue Release Month
                  </label>
                  <input
                    id="custom-reissue-month"
                    type="month"
                    value={customReissueYm}
                    min={minReissueYm}
                    onChange={(e) => setCustomReissueYm(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs font-mono text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                  />
                </div>
                <div>
                  <label htmlFor="custom-reissue-msrp" className="block text-xs text-[#9aa6b8] mb-1">
                    Expected Reissue MSRP (JPY)
                  </label>
                  <input
                    id="custom-reissue-msrp"
                    type="number"
                    min={5000}
                    step="any"
                    value={customReissueMsrp}
                    onChange={(e) => setCustomReissueMsrp(Math.max(5000, Number(e.target.value) || 0))}
                    className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-xs font-mono tabular-nums text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Catalog Release Timeline */}
          <div className="border-t border-[#1e2635] pt-4">
            <div className="text-xs font-medium text-[#cbd5e1] mb-2.5 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#8a96a8]" />
              Release &amp; Reissue Timeline
            </div>
            <ul className="space-y-2 text-xs">
              {figure.events.map((ev) => (
                <li key={ev.date + ev.label} className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[#e2e8f0]">{ev.label}</div>
                    <div className="text-[11px] font-mono text-[#7d8a9d]">{ev.date}</div>
                  </div>
                  <span className="font-mono tabular-nums text-[#cbd5e1]">{formatJpy(ev.priceJpy)}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="text-[11px] leading-relaxed text-[#7d8a9d] border-t border-[#1e2635] pt-3">
            Projection is an illustrative statistical model derived from your real logged entries and daily auto-snapshots from the 5 connected live stores (checked hourly in UTC while the server runs) — not financial advice or a live orderbook.
          </p>
        </section>
      </div>
    </div>
  );
}
