import type {Service} from './catalog';
import type {StopRef} from './stop';

export interface Point {
  lat: number;
  lng: number;
}

export type BusFreshness = 'live' | 'low_precision' | 'imprecise';

export type Access = 'low_floor' | 'lift' | 'accessible' | 'step' | 'inaccessible';
export type Emissions = 'zero' | 'low' | `euro${number}`;

export interface Bus {
  id: string;
  unit: string;
  line: string; // empty when unsure
  line_hint?: string;
  company: string;
  location: Point;
  speed?: number;
  origin?: string;
  destination?: string;
  headsign?: string;
  service?: Service;
  line_company?: string;
  shape_id?: string;
  timestamp?: string;
  access?: Access;
  emissions?: Emissions;
  air_conditioning?: boolean;
  heating?: boolean;
  usb?: boolean;
  delay_min?: number;
  bearing_deg?: number;
  stop?: StopRef;
  next_stop?: StopRef;
  freshness: BusFreshness;
  still: boolean;
  past_stop: boolean;
  model?: string;
  year?: number;
  photo_url?: string;
  photo_credit?: string;
  photo_of_model?: boolean;
  logo_url?: string;
}

export interface RegionBus extends Bus {
  provider: string;
}
