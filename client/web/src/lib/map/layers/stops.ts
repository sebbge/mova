import type {FeatureCollection} from 'geojson';
import type {ExpressionSpecification, GeoJSONSource, Map as MapLibreMap} from 'maplibre-gl';
import type {StopItem} from '~/lib/api/types';
import {comboKey, SERVICE_COMBOS, type Service} from '~/lib/domain/providers';
import {STOP_PIN_PIXEL_RATIO, stopDotImage, stopPinImage} from '~/lib/map/images/stopPin';
import {mapText} from '~/lib/map/paint';
import {underLabels} from '~/lib/map/style';
import type {Faded} from './fade';

const SOURCE = 'stops';
const PASSED_SOURCE = 'stops-passed';
const PIN_MIN_ZOOM = 15; // dot -> pin

const layerIds = (source: string) => [`${source}-pin`, `${source}-dot`];

const imageId = (kind: 'pin' | 'dot', combo: readonly Service[]) => `stop-${kind}-${comboKey(combo)}`;

const imageExpr = (kind: 'pin' | 'dot'): ExpressionSpecification => [
  'concat',
  `stop-${kind}-`,
  ['coalesce', ['get', 'service'], 'urban'],
];

const faded = (prefix: string): Faded => [
  [`${prefix}-dot`, 'icon-opacity'],
  [`${prefix}-pin`, 'icon-opacity'],
  [`${prefix}-pin`, 'text-opacity'],
];

export const stopsLayer = {
  HITS: [SOURCE, PASSED_SOURCE].flatMap(layerIds),
  CONTEXT: faded(SOURCE),
  PASSED: faded(PASSED_SOURCE),

  // re-baked on theme change
  bakeImages(map: MapLibreMap) {
    const bake = (id: string, image: ImageData | null) => {
      if (!image) return;
      if (map.hasImage(id)) map.updateImage(id, image);
      else map.addImage(id, image, {pixelRatio: STOP_PIN_PIXEL_RATIO});
    };
    for (const combo of SERVICE_COMBOS) {
      bake(imageId('pin', combo), stopPinImage(false, combo, 80));
      bake(imageId('dot', combo), stopDotImage(false, combo));
    }
  },

  add(map: MapLibreMap) {
    addPair(map, SOURCE);
    addPair(map, PASSED_SOURCE);
  },

  setAll(map: MapLibreMap, stops: StopItem[]) {
    (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(features(stops));
  },

  setHidden(map: MapLibreMap, ids: readonly string[]) {
    const filter: ExpressionSpecification | null = ids.length
      ? ['!', ['in', ['get', 'stop_id'], ['literal', ids]]]
      : null;
    for (const id of layerIds(SOURCE)) if (map.getLayer(id)) map.setFilter(id, filter);
  },

  setPassed(map: MapLibreMap, stops: StopItem[]) {
    (map.getSource(PASSED_SOURCE) as GeoJSONSource | undefined)?.setData(features(stops));
  },
};

function addPair(map: MapLibreMap, source: string) {
  const text = mapText();
  map.addSource(source, {type: 'geojson', data: features([])});
  map.addLayer(
    {
      id: `${source}-dot`,
      type: 'symbol',
      source,
      maxzoom: PIN_MIN_ZOOM,
      layout: {
        'icon-image': imageExpr('dot'),
        // under 12.75 they shrink faster
        'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.45, 12.75, 0.775, PIN_MIN_ZOOM, 1],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    underLabels(map)
  );
  map.addLayer(
    {
      id: `${source}-pin`,
      type: 'symbol',
      source,
      minzoom: PIN_MIN_ZOOM,
      layout: {
        'icon-image': imageExpr('pin'),
        // never past 1, smears
        'icon-size': ['interpolate', ['linear'], ['zoom'], PIN_MIN_ZOOM, 0.78, 18, 1],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': ['get', 'platform'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 12,
        'text-anchor': 'top',
        'text-offset': [0, 1.6],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': text.color,
        'text-halo-color': text.halo,
        'text-halo-width': 1.5,
      },
    },
    underLabels(map)
  );
}

export function stopPoint(stop: StopItem): [number, number] {
  return stop.footprint && stop.terminal ? centroid(stop.footprint) : [stop.lng, stop.lat];
}

export function platformLabel(stop: StopItem): string {
  return stop.platform ? `A${stop.platform}` : '';
}

// backend serves one point per shelter
function features(stops: StopItem[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: stops.map((stop) => ({
      type: 'Feature' as const,
      geometry: {type: 'Point' as const, coordinates: stopPoint(stop)},
      properties: {
        stop_id: stop.id,
        stop_name: stop.name,
        platform: platformLabel(stop),
        service: comboKey(stop.services),
      },
    })),
  };
}

// pin mid-terminal
function centroid(footprint: number[]): [number, number] {
  let area = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i + 3 < footprint.length; i += 2) {
    const [x0, y0, x1, y1] = footprint.slice(i, i + 4);
    const cross = x0 * y1 - x1 * y0;
    area += cross;
    x += (x0 + x1) * cross;
    y += (y0 + y1) * cross;
  }
  return area ? [x / (3 * area), y / (3 * area)] : [footprint[0], footprint[1]];
}
