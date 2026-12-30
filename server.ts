import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type Request, type Response } from 'express';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_FALLBACK_RATES,
  FIGURE_CATALOG,
  SEED_SNAPSHOTS,
} from './src/data/catalog';
import {
  matchesFigureTitle,
  normalizeShopifySuggestProducts,
  normalizeSolarisProductVariants,
  sortLiveListings,
  type NormalizeStoreMeta,
  type RawShopifyProductJson,
  type RawShopifySuggestProduct,
} from './src/lib/liveMarket';
import type {
  CurrencyCode,
  FxRatesResponse,
  ItemCondition,
  LiveListing,
  LiveMarketResponse,
  LiveSourceStatus,
  PhotoInspectionResult,
  PriceSnapshot,
  SnapshotSource,
} from './src/lib/types';

// Load both .env and .env.local (without overwriting already-injected runtime env vars)
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const SNAPSHOTS_FILE = path.join(DATA_DIR, 'snapshots.json');

const ALLOWED_CURRENCIES: CurrencyCode[] = ['JPY', 'EUR', 'USD', 'GBP', 'CNY'];
const ALLOWED_CONDITIONS: ItemCondition[] = [
  'Sealed (Mint)',
  'Opened (Near Mint)',
  'Box Damage',
  'No Box (Loose)',
];
const ALLOWED_SOURCES: SnapshotSource[] = [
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

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// ---------------------------------------------------------------------------
// Live NBP (National Bank of Poland) Table A FX rates with 30-min cache
// ---------------------------------------------------------------------------
let fxCache: { data: FxRatesResponse; expiresAt: number } | null = null;

async function fetchNbpRates(forceRefresh = false): Promise<FxRatesResponse> {
  if (!forceRefresh && fxCache && Date.now() < fxCache.expiresAt) {
    return fxCache.data;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch('https://api.nbp.pl/api/exchangerates/tables/A/?format=json', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`NBP API responded ${res.status}`);
    }
    const payload = (await res.json()) as Array<{
      effectiveDate?: string;
      rates?: Array<{ code?: string; mid?: number }>;
    }>;
    const table = payload[0];
    if (!table || !Array.isArray(table.rates)) {
      throw new Error('Unexpected NBP API payload');
    }

    const rates: Record<CurrencyCode, number> = { ...DEFAULT_FALLBACK_RATES };
    for (const entry of table.rates) {
      if (entry.code && typeof entry.mid === 'number' && entry.mid > 0) {
        if (ALLOWED_CURRENCIES.includes(entry.code as CurrencyCode)) {
          rates[entry.code as CurrencyCode] = entry.mid;
        }
      }
    }

    const data: FxRatesResponse = {
      base: 'PLN',
      rates,
      source: 'NBP Table A (live)',
      effectiveDate: table.effectiveDate ?? new Date().toISOString().slice(0, 10),
      fetchedAt: new Date().toISOString(),
      stale: false,
    };

    fxCache = { data, expiresAt: Date.now() + 30 * 60 * 1000 };
    return data;
  } catch {
    if (fxCache) {
      return { ...fxCache.data, stale: true };
    }
    return {
      base: 'PLN',
      rates: { ...DEFAULT_FALLBACK_RATES },
      source: 'Reference fallback (offline)',
      effectiveDate: 'offline',
      fetchedAt: new Date().toISOString(),
      stale: true,
    };
  } finally {
    clearTimeout(timeout);
  }
}

// ---------------------------------------------------------------------------
// Real-time public figurine store APIs (allowlisted HTTPS origins only)
// ---------------------------------------------------------------------------
const LIVE_STORES: Array<
  NormalizeStoreMeta & { endpointType: string; enrichVariants?: boolean; maxEnrich?: number }
> = [
  {
    storeId: 'solaris',
    storeName: 'Solaris Japan',
    region: 'JP',
    origin: 'https://solarisjapan.com',
    currency: 'USD',
    endpointType: 'Shopify Suggest + Variant JSON',
    enrichVariants: true,
    maxEnrich: 5,
  },
  {
    storeId: 'ninoma',
    storeName: 'Ninoma',
    region: 'JP',
    origin: 'https://ninoma.com',
    currency: 'JPY',
    endpointType: 'Shopify Suggest JSON',
  },
  {
    storeId: 'animota',
    storeName: 'Animota',
    region: 'JP',
    origin: 'https://animota.net',
    currency: 'USD',
    endpointType: 'Shopify Suggest JSON',
  },
  {
    storeId: 'kappahobby',
    storeName: 'Kappa Hobby',
    region: 'US',
    origin: 'https://www.kappahobby.com',
    currency: 'USD',
    endpointType: 'Shopify Suggest JSON',
  },
  {
    storeId: 'exfigure',
    storeName: 'ExFigure',
    region: 'HK',
    origin: 'https://www.exfigure.com',
    currency: 'USD',
    endpointType: 'Shopify Suggest JSON',
  },
];

const EXTERNAL_TRACKER_STATUSES: LiveSourceStatus[] = [
  {
    id: 'nbp',
    name: 'NBP Table A',
    region: 'PL',
    endpointType: 'Official REST JSON',
    status: 'live',
    detail: 'National Bank of Poland mid-rates powering live PLN conversions.',
    url: 'https://api.nbp.pl/api/exchangerates/tables/A/?format=json',
  },
  {
    id: 'amiami',
    name: 'AmiAmi',
    region: 'JP',
    endpointType: 'Internal API (Cloudflare)',
    status: 'blocked',
    detail: 'Protected by Cloudflare challenge (HTTP 403) against automated server reads.',
    url: 'https://www.amiami.com/eng/',
  },
  {
    id: 'figurememo',
    name: 'FigureMemo',
    region: 'Global',
    endpointType: 'Web tracker (Cloudflare)',
    status: 'blocked',
    detail: 'Protected by Cloudflare challenge (HTTP 403); no public unauthenticated API.',
    url: 'https://figurememo.com/',
  },
  {
    id: 'tenji-mfc',
    name: 'MyFigureCollection (Tenji)',
    region: 'Global',
    endpointType: 'Community wrapper (OpenAPI)',
    status: 'unavailable',
    detail: 'OpenAPI spec reachable, but upstream item endpoints returned HTTP 500.',
    url: 'https://api.tenji.moe/docs',
  },
  {
    id: 'mandarake',
    name: 'Mandarake',
    region: 'JP',
    endpointType: 'No public JSON API',
    status: 'blocked',
    detail: 'Server-rendered storefront without a documented public developer API.',
    url: 'https://order.mandarake.co.jp/',
  },
];

const LIVE_CACHE_TTL_MS = 10 * 60 * 1000;
const liveMarketCache = new Map<string, { data: LiveMarketResponse; expiresAt: number }>();

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; CalneCaTracker/1.0)',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function queryLiveStore(
  store: (typeof LIVE_STORES)[number],
  figureId: string,
  searchQuery: string,
): Promise<{ listings: LiveListing[]; status: LiveSourceStatus }> {
  const startedAt = Date.now();
  const suggestUrl = new URL('/search/suggest.json', store.origin);
  suggestUrl.searchParams.set('q', searchQuery);
  suggestUrl.searchParams.set('resources[type]', 'product');
  suggestUrl.searchParams.set('resources[limit]', '10');

  try {
    const payload = await fetchJsonWithTimeout<{
      resources?: { results?: { products?: RawShopifySuggestProduct[] } };
    }>(suggestUrl.toString(), 6500);

    const rawProducts = payload.resources?.results?.products ?? [];
    let listings: LiveListing[] = [];

    if (store.enrichVariants) {
      const matchedHandles = rawProducts
        .filter((p) => typeof p.title === 'string' && typeof p.handle === 'string' && matchesFigureTitle(p.title, figureId))
        .map((p) => (p.handle ?? '').trim())
        .filter((h) => /^[a-z0-9-]+$/i.test(h))
        .slice(0, store.maxEnrich ?? 5);

      const variantSettled = await Promise.allSettled(
        matchedHandles.map(async (handle) => {
          const productUrl = new URL(`/products/${encodeURIComponent(handle)}.js`, store.origin);
          const productJson = await fetchJsonWithTimeout<RawShopifyProductJson>(productUrl.toString(), 5500);
          return normalizeSolarisProductVariants(productJson, store, figureId);
        }),
      );

      for (const r of variantSettled) {
        if (r.status === 'fulfilled') {
          listings.push(...r.value);
        }
      }

      if (listings.length === 0) {
        listings = normalizeShopifySuggestProducts(rawProducts, store, figureId);
      }
    } else {
      listings = normalizeShopifySuggestProducts(rawProducts, store, figureId);
    }

    const latencyMs = Date.now() - startedAt;
    return {
      listings,
      status: {
        id: store.storeId,
        name: store.storeName,
        region: store.region,
        endpointType: store.endpointType,
        status: 'live',
        detail:
          listings.length > 0
            ? `${listings.length} matched listing${listings.length === 1 ? '' : 's'} (${store.currency})`
            : `Connected (${store.currency}) — no active listings for this sculpt right now`,
        url: store.origin,
        latencyMs,
        listingCount: listings.length,
      },
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const msg = err instanceof Error ? err.message : 'Request failed';
    return {
      listings: [],
      status: {
        id: store.storeId,
        name: store.storeName,
        region: store.region,
        endpointType: store.endpointType,
        status: 'unavailable',
        detail: `Temporarily unreachable (${msg})`,
        url: store.origin,
        latencyMs,
        listingCount: 0,
      },
    };
  }
}

async function fetchLiveMarketForFigure(
  figureId: string,
  forceRefresh = false,
): Promise<LiveMarketResponse> {
  const cached = liveMarketCache.get(figureId);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return { ...cached.data, cached: true };
  }

  const figure = FIGURE_CATALOG.find((f) => f.id === figureId);
  if (!figure) {
    throw new Error('Unknown figure selected.');
  }

  const [fx, storeSettled] = await Promise.all([
    fetchNbpRates(false),
    Promise.all(LIVE_STORES.map((store) => queryLiveStore(store, figure.id, figure.searchQuery))),
  ]);

  const combinedListings = storeSettled.flatMap((r) => r.listings);
  const storeStatuses = storeSettled.map((r) => r.status);
  const sorted = sortLiveListings(combinedListings, fx.rates);

  const response: LiveMarketResponse = {
    figureId: figure.id,
    fetchedAt: new Date().toISOString(),
    cached: false,
    listings: sorted,
    sources: [...storeStatuses, ...EXTERNAL_TRACKER_STATUSES],
  };

  liveMarketCache.set(figureId, { data: response, expiresAt: Date.now() + LIVE_CACHE_TTL_MS });
  return response;
}

// ---------------------------------------------------------------------------
// Atomic JSON persistence for /data/snapshots.json
// ---------------------------------------------------------------------------
function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readSnapshots(): PriceSnapshot[] {
  ensureDataDir();
  if (!fs.existsSync(SNAPSHOTS_FILE)) {
    writeSnapshots(SEED_SNAPSHOTS);
    return [...SEED_SNAPSHOTS];
  }
  try {
    const raw = fs.readFileSync(SNAPSHOTS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [...SEED_SNAPSHOTS];
    }
    return parsed as PriceSnapshot[];
  } catch {
    return [...SEED_SNAPSHOTS];
  }
}

function writeSnapshots(snapshots: PriceSnapshot[]): void {
  ensureDataDir();
  const tmpFile = `${SNAPSHOTS_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(snapshots, null, 2), 'utf-8');
  fs.renameSync(tmpFile, SNAPSHOTS_FILE);
}

function sanitizeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function isValidIsoDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const parsed = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === raw;
}

function normalizePhotoInspection(raw: unknown): PhotoInspectionResult {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const allowedRisk: PhotoInspectionResult['riskLevel'][] = ['Low risk', 'Inspect closely', 'High risk'];
  const allowedConfidence: PhotoInspectionResult['confidence'][] = ['Low', 'Medium', 'High'];
  const toStrings = (val: unknown): string[] =>
    Array.isArray(val) ? val.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).slice(0, 12) : [];

  const riskLevel = allowedRisk.includes(obj.riskLevel as PhotoInspectionResult['riskLevel'])
    ? (obj.riskLevel as PhotoInspectionResult['riskLevel'])
    : 'Inspect closely';
  const confidence = allowedConfidence.includes(obj.confidence as PhotoInspectionResult['confidence'])
    ? (obj.confidence as PhotoInspectionResult['confidence'])
    : 'Low';

  return {
    riskLevel,
    confidence,
    summary: typeof obj.summary === 'string' && obj.summary.trim() ? obj.summary.trim() : 'Photo review completed with limited detail.',
    redFlags: toStrings(obj.redFlags),
    positiveSignals: toStrings(obj.positiveSignals),
    nextChecks: toStrings(obj.nextChecks),
  };
}

function extractCitations(steps: unknown): Array<{ url: string; title?: string }> {
  const sources: Array<{ url: string; title?: string }> = [];
  const seen = new Set<string>();
  if (!Array.isArray(steps)) return sources;
  for (const step of steps) {
    if (step && typeof step === 'object' && (step as { type?: string }).type === 'model_output') {
      const content = (step as { content?: unknown[] }).content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (block && typeof block === 'object' && (block as { type?: string }).type === 'text') {
          const annotations = (block as { annotations?: unknown[] }).annotations;
          if (!Array.isArray(annotations)) continue;
          for (const ann of annotations) {
            if (
              ann &&
              typeof ann === 'object' &&
              (ann as { type?: string }).type === 'url_citation' &&
              typeof (ann as { url?: unknown }).url === 'string'
            ) {
              const safeUrl = sanitizeHttpUrl((ann as { url: string }).url);
              if (safeUrl && !seen.has(safeUrl)) {
                seen.add(safeUrl);
                sources.push({
                  url: safeUrl,
                  title: typeof (ann as { title?: unknown }).title === 'string' ? (ann as { title: string }).title : undefined,
                });
              }
            }
          }
        }
      }
    }
  }
  return sources;
}

// ---------------------------------------------------------------------------
// Express App
// ---------------------------------------------------------------------------
const app = express();
app.disable('x-powered-by');
app.use((_req: Request, res: Response, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '6mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    app: 'calne-ca-tracker',
    status: 'ok',
    geminiConfigured: getGeminiClient() !== null,
  });
});

app.get('/api/fx-rates', async (req: Request, res: Response) => {
  const force = req.query.refresh === '1';
  const rates = await fetchNbpRates(force);
  res.json(rates);
});

app.get('/api/live-sources', (_req: Request, res: Response) => {
  const liveStoreStatuses: LiveSourceStatus[] = LIVE_STORES.map((store) => ({
    id: store.storeId,
    name: store.storeName,
    region: store.region,
    endpointType: store.endpointType,
    status: 'live',
    detail: `Public JSON feed (${store.currency})`,
    url: store.origin,
  }));
  res.json({ sources: [...liveStoreStatuses, ...EXTERNAL_TRACKER_STATUSES] });
});

app.get('/api/live-listings', async (req: Request, res: Response) => {
  const figureId = typeof req.query.figureId === 'string' ? req.query.figureId.trim() : '';
  const forceRefresh = req.query.refresh === '1';
  if (!FIGURE_CATALOG.some((f) => f.id === figureId)) {
    res.status(400).json({ error: 'Unknown figure selected.' });
    return;
  }
  try {
    const payload = await fetchLiveMarketForFigure(figureId, forceRefresh);
    res.json(payload);
  } catch (err) {
    console.error('Live market feed error:', err);
    res.status(502).json({ error: 'Could not query live store feeds.' });
  }
});

app.get('/api/snapshots', (_req: Request, res: Response) => {
  const snapshots = readSnapshots().sort((a, b) => b.date.localeCompare(a.date));
  res.json({ snapshots });
});

app.post('/api/snapshots', async (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const figureId = typeof body.figureId === 'string' ? body.figureId : '';
  const date = typeof body.date === 'string' ? body.date : '';
  const price = Number(body.price);
  const currency = typeof body.currency === 'string' ? (body.currency as CurrencyCode) : 'JPY';
  const source = typeof body.source === 'string' ? (body.source as SnapshotSource) : 'Other';
  const condition = typeof body.condition === 'string' ? (body.condition as ItemCondition) : 'Opened (Near Mint)';
  const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 280) : '';
  const url = sanitizeHttpUrl(body.url);

  if (!FIGURE_CATALOG.some((f) => f.id === figureId)) {
    res.status(400).json({ error: 'Unknown figure selected.' });
    return;
  }
  if (!isValidIsoDate(date)) {
    res.status(400).json({ error: 'Date must be a valid YYYY-MM-DD calendar date.' });
    return;
  }
  if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) {
    res.status(400).json({ error: 'Price must be a positive number.' });
    return;
  }
  if (!ALLOWED_CURRENCIES.includes(currency)) {
    res.status(400).json({ error: 'Unsupported currency.' });
    return;
  }
  if (!ALLOWED_SOURCES.includes(source)) {
    res.status(400).json({ error: 'Unsupported listing source.' });
    return;
  }
  if (!ALLOWED_CONDITIONS.includes(condition)) {
    res.status(400).json({ error: 'Unsupported item condition.' });
    return;
  }

  const fx = await fetchNbpRates(false);
  const priceJpy =
    currency === 'JPY'
      ? Math.round(price)
      : Math.round((price * fx.rates[currency]) / fx.rates.JPY);

  const snapshot: PriceSnapshot = {
    id: crypto.randomUUID(),
    figureId,
    date,
    price,
    currency,
    priceJpy,
    source,
    condition,
    notes,
    url,
    isBaseline: false,
    createdAt: new Date().toISOString(),
  };

  const existing = readSnapshots();
  const next = [snapshot, ...existing];
  writeSnapshots(next);
  res.status(201).json({ snapshot });
});

app.delete('/api/snapshots/:id', (req: Request, res: Response) => {
  const id = String(req.params.id ?? '').trim();
  if (!id) {
    res.status(400).json({ error: 'Snapshot id is required.' });
    return;
  }
  const existing = readSnapshots();
  const filtered = existing.filter((s) => s.id !== id);
  if (filtered.length === existing.length) {
    res.status(404).json({ error: 'Snapshot not found.' });
    return;
  }
  writeSnapshots(filtered);
  res.json({ deletedId: id });
});

app.post('/api/snapshots/reset', (_req: Request, res: Response) => {
  writeSnapshots(SEED_SNAPSHOTS);
  res.json({ snapshots: SEED_SNAPSHOTS });
});

app.post('/api/market-lookup', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Live web market lookup is unavailable because GEMINI_API_KEY is not configured on the server.',
    });
    return;
  }

  const body = req.body as Record<string, unknown>;
  const figureId = typeof body.figureId === 'string' ? body.figureId : '';
  const figure = FIGURE_CATALOG.find((f) => f.id === figureId);
  if (!figure) {
    res.status(400).json({ error: 'Unknown figure selected.' });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Search current secondary market listings and retail/reissue status for "${figure.name}" (Union Creative, JAN ${figure.janCode}). Summarize observed price ranges in JPY/USD/EUR across stores like AmiAmi, Solaris Japan, Mandarake, Plaza Japan, Nin-Nin-Game, or eBay, and note any active pre-order or reissue window. Be concise and factual.`,
      tools: [{ type: 'google_search' }],
      store: false,
    });

    const summary = interaction.output_text?.trim();
    if (!summary) {
      res.status(502).json({ error: 'No market summary was returned.' });
      return;
    }

    res.json({
      summary,
      sources: extractCitations(interaction.steps),
      queriedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Market lookup error:', err);
    res.status(502).json({ error: 'Failed to reach the live market lookup service.' });
  }
});

app.post('/api/inspect-photo', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Listing photo inspection is unavailable because GEMINI_API_KEY is not configured on the server.',
    });
    return;
  }

  const body = req.body as Record<string, unknown>;
  const figureId = typeof body.figureId === 'string' ? body.figureId : '';
  const mimeType = typeof body.mimeType === 'string' ? body.mimeType : '';
  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';

  const figure = FIGURE_CATALOG.find((f) => f.id === figureId);
  if (!figure) {
    res.status(400).json({ error: 'Unknown figure selected.' });
    return;
  }
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    res.status(400).json({ error: 'Only JPEG, PNG, or WebP listing photos are supported.' });
    return;
  }
  if (!imageBase64 || imageBase64.length > 5_500_000) {
    res.status(400).json({ error: 'Image must be under ~4 MB.' });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a careful anime scale-figure authenticity reviewer. Only evaluate visible evidence in the photo; never pretend to see details that are obscured or blurry. Distinguish real risks from photo-quality limits.',
      input: [
        { type: 'image', mime_type: mimeType, data: imageBase64 },
        {
          type: 'text',
          text: `Inspect this listing photo for "${figure.name}" (${figure.manufacturer}, JAN ${figure.janCode}). Look at box branding, window cut, blister tray, paint cleanliness, face symmetry, hair seam lines, glossy/oily plastic sheen, and base molding.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            riskLevel: { type: 'string', enum: ['Low risk', 'Inspect closely', 'High risk'] },
            confidence: { type: 'string', enum: ['Low', 'Medium', 'High'] },
            summary: { type: 'string' },
            redFlags: { type: 'array', items: { type: 'string' } },
            positiveSignals: { type: 'array', items: { type: 'string' } },
            nextChecks: { type: 'array', items: { type: 'string' } },
          },
          required: ['riskLevel', 'confidence', 'summary', 'redFlags', 'positiveSignals', 'nextChecks'],
        },
      },
      store: false,
    });

    const rawJson = interaction.output_text?.trim();
    if (!rawJson) {
      res.status(502).json({ error: 'Photo inspection returned no result.' });
      return;
    }
    const parsed = normalizePhotoInspection(JSON.parse(rawJson));
    res.json({ result: parsed });
  } catch (err) {
    console.error('Photo inspection error:', err);
    res.status(502).json({ error: 'Failed to analyze listing photo.' });
  }
});

// ---------------------------------------------------------------------------
// Static & Vite middleware mounting
// ---------------------------------------------------------------------------
async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'disable-hmr-client-ws',
          enforce: 'post',
          transform(code, id) {
            if (id.includes('/vite/dist/client/client.mjs')) {
              return code.replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* HMR WebSocket disabled in Express middleware mode */',
              );
            }
            return null;
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Calne Ca Tracker listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
