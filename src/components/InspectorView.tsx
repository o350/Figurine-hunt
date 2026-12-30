import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { AUTH_CHECKLIST } from '../data/catalog';
import { fetchLiveListings, runPhotoInspection } from '../lib/api';
import { assessPriceAnomaly, computeSnapshotStats } from '../lib/forecast';
import { formatCurrency, formatJpy, formatPln } from '../lib/format';
import { convertBetweenCurrencies } from '../lib/importCalc';
import { sortLiveListings } from '../lib/liveMarket';
import type {
  FigureSpec,
  FxRatesResponse,
  LiveListing,
  PhotoInspectionResult,
  PriceSnapshot,
  SelectedFinding,
} from '../lib/types';

interface InspectorViewProps {
  figure: FigureSpec;
  snapshots: PriceSnapshot[];
  fx: FxRatesResponse;
  selectedFinding?: SelectedFinding | null;
  onSelectFinding?: (finding: SelectedFinding | null) => void;
  onCalculateFinding?: (finding: SelectedFinding) => void;
}

export function InspectorView({
  figure,
  snapshots,
  fx,
  selectedFinding,
  onSelectFinding,
  onCalculateFinding,
}: InspectorViewProps) {
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [listingPriceJpy, setListingPriceJpy] = useState<string>('');
  const [sellerLocation, setSellerLocation] = useState<'jp' | 'eu' | 'cn' | 'unknown'>('jp');
  const [liveListings, setLiveListings] = useState<LiveListing[]>([]);
  const [liveLoading, setLiveLoading] = useState(false);

  // Sync listing price & region whenever a finding is sent into Authenticity
  useEffect(() => {
    if (!selectedFinding) return;
    const jpyVal = Math.round(
      convertBetweenCurrencies(
        selectedFinding.price,
        selectedFinding.currency,
        'JPY',
        fx.rates,
      ),
    );
    if (jpyVal > 0) {
      setListingPriceJpy(String(jpyVal));
    }
    if (['Solaris Japan', 'Ninoma', 'Animota', 'AmiAmi Pre-owned', 'Mandarake', 'Mercari JP', 'Yahoo Auctions JP', 'Suruga-ya'].includes(selectedFinding.source)) {
      setSellerLocation('jp');
    } else if (selectedFinding.source === 'Vinted PL/EU') {
      setSellerLocation('eu');
    } else {
      setSellerLocation('unknown');
    }
  }, [selectedFinding, fx.rates]);

  // Fetch cached live listings so direct purchase links are ready here too
  useEffect(() => {
    let active = true;
    setLiveLoading(true);
    fetchLiveListings(figure.id, false)
      .then((res) => {
        if (active) setLiveListings(res.listings);
      })
      .catch(() => {
        if (active) setLiveListings([]);
      })
      .finally(() => {
        if (active) setLiveLoading(false);
      });
    return () => {
      active = false;
    };
  }, [figure.id]);

  // Optional photo analysis via server-side Gemini
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoResult, setPhotoResult] = useState<PhotoInspectionResult | null>(null);

  useEffect(() => {
    setPhotoPreview(null);
    setPhotoResult(null);
    setPhotoError('');
    setPhotoLoading(false);
  }, [figure.id]);

  const stats = useMemo(
    () => computeSnapshotStats(snapshots.filter((s) => s.figureId === figure.id)),
    [snapshots, figure.id],
  );

  const anomaly = useMemo(
    () => assessPriceAnomaly(Number(listingPriceJpy) || 0, stats.medianJpy || figure.msrpJpy),
    [listingPriceJpy, stats.medianJpy, figure.msrpJpy],
  );

  const maxScore = useMemo(
    () => AUTH_CHECKLIST.reduce((acc, item) => acc + item.weight, 0),
    [],
  );

  const rawScore = useMemo(
    () =>
      AUTH_CHECKLIST.reduce(
        (acc, item) => acc + (checkedIds[item.id] ? item.weight : 0),
        0,
      ),
    [checkedIds],
  );

  const highRiskOverride =
    anomaly.status === 'suspicious' || sellerLocation === 'cn';

  const statusMeta = useMemo(() => {
    const ratio = maxScore > 0 ? rawScore / maxScore : 0;
    if (highRiskOverride) {
      return {
        label: 'High risk',
        tone: 'text-[#f87171]',
        summary:
          anomaly.status === 'suspicious'
            ? 'Price is far below authentic market range. Treat as likely bootleg unless proven otherwise.'
            : 'Mainland China secondary listings carry elevated counterfeit risk for Hdge Calne Ca figures.',
      };
    }
    if (ratio >= 0.78 && anomaly.status === 'normal') {
      return {
        label: 'Low risk',
        tone: 'text-[#34d399]',
        summary: 'Most authenticity signals verified and price matches expected market range.',
      };
    }
    return {
      label: 'Inspect closely',
      tone: 'text-[#fbbf24]',
      summary: 'Complete the remaining checks and request clear uncropped box + base photos before paying.',
    };
  }, [rawScore, maxScore, highRiskOverride, anomaly.status]);

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError('');
    setPhotoResult(null);

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Please choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setPhotoError('Image must be 4 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setPhotoPreview(dataUrl);
      const base64 = dataUrl.split(',')[1] ?? '';
      setPhotoLoading(true);
      try {
        const res = await runPhotoInspection(figure.id, file.type, base64);
        setPhotoResult(res);
      } catch (err) {
        setPhotoError(err instanceof Error ? err.message : 'Photo inspection failed.');
      } finally {
        setPhotoLoading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const groups: Array<'Box & Seals' | 'Sculpt & Paint' | 'Listing & Seller'> = [
    'Box & Seals',
    'Sculpt & Paint',
    'Listing & Seller',
  ];

  const sortedInStock = useMemo(
    () => sortLiveListings(liveListings, fx.rates).filter((l) => l.inStock).slice(0, 6),
    [liveListings, fx.rates],
  );

  const barcodeStatus = useMemo(() => {
    if (!selectedFinding?.barcode) return null;
    if (selectedFinding.barcode === figure.janCode) {
      return { matches: true, text: `JAN ${selectedFinding.barcode} matches catalog spec` };
    }
    return {
      matches: false,
      text: `Listing JAN ${selectedFinding.barcode} differs from current reissue JAN ${figure.janCode} — verify edition release year.`,
    };
  }, [selectedFinding?.barcode, figure.janCode]);

  return (
    <div className="space-y-6">
      {/* Active Finding Being Verified */}
      {selectedFinding && (
        <section
          aria-label="Inspecting selected listing"
          className="bg-[#131822] border border-[#00d1c1]/40 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-medium text-[#00d1c1]">
              {`Inspecting Finding · ${selectedFinding.source}${selectedFinding.variantLabel ? ` · ${selectedFinding.variantLabel}` : ''}`}
            </div>
            <div className="text-sm font-semibold text-[#fafafa]">{selectedFinding.title}</div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9aa6b8] font-mono tabular-nums">
              <span>{formatCurrency(selectedFinding.price, selectedFinding.currency)}</span>
              {selectedFinding.inStock !== undefined && (
                <span>{selectedFinding.inStock ? '· In stock' : '· Sold out reference'}</span>
              )}
              {barcodeStatus && (
                <span className={barcodeStatus.matches ? 'text-[#34d399]' : 'text-[#fbbf24]'}>
                  {`· ${barcodeStatus.text}`}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {selectedFinding.url && (
              <a
                href={selectedFinding.url}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#00d1c1] text-[#091016] text-xs font-semibold hover:bg-[#1de3d4] transition-colors whitespace-nowrap"
              >
                {selectedFinding.inStock === false ? 'View Listing' : `Buy on ${selectedFinding.source}`}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {onCalculateFinding && (
              <button
                type="button"
                onClick={() => onCalculateFinding(selectedFinding)}
                className="h-9 px-3 rounded-lg border border-[#2a3446] bg-[#18202e] hover:bg-[#222d40] text-xs font-medium text-[#e2e8f0] whitespace-nowrap cursor-pointer"
              >
                Calculate Import
              </button>
            )}
            {onSelectFinding && (
              <button
                type="button"
                onClick={() => onSelectFinding(null)}
                aria-label="Clear selected listing"
                className="p-2 text-[#7d8a9d] hover:text-[#fafafa] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </section>
      )}

      {/* Assessment Summary Strip */}
      <section className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          {statusMeta.label === 'Low risk' ? (
            <ShieldCheck className="w-7 h-7 text-[#34d399] shrink-0 mt-0.5" />
          ) : (
            <ShieldAlert className={`w-7 h-7 shrink-0 mt-0.5 ${statusMeta.tone}`} />
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#8a96a8]">
              <span>{figure.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{`JAN ${figure.janCode}`}</span>
            </div>
            <h2 className={`text-xl font-display font-bold mt-0.5 ${statusMeta.tone}`} data-testid="auth-risk-label">
              {statusMeta.label}
            </h2>
            <p className="text-xs text-[#cbd5e1] mt-1 max-w-2xl">{statusMeta.summary}</p>
          </div>
        </div>
        <div className="text-left md:text-right shrink-0">
          <div className="text-xs text-[#8a96a8]">Checklist score</div>
          <div className="text-2xl font-mono font-bold tabular-nums text-[#fafafa]">
            {`${rawScore} / ${maxScore}`}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Structured Checklist */}
        <section className="lg:col-span-7 bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6 space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-semibold text-[#fafafa]">
              Authenticity Verification Checklist
            </h3>
            <button
              type="button"
              onClick={() => setCheckedIds({})}
              className="text-xs text-[#8a96a8] hover:text-[#fafafa] cursor-pointer"
            >
              Clear checks
            </button>
          </div>

          {groups.map((groupName) => (
            <div key={groupName} className="space-y-2.5">
              <h4 className="text-xs font-semibold text-[#9aa6b8] border-b border-[#1e2635] pb-1.5">
                {groupName}
              </h4>
              {AUTH_CHECKLIST.filter((item) => item.group === groupName).map((item) => {
                const checked = Boolean(checkedIds[item.id]);
                return (
                  <label
                    key={item.id}
                    className={`flex items-start gap-3 p-3 rounded-lg border transition-colors cursor-pointer ${
                      checked
                        ? 'bg-[#00d1c1]/10 border-[#00d1c1]/40'
                        : 'bg-[#0e1117] border-[#202838] hover:border-[#2e3a50]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCheck(item.id)}
                      className="mt-0.5 accent-[#00d1c1]"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-medium text-[#e2e8f0]">{item.label}</span>
                        <span className="text-[11px] font-mono text-[#7d8a9d] shrink-0">
                          {`+${item.weight} pts`}
                        </span>
                      </div>
                      <p className="text-xs text-[#8a96a8] mt-0.5">{item.detail}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          ))}
        </section>

        {/* Right: Price Anomaly Check + Model-Specific Hints + Optional Photo Check */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6 space-y-4">
            <h3 className="text-base font-display font-semibold text-[#fafafa]">
              Price &amp; Origin Red-Flag Check
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
              <div>
                <label htmlFor="auth-listing-price" className="block text-xs font-medium text-[#9aa6b8] mb-1">
                  Listing Price (JPY)
                </label>
                <input
                  id="auth-listing-price"
                  type="number"
                  min={0}
                  step="any"
                  placeholder={
                    stats.medianJpy > 0
                      ? `Real median: ${stats.medianJpy}`
                      : `Catalog MSRP: ${figure.msrpJpy}`
                  }
                  value={listingPriceJpy}
                  onChange={(e) => setListingPriceJpy(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm font-mono tabular-nums text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                />
              </div>

              <div>
                <label htmlFor="auth-origin" className="block text-xs font-medium text-[#9aa6b8] mb-1">
                  Ship-From Region
                </label>
                <select
                  id="auth-origin"
                  value={sellerLocation}
                  onChange={(e) => setSellerLocation(e.target.value as 'jp' | 'eu' | 'cn' | 'unknown')}
                  className="w-full h-10 px-3 rounded-lg bg-[#0e1117] border border-[#2a3446] text-sm text-[#fafafa] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00d1c1]"
                >
                  <option value="jp">Japan (verified store / Mercari JP)</option>
                  <option value="eu">Poland / EU collector</option>
                  <option value="unknown">Other / unverified seller</option>
                  <option value="cn">Mainland China (high counterfeit risk)</option>
                </select>
              </div>
            </div>

            {Number(listingPriceJpy) > 0 && (
              <div
                data-testid="auth-price-warning"
                className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                  anomaly.status === 'suspicious'
                    ? 'bg-[#2a1a1d] border-[#5c2b33] text-[#fca5a5]'
                    : anomaly.status === 'caution'
                      ? 'bg-[#292115] border-[#5a421f] text-[#fcd34d]'
                      : 'bg-[#122521] border-[#1f5146] text-[#6ee7b7]'
                }`}
              >
                {anomaly.status === 'normal' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>
                  {anomaly.message}
                  <span className="block mt-1 opacity-80 font-mono tabular-nums">
                    {stats.medianJpy > 0
                      ? `Real-sales median: ${formatJpy(stats.medianJpy)}`
                      : `Catalog MSRP baseline: ${formatJpy(figure.msrpJpy)} (samples excluded)`}
                  </span>
                </span>
              </div>
            )}

            <div className="border-t border-[#1e2635] pt-4">
              <h4 className="text-xs font-semibold text-[#cbd5e1] mb-2">
                {`${figure.shortName} Specific Tells`}
              </h4>
              <ul className="space-y-1.5 text-xs text-[#9aa6b8] list-disc pl-4">
                {figure.authHints.map((hint) => (
                  <li key={hint}>{hint}</li>
                ))}
              </ul>
            </div>
          </section>

          {/* Optional Listing Photo Inspection */}
          <section className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6 space-y-3">
            <h3 className="text-base font-display font-semibold text-[#fafafa]">
              Listing Photo Review
            </h3>
            <p className="text-xs text-[#8a96a8]">
              Upload a clear box or figure photo to inspect visible mold seams, paint sheen, and branding (requires server API key).
            </p>

            <label className="flex flex-col items-center justify-center p-4 rounded-lg border border-dashed border-[#334155] hover:border-[#00d1c1] bg-[#0e1117] transition-colors cursor-pointer text-xs text-[#94a3b8]">
              <Upload className="w-5 h-5 mb-1.5 text-[#64748b]" />
              <span>Choose JPEG, PNG, or WebP (max 4 MB)</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoUpload} className="sr-only" />
            </label>

            {photoPreview && (
              <div className="rounded-lg overflow-hidden border border-[#232b3a] max-h-52 bg-[#0e1117]">
                <img src={photoPreview} alt="Uploaded listing preview" className="w-full h-full object-contain max-h-52" />
              </div>
            )}

            {photoLoading && (
              <div className="flex items-center gap-2 text-xs text-[#94a3b8]">
                <Loader2 className="w-4 h-4 animate-spin text-[#00d1c1]" />
                Analyzing listing photo…
              </div>
            )}

            {photoError && (
              <div className="p-3 rounded-lg bg-[#2a1a1d] border border-[#5c2b33] text-xs text-[#fca5a5]">
                {photoError}
              </div>
            )}

            {photoResult && (
              <div className="p-3.5 rounded-lg bg-[#0e1117] border border-[#2a3446] space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#fafafa]">{photoResult.riskLevel}</span>
                  <span className="text-[#8a96a8]">{`Confidence: ${photoResult.confidence}`}</span>
                </div>
                <p className="text-[#cbd5e1]">{photoResult.summary}</p>
                {photoResult.redFlags.length > 0 && (
                  <div>
                    <div className="font-medium text-[#fca5a5] mb-1">Red flags</div>
                    <ul className="list-disc pl-4 text-[#cbd5e1] space-y-0.5">
                      {photoResult.redFlags.map((f) => (
                        <li key={f}>{f}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {photoResult.positiveSignals.length > 0 && (
                  <div>
                    <div className="font-medium text-[#6ee7b7] mb-1">Positive signals</div>
                    <ul className="list-disc pl-4 text-[#cbd5e1] space-y-0.5">
                      {photoResult.positiveSignals.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Direct Authentication References & Live Purchase Links */}
      <section className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6 space-y-5">
        <div>
          <h3 className="text-base font-display font-semibold text-[#fafafa]">
            Direct Authentication &amp; Purchase Links
          </h3>
          <p className="text-xs text-[#8a96a8] mt-0.5">
            Verify official sculpt photos and counterfeit notices, or jump directly to live in-stock listings.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {figure.mfcUrl && (
            <a
              href={figure.mfcUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-3 rounded-lg bg-[#0e1117] border border-[#232b3a] hover:border-[#00d1c1]/60 transition-colors flex flex-col justify-between gap-1"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[#00d1c1]">
                MyFigureCollection
                <ExternalLink className="w-3.5 h-3.5" />
              </div>
              <div className="text-[11px] text-[#8a96a8]">Official entry, box photos &amp; bootleg alerts</div>
            </a>
          )}

          <a
            href={`https://www.amiami.com/eng/search/list/?s_keywords=${encodeURIComponent(figure.janCode)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="p-3 rounded-lg bg-[#0e1117] border border-[#232b3a] hover:border-[#00d1c1]/60 transition-colors flex flex-col justify-between gap-1"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#e2e8f0]">
              AmiAmi (JAN Search)
              <ExternalLink className="w-3.5 h-3.5 text-[#8a96a8]" />
            </div>
            <div className="text-[11px] font-mono text-[#8a96a8]">{`JAN ${figure.janCode}`}</div>
          </a>

          <a
            href={`https://order.mandarake.co.jp/order/listPage/list?keyword=${encodeURIComponent(figure.janCode)}&lang=en`}
            target="_blank"
            rel="noopener noreferrer"
            className="p-3 rounded-lg bg-[#0e1117] border border-[#232b3a] hover:border-[#00d1c1]/60 transition-colors flex flex-col justify-between gap-1"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#e2e8f0]">
              Mandarake (JAN Search)
              <ExternalLink className="w-3.5 h-3.5 text-[#8a96a8]" />
            </div>
            <div className="text-[11px] text-[#8a96a8]">Verified JP pre-owned branches</div>
          </a>

          <a
            href={`https://www.1999.co.jp/eng/search?typ1_c=101&cat=&state=&sold=0&sortid=6&searchkey=${encodeURIComponent(figure.janCode)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="p-3 rounded-lg bg-[#0e1117] border border-[#232b3a] hover:border-[#00d1c1]/60 transition-colors flex flex-col justify-between gap-1"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#e2e8f0]">
              HobbySearch 1999
              <ExternalLink className="w-3.5 h-3.5 text-[#8a96a8]" />
            </div>
            <div className="text-[11px] text-[#8a96a8]">Original release specs &amp; retail archive</div>
          </a>
        </div>

        <div className="pt-4 border-t border-[#1e2635]">
          <h4 className="text-xs font-semibold text-[#cbd5e1] mb-3">
            In-Stock Purchase Links (Live Feeds)
          </h4>
          {liveLoading ? (
            <div className="text-xs text-[#8a96a8] flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00d1c1]" />
              Loading live store links…
            </div>
          ) : sortedInStock.length === 0 ? (
            <p className="text-xs text-[#8a96a8]">
              No live in-stock listings matched this sculpt on the connected JSON feeds right now. Use the JAN search links above for Japanese secondary stores.
            </p>
          ) : (
            <div className="divide-y divide-[#1e2635]">
              {sortedInStock.map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#fafafa] truncate">
                      {`${item.storeName} · ${item.variantLabel}`}
                    </div>
                    <div className="text-[11px] text-[#8a96a8] truncate">{item.title}</div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-[#cbd5e1]">
                      {`${formatCurrency(item.price, item.currency)} · ${formatPln(item.pricePln ?? 0)}`}
                    </span>
                    {onSelectFinding && (
                      <button
                        type="button"
                        onClick={() =>
                          onSelectFinding({
                            title: item.title,
                            source: item.storeName,
                            url: item.url,
                            price: item.price,
                            currency: item.currency,
                            barcode: item.barcode,
                            inStock: item.inStock,
                            variantLabel: item.variantLabel,
                          })
                        }
                        className="font-sans text-xs text-[#cbd5e1] hover:text-[#fafafa] cursor-pointer"
                      >
                        Inspect
                      </button>
                    )}
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-sans inline-flex items-center gap-1 text-xs font-semibold text-[#00d1c1] hover:underline"
                    >
                      Buy
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
