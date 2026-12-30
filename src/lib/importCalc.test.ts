import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateLandedCost,
  compareShippingMethods,
  solveMaxItemPrice,
} from './importCalc';
import type { ImportCalcInput } from './types';

const TEST_RATES = {
  JPY: 0.025,
  EUR: 4.3,
  USD: 4.0,
  GBP: 5.0,
  CNY: 0.55,
};

function baseInput(overrides: Partial<ImportCalcInput> = {}): ImportCalcInput {
  return {
    currency: 'JPY',
    itemPrice: 28000, // 700 PLN (~162.79 EUR > 150 EUR item value)
    shippingPrice: 4000, // 100 PLN -> CIF = 800 PLN (~186.05 EUR)
    insurancePrice: 0,
    proxyFeeJpy: 0,
    cardFxSpreadPct: 0,
    hsCode: '9503_00_49', // 0% duty
    customDutyRatePct: 0,
    applyEuVat: true,
    vatRatePct: 23,
    applyEu2026FlatDutyUnder150: true,
    applyEu2026HandlingFee: true,
    itemCategoryCount: 1,
    carrierClearance: 'ems_poczta',
    customClearanceFeePln: 0,
    rates: TEST_RATES,
    ...overrides,
  };
}

test('calculates CIF, 0% HS 9503 00 49 duty, 23% PL VAT, EU €2 fee, and EMS clearance over €150', () => {
  const res = calculateLandedCost(baseInput());
  assert.equal(res.itemPln, 700);
  assert.equal(res.itemEur, 162.79);
  assert.equal(res.shippingPln, 100);
  assert.equal(res.cifCustomsValuePln, 800);
  assert.equal(res.isOver150Eur, true);
  assert.equal(res.dutyPln, 0);
  assert.equal(res.euFlatDutyApplied, false);
  assert.equal(res.euHandlingFeePln, 8.6); // 2 EUR * 4.30
  assert.equal(res.vatPln, 184); // 23% of 800
  assert.equal(res.carrierClearancePln, 23);
  assert.equal(res.totalLandedPln, 1015.6);
});

test('applies 4.7% EU duty above €150 when HS 9503 00 21 is selected and includes duty in VAT base', () => {
  const res = calculateLandedCost(baseInput({ hsCode: '9503_00_21' }));
  // duty = 800 * 0.047 = 37.60 PLN; VAT base = 837.60; VAT = 192.648 -> 192.65
  assert.equal(res.isOver150Eur, true);
  assert.equal(res.dutyPln, 37.6);
  assert.equal(res.vatBasePln, 837.6);
  assert.equal(res.vatPln, 192.65);
  assert.equal(res.totalLandedPln, 1061.85);
});

test('keeps figure just under €150 below duty threshold even when shipping and insurance push CIF over €150', () => {
  const res = calculateLandedCost(
    baseInput({
      itemPrice: 25600, // 640 PLN = €148.84 (<= €150)
      shippingPrice: 4000, // 100 PLN
      insurancePrice: 400, // 10 PLN -> CIF = 750 PLN (~€174.42 > €150)
      hsCode: '9503_00_21', // would be 4.7% if wrongly treated as > €150
      applyEu2026FlatDutyUnder150: true,
      applyEu2026HandlingFee: false,
    }),
  );
  assert.equal(res.itemPln, 640);
  assert.equal(res.itemEur, 148.84);
  assert.equal(res.cifCustomsValuePln, 750);
  assert.equal(res.cifCustomsValueEur, 174.42);
  assert.equal(res.isOver150Eur, false);
  assert.equal(res.euFlatDutyApplied, true);
  assert.equal(res.dutyPln, 12.9); // €3 flat duty, NOT 4.7% of 750
  // Shipping & insurance remain inside the VAT base along with duty
  assert.equal(res.vatBasePln, 762.9);
  assert.equal(res.vatPln, 175.47);
});

test('applies EU €3 flat duty rule for shipments under €150 when toggled on', () => {
  const res = calculateLandedCost(
    baseInput({
      itemPrice: 12000, // 300 PLN
      shippingPrice: 2000, // 50 PLN -> CIF = 350 PLN (~81.40 EUR <= 150 EUR)
      applyEu2026FlatDutyUnder150: true,
      applyEu2026HandlingFee: false,
    }),
  );
  assert.equal(res.isOver150Eur, false);
  assert.equal(res.euFlatDutyApplied, true);
  assert.equal(res.dutyPln, 12.9); // 3 EUR * 4.30
  assert.equal(res.vatBasePln, 362.9);
});

test('adds proxy fee and bank FX spread on top of foreign currency invoice', () => {
  const res = calculateLandedCost(
    baseInput({
      proxyFeeJpy: 500, // 12.50 PLN
      cardFxSpreadPct: 2, // 2% of (700 + 100 + 12.50) = 16.25 PLN
      applyEu2026HandlingFee: false,
    }),
  );
  assert.equal(res.proxyFeePln, 12.5);
  assert.equal(res.itemBankFxMarkupPln, 16.25);
  // CIF customs value remains 800 PLN (excludes proxy service fee & card markup)
  assert.equal(res.cifCustomsValuePln, 800);
});

test('solveMaxItemPrice accurately inverts calculateLandedCost around target budget', () => {
  const input = baseInput({ proxyFeeJpy: 500, cardFxSpreadPct: 1.5 });
  const targetPln = 1000;
  const maxJpy = solveMaxItemPrice(targetPln, input);
  const landedAtMax = calculateLandedCost({ ...input, itemPrice: maxJpy }).totalLandedPln;
  const landedOneAbove = calculateLandedCost({ ...input, itemPrice: maxJpy + 1 }).totalLandedPln;

  assert.ok(landedAtMax <= targetPln, `Expected ${landedAtMax} <= ${targetPln}`);
  assert.ok(landedOneAbove > targetPln - 0.5, `Expected ${landedOneAbove} near/above ${targetPln}`);
});

test('compareShippingMethods returns sorted rows with non-negative deltaFromLowestPln', () => {
  const rows = compareShippingMethods(1.2, baseInput());
  assert.ok(rows.length >= 4);
  assert.equal(rows[0]?.deltaFromLowestPln, 0);
  for (let i = 1; i < rows.length; i++) {
    assert.ok((rows[i]?.totalLandedPln ?? 0) >= (rows[i - 1]?.totalLandedPln ?? 0));
  }
});
