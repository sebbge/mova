import {COUNTRY_SLUG, regionById, type Region} from '~/lib/domain/regions';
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
  stopAnchor: (ref: string) => `parada-${stopSegment(ref)}`,
  lines: (path: string) => `/${path}/lineas`,
  line: (path: string, line: string) => `/${path}/lineas/${lineSlug(line)}`,
  lineMap: (provider: string, line: string, region?: Region) =>
    href.map({...(region && {region: region.slug}), linea: line, p: provider}),
  // no region -> map
  lineOrMap: (area: string | undefined, provider: string, line: string, stop?: string) => {
    const region = regionById(area);
    if (!region) return href.lineMap(provider, line);
    return `${href.line(region.path, line)}${stop ? `#${href.stopAnchor(stop)}` : ''}`;
  },
};
