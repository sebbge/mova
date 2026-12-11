import type {Service} from '~/lib/domain/providers';

// one per department
export const DEMO_STOPS = [
  {id: 'mo-3179', label: 'Montevideo'},
  {id: 'ma-71', label: 'Punta del Este'},
  {id: 'co-8', label: 'Colonia'},
  {id: 'sa-313891579627', label: 'Salto'},
] as const;

export interface DemoStop {
  id: string;
  label: string;
  kicker: string;
  name: string;
  place: string;
  service: Service;
}
