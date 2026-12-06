import catalog from 'virtual:catalog';
import type {Attribution, CatalogProvider, Service, Sibling} from '~/lib/api/types';

export type {Service};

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

export interface ServiceInfo {
  letter: string;
  label: string;
  only?: string; // single-service stop
}

export const SERVICE_INFO: Record<Service, ServiceInfo> = {
  urban: {letter: 'U', label: 'Urbanos', only: 'Solo urbano'},
  suburban: {letter: 'S', label: 'Suburbanos', only: 'Solo suburbano'},
  inter: {letter: 'I', label: 'Interdepartamentales', only: 'Solo interdepartamental'},
  neutral: {letter: 'P', label: 'Paradas'},
};

const PROVIDERS = new Map<string, CatalogProvider>(catalog.providers.map((p) => [p.id, p]));

export function providerOf(ref: string): string {
  const i = ref.indexOf('-');
  return i === -1 ? '' : ref.slice(0, i);
}

export function hasLines(provider: string): boolean {
  return PROVIDERS.get(provider)?.lines ?? false;
}

export function isNumbered(sources: readonly string[]): boolean {
  return PROVIDERS.get(sources[0])?.numbered ?? true;
}

export function attributionOf(provider: string): Attribution | undefined {
  return PROVIDERS.get(provider)?.attribution ?? undefined;
}

export function mainService(services: readonly Service[]): Service {
  return services[0] ?? 'neutral';
}

// urban first
export function orderedSiblings(siblings: readonly Sibling[]): Sibling[] {
  return [...siblings].sort((a, b) => order(a.services) - order(b.services));
}

export function stopKicker(
  stop: {sources: readonly string[]; terminal?: boolean; station?: string | null},
  number: string
): string {
  if (stop.station) return stop.station;
  if (stop.terminal) return 'Terminal';
  return isNumbered(stop.sources) ? `Parada N° ${number}` : 'Parada';
}

function order(services: readonly Service[]): number {
  return SERVICES.indexOf(mainService(services));
}
