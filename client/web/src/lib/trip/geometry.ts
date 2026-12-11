import type {Feature, FeatureCollection} from 'geojson';
import {api} from '~/lib/api/client';
import type {BusLeg, Itinerary, TripPlace} from '~/lib/api/types';
import {RouteTrack} from '~/lib/map/RouteTrack';
import {shownLines} from './itinerary';
import type {Place} from './TripFeed';

type Coord = [number, number];

export type TripMark = 'O' | 'D' | 'up' | 'down' | 'swap';

interface RideStop {
  cluster: string | null;
  at: Coord;
  bearing: number;
}

export interface Ride {
  path: Coord[];
  stops: RideStop[];
}

export async function busRide(leg: BusLeg): Promise<Ride> {
  try {
    const variant = await api.variant(leg.variant);
    const board = variant.stops.findIndex((s) => s.stop_id === leg.from.id);
    const alight = board < 0 ? -1 : variant.stops.findIndex((s, i) => i > board && s.stop_id === leg.to.id);
    if (!variant.shape || alight < 0) return straightRide(leg);
    const track = new RouteTrack(variant.shape, variant.stops);
    return {
      path: track.span(board, alight),
      stops: variant.stops.slice(board, alight + 1).map((stop, k) => ({
        cluster: stop.cluster,
        at: track.points[board + k],
        bearing: track.bearing(board + k),
      })),
    };
  } catch {
    return straightRide(leg);
  }
}

function straightRide(leg: BusLeg): Ride {
  const path = leg.path;
  return {
    path,
    stops: path.map((at, k) => ({
      cluster: null,
      at,
      bearing: k + 1 < path.length ? RouteTrack.heading(at, path[k + 1]) : RouteTrack.heading(path[k - 1] ?? at, at),
    })),
  };
}

export function tripFeatures(
  itinerary: Itinerary | null,
  rides: Map<number, Ride>,
  a: Place | null,
  b: Place | null
): FeatureCollection {
  const features: Feature[] = [];
  const point = (at: Coord, properties: Record<string, unknown>): Feature => ({
    type: 'Feature',
    geometry: {type: 'Point', coordinates: at},
    properties,
  });

  const legs = itinerary?.legs ?? [];
  const buses = legs.flatMap((leg, i) => (leg.mode === 'bus' ? [[i, leg] as const] : []));

  for (const leg of legs) {
    if (leg.mode !== 'walk') continue;
    features.push({
      type: 'Feature',
      geometry: {type: 'LineString', coordinates: [coord(leg.from), coord(leg.to)]},
      properties: {kind: 'walk'},
    });
  }

  buses.forEach(([i, leg], n) => {
    const ride = rides.get(i) ?? straightRide(leg);
    features.push({type: 'Feature', geometry: {type: 'LineString', coordinates: ride.path}, properties: {kind: 'bus'}});
    for (const stop of ride.stops.slice(1, -1)) {
      features.push(point(stop.at, {kind: 'pass', bearing: stop.bearing, cluster: stop.cluster}));
    }
    const [first, last] = [ride.stops[0], ride.stops[ride.stops.length - 1]];
    const prev = buses[n - 1]?.[1];
    const next = buses[n + 1]?.[1];
    const swap = next?.from.id === leg.to.id;
    if (first && prev?.to.id !== leg.from.id) {
      const mark: TripMark = prev ? 'up' : 'O';
      features.push(point(first.at, {kind: 'mark', mark, cluster: first.cluster, down: '', up: boarding(leg)}));
    }
    if (last) {
      const mark: TripMark = !next ? 'D' : swap ? 'swap' : 'down';
      const up = next && swap ? boarding(next) : '';
      features.push(point(last.at, {kind: 'mark', mark, cluster: last.cluster, down: leg.line, up}));
    }
  });

  for (const [place, kind, label] of [
    [a, 'origin', 'A'],
    [b, 'destination', 'B'],
  ] as const) {
    if (place) features.push(point([place.lng, place.lat], {kind, label}));
  }

  return {type: 'FeatureCollection', features};
}

function boarding(leg: BusLeg): string {
  const {shown, more} = shownLines(leg);
  return shown.map((choice) => choice.line).join(', ') + (more ? ` +${more}` : '');
}

function coord(p: TripPlace): Coord {
  return [p.lng, p.lat];
}
