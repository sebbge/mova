import catalog from 'virtual:catalog';
import {REGIONS, regionById} from '~/lib/domain/regions';

export interface Department {
  id: string;
  path: string;
  name: string;
  local: boolean;
  liveOnly: boolean;
  lines: number; // anchored here only
  stops: number;
  stopsLabel: string;
  place?: string; // unset: whole department
}

export interface CoverageSummary {
  departments: Department[];
  lines: number;
  stops: number;
}

const CITY = 'Ciudad';

const PLACES: Partial<Record<string, string>> = {
  'uy-co': 'Colonia del Sacramento',
  'uy-ma': 'Costa, Maldonado/Punta del Este y San Carlos',
  'uy-pa': CITY,
  'uy-ro': CITY,
  'uy-rv': CITY,
  'uy-sa': CITY,
  'uy-sj': 'Ciudad del Plata y Libertad',
};

const NOTES: Partial<Record<string, string>> = {
  'uy-ca': 'Cobertura en todo el departamento, con urbanos en La Paz, Las Piedras, Toledo y Paso Carrasco',
  'uy-fd': 'Suburbanos hasta Chamizo',
  'uy-ma': 'Cobertura en la costa, Maldonado/Punta del Este y San Carlos',
  'uy-sj': 'Cobertura en Ciudad del Plata y Libertad (AMM), con urbanos en Delta del Tigre',
};

const STOPS = ['parada', 'paradas'];
const NATIONAL_STOPS = ['parada interdepartamental', 'paradas interdepartamentales'];

const BY_ID = new Map(catalog.regions.map((r) => [r.id, r]));

export function department(id: string): Department {
  const {name, coverage, lines, stops, live_only: liveOnly} = BY_ID.get(id)!;
  const labels = liveOnly || coverage === 'inter' ? NATIONAL_STOPS : STOPS;
  return {
    id,
    path: regionById(id)!.path,
    name,
    local: lines > 0 || liveOnly,
    liveOnly,
    lines,
    stops,
    stopsLabel: labels[Number(stops !== 1)],
    place: PLACES[id],
  };
}

export function coverageNote({id, name, local, place = 'todo el departamento'}: Department): string | undefined {
  return NOTES[id] ?? (local ? `Cobertura en ${place === CITY ? `la ciudad de ${name}` : place}` : undefined);
}

export function coverage(): CoverageSummary {
  const {lines, stops} = catalog.country;
  return {departments: REGIONS.map((r) => department(r.id)), lines, stops};
}
