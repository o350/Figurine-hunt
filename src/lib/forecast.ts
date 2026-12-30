import type { FigureSpec, ForecastPoint, PriceSnapshot } from './types';

export function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  const a = sorted[mid - 1] ?? 0;
  const b = sorted[mid] ?? 0;
  return (a + b) / 2;
}

export function isSampleSnapshot(snapshot: Pick<PriceSnapshot, 'isBaseline' | 'isSample'>): boolean {
  return Boolean(snapshot.isSample || snapshot.isBaseline);
}

export function computeSnapshotStats(snapshots: PriceSnapshot[]): {
  count: number;
  medianJpy: number;
  minJpy: number;
  maxJpy: number;
  latestJpy: number;
  changePctFromFirst: number;
} {
  const realSnapshots = snapshots.filter((s) => !isSampleSnapshot(s));
  if (realSnapshots.length === 0) {
    return { count: 0, medianJpy: 0, minJpy: 0, maxJpy: 0, latestJpy: 0, changePctFromFirst: 0 };
  }
  const sorted = [...realSnapshots].sort((a, b) => a.date.localeCompare(b.date));
  const prices = sorted.map((s) => s.priceJpy);

  const byDate = new Map<string, number[]>();
  for (const s of sorted) {
    const bucket = byDate.get(s.date) ?? [];
    bucket.push(s.priceJpy);
    byDate.set(s.date, bucket);
  }
  const orderedDates = Array.from(byDate.keys()).sort();
  const firstDatePrices = byDate.get(orderedDates[0] ?? '') ?? [];
  const latestDatePrices = byDate.get(orderedDates[orderedDates.length - 1] ?? '') ?? [];
  const first = Math.round(computeMedian(firstDatePrices));
  const latest = Math.round(computeMedian(latestDatePrices));

  return {
    count: sorted.length,
    medianJpy: Math.round(computeMedian(prices)),
    minJpy: Math.min(...prices),
    maxJpy: Math.max(...prices),
    latestJpy: latest,
    changePctFromFirst: first > 0 ? Math.round(((latest - first) / first) * 1000) / 10 : 0,
  };
}

function addMonths(yearMonth: string, offset: number): string {
  const parts = yearMonth.split('-').map(Number);
  const year = parts[0] ?? 2026;
  const month = (parts[1] ?? 1) - 1;
  const d = new Date(Date.UTC(year, month + offset, 1));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function monthDiff(fromYm: string, toYm: string): number {
  const a = fromYm.split('-').map(Number);
  const b = toYm.split('-').map(Number);
  return ((b[0] ?? 2026) - (a[0] ?? 2026)) * 12 + ((b[1] ?? 1) - (a[1] ?? 1));
}

function formatMonthLabel(ym: string): string {
  const parts = ym.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, 1));
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

export interface ForecastOptions {
  horizonMonths: number;
  customReissue?: {
    enabled: boolean;
    dateYm: string; // YYYY-MM
    msrpJpy: number;
  };
  annualAppreciationPct?: number; // overrides inferred slope gently
}

/**
 * Generates a reissue-aware forecast curve in JPY combining:
 * 1) Observed monthly median snapshots (clamped OLS trend to avoid runaway spikes)
 * 2) Scheduled or custom hypothetical reissue shocks (pulling aftermarket toward MSRP)
 * 3) Expanding uncertainty band over forecast horizon
 */
export function buildReissueForecast(
  figure: FigureSpec,
  snapshots: PriceSnapshot[],
  options: ForecastOptions,
  referenceDateYm = '2026-12',
): ForecastPoint[] {
  const figureSnaps = snapshots
    .filter((s) => s.figureId === figure.id && !isSampleSnapshot(s))
    .sort((a, b) => a.date.localeCompare(b.date));

  // Bucket observed snapshots by YYYY-MM
  const byMonth = new Map<string, number[]>();
  for (const s of figureSnaps) {
    const ym = s.date.slice(0, 7);
    const list = byMonth.get(ym) ?? [];
    list.push(s.priceJpy);
    byMonth.set(ym, list);
  }

  const historicalMonths = Array.from(byMonth.keys()).sort();
  const lastHistYm = historicalMonths[historicalMonths.length - 1];
  const baseMedian =
    lastHistYm && byMonth.has(lastHistYm)
      ? Math.round(computeMedian(byMonth.get(lastHistYm) ?? [figure.msrpJpy]))
      : figure.msrpJpy;

  // Estimate gentle monthly drift from historical data, clamped between -1.2% and +1.8% per month
  let monthlyDrift = 0.006; // ~7.4% annual collector drift default
  if (typeof options.annualAppreciationPct === 'number') {
    monthlyDrift = options.annualAppreciationPct / 100 / 12;
  } else if (historicalMonths.length >= 2) {
    const firstYm = historicalMonths[0] ?? referenceDateYm;
    const lastYm = historicalMonths[historicalMonths.length - 1] ?? referenceDateYm;
    const span = Math.max(1, monthDiff(firstYm, lastYm));
    const firstMed = computeMedian(byMonth.get(firstYm) ?? [baseMedian]);
    const lastMed = computeMedian(byMonth.get(lastYm) ?? [baseMedian]);
    if (firstMed > 0) {
      const rawMonthly = (lastMed / firstMed) ** (1 / span) - 1;
      monthlyDrift = Math.max(-0.012, Math.min(0.018, rawMonthly));
    }
  }

  // Gather future reissue events (scheduled catalog events + optional hypothetical reissue)
  const reissueShocks: Array<{ ym: string; msrpJpy: number; label: string }> = figure.events
    .filter((e) => e.kind === 'scheduled' && e.date.slice(0, 7) >= referenceDateYm)
    .map((e) => ({ ym: e.date.slice(0, 7), msrpJpy: e.priceJpy, label: e.label }));

  if (options.customReissue?.enabled && options.customReissue.dateYm >= referenceDateYm) {
    reissueShocks.push({
      ym: options.customReissue.dateYm,
      msrpJpy: Math.max(5000, options.customReissue.msrpJpy),
      label: 'Custom Reissue Scenario',
    });
  }

  const points: ForecastPoint[] = [];

  // Include recent observed months as historical anchors
  for (const ym of historicalMonths) {
    const med = Math.round(computeMedian(byMonth.get(ym) ?? [baseMedian]));
    points.push({
      date: ym,
      label: formatMonthLabel(ym),
      actualMedianJpy: med,
      projectedJpy: med,
      lowJpy: med,
      highJpy: med,
    });
  }

  // Forward projection
  let current = baseMedian;
  const lastObservedYm =
    historicalMonths.length > 0 ? (historicalMonths[historicalMonths.length - 1] ?? referenceDateYm) : referenceDateYm;
  const startYm = lastObservedYm > referenceDateYm ? lastObservedYm : referenceDateYm;

  for (let m = 1; m <= options.horizonMonths; m++) {
    const ym = addMonths(startYm, m);
    let eventLabel: string | undefined;

    // Gentle pre-reissue softness starting 2 months before a scheduled reissue
    const approaching = reissueShocks.find((shock) => {
      const dist = monthDiff(ym, shock.ym);
      return dist > 0 && dist <= 2;
    });
    const activeShock = reissueShocks.find((shock) => shock.ym === ym);

    if (activeShock) {
      // Pull aftermarket toward ~103% of reissue MSRP
      const target = activeShock.msrpJpy * 1.03;
      current = current > target ? current * 0.25 + target * 0.75 : target;
      eventLabel = activeShock.label;
    } else if (approaching) {
      const target = approaching.msrpJpy * 1.08;
      current = current > target ? current * 0.8 + target * 0.2 : current * (1 + monthlyDrift * 0.5);
    } else {
      current = current * (1 + monthlyDrift);
    }

    const projected = Math.round(Math.max(figure.msrpJpy * 0.65, current));
    const spreadRatio = Math.min(0.28, 0.05 + m * 0.014);
    points.push({
      date: ym,
      label: formatMonthLabel(ym),
      projectedJpy: projected,
      lowJpy: Math.round(projected * (1 - spreadRatio)),
      highJpy: Math.round(projected * (1 + spreadRatio)),
      eventLabel,
    });
  }

  return points;
}

export interface PriceAnomalyAssessment {
  status: 'normal' | 'caution' | 'suspicious';
  ratioToMedian: number;
  message: string;
}

export function assessPriceAnomaly(
  listingPriceJpy: number,
  medianJpy: number,
): PriceAnomalyAssessment {
  if (listingPriceJpy <= 0 || medianJpy <= 0) {
    return {
      status: 'normal',
      ratioToMedian: 0,
      message: 'Enter a listing price to compare against the tracked median.',
    };
  }
  const ratio = listingPriceJpy / medianJpy;
  if (ratio < 0.45) {
    return {
      status: 'suspicious',
      ratioToMedian: ratio,
      message: `Listing is ${Math.round((1 - ratio) * 100)}% below the tracked median — strong counterfeit or scam indicator for Calne Ca figures.`,
    };
  }
  if (ratio < 0.72) {
    return {
      status: 'caution',
      ratioToMedian: ratio,
      message: `Listing is ${Math.round((1 - ratio) * 100)}% below median. Verify box seals, JAN code, and real in-hand photos carefully.`,
    };
  }
  return {
    status: 'normal',
    ratioToMedian: ratio,
    message: `Listing sits within expected range (${Math.round(ratio * 100)}% of tracked median).`,
  };
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? '');
  const str = typeof value === 'string' && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function snapshotsToCsv(snapshots: PriceSnapshot[]): string {
  const headers = ['Date', 'Figure ID', 'Source', 'Condition', 'Currency', 'Price', 'Price (JPY)', 'Sample', 'Notes', 'URL'];
  const lines = [headers.join(',')];
  for (const s of snapshots) {
    lines.push(
      [
        s.date,
        s.figureId,
        s.source,
        s.condition,
        s.currency,
        s.price,
        s.priceJpy,
        isSampleSnapshot(s) ? 'yes' : 'no',
        s.notes,
        s.url ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\n');
}
