import type {Sibling} from '~/lib/api/types';

export type Service = 'urban' | 'suburban' | 'inter' | 'neutral';

// display and pin split order
export const SERVICES: readonly Service[] = ['urban', 'suburban', 'inter', 'neutral'];

// one pin per combo
export const SERVICE_COMBOS: readonly (readonly Service[])[] = [
  ...SERVICES.map((s) => [s]),
  ...SERVICES.flatMap((a, i) => SERVICES.slice(i + 1).map((b) => [a, b])),
];

export function comboKey(services: readonly Service[]): string {
  return services.join('+');
}

export interface ProviderInfo {
  service: Service;
  letter: string;
  label: string;
  only?: string; // single-service stop
  numbered?: false; // ids aren't public numbers
  attribution?: {label: string; source: string; license: string; href: string}; // license credit
}

const PROVIDERS: Record<string, ProviderInfo> = {
  stm: {service: 'urban', letter: 'U', label: 'Urbanos', only: 'Solo urbano'},
  dnt: {service: 'suburban', letter: 'S', label: 'Suburbanos', only: 'Solo suburbano'},
  inter: {
    service: 'inter',
    letter: 'I',
    label: 'Interdepartamentales',
    only: 'Solo interdepartamental',
    numbered: false,
  },
  codesa: {service: 'neutral', letter: 'P', label: 'Paradas'}, // maldonado has no urban/suburban split
  solantigua: {
    service: 'urban',
    letter: 'U',
    label: 'Urbanos',
    only: 'Solo urbano',
    attribution: {
      label: 'Horarios y paradas',
      source: 'colonia-gtfs',
      license: 'CC BY 4.0',
      href: 'https://github.com/manufarfaro/colonia-gtfs',
    },
  },
  salto: {service: 'neutral', letter: 'P', label: 'Paradas', numbered: false}, // salto has no urban/suburban split
};

const WITHOUT_LINES = new Set(['mdoturismo', 'micro', 'guscapar', 'copay', 'microrivera', 'rocha', 'salto']); // live only, no lines

export const DEFAULT_PROVIDER = PROVIDERS.stm; // unknown -> urban

export function providerOf(ref: string): string {
  const i = ref.indexOf('-');
  return i === -1 ? '' : ref.slice(0, i);
}

export function providerInfo(id: string | undefined): ProviderInfo {
  return (id && PROVIDERS[id]) || DEFAULT_PROVIDER;
}

export function mainService(sources: readonly string[]): Service {
  return providerInfo(sources[0]).service;
}

// pin split order
export function servicesOf(sources: readonly string[]): Service[] {
  const services = new Set(sources.map((p) => providerInfo(p).service));
  return SERVICES.filter((s) => services.has(s));
}

export function hasLines(provider: string): boolean {
  return !WITHOUT_LINES.has(provider);
}

// urban first
export function orderedSiblings(siblings: readonly Sibling[]): Sibling[] {
  return [...siblings].sort((a, b) => order(a.sources) - order(b.sources));
}

export function isTerminalStop(name: string, station?: string | null): boolean {
  if (station) return true;
  return /^(terminal|intercambiador)\b/i.test(name);
}

export function isNumbered(sources: readonly string[]): boolean {
  return providerInfo(sources[0]).numbered !== false;
}

export function stopKicker(sources: readonly string[], name: string, number: string, station?: string | null): string {
  if (station) return station;
  if (isTerminalStop(name)) return 'Terminal';
  return isNumbered(sources) ? `Parada N° ${number}` : 'Parada';
}

function order(sources: readonly string[]): number {
  return SERVICES.indexOf(mainService(sources));
}
