// GeoJSON, one feature per provider
export interface CoverageCollection {
  type: 'FeatureCollection';
  features: ProviderCoverage[];
}

export interface ProviderCoverage {
  type: 'Feature';
  properties: {provider: string};
  geometry: {type: 'MultiPolygon'; coordinates: [number, number][][][]};
}
