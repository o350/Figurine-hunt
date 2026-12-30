import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { fetchLiveListings } from '../lib/api';
import { formatCurrency, formatPln } from '../lib/format';
import { sortLiveListings, summarizeLiveMarket } from '../lib/liveMarket';
import type {
  FigureSpec,
  FxRatesResponse,
  LiveListing,
  LiveSourceStatus,
  SelectedFinding,
} from '../lib/types';

interface LiveMarketPanelProps {
  figure: FigureSpec;
  fx: FxRatesResponse;
  storageLocked?: boolean;
  onSendToCalculator: (finding: SelectedFinding) => void;
  onAuthenticateListing: (finding: SelectedFinding) => void;
  onLogListing: (listing: LiveListing) => Promise<void>;
}

export function LiveMarketPanel({
  figure,
  fx,
  storageLocked = false,
  onSendToCalculator,
  onAuthenticateListing,
  onLogListing,
}: LiveMarketPanelProps) {
  const [listings, setListings] = useState<LiveListing[]>([]);
  const [sources, setSources] = useState<LiveSourceStatus[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string>('');
  const [cached, setCached] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const [loggingId, setLoggingId] = useState<string | null>(null);
  const [loggedIds, setLoggedIds] = useState<Set<string>>(() => new Set());
  const requestIdRef = useRef(0);

  const loadFeed = useCallback(
    async (refresh = false) => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError('');
      try {
        const res = await fetchLiveListings(figure.id, refresh);
        if (reqId !== requestIdRef.current) return;
        setListings(res.listings);
        setSources(res.sources);
        setFetchedAt(res.fetchedAt);
        setCached(res.cached);
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        setError(err instanceof Error ? err.message : 'Could not fetch live store feeds.');
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [figure.id],
  );

  useEffect(() => {
    setListings([]);
    setFetchedAt('');
    setError('');
    void loadFeed(false);
    return () => {
      requestIdRef.current += 1;
    };
  }, [loadFeed]);

  const sortedListings = useMemo(
    () => sortLiveListings(listings, fx.rates),
    [listings, fx.rates],
  );

  const visibleListings = useMemo(
    () => (inStockOnly ? sortedListings.filter((l) => l.inStock) : sortedListings),
    [sortedListings, inStockOnly],
  );

  const summary = useMemo(
    () => summarizeLiveMarket(listings, fx.rates),
    [listings, fx.rates],
  );

  const liveSourceCount = useMemo(
    () => sources.filter((s) => s.status === 'live').length,
    [sources],
  );

  const handleLog = async (listing: LiveListing) => {
    setLoggingId(listing.id);
    setError('');
    try {
      await onLogListing(listing);
      setLoggedIds((prev) => {
        const next = new Set(prev);
        next.add(listing.id);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not log snapshot.');
    } finally {
      setLoggingId(null);
    }
  };

  return (
    <section
      aria-label="Live store price feeds"
      className="bg-[#131822] border border-[#232b3a] rounded-xl p-5 sm:p-6 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-display font-semibold text-[#fafafa]">
            Live Store Price Feeds
          </h3>
          <p className="text-xs text-[#8a96a8] mt-0.5">
            {fetchedAt
              ? `Real-time JSON feeds across ${liveSourceCount} connected APIs · ${cached ? 'Cached (10 min)' : 'Updated'} ${new Date(fetchedAt).toLocaleTimeString()}`
              : 'Querying Solaris Japan, Ninoma, Animota, Kappa Hobby, and ExFigure…'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setInStockOnly((v) => !v)}
            aria-pressed={inStockOnly}
            className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              inStockOnly
                ? 'border-[#00d1c1] bg-[#0d272a] text-[#00d1c1]'
                : 'border-[#2a3446] bg-[#18202e] text-[#cbd5e1] hover:bg-[#222d40]'
            }`}
          >
            {inStockOnly ? 'In stock only' : 'All stock'}
          </button>

          <button
            type="button"
            onClick={() => setShowSources((v) => !v)}
            aria-expanded={showSources}
            className="h-8 inline-flex items-center gap-1 px-3 rounded-lg text-xs font-medium border border-[#2a3446] bg-[#18202e] hover:bg-[#222d40] text-[#cbd5e1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            API Sources
            {showSources ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => void loadFeed(true)}
            disabled={loading}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium border border-[#2a3446] bg-[#18202e] hover:bg-[#222d40] text-[#e2e8f0] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Compact Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-lg bg-[#0e1117] border border-[#1e2635]">
        <div>
          <div className="text-[11px] text-[#7d8a9d]">Lowest In-Stock (Item Base)</div>
          <div className="font-mono tabular-nums text-base font-semibold text-[#00d1c1] mt-0.5">
            {summary.lowestInStock ? formatPln(summary.lowestInStock.pricePln ?? 0) : '—'}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#8a96a8]">
            {summary.lowestInStock
              ? `${formatCurrency(summary.lowestInStock.price, summary.lowestInStock.currency)} · ${summary.lowestInStock.storeName}`
              : 'No in-stock listings right now'}
          </div>
        </div>

        <div className="sm:border-l sm:border-[#1e2635] sm:pl-4">
          <div className="text-[11px] text-[#7d8a9d]">Median In-Stock (PLN)</div>
          <div className="font-mono tabular-nums text-base font-semibold text-[#fafafa] mt-0.5">
            {summary.medianInStockPln > 0 ? formatPln(summary.medianInStockPln) : '—'}
          </div>
          <div className="text-[11px] text-[#8a96a8]">
            Before shipping, VAT &amp; fees
          </div>
        </div>

        <div className="sm:border-l sm:border-[#1e2635] sm:pl-4">
          <div className="text-[11px] text-[#7d8a9d]">Matched Listings</div>
          <div className="font-mono tabular-nums text-base font-semibold text-[#fafafa] mt-0.5">
            {`${summary.inStockCount} / ${summary.totalCount}`}
          </div>
          <div className="text-[11px] text-[#8a96a8]">
            {`In stock across ${summary.storeCount} store${summary.storeCount === 1 ? '' : 's'}`}
          </div>
        </div>
      </div>

      {/* Expandable Connected API Sources Matrix */}
      {showSources && sources.length > 0 && (
        <div className="rounded-lg border border-[#232b3a] bg-[#0e1117] p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h4 className="text-xs font-semibold text-[#e2e8f0]">
              Connected Figurine &amp; FX Data Sources
            </h4>
            <span className="text-[11px] text-[#7d8a9d]">
              Cloudflare-gated or failing trackers are shown honestly as inactive
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {sources.map((src) => (
              <div
                key={src.id}
                className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-[#1e2635] bg-[#131822]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        src.status === 'live'
                          ? 'bg-[#00d1c1]'
                          : src.status === 'unavailable'
                            ? 'bg-[#f59e0b]'
                            : 'bg-[#64748b]'
                      }`}
                      aria-hidden="true"
                    />
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-[#e2e8f0] hover:text-[#00d1c1] truncate inline-flex items-center gap-1"
                    >
                      {src.name}
                      <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                    </a>
                    <span className="text-[10px] font-mono text-[#7d8a9d]">{src.region}</span>
                  </div>
                  <div className="text-[11px] text-[#8a96a8] mt-0.5">{src.detail}</div>
                  <div className="text-[10px] text-[#64748b] mt-0.5">{src.endpointType}</div>
                </div>
                <div className="text-right shrink-0">
                  <span
                    className={`text-[10px] font-mono uppercase tracking-wide ${
                      src.status === 'live'
                        ? 'text-[#00d1c1]'
                        : src.status === 'unavailable'
                          ? 'text-[#f59e0b]'
                          : 'text-[#64748b]'
                    }`}
                  >
                    {src.status}
                  </span>
                  {typeof src.latencyMs === 'number' && (
                    <div className="text-[10px] font-mono tabular-nums text-[#64748b] mt-0.5">
                      {`${src.latencyMs} ms`}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-[#2a1a1d] border border-[#5c2b33] text-xs text-[#fca5a5]">
          {error}
        </div>
      )}

      {/* Live Listings Table */}
      <div className="overflow-x-auto">
        {loading && listings.length === 0 ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#8a96a8]">
            <Loader2 className="w-4 h-4 animate-spin text-[#00d1c1]" />
            Fetching real-time listings across connected stores…
          </div>
        ) : visibleListings.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#8a96a8] border border-dashed border-[#232b3a] rounded-lg">
            {inStockOnly && listings.length > 0
              ? 'All matched listings are currently sold out. Switch to "All stock" to inspect reference prices.'
              : 'No active listings matched this sculpt on the connected public feeds right now. Rare releases like No. 1 Nurse and No. 7 Crab appear primarily on Japanese secondary markets.'}
          </div>
        ) : (
          <table className="w-full text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#232b3a] text-[#8a96a8] text-left">
                <th className="py-2.5 pr-3 font-medium">Store</th>
                <th className="py-2.5 px-2 font-medium">Listing &amp; Variant</th>
                <th className="py-2.5 px-2 font-medium">Status</th>
                <th className="py-2.5 px-2 font-medium text-right">Listed</th>
                <th className="py-2.5 px-2 font-medium text-right">PLN Base</th>
                <th className="py-2.5 pl-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d2534]">
              {visibleListings.map((item) => {
                const isLogged = loggedIds.has(item.id);
                const isLogging = loggingId === item.id;
                return (
                  <tr
                    key={item.id}
                    className={`hover:bg-[#1a2230] transition-colors ${!item.inStock ? 'opacity-70' : ''}`}
                  >
                    <td className="py-3 pr-3 whitespace-nowrap align-top">
                      <div className="font-medium text-[#e2e8f0]">{item.storeName}</div>
                      <div className="text-[11px] font-mono text-[#7d8a9d]">{item.region}</div>
                    </td>

                    <td className="py-3 px-2 align-top min-w-[240px]">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#fafafa] hover:text-[#00d1c1] font-medium leading-snug inline-flex items-start gap-1"
                      >
                        <span className="line-clamp-2">{item.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0 mt-1 opacity-70" />
                      </a>
                      <div className="text-[11px] text-[#8a96a8] mt-0.5 flex flex-wrap gap-x-2">
                        <span>{item.variantLabel}</span>
                        {item.isReissue && <span>· Reissue</span>}
                        {item.isPreOrder && <span>· Pre-order</span>}
                        {item.barcode && <span className="font-mono">{`· JAN ${item.barcode}`}</span>}
                      </div>
                    </td>

                    <td className="py-3 px-2 whitespace-nowrap align-top">
                      <span className="inline-flex items-center gap-1.5 text-xs">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${item.inStock ? 'bg-[#00d1c1]' : 'bg-[#64748b]'}`}
                          aria-hidden="true"
                        />
                        <span className={item.inStock ? 'text-[#e2e8f0]' : 'text-[#8a96a8]'}>
                          {item.inStock ? 'In stock' : 'Sold out'}
                        </span>
                      </span>
                    </td>

                    <td className="py-3 px-2 text-right font-mono tabular-nums whitespace-nowrap align-top">
                      <div className="text-[#fafafa] font-medium">
                        {formatCurrency(item.price, item.currency)}
                      </div>
                      {item.compareAtPrice && (
                        <div className="text-[11px] text-[#7d8a9d] line-through">
                          {formatCurrency(item.compareAtPrice, item.currency)}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-2 text-right font-mono tabular-nums text-[#cbd5e1] whitespace-nowrap align-top">
                      {formatPln(item.pricePln ?? 0)}
                    </td>

                    <td className="py-3 pl-2 text-right whitespace-nowrap align-top">
                      <div className="inline-flex items-center gap-2.5">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`${item.inStock ? 'Buy' : 'View'} ${item.title} on ${item.storeName}`}
                          className={`inline-flex items-center gap-1 text-xs font-semibold hover:underline ${
                            item.inStock ? 'text-[#00d1c1]' : 'text-[#9aa6b8]'
                          }`}
                        >
                          {item.inStock ? 'Buy' : 'View'}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            onAuthenticateListing({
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
                          aria-label={`Authenticate ${item.storeName} ${item.variantLabel} listing`}
                          className="text-xs text-[#cbd5e1] hover:text-[#fafafa] cursor-pointer"
                        >
                          Auth
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSendToCalculator({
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
                          className="text-xs text-[#9aa6b8] hover:text-[#fafafa] cursor-pointer"
                        >
                          Calc
                        </button>
                        <button
                          type="button"
                          disabled={storageLocked || isLogging || isLogged}
                          onClick={() => void handleLog(item)}
                          aria-label={`Log ${item.storeName} ${item.variantLabel} price to history`}
                          className="inline-flex items-center gap-1 text-xs text-[#9aa6b8] hover:text-[#fafafa] disabled:text-[#64748b] disabled:opacity-60 cursor-pointer disabled:cursor-default"
                        >
                          {isLogging ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : isLogged ? (
                            <Check className="w-3 h-3" />
                          ) : (
                            <Plus className="w-3 h-3" />
                          )}
                          {isLogged ? 'Logged' : 'Log'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Direct Reference & Secondary Search Links */}
      <div className="pt-3 border-t border-[#1e2635] flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <span className="text-[#7d8a9d]">Direct lookup:</span>
        {figure.mfcUrl && (
          <a
            href={figure.mfcUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[#00d1c1] hover:underline"
          >
            MFC Database (Auth)
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
        <a
          href={`https://www.amiami.com/eng/search/list/?s_keywords=${encodeURIComponent(figure.janCode)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#00d1c1] hover:underline"
        >
          AmiAmi (JAN)
          <ExternalLink className="w-3 h-3" />
        </a>
        <a
          href={`https://order.mandarake.co.jp/order/listPage/list?keyword=${encodeURIComponent(figure.janCode)}&lang=en`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#00d1c1] hover:underline"
        >
          Mandarake (JAN)
          <ExternalLink className="w-3 h-3" />
        </a>
        <a
          href={`https://www.1999.co.jp/eng/search?typ1_c=101&cat=&state=&sold=0&sortid=6&searchkey=${encodeURIComponent(figure.janCode)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[#cbd5e1] hover:text-[#00d1c1] hover:underline"
        >
          HobbySearch (JAN)
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </section>
  );
}
