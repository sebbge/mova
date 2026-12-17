import type {Category, Payment} from './trip';

// display order
export type Service = 'urban' | 'suburban' | 'inter' | 'neutral';

export type Coverage = 'urban' | 'suburban' | 'inter';

export type Bounds = [[number, number], [number, number]]; // [[west, south], [east, north]]

export interface Area {
  id: string; // ISO 3166-2
  slug: string;
  name: string;
  bounds: Bounds;
  lines: number;
  stops: number;
}

export interface CatalogRegion extends Area {
  fleet: boolean;
  all_buses: boolean;
  coverage: Coverage;
  live_only: boolean;
}

export interface Attribution {
  label: string;
  source: string;
  license: string;
  href: string;
}

export interface CatalogProvider {
  id: string;
  name: string;
  long_name: string | null;
  authority: string;
  regions: string[];
  numbered: boolean;
  attribution: Attribution | null;
  lines: boolean;
  fleet: boolean;
  arrivals: boolean;
  fares: boolean;
  updated: string | null;
}

// GET /catalog
export interface Catalog {
  country: Area;
  regions: CatalogRegion[];
  providers: CatalogProvider[];
  companies: Record<string, string>; // uppercase name -> slug
  fares: {payments: Payment[]; categories: Category[]};
}
