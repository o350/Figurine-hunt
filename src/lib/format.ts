import type { CurrencyCode } from './types';

export function formatPln(amount: number): string {
  return new Intl.NumberFormat('pl-PL', {
    style: 'currency',
    currency: 'PLN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatCurrency(amount: number, currency: CurrencyCode): string {
  const isJpy = currency === 'JPY';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: isJpy ? 0 : 2,
    maximumFractionDigits: isJpy ? 0 : 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatJpy(amount: number): string {
  return `¥${Math.round(Number.isFinite(amount) ? amount : 0).toLocaleString('en-US')}`;
}

export function formatFxRate(rate: number, currency: CurrencyCode): string {
  return rate.toFixed(currency === 'JPY' ? 4 : 4);
}
