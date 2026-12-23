import catalog from 'virtual:catalog';
import type {Bounds, BusRoute, CatalogRegion} from '~/lib/api/types';
import {placeSlug} from '~/lib/format';
import {contains, near} from './geo';

// id ISO 3166-2, slug subdivision only
export interface Region {
  id: string;
  slug: string;
  path: string;
  name: string;
  bounds: Bounds;
  allBuses: boolean;
}

const FIRST = ['uy-mo', 'uy-ca', 'uy-sj'];

function rank(r: CatalogRegion): number {
  const i = FIRST.indexOf(r.id);
  return i === -1 ? FIRST.length : i;
}

export const REGIONS: readonly Region[] = [...catalog.regions]
  .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'es'))
  .map(({id, slug, name, bounds, all_buses}) => ({
    id,
    slug,
    path: placeSlug(name),
    name,
    bounds,
    allBuses: all_buses,
  }));

// starts over Montevideo
export const MAP_CAMERA = {
  center: {lat: -34.9011, lng: -56.1645},
  zoom: 13,
  bounds: catalog.country.bounds,
};

export type MapCamera = typeof MAP_CAMERA & {focus?: Region['bounds']};

export const DEFAULT_REGION = REGIONS[0];

export const COUNTRY_NAME = catalog.country.name;

export const COUNTRY_SLUG = catalog.country.slug;

const BY_ID = new Map(REGIONS.map((r) => [r.id, r]));

const FOCUS: Partial<Record<string, Bounds>> = {
  'uy-co': [
    [-57.86, -34.478],
    [-57.785, -34.425],
  ],
  'uy-ma': [
    [-54.99, -34.975],
    [-54.88, -34.875],
  ],
  'uy-pa': [
    [-58.1, -32.345],
    [-58.04, -32.28],
  ],
  'uy-ro': [
    [-54.36, -34.5],
    [-54.31, -34.465],
  ],
  'uy-rv': [
    [-55.58, -30.945],
    [-55.5, -30.87],
  ],
  'uy-sa': [
    [-58, -31.42],
    [-57.9, -31.345],
  ],
  'uy-sj': [
    [-56.475, -34.795],
    [-56.345, -34.725],
  ],
};

export function mapCameraFor(region: Region | undefined): MapCamera {
  return region ? {...MAP_CAMERA, focus: FOCUS[region.id] ?? region.bounds} : MAP_CAMERA;
}

export function isAway(areas: readonly string[], region: string | undefined): boolean {
  return region !== undefined && !areas.includes(region);
}

export function localAreas(route: BusRoute): string[] {
  return route.area ? route.areas : [];
}

export function regionById(id: string | undefined): Region | undefined {
  return id ? BY_ID.get(id) : undefined;
}

export function regionCenter({bounds: [[w, s], [e, n]]}: Region): {lat: number; lng: number} {
  return {lat: (s + n) / 2, lng: (w + e) / 2};
}

export function regionByPath(path: string | undefined): Region | undefined {
  return REGIONS.find((r) => r.path === path);
}

export function regionBySlug(slug: string | null): Region | undefined {
  return REGIONS.find((r) => r.slug === slug);
}

// metro: Montevideo metropolitan area
export interface Located {
  region: Region;
  metro: boolean;
}

export type RegionLocator = (lng: number, lat: number) => Located | undefined;

// degrees
const METRO_MARGIN = 0.01;

let locator: Promise<RegionLocator> | undefined;

// own chunk
export function regionLocator(): Promise<RegionLocator> {
  locator ??= import('./areas').then(({AREA_RINGS, METRO_AREAS, METRO_RINGS}) => (lng, lat) => {
    const region = REGIONS.find((r) => inBounds(r.bounds, lng, lat) && contains(AREA_RINGS[r.id] ?? [], lng, lat));
    if (!region) return undefined;
    const metro =
      METRO_AREAS.includes(region.id) && (contains(METRO_RINGS, lng, lat) || near(METRO_RINGS, lng, lat, METRO_MARGIN));
    return {region, metro};
  });
  locator.catch(() => (locator = undefined));
  return locator;
}

function inBounds([[w, s], [e, n]]: Bounds, lng: number, lat: number): boolean {
  return w <= lng && lng <= e && s <= lat && lat <= n;
}

export function regionsInView(west: number, south: number, east: number, north: number): Region[] {
  return REGIONS.filter(({bounds: [[w, s], [e, n]]}) => w <= east && e >= west && s <= north && n >= south);
}

export const REGION_BUSES_MAX_KM2 = 2000;

// center in view, not zoomed out
export function regionsShowingAllBuses(lng: number, lat: number, km2: number): Region[] {
  if (km2 >= REGION_BUSES_MAX_KM2) return [];
  return REGIONS.filter((r) => r.allBuses && inBounds(r.bounds, lng, lat));
}
