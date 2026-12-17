import {COUNTRY_SLUG, regionById} from '~/lib/domain/regions';
import {lineSlug, rawId} from '~/lib/format';

function stopSegment(ref: string): string {
  return ref.startsWith(`${COUNTRY_SLUG}-`) ? `i${rawId(ref)}` : rawId(ref);
}

export const href = {
  query: (params: URLSearchParams) =>
    [...params]
      .map(([key, value]) => `${key}=${encodeURIComponent(value).replace(/%3A/g, ':').replace(/%2C/g, ',')}`)
      .join('&'),
  region: (path: string) => `/${path}`,
  map: (params?: Record<string, string>) => `/app${params ? `?${href.query(new URLSearchParams(params))}` : ''}`,
  trip: () => '/app?viaje',
  stops: (path: string) => `/${path}/paradas`,
  stop: (path: string, ref: string) => `/${path}/paradas/${stopSegment(ref)}`,
  stopSegment,
  lines: (path: string) => `/${path}/lineas`,
  line: (path: string, line: string) => `/${path}/lineas/${lineSlug(line)}`,
  // no region -> map
  lineOrMap: (area: string | undefined, line: string) => {
    const region = regionById(area);
    return region ? href.line(region.path, line) : href.map({linea: line});
  },
};
