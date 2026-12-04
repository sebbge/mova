import type {Service} from '~/lib/domain/providers';

// one per department with live data
export const DEMO_STOPS = [
  {id: 'mo-3179', label: 'Montevideo'},
  {id: 'ma-934', label: 'Punta del Este'},
  {id: 'co-8', label: 'Colonia'},
] as const;

export interface DemoStop {
  id: string;
  label: string;
  kicker: string;
  name: string;
  place: string;
  service: Service;
  source: string;
}
