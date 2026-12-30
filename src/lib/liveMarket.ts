import type {
  CurrencyCode,
  ItemCondition,
  LiveListing,
  LiveStoreId,
  SnapshotSource,
} from './types';

export interface RawShopifySuggestProduct {
  id?: number;
  title?: string;
  handle?: string;
  url?: string;
  price?: string | number;
  price_min?: string | number;
  price_max?: string | number;
  compare_at_price_min?: string | number | null;
  available?: boolean;
  image?: string | null;
}

export interface RawShopifyProductVariant {
  id?: number;
  title?: string;
  price?: number; // cents for USD, JPY * 100 for JPY stores on Shopify
  compare_at_price?: number | null;
  sku?: string | null;
  barcode?: string | null;
  available?: boolean;
}

export interface RawShopifyProductJson {
  id?: number;
  title?: string;
  handle?: string;
  available?: boolean;
  featured_image?: string | null;
  images?: string[];
  variants?: RawShopifyProductVariant[];
}

export function sanitizeExternalUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function stripTrackingParams(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of ['_pos', '_psq', '_psid', '_ss', '_sid', 'variant']) {
      parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

/**
 * Matches an external store product title to a tracked Calne Ca figure ID,
 * rejecting unrelated search noise and sibling variants (e.g. No. 13 or Kimono).
 */
export function matchesFigureTitle(title: string, figureId: string): boolean {
  const t = title.toLowerCase().replace(/\s+/g, ' ').trim();

  // Common false positives from broad keyword search
  if (
    t.includes('calendar') ||
    t.includes('calender') ||
    t.includes('puzzle') ||
    t.includes('love is war') ||
    t.includes('kurumi') ||
    t.includes('pa-15') ||
    t.includes('stylist') ||
    t.includes('hiryu') ||
    t.includes('sailor') ||
    t.includes('no.13') ||
    t.includes('no. 13') ||
    t.includes('ishibai')
  ) {
    return false;
  }

  const mentionsCalneOrCa =
    t.includes('calne') ||
    t.includes('ca calra') ||
    t.includes('calra') ||
    t.includes('calcium');

  if (!mentionsCalneOrCa) {
    return false;
  }

  switch (figureId) {
    case 'hdge-12-calra': {
      return (
        t.includes('no.12') ||
        t.includes('no. 12') ||
        t.includes('ca calra') ||
        t.includes('prisoner') ||
        t.includes('paper plane') ||
        t.includes('shuujin')
      );
    }
    case 'memorial-15th': {
      if (t.includes('japanese style') || t.includes('kimono') || t.includes('wa-style')) {
        return false;
      }
      return t.includes('15th memorial') || t.includes('15th anniversary');
    }
    case 'hdge-01-nurse': {
      if (
        t.includes('no.12') ||
        t.includes('no. 12') ||
        t.includes('calra') ||
        t.includes('no.7') ||
        t.includes('no. 7') ||
        t.includes('crab') ||
        t.includes('15th') ||
        t.includes('strange blue')
      ) {
        return false;
      }
      return t.includes('nurse') || t.includes('hdge');
    }
    case 'hdge-07-crab': {
      return t.includes('crab') || t.includes('no.7') || t.includes('no. 7');
    }
    default:
      return false;
  }
}

export function isReissueTitle(title: string): boolean {
  const t = title.toLowerCase();
  return t.includes('re-release') || t.includes('resale') || t.includes('re-run') || t.includes('reissue');
}

export function isPreOrderTitle(title: string): boolean {
  const t = title.toLowerCase();
  return (
    t.includes('pre-order') ||
    t.includes('pre order') ||
    t.includes('2027 re-release') ||
    t.includes('re-run') ||
    t.includes('resale 26') ||
    t.includes('early bird')
  );
}

export function mapVariantCondition(variantTitle: string): ItemCondition {
  const v = variantTitle.toLowerCase();
  if (v.includes('pre owned') || v.includes('pre-owned') || v.includes('used')) {
    return 'Opened (Near Mint)';
  }
  if (v.includes('damage')) {
    return 'Box Damage';
  }
  return 'Sealed (Mint)';
}

function parsePositiveNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export interface NormalizeStoreMeta {
  storeId: LiveStoreId;
  storeName: SnapshotSource;
  region: 'JP' | 'US' | 'HK';
  origin: string;
  currency: CurrencyCode;
}

export function normalizeShopifySuggestProducts(
  products: RawShopifySuggestProduct[],
  meta: NormalizeStoreMeta,
  figureId: string,
): LiveListing[] {
  const out: LiveListing[] = [];

  for (const p of products) {
    const title = typeof p.title === 'string' ? p.title.replace(/\u3000/g, ' ').trim() : '';
    const handle = typeof p.handle === 'string' ? p.handle.trim() : '';
    if (!title || !handle) continue;
    if (!matchesFigureTitle(title, figureId)) continue;

    const price = parsePositiveNumber(p.price) || parsePositiveNumber(p.price_max);
    if (price <= 0) continue;

    // Skip obvious deposit-only entries ($1-$85 range on non-JPY figures)
    if (meta.currency !== 'JPY' && price < 85) continue;

    const rawUrl = p.url ? `${meta.origin}${p.url.startsWith('/') ? p.url : `/${p.url}`}` : `${meta.origin}/products/${handle}`;
    const safeUrl = sanitizeExternalUrl(rawUrl);
    if (!safeUrl) continue;

    const imageUrl = sanitizeExternalUrl(p.image ?? undefined);
    const inStock = Boolean(p.available);
    const compareAt = parsePositiveNumber(p.compare_at_price_min);

    out.push({
      id: `${meta.storeId}:${handle}`,
      storeId: meta.storeId,
      storeName: meta.storeName,
      region: meta.region,
      title,
      variantLabel: 'Standard Listing',
      condition: 'Sealed (Mint)',
      price,
      currency: meta.currency,
      compareAtPrice: compareAt > price ? compareAt : undefined,
      inStock,
      url: stripTrackingParams(safeUrl),
      imageUrl,
      isPreOrder: isPreOrderTitle(title),
      isReissue: isReissueTitle(title),
    });
  }

  return out;
}

export function normalizeSolarisProductVariants(
  product: RawShopifyProductJson,
  meta: NormalizeStoreMeta,
  figureId: string,
): LiveListing[] {
  const title = typeof product.title === 'string' ? product.title.replace(/\u3000/g, ' ').trim() : '';
  const handle = typeof product.handle === 'string' ? product.handle.trim() : '';
  if (!title || !handle) return [];
  if (!matchesFigureTitle(title, figureId)) return [];

  const safeUrl = sanitizeExternalUrl(`${meta.origin}/products/${handle}`);
  if (!safeUrl) return [];

  const rawImg =
    (typeof product.featured_image === 'string' && product.featured_image) ||
    (Array.isArray(product.images) ? product.images[0] : undefined);
  const imageUrl = sanitizeExternalUrl(rawImg);

  const variants = Array.isArray(product.variants) ? product.variants : [];
  const results: LiveListing[] = [];

  for (const v of variants) {
    const cents = typeof v.price === 'number' ? v.price : 0;
    if (!Number.isFinite(cents) || cents <= 0) continue;
    const price = Number((cents / 100).toFixed(2));
    const compareAtCents = typeof v.compare_at_price === 'number' ? v.compare_at_price : 0;
    const compareAtPrice = compareAtCents > cents ? Number((compareAtCents / 100).toFixed(2)) : undefined;
    const variantTitle = typeof v.title === 'string' && v.title.trim() ? v.title.trim() : 'Standard';
    const barcode =
      typeof v.barcode === 'string' && /^\d{8,14}$/.test(v.barcode.trim())
        ? v.barcode.trim()
        : undefined;

    results.push({
      id: `${meta.storeId}:${handle}:${v.id ?? variantTitle}`,
      storeId: meta.storeId,
      storeName: meta.storeName,
      region: meta.region,
      title,
      variantLabel: variantTitle,
      condition: mapVariantCondition(variantTitle),
      price,
      currency: meta.currency,
      compareAtPrice,
      inStock: Boolean(v.available),
      url: safeUrl,
      imageUrl,
      barcode,
      isPreOrder: isPreOrderTitle(title) || isPreOrderTitle(variantTitle),
      isReissue: isReissueTitle(title),
    });
  }

  return results;
}

export function priceToPln(price: number, currency: CurrencyCode, rates: Record<CurrencyCode, number>): number {
  const rate = rates[currency];
  if (!Number.isFinite(price) || !Number.isFinite(rate) || price <= 0 || rate <= 0) return 0;
  return price * rate;
}

export function sortLiveListings(
  listings: LiveListing[],
  rates: Record<CurrencyCode, number>,
): LiveListing[] {
  return [...listings]
    .map((item) => ({
      ...item,
      pricePln: priceToPln(item.price, item.currency, rates),
    }))
    .sort((a, b) => {
      if (a.inStock !== b.inStock) {
        return a.inStock ? -1 : 1;
      }
      return (a.pricePln ?? 0) - (b.pricePln ?? 0);
    });
}

export interface LiveMarketSummary {
  totalCount: number;
  inStockCount: number;
  storeCount: number;
  lowestInStock: LiveListing | null;
  medianInStockPln: number;
}

export function summarizeLiveMarket(
  listings: LiveListing[],
  rates: Record<CurrencyCode, number>,
): LiveMarketSummary {
  const sorted = sortLiveListings(listings, rates);
  const inStock = sorted.filter((l) => l.inStock && (l.pricePln ?? 0) > 0);
  const stores = new Set(sorted.map((l) => l.storeId));

  let medianInStockPln = 0;
  if (inStock.length > 0) {
    const mid = Math.floor(inStock.length / 2);
    if (inStock.length % 2 === 1) {
      medianInStockPln = inStock[mid]?.pricePln ?? 0;
    } else {
      medianInStockPln = ((inStock[mid - 1]?.pricePln ?? 0) + (inStock[mid]?.pricePln ?? 0)) / 2;
    }
  }

  return {
    totalCount: sorted.length,
    inStockCount: inStock.length,
    storeCount: stores.size,
    lowestInStock: inStock[0] ?? null,
    medianInStockPln,
  };
}
