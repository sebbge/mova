import type {FeatureCollection} from 'geojson';
import {LngLatBounds, type ExpressionSpecification, type GeoJSONSource, type Map as MapLibreMap} from 'maplibre-gl';
import arrowDown from '~/lib/assets/arrow-down.svg?raw';
import arrowUpDown from '~/lib/assets/arrow-up-down.svg?raw';
import arrowUp from '~/lib/assets/arrow-up.svg?raw';
import {CHEVRON_PIXEL_RATIO, chevronImage} from '~/lib/map/images/chevron';
import {iconImage} from '~/lib/map/images/icon';
import {
  belowTerminal,
  routeTerminalIcon,
  routeTerminalImage,
  STOP_PIN_PIXEL_RATIO,
  TERMINAL_SIZE,
} from '~/lib/map/images/stopPin';
import {mapText, outline, tripColor} from '~/lib/map/paint';
import {underLabels} from '~/lib/map/style';
import {sheetPadding} from '~/lib/map/viewport';
import type {TripMark} from '~/lib/trip/geometry';
import {Fader} from './fade';

const SOURCE = 'trip';
const CHEVRON = 'trip-chevron';
const MARK = 'trip-mark-';
const ARROW = 'trip-arrow-';
const LABEL_SIZE = 12;
const LABEL_GAP = 3; // px
const ARROW_PX = 14;
const ARROW_STROKE = 2.5;
const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []};
const ENDPOINTS: ExpressionSpecification = ['in', ['get', 'kind'], ['literal', ['origin', 'destination']]];
const FIT_MAX_ZOOM = 16;
const FIT_MS = 500;

const fader = new Fader([
  ['trip-walk', 'line-opacity'],
  ['trip-bus', 'line-opacity'],
  ['trip-pass', 'icon-opacity'],
  ['trip-marks', 'icon-opacity'],
  ['trip-marks', 'text-opacity'],
  ['trip-points', 'circle-opacity'],
  ['trip-points', 'circle-stroke-opacity'],
  ['trip-labels', 'text-opacity'],
]);
let drawn = false;

export interface PickedPoint {
  lat: number;
  lng: number;
  stop?: {id: string; name?: string};
}

export interface TripStops {
  marked: ReadonlySet<string>;
  passed: ReadonlySet<string>;
}

export const tripLayer = {
  add(map: MapLibreMap) {
    const brand = tripColor('bus');
    const chevron = chevronImage();
    if (chevron && !map.hasImage(CHEVRON)) map.addImage(CHEVRON, chevron, {pixelRatio: CHEVRON_PIXEL_RATIO});
    const text = mapText();
    bakeMarks(map, brand, text.color);
    map.addSource(SOURCE, {type: 'geojson', data: EMPTY});
    map.addLayer(
      {
        id: 'trip-walk',
        type: 'line',
        source: SOURCE,
        filter: ['==', ['get', 'kind'], 'walk'],
        layout: {'line-cap': 'round', 'line-join': 'round'},
        paint: {
          'line-color': tripColor('walk'),
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 17, 5],
          'line-dasharray': [0.1, 1.8],
        },
      },
      underLabels(map)
    );
    map.addLayer(
      {
        id: 'trip-bus',
        type: 'line',
        source: SOURCE,
        filter: ['==', ['get', 'kind'], 'bus'],
        layout: {'line-cap': 'round', 'line-join': 'round'},
        paint: {
          'line-color': brand,
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6, 14, 11, 17, 18],
        },
      },
      underLabels(map)
    );
    map.addLayer(
      {
        id: 'trip-pass',
        type: 'symbol',
        source: SOURCE,
        filter: ['==', ['get', 'kind'], 'pass'],
        layout: {
          'icon-image': CHEVRON,
          'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.35, 14, 0.6, 17, 1],
          'icon-rotate': ['-', ['get', 'bearing'], 90],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
      underLabels(map)
    );
    map.addLayer({
      id: 'trip-marks',
      type: 'symbol',
      source: SOURCE,
      filter: ['==', ['get', 'kind'], 'mark'],
      layout: {
        'icon-image': ['concat', MARK, ['get', 'mark']],
        'icon-size': TERMINAL_SIZE,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': [
          'case',
          ['all', ['!=', ['get', 'down'], ''], ['!=', ['get', 'up'], '']],
          ['format', ...ride('down', '   '), ...ride('up')],
          ['!=', ['get', 'down'], ''],
          ['format', ...ride('down')],
          ['format', ...ride('up')],
        ] as ExpressionSpecification,
        'text-font': ['Noto Sans Medium'],
        'text-size': LABEL_SIZE,
        'text-anchor': 'top',
        'text-offset': belowTerminal(LABEL_SIZE, LABEL_GAP),
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': text.color,
        'text-halo-color': text.halo,
        'text-halo-width': 1.5,
      },
    });
    map.addLayer({
      id: 'trip-points',
      type: 'circle',
      source: SOURCE,
      filter: ENDPOINTS,
      paint: {
        'circle-radius': 11,
        'circle-color': ['case', ['==', ['get', 'kind'], 'origin'], tripColor('origin'), tripColor('destination')],
        'circle-stroke-color': outline(),
        'circle-stroke-width': 2.5,
      },
    });
    map.addLayer({
      id: 'trip-labels',
      type: 'symbol',
      source: SOURCE,
      filter: ENDPOINTS,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 13,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {'text-color': outline()},
    });
  },

  set(map: MapLibreMap, trip: FeatureCollection | null) {
    const source = map.getSource(SOURCE) as GeoJSONSource | undefined;
    const had = drawn;
    drawn = trip !== null;
    if (!trip) {
      if (had) fader.out(map, () => source?.setData(EMPTY));
      return;
    }
    source?.setData(trip);
    if (!had) fader.in(map, [SOURCE]);
  },

  stops(trip: FeatureCollection | null | undefined): TripStops | null {
    if (!trip?.features.some((f) => f.properties?.kind === 'walk' || f.properties?.kind === 'bus')) return null;
    const marked = new Set<string>();
    const passed = new Set<string>();
    for (const {properties: p} of trip.features) {
      if (!p?.cluster) continue;
      if (p.kind === 'mark') marked.add(p.cluster);
      if (p.kind === 'pass') passed.add(p.cluster);
    }
    for (const cluster of marked) passed.delete(cluster);
    return {marked, passed};
  },

  // clear of the sheet
  fit(map: MapLibreMap, trip: FeatureCollection) {
    const bounds = new LngLatBounds();
    for (const feature of trip.features) {
      const g = feature.geometry;
      if (g.type === 'Point') bounds.extend(g.coordinates as [number, number]);
      if (g.type === 'LineString') for (const c of g.coordinates) bounds.extend(c as [number, number]);
    }
    if (bounds.isEmpty()) return;
    map.fitBounds(bounds, {padding: sheetPadding(map), duration: FIT_MS, maxZoom: FIT_MAX_ZOOM});
  },
};

function ride(way: 'down' | 'up', after = '') {
  return [['image', ARROW + way], {'vertical-align': 'center'}, ['concat', ' ', ['get', way], after], {}] as const;
}

function bakeMarks(map: MapLibreMap, color: string, ink: string) {
  const images: Record<TripMark, ImageData | null> = {
    O: routeTerminalImage('O', color, false),
    D: routeTerminalImage('D', color, false),
    up: routeTerminalIcon(arrowUp, color),
    down: routeTerminalIcon(arrowDown, color),
    swap: routeTerminalIcon(arrowUpDown, color),
  };
  const side = ARROW_PX * STOP_PIN_PIXEL_RATIO;
  const arrows = {down: iconImage(arrowDown, ink, side, ARROW_STROKE), up: iconImage(arrowUp, ink, side, ARROW_STROKE)};
  for (const [id, image] of [
    ...Object.entries(images).map(([mark, image]) => [MARK + mark, image] as const),
    ...Object.entries(arrows).map(([way, image]) => [ARROW + way, image] as const),
  ]) {
    if (!image) continue;
    if (map.hasImage(id)) map.updateImage(id, image);
    else map.addImage(id, image, {pixelRatio: STOP_PIN_PIXEL_RATIO});
  }
}
