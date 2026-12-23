import type {FeatureCollection} from 'geojson';
import type {GeoJSONSource, Map as MapLibreMap} from 'maplibre-gl';
import type {StopItem} from '~/lib/api/types';
import type {Service} from '~/lib/domain/providers';
import {serviceColor} from '~/lib/map/paint';
import {underLabels} from '~/lib/map/style';
import type {Faded} from './fade';

const SOURCE = 'terminals';
const FOCUS_SOURCE = 'terminals-focus';
const FILL = 0.28;
const MUTED_LINE = 0.45;

// widest service first
const TERMINAL_SERVICES: readonly Service[] = ['inter', 'suburban', 'urban', 'neutral'];

export const terminalsLayer = {
  HIT: 'terminals-fill',
  FOCUS_HIT: 'terminals-focus-fill',
  CONTEXT: [
    ['terminals-fill', 'fill-opacity', FILL],
    ['terminals-line', 'line-opacity'],
  ] as Faded,

  addSource(map: MapLibreMap) {
    map.addSource(SOURCE, {type: 'geojson', data: features([], () => false)});
    map.addSource(FOCUS_SOURCE, {type: 'geojson', data: features([], () => false)});
  },

  addLayers(map: MapLibreMap) {
    const color = serviceColor();
    map.addLayer(
      {
        id: 'terminals-fill',
        type: 'fill',
        source: SOURCE,
        paint: {'fill-color': color, 'fill-opacity': FILL},
      },
      underLabels(map)
    );
    map.addLayer(
      {
        id: 'terminals-line',
        type: 'line',
        source: SOURCE,
        layout: {'line-join': 'round'},
        paint: {'line-color': color, 'line-width': 1.5},
      },
      underLabels(map)
    );
    map.addLayer(
      {
        id: 'terminals-focus-fill',
        type: 'fill',
        source: FOCUS_SOURCE,
        paint: {
          'fill-color': color,
          'fill-opacity': ['case', ['get', 'selected'], 0.45, 0.2],
        },
      },
      underLabels(map)
    );
    map.addLayer(
      {
        id: 'terminals-focus-line',
        type: 'line',
        source: FOCUS_SOURCE,
        layout: {'line-join': 'round'},
        paint: {
          'line-color': color,
          'line-width': ['case', ['get', 'selected'], 3, 1.5],
          'line-opacity': ['case', ['get', 'selected'], 1, MUTED_LINE],
        },
      },
      underLabels(map)
    );
  },

  setAll(map: MapLibreMap, stops: StopItem[]) {
    (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(features(stops, () => false));
  },

  setFocused(map: MapLibreMap, stops: StopItem[], isSelected: (id: string) => boolean) {
    (map.getSource(FOCUS_SOURCE) as GeoJSONSource | undefined)?.setData(features(stops, isSelected));
  },
};

function features(stops: StopItem[], isSelected: (id: string) => boolean): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: stops.flatMap((stop) => {
      if (!stop.footprint) return [];
      const ring: [number, number][] = [];
      for (let i = 0; i + 1 < stop.footprint.length; i += 2) ring.push([stop.footprint[i], stop.footprint[i + 1]]);
      const services = new Set(stop.services);
      return [
        {
          type: 'Feature' as const,
          geometry: {type: 'Polygon' as const, coordinates: [ring]},
          properties: {
            stop_id: stop.id,
            stop_name: stop.name,
            service: TERMINAL_SERVICES.find((s) => services.has(s)) ?? 'urban',
            selected: isSelected(stop.id),
          },
        },
      ];
    }),
  };
}
