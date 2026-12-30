import type {
  AuthCheckItem,
  CarrierClearanceId,
  CurrencyCode,
  FigureSpec,
  PriceSnapshot,
  ShippingMethodId,
} from '../lib/types';

export const DEFAULT_FALLBACK_RATES: Record<CurrencyCode, number> = {
  JPY: 0.0258,
  EUR: 4.28,
  USD: 3.96,
  GBP: 5.12,
  CNY: 0.548,
};

export const FIGURE_CATALOG: FigureSpec[] = [
  {
    id: 'hdge-12-calra',
    shortName: 'No. 12 Ca Calra',
    name: 'Hdge Technical Statue No. 12: Ca Calra',
    series: 'Prisoner & Paper Airplane Ver. (Union Creative)',
    manufacturer: 'Union Creative International',
    scale: 'Non-scale',
    heightMm: 250,
    boxedWeightKg: 1.15,
    janCode: '4589642718512',
    mfcUrl: 'https://myfigurecollection.net/item/549488',
    searchQuery: 'calne ca hdge 12',
    msrpJpy: 22880,
    msrpYear: 2023,
    hsCodeDefault: '9503_00_49',
    imageUrl: '/src/assets/images/figure_calra_doctor_1798482548253.jpg',
    accentLabel: 'Scheduled reissue July 2027',
    events: [
      { date: '2020-03-15', label: 'Original Release', priceJpy: 18480, kind: 'original' },
      { date: '2023-07-20', label: '1st Reissue', priceJpy: 22880, kind: 'reissue' },
      { date: '2027-07-20', label: '2nd Reissue (Scheduled)', priceJpy: 22880, kind: 'scheduled' },
    ],
    authHints: [
      'Union Creative logo printed cleanly in silver/white on lower front window box.',
      'Twin-tail gradient transitions smoothly from deep charcoal to muted teal without blotchy seam bleed.',
      'Syringe accessories on hip strap sit rigidly inside molded slots with sharp needle sculpting.',
    ],
  },
  {
    id: 'memorial-15th',
    shortName: '15th Memorial 1/7',
    name: 'Calne Ca 15th Memorial Figure',
    series: '15th Anniversary Commemorative (Union Creative)',
    manufacturer: 'Union Creative International',
    scale: '1/7 Scale',
    heightMm: 260,
    boxedWeightKg: 1.65,
    janCode: '4589642718543',
    mfcUrl: 'https://myfigurecollection.net/item/2204813',
    searchQuery: 'calne ca 15th memorial',
    msrpJpy: 29700,
    msrpYear: 2026,
    hsCodeDefault: '9503_00_49',
    imageUrl: '/src/assets/images/figure_memorial_statue_1798482548105.jpg',
    accentLabel: 'Released Jan 2026',
    events: [
      { date: '2026-01-25', label: '15th Memorial Release', priceJpy: 29700, kind: 'memorial' },
    ],
    authHints: [
      'Includes Nato-kun (pill bug) headpiece sculpted cleanly with crisp matte separation.',
      'Heavy display box (~1.65 kg) with dense dual-layer clamshell blister tray.',
      'Sharp metallic paint contrast on skeletal joints vs. satin porcelain face plates.',
    ],
  },
  {
    id: 'hdge-01-nurse',
    shortName: 'No. 1 Nurse Ver.',
    name: 'Hdge Technical Statue No. 1: Calne Ca (Nurse)',
    series: 'Hdge Technical Statue (Union Creative)',
    manufacturer: 'Union Creative International',
    scale: 'Non-scale',
    heightMm: 250,
    boxedWeightKg: 1.2,
    janCode: '4562192554502',
    mfcUrl: 'https://myfigurecollection.net/item/162402',
    searchQuery: 'calne ca hdge',
    msrpJpy: 13800,
    msrpYear: 2014,
    hsCodeDefault: '9503_00_49',
    imageUrl: '/src/assets/images/figure_nurse_dark_1798482547525.jpg',
    accentLabel: 'Scarce 2014 grail',
    events: [
      { date: '2014-03-28', label: 'Original Release', priceJpy: 13800, kind: 'original' },
    ],
    authHints: [
      'High counterfeit frequency on secondary markets — verify authentic window box tape seals.',
      'Authentic nurse coat edges show crisp tattered sculpting, never rounded soft flash plastic.',
      'Leg hydraulics and mechanical spine parts align symmetrically without warped soft-PVC pegs.',
    ],
  },
  {
    id: 'hdge-07-crab',
    shortName: 'No. 7 Crab Ver.',
    name: 'Hdge Technical Statue No. 7: Calne Ca (Crab)',
    series: 'Hdge Technical Statue (Union Creative)',
    manufacturer: 'Union Creative International',
    scale: 'Non-scale',
    heightMm: 245,
    boxedWeightKg: 1.35,
    janCode: '4562192556407',
    mfcUrl: 'https://myfigurecollection.net/item/205515',
    searchQuery: 'calne ca crab',
    msrpJpy: 15800,
    msrpYear: 2015,
    hsCodeDefault: '9503_00_49',
    imageUrl: '/src/assets/images/figure_nurse_dark_1798482547525.jpg',
    accentLabel: 'Low market supply',
    events: [
      { date: '2015-07-15', label: 'Standard / Crab Release', priceJpy: 15800, kind: 'original' },
    ],
    authHints: [
      'Wistaria / metallic purple highlights remain crisp with no oily sheen.',
      'Check original manufacturer copyright imprint (`© Deino / © Crypton`) on base underside.',
      'Wide claw assembly fits tightly into back sockets without gap droop.',
    ],
  },
];

export interface ShippingPreset {
  id: ShippingMethodId;
  label: string;
  etaDays: string;
  defaultJpyByWeight: (weightKg: number) => number;
  recommendedClearance: CarrierClearanceId;
  notes: string;
}

export const SHIPPING_PRESETS: ShippingPreset[] = [
  {
    id: 'air_small',
    label: 'Air Small Packet (Reg.)',
    etaDays: '10–21 days',
    defaultJpyByWeight: (w) => Math.round((2150 + Math.max(0, w - 0.5) * 1900) / 100) * 100,
    recommendedClearance: 'poczta',
    notes: 'Only available when box dimensions stay ≤ 90 cm sum & ≤ 2 kg.',
  },
  {
    id: 'surface',
    label: 'Surface Parcel (Sea)',
    etaDays: '45–90 days',
    defaultJpyByWeight: (w) => Math.round((2500 + Math.max(0, w - 0.5) * 900) / 100) * 100,
    recommendedClearance: 'poczta',
    notes: 'Lowest freight cost for heavy 1/7 boxes; slow sea transit.',
  },
  {
    id: 'ems',
    label: 'EMS (Japan Post)',
    etaDays: '5–10 days',
    defaultJpyByWeight: (w) => Math.round((4600 + Math.max(0, w - 0.5) * 2600) / 100) * 100,
    recommendedClearance: 'ems_poczta',
    notes: 'Tracked & insured; cleared in Poland by Poczta Polska.',
  },
  {
    id: 'dhl',
    label: 'DHL Express',
    etaDays: '3–5 days',
    defaultJpyByWeight: (w) => Math.round((6200 + Math.max(0, w - 0.5) * 3400) / 100) * 100,
    recommendedClearance: 'dhl',
    notes: 'Fastest door-to-door; volumetric box weight applies.',
  },
  {
    id: 'fedex',
    label: 'FedEx Priority',
    etaDays: '3–6 days',
    defaultJpyByWeight: (w) => Math.round((5600 + Math.max(0, w - 0.5) * 3100) / 100) * 100,
    recommendedClearance: 'fedex',
    notes: 'Often slightly cheaper than DHL on oversized AmiAmi boxes.',
  },
  {
    id: 'custom',
    label: 'Custom shipping',
    etaDays: 'Manual',
    defaultJpyByWeight: () => 4500,
    recommendedClearance: 'poczta',
    notes: 'Enter exact seller quote from checkout or proxy invoice.',
  },
];

export const CARRIER_CLEARANCE_FEES_PLN: Record<
  CarrierClearanceId,
  { label: string; feePln: number; note: string }
> = {
  poczta: {
    label: 'Poczta Polska (Postal)',
    feePln: 23,
    note: 'Standard postal customs presentation & declaration handling (~8.50–23 PLN depending on value/procedure).',
  },
  ems_poczta: {
    label: 'EMS via Poczta Polska',
    feePln: 23,
    note: 'Standard EMS clearance fee paid upon delivery or via online payment link.',
  },
  dhl: {
    label: 'DHL Express Brokerage',
    feePln: 69,
    note: 'DHL PL disbursement/brokerage minimum fee (often 69 PLN or ~2% of taxes, whichever is higher).',
  },
  fedex: {
    label: 'FedEx PL Brokerage',
    feePln: 55,
    note: 'Typical FedEx Poland customs advancement fee on non-EU shipments.',
  },
  custom: {
    label: 'Custom clearance fee',
    feePln: 0,
    note: 'Set your exact courier or customs agency fee in PLN.',
  },
};

export const PROXY_PRESETS = [
  { id: 'direct', label: 'Direct store (0 JPY)', feeJpy: 0 },
  { id: 'zenmarket', label: 'ZenMarket (500 JPY)', feeJpy: 500 },
  { id: 'buyee', label: 'Buyee (300 + plan ~800 JPY)', feeJpy: 800 },
  { id: 'fromjapan', label: 'FromJapan (300 JPY)', feeJpy: 300 },
  { id: 'neokyo', label: 'Neokyo (250 JPY)', feeJpy: 250 },
];

export const AUTH_CHECKLIST: AuthCheckItem[] = [
  {
    id: 'box-logo',
    group: 'Box & Seals',
    label: 'Crisp Union Creative / Hdge box branding',
    detail: 'Official box displays sharp logos, clear typography, and exact character name without misspellings.',
    weight: 2,
  },
  {
    id: 'box-jan',
    group: 'Box & Seals',
    label: 'JAN barcode matches catalog spec',
    detail: 'Verify the 13-digit Japanese Article Number printed on the box back against the official release JAN.',
    weight: 2,
  },
  {
    id: 'box-seal',
    group: 'Box & Seals',
    label: 'Authentic circular factory tape / blister fit',
    detail: 'Inner clear clamshell snaps cleanly around limbs and base; no loose plastic bags replacing trays.',
    weight: 1,
  },
  {
    id: 'sculpt-face',
    group: 'Sculpt & Paint',
    label: 'Sharp face decals & eye registration',
    detail: 'Pupils, eyelashes, and mouth line sit symmetrically with matte/satin skin — no shiny wax sheen.',
    weight: 2,
  },
  {
    id: 'sculpt-mech',
    group: 'Sculpt & Paint',
    label: 'Clean mechanical edges & shading',
    detail: 'No visible mold flash, sloppy black paint bleed, or drooping joints on slender biomechanical limbs.',
    weight: 2,
  },
  {
    id: 'sculpt-stamp',
    group: 'Sculpt & Paint',
    label: 'Copyright stamp molded under base',
    detail: 'Base underside carries clean raised/engraved © Deino / © Crypton Future Media / manufacturer text.',
    weight: 1,
  },
  {
    id: 'listing-photos',
    group: 'Listing & Seller',
    label: 'Original in-hand photos (not promo renders)',
    detail: 'Seller provides real photos from multiple angles; no stolen stock shots or cropped watermarks.',
    weight: 2,
  },
  {
    id: 'listing-region',
    group: 'Listing & Seller',
    label: 'Low-risk origin & transparent description',
    detail: 'Ships from verified Japan/EU shop or collector; does not label item "China version" or "unbranded".',
    weight: 2,
  },
];

export const SEED_SNAPSHOTS: PriceSnapshot[] = [
  // Illustrative sample rows only — excluded from medians, forecasts, and price warnings.
  // Hdge No. 12: Ca Calra
  { id: 'seed-c-1', figureId: 'hdge-12-calra', date: '2024-06-15', price: 24800, currency: 'JPY', priceJpy: 24800, source: 'Mandarake', condition: 'Opened (Near Mint)', notes: 'Sample data · Box A-', isBaseline: true, isSample: true, createdAt: '2024-06-15T10:00:00Z' },
  { id: 'seed-c-2', figureId: 'hdge-12-calra', date: '2024-10-12', price: 26500, currency: 'JPY', priceJpy: 26500, source: 'AmiAmi Pre-owned', condition: 'Opened (Near Mint)', notes: 'Sample data · Grade A/B', isBaseline: true, isSample: true, createdAt: '2024-10-12T10:00:00Z' },
  { id: 'seed-c-3', figureId: 'hdge-12-calra', date: '2025-02-20', price: 29200, currency: 'JPY', priceJpy: 29200, source: 'Mercari JP', condition: 'Sealed (Mint)', notes: 'Sample data · Post-reissue dry-up', isBaseline: true, isSample: true, createdAt: '2025-02-20T10:00:00Z' },
  { id: 'seed-c-4', figureId: 'hdge-12-calra', date: '2025-07-08', price: 32500, currency: 'JPY', priceJpy: 32500, source: 'Yahoo Auctions JP', condition: 'Sealed (Mint)', notes: 'Sample data · Peak auction close', isBaseline: true, isSample: true, createdAt: '2025-07-08T10:00:00Z' },
  { id: 'seed-c-5', figureId: 'hdge-12-calra', date: '2025-11-18', price: 31800, currency: 'JPY', priceJpy: 31800, source: 'Suruga-ya', condition: 'Opened (Near Mint)', notes: 'Sample data · Complete with box', isBaseline: true, isSample: true, createdAt: '2025-11-18T10:00:00Z' },
  { id: 'seed-c-6', figureId: 'hdge-12-calra', date: '2026-03-04', price: 29600, currency: 'JPY', priceJpy: 29600, source: 'AmiAmi Pre-owned', condition: 'Opened (Near Mint)', notes: 'Sample data · Mild cool-down after 15th release', isBaseline: true, isSample: true, createdAt: '2026-03-04T10:00:00Z' },
  { id: 'seed-c-7', figureId: 'hdge-12-calra', date: '2026-07-19', price: 27400, currency: 'JPY', priceJpy: 27400, source: 'Mandarake', condition: 'Sealed (Mint)', notes: 'Sample data · 2nd reissue announcement dip', isBaseline: true, isSample: true, createdAt: '2026-07-19T10:00:00Z' },
  { id: 'seed-c-8', figureId: 'hdge-12-calra', date: '2026-11-28', price: 25900, currency: 'JPY', priceJpy: 25900, source: 'Mercari JP', condition: 'Opened (Near Mint)', notes: 'Sample data · Pre-order PO window active', isBaseline: true, isSample: true, createdAt: '2026-11-28T10:00:00Z' },

  // 15th Memorial 1/7
  { id: 'seed-m-1', figureId: 'memorial-15th', date: '2026-01-28', price: 29700, currency: 'JPY', priceJpy: 29700, source: 'AmiAmi Pre-owned', condition: 'Sealed (Mint)', notes: 'Sample data · Launch MSRP', isBaseline: true, isSample: true, createdAt: '2026-01-28T10:00:00Z' },
  { id: 'seed-m-2', figureId: 'memorial-15th', date: '2026-04-12', price: 33400, currency: 'JPY', priceJpy: 33400, source: 'Mercari JP', condition: 'Sealed (Mint)', notes: 'Sample data · Retail sold out', isBaseline: true, isSample: true, createdAt: '2026-04-12T10:00:00Z' },
  { id: 'seed-m-3', figureId: 'memorial-15th', date: '2026-06-22', price: 35800, currency: 'JPY', priceJpy: 35800, source: 'Solaris Japan', condition: 'Sealed (Mint)', notes: 'Sample data · New stock', isBaseline: true, isSample: true, createdAt: '2026-06-22T10:00:00Z' },
  { id: 'seed-m-4', figureId: 'memorial-15th', date: '2026-09-10', price: 34900, currency: 'JPY', priceJpy: 34900, source: 'Mandarake', condition: 'Opened (Near Mint)', notes: 'Sample data · Store stock Nakano', isBaseline: true, isSample: true, createdAt: '2026-09-10T10:00:00Z' },
  { id: 'seed-m-5', figureId: 'memorial-15th', date: '2026-12-05', price: 37200, currency: 'JPY', priceJpy: 37200, source: 'Yahoo Auctions JP', condition: 'Sealed (Mint)', notes: 'Sample data · Holiday demand bump', isBaseline: true, isSample: true, createdAt: '2026-12-05T10:00:00Z' },

  // Hdge No. 1 Nurse
  { id: 'seed-n-1', figureId: 'hdge-01-nurse', date: '2025-01-14', price: 38500, currency: 'JPY', priceJpy: 38500, source: 'Mandarake', condition: 'Opened (Near Mint)', notes: 'Sample data · Authentic w/ box', isBaseline: true, isSample: true, createdAt: '2025-01-14T10:00:00Z' },
  { id: 'seed-n-2', figureId: 'hdge-01-nurse', date: '2025-06-30', price: 42000, currency: 'JPY', priceJpy: 42000, source: 'Yahoo Auctions JP', condition: 'Box Damage', notes: 'Sample data · Slight corner crease', isBaseline: true, isSample: true, createdAt: '2025-06-30T10:00:00Z' },
  { id: 'seed-n-3', figureId: 'hdge-01-nurse', date: '2026-02-11', price: 44500, currency: 'JPY', priceJpy: 44500, source: 'Suruga-ya', condition: 'Opened (Near Mint)', notes: 'Sample data · Complete blister', isBaseline: true, isSample: true, createdAt: '2026-02-11T10:00:00Z' },
  { id: 'seed-n-4', figureId: 'hdge-01-nurse', date: '2026-08-19', price: 46800, currency: 'JPY', priceJpy: 46800, source: 'Mercari JP', condition: 'Sealed (Mint)', notes: 'Sample data · Rare unopened listing', isBaseline: true, isSample: true, createdAt: '2026-08-19T10:00:00Z' },
  { id: 'seed-n-5', figureId: 'hdge-01-nurse', date: '2026-12-01', price: 45900, currency: 'JPY', priceJpy: 45900, source: 'Mandarake', condition: 'Opened (Near Mint)', notes: 'Sample data · Latest store listing', isBaseline: true, isSample: true, createdAt: '2026-12-01T10:00:00Z' },

  // Hdge No. 7 Crab
  { id: 'seed-cr-1', figureId: 'hdge-07-crab', date: '2025-03-08', price: 34000, currency: 'JPY', priceJpy: 34000, source: 'Mandarake', condition: 'Opened (Near Mint)', notes: 'Sample data · Standard crab ver.', isBaseline: true, isSample: true, createdAt: '2025-03-08T10:00:00Z' },
  { id: 'seed-cr-2', figureId: 'hdge-07-crab', date: '2025-09-14', price: 36800, currency: 'JPY', priceJpy: 36800, source: 'Mercari JP', condition: 'Opened (Near Mint)', notes: 'Sample data · Clean wing/claw joints', isBaseline: true, isSample: true, createdAt: '2025-09-14T10:00:00Z' },
  { id: 'seed-cr-3', figureId: 'hdge-07-crab', date: '2026-05-22', price: 39200, currency: 'JPY', priceJpy: 39200, source: 'Yahoo Auctions JP', condition: 'Sealed (Mint)', notes: 'Sample data · Unopened auction', isBaseline: true, isSample: true, createdAt: '2026-05-22T10:00:00Z' },
  { id: 'seed-cr-4', figureId: 'hdge-07-crab', date: '2026-11-12', price: 38400, currency: 'JPY', priceJpy: 38400, source: 'AmiAmi Pre-owned', condition: 'Opened (Near Mint)', notes: 'Sample data · Grade B/B', isBaseline: true, isSample: true, createdAt: '2026-11-12T10:00:00Z' },
];
