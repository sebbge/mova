import type {LineString} from 'geojson';
import type {Service} from './catalog';

export interface BusRoute {
  route_id: string;
  route_short_name: string;
  route_long_name?: string;
  agency_id?: string;
  region: string;
  area?: string;
  areas: string[];
  company?: string;
  service: Service;
  live_only: boolean;
}

export interface RouteStop {
  stop_id: string;
  cluster: string; // shelter ref
  station?: string; // platforms only
  platform?: string;
  stop_name: string;
  area?: string;
  stop_sequence: number;
  lat: number;
  lng: number;
  bearing_rad?: number;
}

export interface DirectionInfo {
  direction_id: number;
  headsign?: string;
}

export interface Variant {
  variant_id: string;
  route_id: string;
  shape_id: string | null;
  direction_id: number;
  origin?: string;
  headsign?: string;
  shape: LineString | null;
  stops: RouteStop[];
  available_directions: DirectionInfo[];
}

export interface CourseSide {
  route_id: string;
  company?: string;
  direction_id: number;
  variant: string;
  variants: string[];
  origin: string | null;
  destination: string | null;
  trips: number;
  serves: boolean;
  days?: DayTimetable[];
}

// most trips first
export interface LineCourse {
  outbound?: CourseSide;
  inbound?: CourseSide;
}

export interface RouteTimes {
  times: (number | null)[];
}

export type DayType = 'habil' | 'sabado' | 'domingo';

export type Band = [departures: number, gap: number | null]; // s

export interface DayTimetable {
  day: DayType;
  first: number;
  last: number;
  bands: Band[];
  times: number[]; // s
}

export interface ScheduleDeparture {
  secs: number;
  minute: number;
  zonal?: boolean;
  interpolated?: boolean;
  next?: boolean;
}

export interface ScheduleHour {
  hour: number;
  late: boolean;
  departures: ScheduleDeparture[];
}

export interface RouteSchedule {
  day: DayType;
  date: string;
  hours: ScheduleHour[];
}
