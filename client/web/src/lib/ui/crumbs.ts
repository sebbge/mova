import type {Region} from '~/lib/domain/regions';
import {href} from './href';

export interface Crumb {
  name: string;
  href: string;
}

const HOME: Crumb = {name: 'Bondi', href: '/'};

export function crumbs(region: Region, ...rest: Crumb[]): Crumb[] {
  return [HOME, {name: region.name, href: href.region(region.path)}, ...rest];
}
