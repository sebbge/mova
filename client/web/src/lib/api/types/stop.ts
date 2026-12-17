import type {Bus} from './bus';
import type {Service} from './catalog';
import type {DayType} from './route';

export interface StopRef {
  id: string;
  name: string;
}

// another operator's bus, no eta
export type StopPosition = 'at' | 'next';

export interface StopArrival {
  zonal?: boolean; // zone marker
  interpolated?: boolean; // estimated between two points
  stop_position?: StopPosition;
  source?: 'schedule' | 'upcoming' | 'corridor' | 'projection' | 'fallback' | 'ghost' | 'position' | 'relayed';
  eta?: number;
  live: boolean;
  bus?: Bus;
}

export interface StopLine {
  line: string;
  destination?: string;
  company: string;
  arrivals: StopArrival[];
}

export interface ScheduledLine {
  zonal?: boolean;
  interpolated?: boolean;
  line: string;
  destination: string | null;
  departures: number[]; // s since today's midnight
}

export interface StopSchedule {
  service_date: string;
  lines: ScheduledLine[];
}

export interface StopDetail {
  generated_at?: string;
  lines: StopLine[];
}

export interface Stop {
  stop_id: string;
  sources: string[]; // by priority
  services: Service[]; // display order
  stop_name: string;
  area?: string; // ISO 3166-2
  station?: string; // platforms only
  platform?: string;
  terminal?: boolean;
  lat: number;
  lng: number;
  bearing_rad?: number;
  siblings: Sibling[]; // leading first
}

export interface Sibling {
  id: string;
  sources: string[];
  services: Service[];
  lines: StopRoute[];
}

export interface StopRoute {
  provider: string;
  line: string;
  destinations: string[];
}

export interface StopItem {
  id: string;
  name: string;
  lat: number;
  lng: number;
  sources: string[]; // own first
  services: Service[];
  station?: string; // platforms only
  platform?: string;
  terminal?: boolean;
  footprint?: number[];
  lineless?: boolean;
}

export interface StopHit {
  id: string;
  name: string;
  lat: number;
  lng: number;
  area?: string;
  station?: string;
  platform?: string;
  lineless?: boolean;
}

export type Band = [departures: number, gap: number | null]; // s

export interface DayTimetable {
  day: DayType;
  first: number;
  last: number;
  count: number;
  bands: Band[];
  times?: number[]; // s
}

export interface LineTimetable {
  provider: string;
  line: string;
  destination?: string;
  origin?: boolean;
  days: DayTimetable[];
}

export interface StopTimetable {
  id: string;
  lines: LineTimetable[];
}
