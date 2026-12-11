import {regionById} from '~/lib/domain/regions';
import {lineSlug} from '~/lib/format';

export const href = {
  query: (params: URLSearchParams) =>
    [...params]
      .map(([key, value]) => `${key}=${encodeURIComponent(value).replace(/%3A/g, ':').replace(/%2C/g, ',')}`)
      .join('&'),
  region: (region: string) => `/${region}`,
  map: (params?: Record<string, string>) => `/app${params ? `?${href.query(new URLSearchParams(params))}` : ''}`,
  stop: (region: string, id: string) => `/${region}/parada/${id}`,
  line: (region: string, line: string, variant?: string) =>
    `/${region}/linea/${lineSlug(line)}${variant ? `?v=${encodeURIComponent(variant)}` : ''}`,
  // no region -> map
  lineOrMap: (area: string | undefined, line: string) => {
    const region = regionById(area);
    return region ? href.line(region.slug, line) : href.map({linea: line});
  },
};
