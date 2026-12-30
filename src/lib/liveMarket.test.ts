import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  matchesFigureTitle,
  normalizeShopifySuggestProducts,
  normalizeSolarisProductVariants,
  sanitizeExternalUrl,
  sortLiveListings,
  summarizeLiveMarket,
} from './liveMarket.ts';
import type { CurrencyCode, LiveListing } from './types.ts';

const RATES: Record<CurrencyCode, number> = {
  JPY: 0.0254,
  USD: 4.14,
  EUR: 4.42,
  GBP: 5.28,
  CNY: 0.62,
};

describe('matchesFigureTitle', () => {
  it('matches Ca Calra No. 12 and rejects No. 13 and calendars', () => {
    assert.equal(
      matchesFigureTitle(
        'Shuujin to Kami Hikouki - Ca Calra - Nato-kun - Hdge (No.12) - 2027 Re-release',
        'hdge-12-calra',
      ),
      true,
    );
    assert.equal(
      matchesFigureTitle(
        'Hdge Technical Statue No. 12 Ca Calne Calne Ca Prisoner and Paper Plane Ver. Resale 26',
        'hdge-12-calra',
      ),
      true,
    );
    assert.equal(
      matchesFigureTitle('Calcium - Hdge (No.13) - Sailor Fuku Ver.', 'hdge-12-calra'),
      false,
    );
    assert.equal(matchesFigureTitle('Katsunou Puzzle Calender', 'hdge-12-calra'), false);
  });

  it('matches 15th Memorial and excludes Japanese Style kimono variant', () => {
    assert.equal(matchesFigureTitle('Vocaloid - Calne Ca - 15th Memorial', 'memorial-15th'), true);
    assert.equal(
      matchesFigureTitle('Calne Ca JAPANESE Style 15th Memorial Costume', 'memorial-15th'),
      false,
    );
    assert.equal(
      matchesFigureTitle('Vocaloid - Hatsune Miku - Love is War', 'memorial-15th'),
      false,
    );
  });

  it('matches Nurse and Crab independently without cross-matching', () => {
    assert.equal(
      matchesFigureTitle('Vocaloid - Calne Ca - Hdge - Nurse Cos ver.', 'hdge-01-nurse'),
      true,
    );
    assert.equal(
      matchesFigureTitle('Vocaloid - Calne Ca - Hdge No.7 - Ca, Crab Form Version', 'hdge-01-nurse'),
      false,
    );
    assert.equal(
      matchesFigureTitle('Vocaloid - Calne Ca - Hdge No.7 - Ca, Crab Form Version', 'hdge-07-crab'),
      true,
    );
  });
});

describe('sanitizeExternalUrl', () => {
  it('blocks javascript and data schemes while normalizing protocol-relative https URLs', () => {
    assert.equal(sanitizeExternalUrl('javascript:alert(1)'), undefined);
    assert.equal(sanitizeExternalUrl('data:text/html,hi'), undefined);
    assert.equal(
      sanitizeExternalUrl('//cdn.shopify.com/image.jpg'),
      'https://cdn.shopify.com/image.jpg',
    );
    assert.equal(
      sanitizeExternalUrl('https://solarisjapan.com/products/test'),
      'https://solarisjapan.com/products/test',
    );
  });
});

describe('normalizeShopifySuggestProducts', () => {
  it('skips zero-price, deposit-only non-JPY items, and non-matching noise', () => {
    const out = normalizeShopifySuggestProducts(
      [
        {
          title: 'Hdge Technical Statue No. 12 Ca Calne Prisoner and Paper Plane Ver. Resale 26',
          handle: 'calne-12',
          url: '/products/calne-12?_pos=1&_psq=calne',
          price: '22880',
          available: true,
          image: '//cdn.shopify.com/s/test.jpg',
        },
        {
          title: 'Calne Ca No. 12 Placeholder',
          handle: 'zero-item',
          price: '0.00',
          available: false,
        },
        {
          title: 'Kantoku Artist Calendar 2024',
          handle: 'calendar',
          price: '8803',
          available: true,
        },
      ],
      {
        storeId: 'ninoma',
        storeName: 'Ninoma',
        region: 'JP',
        origin: 'https://ninoma.com',
        currency: 'JPY',
      },
      'hdge-12-calra',
    );
    assert.equal(out.length, 1);
    assert.equal(out[0]?.price, 22880);
    assert.equal(out[0]?.currency, 'JPY');
    assert.equal(out[0]?.url, 'https://ninoma.com/products/calne-12');
    assert.equal(out[0]?.imageUrl, 'https://cdn.shopify.com/s/test.jpg');
  });

  it('filters out low deposit listings on USD stores', () => {
    const out = normalizeShopifySuggestProducts(
      [
        {
          title: '[Pre-Order] Hdge Technical Statue No.12 Ca Calra (Reissue)',
          handle: 'deposit-item',
          price: '60.00',
          available: true,
        },
      ],
      {
        storeId: 'kappahobby',
        storeName: 'Kappa Hobby',
        region: 'US',
        origin: 'https://www.kappahobby.com',
        currency: 'USD',
      },
      'hdge-12-calra',
    );
    assert.equal(out.length, 0);
  });
});

describe('normalizeSolarisProductVariants', () => {
  it('expands Brand New, Pre Owned, and Early Bird variants with exact barcode and condition', () => {
    const out = normalizeSolarisProductVariants(
      {
        title: 'Shuujin to Kami Hikouki - Ca Calra - Nato-kun - Hdge (No.12) - 2027 Re-release',
        handle: 'ca-calra-2027',
        variants: [
          { id: 1, title: 'Brand New', price: 16604, barcode: '4589642718512', available: true },
          { id: 2, title: 'Pre Owned', price: 14594, barcode: '4589642718512', available: false },
          {
            id: 3,
            title: 'Early Bird',
            price: 13995,
            compare_at_price: 14427,
            barcode: '4589642718512',
            available: true,
          },
        ],
      },
      {
        storeId: 'solaris',
        storeName: 'Solaris Japan',
        region: 'JP',
        origin: 'https://solarisjapan.com',
        currency: 'USD',
      },
      'hdge-12-calra',
    );
    assert.equal(out.length, 3);
    assert.equal(out[0]?.price, 166.04);
    assert.equal(out[0]?.condition, 'Sealed (Mint)');
    assert.equal(out[1]?.condition, 'Opened (Near Mint)');
    assert.equal(out[1]?.inStock, false);
    assert.equal(out[2]?.compareAtPrice, 144.27);
    assert.equal(out[2]?.barcode, '4589642718512');
  });
});

describe('sortLiveListings & summarizeLiveMarket', () => {
  it('sorts in-stock listings cheapest-first in PLN ahead of sold-out items', () => {
    const base: LiveListing[] = [
      {
        id: '1',
        storeId: 'kappahobby',
        storeName: 'Kappa Hobby',
        region: 'US',
        title: 'Sold out cheap',
        variantLabel: 'Standard',
        condition: 'Sealed (Mint)',
        price: 100,
        currency: 'USD',
        inStock: false,
        url: 'https://www.kappahobby.com/products/a',
        isPreOrder: false,
        isReissue: false,
      },
      {
        id: '2',
        storeId: 'solaris',
        storeName: 'Solaris Japan',
        region: 'JP',
        title: 'Early Bird',
        variantLabel: 'Early Bird',
        condition: 'Sealed (Mint)',
        price: 140,
        currency: 'USD',
        inStock: true,
        url: 'https://solarisjapan.com/products/b',
        isPreOrder: true,
        isReissue: true,
      },
      {
        id: '3',
        storeId: 'ninoma',
        storeName: 'Ninoma',
        region: 'JP',
        title: 'Ninoma JPY',
        variantLabel: 'Standard',
        condition: 'Sealed (Mint)',
        price: 22880,
        currency: 'JPY',
        inStock: true,
        url: 'https://ninoma.com/products/c',
        isPreOrder: true,
        isReissue: true,
      },
    ];

    const sorted = sortLiveListings(base, RATES);
    assert.equal(sorted[0]?.id, '2'); // 140 * 4.14 = 579.60 PLN
    assert.equal(sorted[1]?.id, '3'); // 22880 * 0.0254 = 581.15 PLN
    assert.equal(sorted[2]?.id, '1'); // sold out goes last

    const summary = summarizeLiveMarket(base, RATES);
    assert.equal(summary.totalCount, 3);
    assert.equal(summary.inStockCount, 2);
    assert.equal(summary.storeCount, 3);
    assert.equal(summary.lowestInStock?.id, '2');
    assert.ok(summary.medianInStockPln > 579 && summary.medianInStockPln < 582);
  });
});
