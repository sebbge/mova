import type {CoverageCollection} from '~/lib/api/types';
import {contains} from './geo';

export type CoverageLocator = (lng: number, lat: number) => string[];

export function coverageLocator({features}: CoverageCollection): CoverageLocator {
  const reach = features.map(({properties, geometry}) => ({
    provider: properties.provider,
    polygons: geometry.coordinates.map((polygon) => polygon.map((ring) => ring.flat())),
  }));
  return (lng, lat) =>
    reach.filter(({polygons}) => polygons.some((rings) => contains(rings, lng, lat))).map((r) => r.provider);
}
