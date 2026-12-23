import catalog from 'virtual:catalog';
import type {Attribution, CatalogProvider, Service, Sibling} from '~/lib/api/types';
import {list} from '~/lib/format';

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
  stopKind?: string;
  lineKind?: string;
}

export const SERVICE_INFO: Record<Service, ServiceInfo> = {
  urban: {letter: 'U', label: 'Urbanos', only: 'Solo urbano', stopKind: 'urbana', lineKind: 'urbanas'},
  suburban: {letter: 'S', label: 'Suburbanos', only: 'Solo suburbano', stopKind: 'suburbana', lineKind: 'suburbanas'},
  inter: {
    letter: 'I',
    label: 'Interdepartamentales',
    only: 'Solo interdepartamental',
    stopKind: 'interdepartamental',
    lineKind: 'interdepartamentales',
  },
  neutral: {letter: 'P', label: 'Paradas'},
};

const PROVIDERS = new Map<string, CatalogProvider>(catalog.providers.map((p) => [p.id, p]));

export const NATIONAL_PROVIDERS: readonly string[] = catalog.providers
  .filter((p) => p.authority === catalog.country.id)
  .map((p) => p.id);

export function providerName(provider: string): string {
  return PROVIDERS.get(provider)?.name ?? provider;
}

export function hasLive(provider: string): boolean {
  const p = PROVIDERS.get(provider);
  return !!p && (p.fleet || p.arrivals);
}

export function fleetAreas(region: string): string[] {
  return [...new Set(catalog.providers.filter((p) => p.fleet && p.regions.includes(region)).map((p) => p.authority))];
}

export function lastUpdate(providers: Iterable<string>): string | undefined {
  const times = [...providers].flatMap((p) => {
    const updated = PROVIDERS.get(p)?.updated;
    return updated ? [Date.parse(updated)] : [];
  });
  return times.length ? new Date(Math.max(...times)).toISOString() : undefined;
}

export function providerOf(ref: string): string {
  const i = ref.indexOf('-');
  return i === -1 ? '' : ref.slice(0, i);
}

export function hasLines(provider: string): boolean {
  return PROVIDERS.get(provider)?.lines ?? false;
}

export function isNumbered(provider: string | undefined): boolean {
  return !provider || (PROVIDERS.get(provider)?.numbered ?? true);
}

export function isNumberedRef(ref: string): boolean {
  const slug = ref.slice(0, ref.indexOf('-'));
  const authority =
    slug === catalog.country.slug ? catalog.country.id : catalog.regions.find((r) => r.slug === slug)?.id;
  const own = catalog.providers.filter((p) => p.authority === authority);
  return own.length === 0 || own.some((p) => p.numbered);
}

export function stopNumber(provider: string | undefined, number: string): string | undefined {
  return isNumbered(provider) ? `Parada N° ${number}` : undefined;
}

export function attributionOf(provider: string): Attribution | undefined {
  return PROVIDERS.get(provider)?.attribution ?? undefined;
}

export function linesLabel(service: Service): string {
  const kind = SERVICE_INFO[service].lineKind;
  return kind ? kind[0].toUpperCase() + kind.slice(1) : 'Líneas';
}

export const LIVE_ONLY_LABEL = 'Solo posiciones en vivo';

export function mainService(services: readonly Service[]): Service {
  return services[0] ?? 'neutral';
}

export function stopKinds(services: readonly Service[]): string | undefined {
  const text = list(services.flatMap((s) => SERVICE_INFO[s].stopKind ?? []));
  return text ? text[0].toUpperCase() + text.slice(1) : undefined;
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
  return stopNumber(stop.sources[0], number) ?? 'Parada';
}

function order(services: readonly Service[]): number {
  return SERVICES.indexOf(mainService(services));
}
