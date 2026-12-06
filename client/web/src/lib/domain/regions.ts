import catalog from 'virtual:catalog';
import type {Bounds, CatalogRegion} from '~/lib/api/types';

// id ISO 3166-2, slug subdivision only
export interface Region {
  id: string;
  slug: string;
  name: string;
  bounds: Bounds;
  allBuses: boolean;
  fleet: boolean;
}

const FIRST = ['uy-mo', 'uy-ca', 'uy-sj'];

function rank(r: CatalogRegion): number {
  const i = FIRST.indexOf(r.id);
  return i === -1 ? FIRST.length : i;
}

export const REGIONS: readonly Region[] = [...catalog.regions]
  .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'es'))
  .map(({id, slug, name, bounds, fleet, all_buses}) => ({id, slug, name, bounds, fleet, allBuses: all_buses}));

// starts over Montevideo
export const MAP_CAMERA = {
  center: {lat: -34.9011, lng: -56.1645},
  zoom: 13,
  bounds: catalog.country.bounds,
};

export type MapCamera = typeof MAP_CAMERA & {focus?: Region['bounds']};

export const DEFAULT_REGION = REGIONS[0];

const BY_ID = new Map(REGIONS.map((r) => [r.id, r]));

// the region only picks where the camera starts
export function mapCameraFor(slug: string | null): MapCamera {
  const region = REGIONS.find((r) => r.slug === slug);
  return region ? {...MAP_CAMERA, focus: region.bounds} : MAP_CAMERA;
}

export function regionById(id: string | undefined): Region | undefined {
  return id ? BY_ID.get(id) : undefined;
}

export function regionsInView(west: number, south: number, east: number, north: number): Region[] {
  return REGIONS.filter(({bounds: [[w, s], [e, n]]}) => w <= east && e >= west && s <= north && n >= south);
}

export const REGION_BUSES_MAX_KM2 = 2000;

// center in view, not zoomed out
export function regionsShowingAllBuses(lng: number, lat: number, km2: number): Region[] {
  if (km2 >= REGION_BUSES_MAX_KM2) return [];
  return REGIONS.filter(
    ({allBuses, bounds: [[w, s], [e, n]]}) => allBuses && w <= lng && lng <= e && s <= lat && lat <= n
  );
}
