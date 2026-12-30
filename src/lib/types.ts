export type CurrencyCode = 'JPY' | 'EUR' | 'USD' | 'GBP' | 'CNY';

export type ShippingMethodId = 'air_small' | 'surface' | 'ems' | 'dhl' | 'fedex' | 'custom';

export type CarrierClearanceId = 'poczta' | 'ems_poczta' | 'dhl' | 'fedex' | 'custom';

export type HsCodeId = '9503_00_49' | '9503_00_21' | 'custom';

export type ItemCondition = 'Sealed (Mint)' | 'Opened (Near Mint)' | 'Box Damage' | 'No Box (Loose)';

export type SnapshotSource =
  | 'Solaris Japan'
  | 'Ninoma'
  | 'Animota'
  | 'Kappa Hobby'
  | 'ExFigure'
  | 'AmiAmi Pre-owned'
  | 'Mandarake'
  | 'Mercari JP'
  | 'Yahoo Auctions JP'
  | 'Suruga-ya'
  | 'eBay'
  | 'Vinted PL/EU'
  | 'Other';

export type LiveStoreId = 'solaris' | 'ninoma' | 'animota' | 'kappahobby' | 'exfigure';

export interface ReissueEvent {
  date: string; // YYYY-MM-DD
  label: string;
  priceJpy: number;
  kind: 'original' | 'reissue' | 'memorial' | 'scheduled';
}

export interface FigureSpec {
  id: string;
  shortName: string;
  name: string;
  series: string;
  manufacturer: string;
  scale: string;
  heightMm: number;
  boxedWeightKg: number;
  janCode: string;
  mfcUrl?: string;
  searchQuery: string;
  msrpJpy: number;
  msrpYear: number;
  hsCodeDefault: HsCodeId;
  imageUrl: string;
  accentLabel: string;
  events: ReissueEvent[];
  authHints: string[];
}

export interface FxRatesResponse {
  base: 'PLN';
  rates: Record<CurrencyCode, number>; // PLN per 1 unit of foreign currency
  source: 'NBP Table A (live)' | 'Reference fallback (offline)';
  effectiveDate: string;
  fetchedAt: string;
  stale: boolean;
}

export interface ImportCalcInput {
  currency: CurrencyCode;
  itemPrice: number;
  shippingPrice: number;
  insurancePrice: number;
  proxyFeeJpy: number;
  cardFxSpreadPct: number; // bank/card spread over NBP mid-rate, %
  hsCode: HsCodeId;
  customDutyRatePct: number;
  applyEuVat: boolean;
  vatRatePct: number; // 23% PL standard
  applyEu2026FlatDutyUnder150: boolean; // EU €3 flat duty rule for <= €150
  applyEu2026HandlingFee: boolean; // EU €2 handling fee per category
  itemCategoryCount: number;
  carrierClearance: CarrierClearanceId;
  customClearanceFeePln: number;
  rates: Record<CurrencyCode, number>;
}

export interface ImportCalcBreakdown {
  itemPln: number;
  itemEur: number;
  itemBankFxMarkupPln: number;
  shippingPln: number;
  insurancePln: number;
  proxyFeePln: number;
  cifCustomsValuePln: number;
  cifCustomsValueEur: number;
  isOver150Eur: boolean;
  dutyRatePct: number;
  dutyPln: number;
  euFlatDutyApplied: boolean;
  euHandlingFeePln: number;
  vatBasePln: number;
  vatPln: number;
  carrierClearancePln: number;
  totalTaxesAndFeesPln: number;
  totalLandedPln: number;
  effectiveMultiplier: number; // totalLandedPln / itemPln
  allInRatePerCurrency: number; // totalLandedPln / itemPrice
}

export interface PriceSnapshot {
  id: string;
  figureId: string;
  date: string; // YYYY-MM-DD
  price: number;
  currency: CurrencyCode;
  priceJpy: number;
  source: SnapshotSource;
  condition: ItemCondition;
  notes: string;
  url?: string;
  isBaseline: boolean;
  isSample?: boolean;
  createdAt: string;
}

export interface ForecastPoint {
  date: string; // YYYY-MM
  label: string;
  actualMedianJpy?: number;
  projectedJpy: number;
  lowJpy: number;
  highJpy: number;
  eventLabel?: string;
}

export interface AuthCheckItem {
  id: string;
  group: 'Box & Seals' | 'Sculpt & Paint' | 'Listing & Seller';
  label: string;
  detail: string;
  weight: number;
}

export interface MarketLookupResult {
  summary: string;
  sources: Array<{ url: string; title?: string }>;
  queriedAt: string;
}

export interface PhotoInspectionResult {
  riskLevel: 'Low risk' | 'Inspect closely' | 'High risk';
  confidence: 'Low' | 'Medium' | 'High';
  summary: string;
  redFlags: string[];
  positiveSignals: string[];
  nextChecks: string[];
}

export interface LiveListing {
  id: string;
  storeId: LiveStoreId;
  storeName: SnapshotSource;
  region: 'JP' | 'US' | 'HK';
  title: string;
  variantLabel: string;
  condition: ItemCondition;
  price: number;
  currency: CurrencyCode;
  compareAtPrice?: number;
  inStock: boolean;
  url: string;
  imageUrl?: string;
  barcode?: string;
  isPreOrder: boolean;
  isReissue: boolean;
  pricePln?: number;
}

export interface LiveSourceStatus {
  id: string;
  name: string;
  region: string;
  endpointType: string;
  status: 'live' | 'unavailable' | 'blocked';
  detail: string;
  url: string;
  latencyMs?: number;
  listingCount?: number;
}

export interface LiveMarketResponse {
  figureId: string;
  fetchedAt: string;
  cached: boolean;
  listings: LiveListing[];
  sources: LiveSourceStatus[];
}

export interface SelectedFinding {
  title: string;
  source: SnapshotSource;
  url?: string;
  price: number;
  currency: CurrencyCode;
  barcode?: string;
  inStock?: boolean;
  variantLabel?: string;
}

export interface AutoSnapshotStatus {
  enabled: boolean;
  running: boolean;
  lastRunAt: string | null;
  lastRunDate: string | null;
  lastAddedCount: number;
  lastError: string | null;
  nextCheckAt: string | null;
  intervalLabel: string;
}
