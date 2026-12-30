import {
  CARRIER_CLEARANCE_FEES_PLN,
  SHIPPING_PRESETS,
} from '../data/catalog';
import type {
  CurrencyCode,
  HsCodeId,
  ImportCalcBreakdown,
  ImportCalcInput,
  ShippingMethodId,
} from './types';

export const EU_DE_MINIMIS_EUR = 150;
export const EU_2026_FLAT_DUTY_EUR = 3;
export const EU_2026_HANDLING_FEE_EUR = 2;

export function getDutyRatePct(hsCode: HsCodeId, customDutyRatePct: number): number {
  if (hsCode === '9503_00_49') return 0; // Non-human creature / collectible figure
  if (hsCode === '9503_00_21') return 4.7; // Dolls representing human beings
  return Math.max(0, Math.min(50, Number.isFinite(customDutyRatePct) ? customDutyRatePct : 0));
}

export function getCarrierFeePln(
  carrierClearance: ImportCalcInput['carrierClearance'],
  customClearanceFeePln: number,
  estimatedTaxesPln: number,
): number {
  if (carrierClearance === 'custom') {
    return Math.max(0, Number.isFinite(customClearanceFeePln) ? customClearanceFeePln : 0);
  }
  const base = CARRIER_CLEARANCE_FEES_PLN[carrierClearance].feePln;
  // DHL PL often charges max(69 PLN, 2% of disbursed taxes)
  if (carrierClearance === 'dhl') {
    return Math.max(base, round2(estimatedTaxesPln * 0.02));
  }
  return base;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function convertToPln(
  amount: number,
  currency: CurrencyCode,
  rates: Record<CurrencyCode, number>,
): number {
  const safeAmount = Math.max(0, Number.isFinite(amount) ? amount : 0);
  const rate = rates[currency];
  return safeAmount * (Number.isFinite(rate) && rate > 0 ? rate : 1);
}

export function convertBetweenCurrencies(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: Record<CurrencyCode, number>,
): number {
  if (from === to) return amount;
  const pln = convertToPln(amount, from, rates);
  const targetRate = rates[to];
  if (!Number.isFinite(targetRate) || targetRate <= 0) return 0;
  return pln / targetRate;
}

export function calculateLandedCost(input: ImportCalcInput): ImportCalcBreakdown {
  const eurRate = Math.max(0.01, input.rates.EUR || 4.28);
  const jpyRate = Math.max(0.0001, input.rates.JPY || 0.0258);

  const safeItem = Math.max(0, Number.isFinite(input.itemPrice) ? input.itemPrice : 0);
  const safeShip = Math.max(0, Number.isFinite(input.shippingPrice) ? input.shippingPrice : 0);
  const safeIns = Math.max(0, Number.isFinite(input.insurancePrice) ? input.insurancePrice : 0);
  const safeProxyJpy = Math.max(0, Number.isFinite(input.proxyFeeJpy) ? input.proxyFeeJpy : 0);
  const safeSpreadPct = Math.max(0, Math.min(20, Number.isFinite(input.cardFxSpreadPct) ? input.cardFxSpreadPct : 0));
  const safeCategories = Math.max(1, Math.min(20, Math.round(input.itemCategoryCount || 1)));

  const itemPln = convertToPln(safeItem, input.currency, input.rates);
  const shippingPln = convertToPln(safeShip, input.currency, input.rates);
  const insurancePln = convertToPln(safeIns, input.currency, input.rates);
  const proxyFeePln = safeProxyJpy * jpyRate;

  // Bank/card FX spread paid on foreign-currency invoice (item + shipping + insurance + proxy)
  const fxTaxableOutlayPln = itemPln + shippingPln + insurancePln + proxyFeePln;
  const itemBankFxMarkupPln = fxTaxableOutlayPln * (safeSpreadPct / 100);

  const itemEur = itemPln / eurRate;

  // Poland/EU customs value (CIF) uses official NBP rate (excludes buyer's card FX spread & proxy service fee)
  const cifCustomsValuePln = itemPln + shippingPln + insurancePln;
  const cifCustomsValueEur = cifCustomsValuePln / eurRate;

  // EU €150 customs duty threshold applies to the intrinsic item price alone (excluding shipping & insurance)
  const isOver150Eur = itemEur > EU_DE_MINIMIS_EUR;

  const nominalDutyRatePct = getDutyRatePct(input.hsCode, input.customDutyRatePct);
  let dutyPln = 0;
  let effectiveDutyRatePct = nominalDutyRatePct;
  let euFlatDutyApplied = false;

  if (safeItem > 0 || safeShip > 0) {
    if (isOver150Eur) {
      dutyPln = cifCustomsValuePln * (nominalDutyRatePct / 100);
    } else if (input.applyEu2026FlatDutyUnder150 && safeItem > 0) {
      dutyPln = EU_2026_FLAT_DUTY_EUR * safeCategories * eurRate;
      euFlatDutyApplied = true;
      effectiveDutyRatePct = cifCustomsValuePln > 0 ? (dutyPln / cifCustomsValuePln) * 100 : 0;
    } else {
      effectiveDutyRatePct = 0;
    }
  }

  const euHandlingFeePln =
    input.applyEu2026HandlingFee && safeItem > 0
      ? EU_2026_HANDLING_FEE_EUR * safeCategories * eurRate
      : 0;

  const vatRate = input.applyEuVat
    ? Math.max(0, Math.min(35, Number.isFinite(input.vatRatePct) ? input.vatRatePct : 23))
    : 0;

  // Import VAT base in Poland = CIF Customs Value + Duty
  const vatBasePln = cifCustomsValuePln + dutyPln;
  const vatPln = vatBasePln * (vatRate / 100);

  const carrierClearancePln =
    safeItem > 0 && input.applyEuVat
      ? getCarrierFeePln(input.carrierClearance, input.customClearanceFeePln, dutyPln + vatPln + euHandlingFeePln)
      : safeItem > 0 && input.carrierClearance === 'custom'
        ? Math.max(0, input.customClearanceFeePln || 0)
        : 0;

  const totalTaxesAndFeesPln =
    dutyPln + euHandlingFeePln + vatPln + carrierClearancePln + proxyFeePln + itemBankFxMarkupPln;

  const totalLandedPln = itemPln + shippingPln + insurancePln + totalTaxesAndFeesPln;

  return {
    itemPln: round2(itemPln),
    itemEur: round2(itemEur),
    itemBankFxMarkupPln: round2(itemBankFxMarkupPln),
    shippingPln: round2(shippingPln),
    insurancePln: round2(insurancePln),
    proxyFeePln: round2(proxyFeePln),
    cifCustomsValuePln: round2(cifCustomsValuePln),
    cifCustomsValueEur: round2(cifCustomsValueEur),
    isOver150Eur,
    dutyRatePct: round2(effectiveDutyRatePct),
    dutyPln: round2(dutyPln),
    euFlatDutyApplied,
    euHandlingFeePln: round2(euHandlingFeePln),
    vatBasePln: round2(vatBasePln),
    vatPln: round2(vatPln),
    carrierClearancePln: round2(carrierClearancePln),
    totalTaxesAndFeesPln: round2(totalTaxesAndFeesPln),
    totalLandedPln: round2(totalLandedPln),
    effectiveMultiplier: itemPln > 0 ? round2(totalLandedPln / itemPln) : 0,
    allInRatePerCurrency: safeItem > 0 ? round2(totalLandedPln / safeItem) : 0,
  };
}

/**
 * Solves for the maximum item price (in input.currency) whose total landed cost
 * in PLN does not exceed `targetLandedPln`. Uses binary search to handle the
 * €150 customs step discontinuity accurately.
 */
export function solveMaxItemPrice(
  targetLandedPln: number,
  baseInput: Omit<ImportCalcInput, 'itemPrice'>,
): number {
  if (!Number.isFinite(targetLandedPln) || targetLandedPln <= 0) return 0;

  const zeroCost = calculateLandedCost({ ...baseInput, itemPrice: 0 }).totalLandedPln;
  if (targetLandedPln <= zeroCost) return 0;

  const unitRate = Math.max(0.0001, baseInput.rates[baseInput.currency] || 1);
  let low = 0;
  let high = Math.max(100, (targetLandedPln / unitRate) * 1.1);

  for (let i = 0; i < 64; i++) {
    const mid = (low + high) / 2;
    const cost = calculateLandedCost({ ...baseInput, itemPrice: mid }).totalLandedPln;
    if (cost <= targetLandedPln) {
      low = mid;
    } else {
      high = mid;
    }
  }

  // Round cleanly to whole JPY or 2 decimals for major currencies
  if (baseInput.currency === 'JPY') {
    return Math.floor(low);
  }
  return Math.floor(low * 100) / 100;
}

export interface ShippingComparisonRow {
  methodId: ShippingMethodId;
  label: string;
  etaDays: string;
  shippingInCurrency: number;
  shippingPln: number;
  clearanceLabel: string;
  clearancePln: number;
  vatAndDutyPln: number;
  totalLandedPln: number;
  deltaFromLowestPln: number;
}

export function compareShippingMethods(
  weightKg: number,
  baseInput: ImportCalcInput,
): ShippingComparisonRow[] {
  const methods = SHIPPING_PRESETS.filter((m) => m.id !== 'custom');

  const rows = methods.map((preset) => {
    const defaultShipJpy = preset.defaultJpyByWeight(weightKg);
    const shippingInCurrency =
      baseInput.currency === 'JPY'
        ? defaultShipJpy
        : round2(convertBetweenCurrencies(defaultShipJpy, 'JPY', baseInput.currency, baseInput.rates));

    const result = calculateLandedCost({
      ...baseInput,
      shippingPrice: shippingInCurrency,
      carrierClearance: preset.recommendedClearance,
    });

    return {
      methodId: preset.id,
      label: preset.label,
      etaDays: preset.etaDays,
      shippingInCurrency,
      shippingPln: result.shippingPln,
      clearanceLabel: CARRIER_CLEARANCE_FEES_PLN[preset.recommendedClearance].label,
      clearancePln: result.carrierClearancePln,
      vatAndDutyPln: round2(result.vatPln + result.dutyPln + result.euHandlingFeePln),
      totalLandedPln: result.totalLandedPln,
      deltaFromLowestPln: 0,
    };
  });

  const minTotal = Math.min(...rows.map((r) => r.totalLandedPln));
  return rows
    .map((r) => ({ ...r, deltaFromLowestPln: round2(r.totalLandedPln - minTotal) }))
    .sort((a, b) => a.totalLandedPln - b.totalLandedPln);
}
