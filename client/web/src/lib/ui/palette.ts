import catalog from 'virtual:catalog';
import type {BusFreshness, Service} from '~/lib/api/types';

const FRESHNESS: Record<BusFreshness, string> = {
  live: 'var(--freshness-live)',
  low_precision: 'var(--freshness-low)',
  imprecise: 'var(--freshness-imprecise)',
};

export function companySlug(company: string | undefined): string | undefined {
  return company ? catalog.companies[company.toUpperCase()] : undefined;
}

export function companyVar(company: string | undefined): string {
  const slug = companySlug(company);
  return slug ? `var(--company-${slug})` : 'var(--company-unknown)';
}

// palette adjustment, else company color
export function companyPinVar(company: string | undefined): string {
  const slug = companySlug(company);
  return slug ? `var(--company-${slug}-pin, var(--company-${slug}))` : 'var(--company-unknown)';
}

export function companyOutlineVar(company: string | undefined): string {
  const slug = companySlug(company);
  return slug ? `var(--company-${slug}-outline)` : 'var(--company-unknown-outline)';
}

// lower in dark, the map uses companyPinVar
export function companySheetVar(company: string | undefined): string {
  return `oklch(from ${companyPinVar(company)} calc(l * var(--company-sheet-lightness)) c h)`;
}

// unknown -> urban
export function companyListVar(company: string | undefined): string {
  const slug = companySlug(company);
  return slug ? `var(--company-${slug}-list)` : 'var(--service-urban-list)';
}

export function serviceVar(service: Service): string {
  return `var(--service-${service})`;
}

// schedule in text color
export function freshnessVar(live: boolean, freshness?: BusFreshness): string {
  if (!live) return 'inherit';
  return FRESHNESS[freshness ?? 'live'];
}
