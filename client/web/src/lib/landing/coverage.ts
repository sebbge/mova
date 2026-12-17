import catalog from 'virtual:catalog';
import type {Coverage} from '~/lib/api/types';
import {REGIONS, regionById} from '~/lib/domain/regions';

export type {Coverage};

export const COVERAGE_LABEL: Record<Coverage, string> = {
  urban: 'Transporte urbano',
  suburban: 'Transporte suburbano',
  inter: 'Datos limitados',
};

export interface Department {
  id: string;
  path: string;
  name: string;
  coverage: Coverage;
  lines: number; // anchored here only
  stops: number;
  liveOnly: boolean;
}

export interface CoverageSummary {
  departments: Department[];
  lines: number;
  stops: number;
}

const BY_ID = new Map(catalog.regions.map((r) => [r.id, r]));

export function department(id: string): Department {
  const {name, coverage, lines, stops, live_only} = BY_ID.get(id)!;
  return {id, path: regionById(id)!.path, name, coverage, lines, stops, liveOnly: live_only};
}

export function coverage(): CoverageSummary {
  const {lines, stops} = catalog.country;
  return {departments: REGIONS.map((r) => department(r.id)), lines, stops};
}
