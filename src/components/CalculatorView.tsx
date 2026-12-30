import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  CARRIER_CLEARANCE_FEES_PLN,
  PROXY_PRESETS,
  SHIPPING_PRESETS,
} from '../data/catalog';
import {
  calculateLandedCost,
  compareShippingMethods,
  convertBetweenCurrencies,
  EU_DE_MINIMIS_EUR,
  solveMaxItemPrice,
} from '../lib/importCalc';
import { formatCurrency, formatJpy, formatPln } from '../lib/format';
import type {
  CarrierClearanceId,
  CurrencyCode,
  FigureSpec,
  FxRatesResponse,
  HsCodeId,
  SelectedFinding,
  ShippingMethodId,
} from '../lib/types';

export interface CalculatorState {
  currency: CurrencyCode;
  itemPrice: number;
  shippingMethod: ShippingMethodId;
  shippingPrice: number;
  insurancePrice: number;
  proxyFeeJpy: number;
  cardFxSpreadPct: number;
  hsCode: HsCodeId;
  customDutyRatePct: number;
  applyEuVat: boolean;
  vatRatePct: number;
  applyEu2026FlatDutyUnder150: boolean;
  applyEu2026HandlingFee: boolean;
  itemCategoryCount: number;
  carrierClearance: CarrierClearanceId;
  customClearanceFeePln: number;
}

interface CalculatorViewProps {
  figure: FigureSpec;
  trackedMedianJpy: number;
  fx: FxRatesResponse;
  state: CalculatorState;
  onChange: (next: CalculatorState) => void;
  onReset: () => void;
  onOpenLiveFeed?: () => void;
  selectedFinding?: SelectedFinding | null;
  onClearFinding?: () => void;
  onVerifyFinding?: () => void;
}

const CURRENCIES: CurrencyCode[] = ['JPY', 'EUR', 'USD', 'GBP', 'CNY'];

export function CalculatorView({
  figure,
  trackedMedianJpy,
  fx,
  state,
  onChange,
  onReset,
  onOpenLiveFeed,
  selectedFinding,
  onClearFinding,
  onVerifyFinding,
}: CalculatorViewProps) {
  const [mode, setMode] = useState<'forward' | 'reverse'>('forward');
  const [targetPlnBudget, setTargetPlnBudget] = useState<number>(1000);
  const [copied, setCopied] = useState(false);

  const calcInput = useMemo(
    () => ({
      currency: state.currency,
      itemPrice: state.itemPrice,
      shippingPrice: state.shippingPrice,
      insurancePrice: state.insurancePrice,
      proxyFeeJpy: state.proxyFeeJpy,
      cardFxSpreadPct: state.cardFxSpreadPct,
      hsCode: state.hsCode,
      customDutyRatePct: state.customDutyRatePct,
      applyEuVat: state.applyEuVat,
      vatRatePct: state.vatRatePct,
      applyEu2026FlatDutyUnder150: state.applyEu2026FlatDutyUnder150,
      applyEu2026HandlingFee: state.applyEu2026HandlingFee,
      itemCategoryCount: state.itemCategoryCount,
      carrierClearance: state.carrierClearance,
      customClearanceFeePln: state.customClearanceFeePln,
      rates: fx.rates,
    }),
    [state, fx.rates],
  );

  const breakdown = useMemo(() => calculateLandedCost(calcInput), [calcInput]);
  const shippingRows = useMemo(
    () => compareShippingMethods(figure.boxedWeightKg, calcInput),
    [figure.boxedWeightKg, calcInput],
  );

  const maxBid = useMemo(() => {
    const { itemPrice: _ignored, ...base } = calcInput;
    return solveMaxItemPrice(targetPlnBudget, base);
  }, [targetPlnBudget, calcInput]);

  const maxBidBreakdown = useMemo(
    () => calculateLandedCost({ ...calcInput, itemPrice: maxBid }),
    [calcInput, maxBid],
  );

  const handleCurrencyChange = (nextCurrency: CurrencyCode) => {
    if (nextCurrency === state.currency) return;
    const roundFor = (val: number, cur: CurrencyCode) =>
      cur === 'JPY' ? Math.round(val / 10) * 10 : Math.round(val * 100) / 100;

    onChange({
      ...state,
      currency: nextCurrency,
      itemPrice: roundFor(
        convertBetweenCurrencies(state.itemPrice, state.currency, nextCurrency, fx.rates),
        nextCurrency,
      ),
      shippingPrice: roundFor(
        convertBetweenCurrencies(state.shippingPrice, state.currency, nextCurrency, fx.rates),
        nextCurrency,
      ),
      insurancePrice: roundFor(
        convertBetweenCurrencies(state.insurancePrice, state.currency, nextCurrency, fx.rates),
        nextCurrency,
      ),
    });
  };

  const handleShippingMethodChange = (methodId: ShippingMethodId) => {
    const preset = SHIPPING_PRESETS.find((p) => p.id === methodId);
    if (!preset) return;
    if (methodId === 'custom') {
      onChange({ ...state, shippingMethod: 'custom' });
      return;
    }
    const defaultJpy = preset.defaultJpyByWeight(figure.boxedWeightKg);
    const converted =
      state.currency === 'JPY'
        ? defaultJpy
        : Math.round(convertBetweenCurrencies(defaultJpy, 'JPY', state.currency, fx.rates) * 100) / 100;
    onChange({
      ...state,
      shippingMethod: methodId,
      shippingPrice: converted,
      carrierClearance: preset.recommendedClearance,
    });
  };

  const applyPresetJpyPrice = (jpyAmount: number) => {
    const converted =
      state.currency === 'JPY'
        ? jpyAmount
        : Math.round(convertBetweenCurrencies(jpyAmount, 'JPY', state.currency, fx.rates) * 100) / 100;
    onChange({ ...state, itemPrice: converted });
  };

  const copySummary = async () => {
    const lines = [
      `Calne Ca Tracker — Poland Landed Cost Quote`,
      `Figure: ${figure.name}`,
      `Item: ${formatCurrency(state.itemPrice, state.currency)} (${formatPln(breakdown.itemPln)})`,
      `Shipping: ${formatCurrency(state.shippingPrice, state.currency)} (${formatPln(breakdown.shippingPln)})`,
      `CIF Customs Value: ${formatPln(breakdown.cifCustomsValuePln)} (€${breakdown.cifCustomsValueEur.toFixed(2)})`,
      `Duty: ${formatPln(breakdown.dutyPln)}${breakdown.euFlatDutyApplied ? ' (EU €3 flat rule)' : ` (${breakdown.dutyRatePct}%)`}`,
      `EU Handling Fee: ${formatPln(breakdown.euHandlingFeePln)}`,
      `PL VAT (${state.applyEuVat ? state.vatRatePct : 0}%): ${formatPln(breakdown.vatPln)}`,
      `Carrier Clearance: ${formatPln(breakdown.carrierClearancePln)}`,
      `Proxy + Bank FX Spread: ${formatPln(breakdown.proxyFeePln + breakdown.itemBankFxMarkupPln)}`,
      `TOTAL LANDED (PL): ${formatPln(breakdown.totalLandedPln)}`,
      `FX Source: ${fx.source} (${fx.effectiveDate})`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  // Proportional bar segments
  const barTotal = Math.max(1, breakdown.totalLandedPln);
  const barSegments = [
    { key: 'Item', value: breakdown.itemPln, color: '#00d1c1' },
    { key: 'Shipping', value: breakdown.shippingPln + breakdown.insurancePln, color: '#38bdf8' },
    { key: 'VAT', value: breakdown.vatPln, color: '#f59e0b' },
    { key: 'Duty & EU Fee', value: breakdown.dutyPln + breakdown.euHandlingFeePln, color: '#fb7185' },
    {
      key: 'Carrier / Proxy / FX',
      value: breakdown.carrierClearancePln + breakdown.proxyFeePln + breakdown.itemBankFxMarkupPln,
      color: '#818cf8',
    },
  ].filter((seg) => seg.value > 0);

  const msrpDiffPct =
    figure.msrpJpy > 0 && state.itemPrice > 0
      ? Math.round(
          ((convertBetweenCurrencies(state.itemPrice, state.currency, 'JPY', fx.rates) - figure.msrpJpy) /
            figure.msrpJpy) *
            100,
        )
      : 0;

  return (
    <div className="space-y-6">
      {selectedFinding && (
        <section
          aria-label="Active linked listing"
          className="bg-[#131822] border border-[#00d1c1]/40 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="min-w-0 flex-1">
            <div className="text-[#00d1c1] font-medium">
              {`Linked finding · ${selectedFinding.source}${selectedFinding.variantLabel ? ` (${selectedFinding.variantLabel})` : ''}`}
            </div>
            <div className="text-[#e2e8f0] truncate mt-0.5">{selectedFinding.title}</div>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {selectedFinding.url && (
              <a
                href={selectedFinding.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#00d1c1] hover:underline whitespace-nowrap"
              >
                {selectedFinding.inStock === false ? 'View Listing' : `Buy at ${selectedFinding.source}`}
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {onVerifyFinding && (
              <button
                type="button"
                onClick={onVerifyFinding}
                className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#fafafa] whitespace-nowrap cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Verify Authenticity
              </button>
            )}
            {onClearFinding && (
              <button
                type="button"
                onClick={onClearFinding}
                aria-label="Unlink listing"
                className="p-1 text-[#7d8a9d] hover:text-[#fafafa] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </section>
      )}

      {/* Full-width 4-column KPI Strip */}
      <section
        aria-label="Landed cost summary metrics"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-[#232b3a] bg-[#131822] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-[#232b3a]"
      >
        <div className="p-5">
          <div className="text-xs font-medium text-[#8a96a8]">Total Landed (Poland)</div>
          <div
            data-testid="kpi-total-pln"
            className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#00d1c1]"
          >
            {formatPln(breakdown.totalLandedPln)}
          </div>
          <div className="mt-1 text-xs text-[#94a3b8] tabular-nums">
            {`≈ €${(breakdown.totalLandedPln / Math.max(0.01, fx.rates.EUR)).toFixed(2)} · Item + import`}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#8a96a8]">Customs Value (CIF)</div>
          <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#fafafa]">
            {formatPln(breakdown.cifCustomsValuePln)}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-xs tabular-nums">
            {breakdown.isOver150Eur ? (
              <span className="inline-flex items-center gap-1 text-[#fbbf24]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {`Item €${breakdown.itemEur.toFixed(2)} (> €${EU_DE_MINIMIS_EUR} duty)`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[#34d399]">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                {`Item €${breakdown.itemEur.toFixed(2)} (≤ €${EU_DE_MINIMIS_EUR} duty)`}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11px] text-[#7d8a9d] tabular-nums">
            {`CIF w/ shipping: €${breakdown.cifCustomsValueEur.toFixed(2)} (VAT base)`}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#8a96a8]">Taxes, Duty &amp; Fees</div>
          <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#fafafa]">
            {formatPln(breakdown.totalTaxesAndFeesPln)}
          </div>
          <div className="mt-1 text-xs text-[#94a3b8] tabular-nums">
            {`VAT ${formatPln(breakdown.vatPln)} · Duty ${formatPln(breakdown.dutyPln)}`}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#8a96a8]">Effective Multiplier</div>
          <div className="mt-1.5 text-2xl font-mono font-bold tabular-nums text-[#fafafa]">
            {breakdown.effectiveMultiplier > 0 ? `${breakdown.effectiveMultiplier.toFixed(2)}×` : '—'}
          </div>
          <div className="mt-1 text-xs text-[#94a3b8] tabular-nums">
            {state.itemPrice > 0
              ? `${msrpDiffPct >= 0 ? '+' : ''}${msrpDiffPct}% vs launch MSRP`
              : 'Enter item price below'}
          </div>
        </div>
      </section>

      {/* Main 2-column Calculator + Live Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Input Controls */}
        <section className="lg:col-span-5 bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6 flex flex-col gap-5">
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex p-1 bg-[#0e1117] border border-[#232b3a] rounded-lg">
              <button
                type="button"
                onClick={() => setMode('forward')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'forward'
                    ? 'bg-[#1e2736] text-[#fafafa]'
                    : 'text-[#8a96a8] hover:text-[#cbd5e1]'
                }`}
              >
                Item to PLN
              </button>
              <button
                type="button"
                onClick={() => setMode('reverse')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  mode === 'reverse'
                    ? 'bg-[#1e2736] text-[#fafafa]'
                    : 'text-[#8a96a8] hover:text-[#cbd5e1]'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Max Safe Bid
              </button>
            </div>
            <button
              type="button"
              onClick={onReset}
              aria-label="Reset calculator defaults"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#8a96a8] hover:text-[#fafafa] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>

          {mode === 'forward' ? (
            <div className="space-y-4">
              {/* Currency + Item Price */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="calc-currency" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                    Currency
                  </label>
                  <select
                    id="calc-currency"
                    value={state.currency}
                    onChange={(e) => handleCurrencyChange(e.target.value as CurrencyCode)}
                    className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm font-mono text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                  >
                    {CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="calc-item-price" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                    {`Item Price (${state.currency})`}
                  </label>
                  <input
                    id="calc-item-price"
                    type="number"
                    min={0}
                    step="any"
                    value={state.itemPrice || ''}
                    onChange={(e) => onChange({ ...state, itemPrice: Math.max(0, Number(e.target.value) || 0) })}
                    className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm font-mono tabular-nums text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                  />
                </div>
              </div>

              {/* Quick reference price buttons */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[#7d8a9d]">Fill:</span>
                <button
                  type="button"
                  onClick={() => applyPresetJpyPrice(figure.msrpJpy)}
                  className="px-2.5 py-1 rounded-md bg-[#18202e] hover:bg-[#222d40] text-[#cbd5e1] transition-colors font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {`MSRP ${formatJpy(figure.msrpJpy)}`}
                </button>
                {trackedMedianJpy > 0 && (
                  <button
                    type="button"
                    onClick={() => applyPresetJpyPrice(trackedMedianJpy)}
                    className="px-2.5 py-1 rounded-md bg-[#18202e] hover:bg-[#222d40] text-[#cbd5e1] transition-colors font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {`Median ${formatJpy(trackedMedianJpy)}`}
                  </button>
                )}
                {onOpenLiveFeed && (
                  <button
                    type="button"
                    onClick={onOpenLiveFeed}
                    className="px-2.5 py-1 rounded-md text-[#00d1c1] hover:bg-[#0d272a] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Live prices →
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label htmlFor="reverse-target-pln" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                  Maximum Landed Budget (PLN)
                </label>
                <input
                  id="reverse-target-pln"
                  type="number"
                  min={50}
                  step={50}
                  value={targetPlnBudget || ''}
                  onChange={(e) => setTargetPlnBudget(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm font-mono tabular-nums text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                />
              </div>

              <div className="p-4 rounded-lg bg-[#0e1117] border border-[#232b3a] space-y-2">
                <div className="text-xs text-[#8a96a8]">
                  Highest safe item bid to stay at or under {formatPln(targetPlnBudget)} landed:
                </div>
                <div
                  data-testid="reverse-max-bid"
                  className="text-2xl font-mono font-bold tabular-nums text-[#00d1c1]"
                >
                  {formatCurrency(maxBid, state.currency)}
                </div>
                <div className="text-xs text-[#94a3b8] tabular-nums">
                  {`Estimated all-in at max bid: ${formatPln(maxBidBreakdown.totalLandedPln)}`}
                </div>
                <button
                  type="button"
                  disabled={maxBid <= 0}
                  onClick={() => {
                    onChange({ ...state, itemPrice: maxBid });
                    setMode('forward');
                  }}
                  className="mt-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#00d1c1] text-[#091016] hover:bg-[#1de3d4] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Apply Max Bid to Calculator
                </button>
              </div>
            </div>
          )}

          {/* Shipping & Insurance */}
          <div className="border-t border-[#232b3a] pt-4 space-y-4">
            <div className="space-y-3">
              <div>
                <label htmlFor="calc-ship-method" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                  Shipping Method
                </label>
                <select
                  id="calc-ship-method"
                  value={state.shippingMethod}
                  onChange={(e) => handleShippingMethodChange(e.target.value as ShippingMethodId)}
                  className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                >
                  {SHIPPING_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {`${p.label} (${p.etaDays})`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="calc-ship-price" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                    {`Shipping Quote (${state.currency})`}
                  </label>
                  <input
                    id="calc-ship-price"
                    type="number"
                    min={0}
                    step="any"
                    value={state.shippingPrice}
                    onChange={(e) =>
                      onChange({
                        ...state,
                        shippingMethod: 'custom',
                        shippingPrice: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm font-mono tabular-nums text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                  />
                </div>
                <div>
                  <label htmlFor="calc-fx-spread" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                    Card FX Spread (%)
                  </label>
                  <input
                    id="calc-fx-spread"
                    type="number"
                    min={0}
                    max={15}
                    step="any"
                    value={state.cardFxSpreadPct}
                    onChange={(e) =>
                      onChange({ ...state, cardFxSpreadPct: Math.max(0, Math.min(15, Number(e.target.value) || 0)) })
                    }
                    className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm font-mono tabular-nums text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                  />
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="calc-proxy" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                Proxy Service Fee
              </label>
              <select
                id="calc-proxy"
                value={
                  PROXY_PRESETS.some((p) => p.feeJpy === state.proxyFeeJpy)
                    ? String(state.proxyFeeJpy)
                    : 'custom'
                }
                onChange={(e) => {
                  if (e.target.value !== 'custom') {
                    onChange({ ...state, proxyFeeJpy: Number(e.target.value) });
                  }
                }}
                className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
              >
                {PROXY_PRESETS.map((p) => (
                  <option key={p.id} value={String(p.feeJpy)}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Poland / EU Customs Rules */}
          <div className="border-t border-[#232b3a] pt-4 space-y-3.5">
            <div className="space-y-3">
              <div>
                <label htmlFor="calc-hs-code" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                  EU TARIC / HS Code
                </label>
                <select
                  id="calc-hs-code"
                  value={state.hsCode}
                  onChange={(e) => onChange({ ...state, hsCode: e.target.value as HsCodeId })}
                  className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                >
                  <option value="9503_00_49">9503 00 49 — Non-human figures (0% duty)</option>
                  <option value="9503_00_21">9503 00 21 — Human dolls (4.7% duty)</option>
                  <option value="custom">Custom duty rate</option>
                </select>
              </div>
              <div>
                <label htmlFor="calc-clearance" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                  Poland Clearance Carrier
                </label>
                <select
                  id="calc-clearance"
                  value={state.carrierClearance}
                  onChange={(e) => onChange({ ...state, carrierClearance: e.target.value as CarrierClearanceId })}
                  className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                >
                  {Object.entries(CARRIER_CLEARANCE_FEES_PLN).map(([id, cfg]) => (
                    <option key={id} value={id}>
                      {cfg.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {state.hsCode === 'custom' && (
              <div>
                <label htmlFor="calc-custom-duty" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                  Custom Duty Rate (%)
                </label>
                <input
                  id="calc-custom-duty"
                  type="number"
                  min={0}
                  max={50}
                  step={0.1}
                  value={state.customDutyRatePct}
                  onChange={(e) =>
                    onChange({ ...state, customDutyRatePct: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm font-mono tabular-nums text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                />
              </div>
            )}

            {state.carrierClearance === 'custom' && (
              <div>
                <label htmlFor="calc-custom-clearance" className="block text-xs font-medium text-[#9aa6b8] mb-1.5">
                  Custom Carrier Fee (PLN)
                </label>
                <input
                  id="calc-custom-clearance"
                  type="number"
                  min={0}
                  step={1}
                  value={state.customClearanceFeePln}
                  onChange={(e) =>
                    onChange({ ...state, customClearanceFeePln: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm font-mono tabular-nums text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                />
              </div>
            )}

            <div className="space-y-2.5 pt-1 text-xs text-[#cbd5e1]">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={state.applyEuVat}
                  onChange={(e) => onChange({ ...state, applyEuVat: e.target.checked })}
                  className="mt-0.5 rounded accent-[#00d1c1]"
                />
                <span>
                  Apply Poland import VAT ({state.vatRatePct}% on CIF + duty)
                  <span className="block text-[#7d8a9d]">Turn off only for EU-local sellers (e.g. Vinted PL/EU).</span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={state.applyEu2026FlatDutyUnder150}
                  onChange={(e) => onChange({ ...state, applyEu2026FlatDutyUnder150: e.target.checked })}
                  className="mt-0.5 rounded accent-[#00d1c1]"
                />
                <span>
                  Include 2026 EU €3 flat duty rule (shipments ≤ €150)
                  <span className="block text-[#7d8a9d]">Replaces the legacy low-value duty exemption.</span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={state.applyEu2026HandlingFee}
                  onChange={(e) => onChange({ ...state, applyEu2026HandlingFee: e.target.checked })}
                  className="mt-0.5 rounded accent-[#00d1c1]"
                />
                <span>
                  Include late-2026 EU €2 handling fee (KAS)
                  <span className="block text-[#7d8a9d]">Per distinct product category on non-EU imports.</span>
                </span>
              </label>
            </div>
          </div>
        </section>

        {/* Right: Cost Breakdown + Comparator */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          <section className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-display font-semibold text-[#fafafa]">
                  Itemized Landed Cost Breakdown
                </h2>
                <p className="text-xs text-[#8a96a8] mt-0.5">
                  {`Base rate: 1 ${state.currency} = ${fx.rates[state.currency].toFixed(4)} PLN · ${fx.source}`}
                </p>
              </div>
              <button
                type="button"
                onClick={copySummary}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-[#2a3446] bg-[#18202e] hover:bg-[#222d40] text-[#e2e8f0] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#34d399]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied Quote' : 'Copy Summary'}
              </button>
            </div>

            {/* Stacked Cost Proportion Bar */}
            <div className="mb-5">
              <div className="w-full h-3 rounded-full overflow-hidden flex bg-[#0e1117]">
                {barSegments.map((seg) => (
                  <div
                    key={seg.key}
                    style={{
                      width: `${Math.max(1.5, (seg.value / barTotal) * 100)}%`,
                      backgroundColor: seg.color,
                    }}
                    title={`${seg.key}: ${formatPln(seg.value)}`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-2.5 text-xs text-[#94a3b8]">
                {barSegments.map((seg) => (
                  <span key={seg.key} className="inline-flex items-center gap-1.5 tabular-nums">
                    <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ backgroundColor: seg.color }} />
                    {`${seg.key} ${Math.round((seg.value / barTotal) * 100)}%`}
                  </span>
                ))}
              </div>
            </div>

            {/* Itemized Ledger Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <tbody className="divide-y divide-[#1e2635]">
                  <tr>
                    <td className="py-2.5 text-[#cbd5e1]">
                      Item price
                      <span className="ml-2 text-xs text-[#7d8a9d] font-mono tabular-nums">
                        {formatCurrency(state.itemPrice, state.currency)}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#fafafa]">
                      {formatPln(breakdown.itemPln)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#cbd5e1]">
                      International shipping
                      <span className="ml-2 text-xs text-[#7d8a9d] font-mono tabular-nums">
                        {formatCurrency(state.shippingPrice, state.currency)}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#fafafa]">
                      {formatPln(breakdown.shippingPln)}
                    </td>
                  </tr>
                  <tr className="bg-[#0f141d]">
                    <td className="py-2.5 pl-2.5 text-[#9aa6b8] text-xs font-medium">
                      Customs Value (CIF = Item + Shipping + Insurance)
                    </td>
                    <td className="py-2.5 pr-2.5 text-right font-mono tabular-nums text-xs text-[#cbd5e1]">
                      {`${formatPln(breakdown.cifCustomsValuePln)} (€${breakdown.cifCustomsValueEur.toFixed(2)})`}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#cbd5e1]">
                      Customs duty
                      <span className="ml-2 text-xs text-[#7d8a9d]">
                        {breakdown.euFlatDutyApplied
                          ? `EU €3 flat rule (item ≤ €${EU_DE_MINIMIS_EUR})`
                          : `${breakdown.dutyRatePct}% (${state.hsCode === '9503_00_49' ? 'HS 9503 00 49' : state.hsCode === '9503_00_21' ? 'HS 9503 00 21' : 'Custom'})`}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#fafafa]">
                      {formatPln(breakdown.dutyPln)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#cbd5e1]">
                      EU handling fee (KAS)
                      <span className="ml-2 text-xs text-[#7d8a9d]">
                        {state.applyEu2026HandlingFee ? `€2 × ${state.itemCategoryCount} category` : 'Disabled'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#fafafa]">
                      {formatPln(breakdown.euHandlingFeePln)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#cbd5e1]">
                      Poland import VAT
                      <span className="ml-2 text-xs text-[#7d8a9d]">
                        {state.applyEuVat ? `${state.vatRatePct}% on ${formatPln(breakdown.vatBasePln)}` : 'Disabled'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#fbbf24]">
                      {formatPln(breakdown.vatPln)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#cbd5e1]">
                      Carrier clearance fee
                      <span className="ml-2 text-xs text-[#7d8a9d]">
                        {CARRIER_CLEARANCE_FEES_PLN[state.carrierClearance].label}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#fafafa]">
                      {formatPln(breakdown.carrierClearancePln)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 text-[#cbd5e1]">
                      Proxy fee + bank FX spread
                      <span className="ml-2 text-xs text-[#7d8a9d] tabular-nums">
                        {`${formatJpy(state.proxyFeeJpy)} + ${state.cardFxSpreadPct}%`}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-[#fafafa]">
                      {formatPln(breakdown.proxyFeePln + breakdown.itemBankFxMarkupPln)}
                    </td>
                  </tr>
                  <tr className="border-t-2 border-[#2a3446]">
                    <td className="pt-3.5 text-sm font-semibold text-[#fafafa]">
                      Total Landed Cost (Poland)
                    </td>
                    <td className="pt-3.5 text-right text-lg font-mono font-bold tabular-nums text-[#00d1c1]">
                      {formatPln(breakdown.totalLandedPln)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-start gap-2 text-xs text-[#8a96a8]">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#64748b]" />
              <span>
                Estimates assume personal B2C import into Poland. Official customs exchange rates use monthly NBP tables; carrier disbursement fees may adjust slightly by courier invoice.
              </span>
            </div>
          </section>

          {/* Shipping Method Comparator */}
          <section className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h2 className="text-base font-display font-semibold text-[#fafafa]">
                Shipping Method Comparator
              </h2>
              <span className="text-xs text-[#8a96a8] tabular-nums">
                {`Estimated for ${figure.boxedWeightKg.toFixed(2)} kg boxed · Click row to apply`}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#232b3a] text-[#8a96a8] text-left">
                    <th className="py-2 pr-3 font-medium">Method</th>
                    <th className="py-2 px-2 font-medium text-right">Freight</th>
                    <th className="py-2 px-2 font-medium text-right">VAT &amp; Duty</th>
                    <th className="py-2 px-2 font-medium text-right">Clearance</th>
                    <th className="py-2 pl-2 font-medium text-right">Total PLN</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d2534]">
                  {shippingRows.map((row) => {
                    const isActive = state.shippingMethod === row.methodId;
                    const flatRuleNote =
                      state.applyEu2026FlatDutyUnder150 &&
                      breakdown.itemEur <= EU_DE_MINIMIS_EUR &&
                      breakdown.itemEur > 0
                        ? ' · €3 flat duty'
                        : '';
                    return (
                      <tr
                        key={row.methodId}
                        onClick={() => handleShippingMethodChange(row.methodId)}
                        className={`cursor-pointer transition-colors ${
                          isActive ? 'bg-[#00d1c1]/10' : 'hover:bg-[#1a2230]'
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <div className={`font-medium ${isActive ? 'text-[#00d1c1]' : 'text-[#e2e8f0]'}`}>
                            {row.label}
                          </div>
                          <div className="text-[11px] text-[#7d8a9d]">
                            {`${row.etaDays}${flatRuleNote}`}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#cbd5e1]">
                          {formatPln(row.shippingPln)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#cbd5e1]">
                          {formatPln(row.vatAndDutyPln)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#cbd5e1]">
                          {formatPln(row.clearancePln)}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums">
                          <div className="font-semibold text-[#fafafa]">{formatPln(row.totalLandedPln)}</div>
                          <div className="text-[11px] text-[#7d8a9d]">
                            {row.deltaFromLowestPln === 0
                              ? 'Lowest'
                              : `+${formatPln(row.deltaFromLowestPln)}`}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
