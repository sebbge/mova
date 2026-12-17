import type {Region} from '~/lib/domain/regions';
import {href} from './href';

export interface Crumb {
  name: string;
  href: string;
}

export function crumbs(region: Region, ...rest: Crumb[]): Crumb[] {
  return [{name: 'Bondi', href: '/'}, {name: region.name, href: href.region(region.path)}, ...rest];
}
