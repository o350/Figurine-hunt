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
    itemPrice: 24000, // 600 PLN (~139.53 EUR)
    shippingPrice: 4000, // 100 PLN -> CIF = 700 PLN (~162.79 EUR > 150 EUR)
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
  assert.equal(res.itemPln, 600);
  assert.equal(res.shippingPln, 100);
  assert.equal(res.cifCustomsValuePln, 700);
  assert.equal(res.isOver150Eur, true);
  assert.equal(res.dutyPln, 0);
  assert.equal(res.euFlatDutyApplied, false);
  assert.equal(res.euHandlingFeePln, 8.6); // 2 EUR * 4.30
  assert.equal(res.vatPln, 161); // 23% of 700
  assert.equal(res.carrierClearancePln, 23);
  assert.equal(res.totalLandedPln, 892.6);
});

test('applies 4.7% EU duty above €150 when HS 9503 00 21 is selected and includes duty in VAT base', () => {
  const res = calculateLandedCost(baseInput({ hsCode: '9503_00_21' }));
  // duty = 700 * 0.047 = 32.90 PLN; VAT base = 732.90; VAT = 168.567 -> 168.57
  assert.equal(res.dutyPln, 32.9);
  assert.equal(res.vatBasePln, 732.9);
  assert.equal(res.vatPln, 168.57);
  assert.equal(res.totalLandedPln, 933.07);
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
      cardFxSpreadPct: 2, // 2% of (600 + 100 + 12.50) = 14.25 PLN
      applyEu2026HandlingFee: false,
    }),
  );
  assert.equal(res.proxyFeePln, 12.5);
  assert.equal(res.itemBankFxMarkupPln, 14.25);
  // CIF customs value remains 700 PLN (excludes proxy service fee & card markup)
  assert.equal(res.cifCustomsValuePln, 700);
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
