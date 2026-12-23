import type {PlaceHit} from '~/lib/api/types';

export type Field = 'a' | 'b';

export type Endpoint =
  | {kind: 'here'}
  | {kind: 'point'; lat: number; lng: number}
  | {kind: 'stop'; ref: string}
  | {kind: 'place'; id: string};

export interface Candidate {
  endpoint: Endpoint;
  lat: number;
  lng: number;
  name: string;
  category: string;
  context?: string;
}

export const POINT_NAME = 'Punto en el mapa';

export const Candidate = {
  stop(ref: string, at: {lat: number; lng: number}, name: string, context?: string): Candidate {
    return {endpoint: {kind: 'stop', ref}, lat: at.lat, lng: at.lng, name, category: 'Parada', context};
  },

  point({lat, lng}: {lat: number; lng: number}): Candidate {
    return {endpoint: {kind: 'point', lat, lng}, lat, lng, name: POINT_NAME, category: 'Punto'};
  },

  near(point: Candidate, near: PlaceHit): Candidate {
    if (near.kind === 'corner') return {...point, name: near.name, category: 'Esquina', context: near.context};
    return {...point, name: POINT_NAME, category: 'Punto', context: `Cerca de ${near.name}`};
  },
};

const COORDS = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/;
const PLACE = /^[nwr]\d+$/; // osm node, way or relation

export function parseEndpoint(raw: string | null): Endpoint | null {
  if (!raw) return null;
  if (raw === 'aqui') return {kind: 'here'};
  const coords = COORDS.exec(raw);
  if (coords) return {kind: 'point', lat: Number(coords[1]), lng: Number(coords[2])};
  if (PLACE.test(raw)) return {kind: 'place', id: raw};
  return raw.includes('-') ? {kind: 'stop', ref: raw} : null;
}

export function endpointParam(endpoint: Endpoint): string {
  switch (endpoint.kind) {
    case 'here':
      return 'aqui';
    case 'point':
      return `${endpoint.lat.toFixed(5)},${endpoint.lng.toFixed(5)}`;
    case 'stop':
      return endpoint.ref;
    case 'place':
      return endpoint.id;
  }
}
