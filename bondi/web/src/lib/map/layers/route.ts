import type {FeatureCollection, LineString} from 'geojson';
import type {ExpressionSpecification, GeoJSONSource, Map as MapLibreMap} from 'maplibre-gl';
import type {RouteStop} from '~/lib/api/types';
import {CHEVRON_PIXEL_RATIO, chevronImage} from '~/lib/map/images/chevron';
import {
  routeTerminalImage,
  STOP_PIN_PIXEL_RATIO,
  TERMINAL_HALF,
  TERMINAL_SIZE,
  TERMINAL_ZOOMS as ZOOMS,
} from '~/lib/map/images/stopPin';
import {outline, routeColor} from '~/lib/map/paint';
import type {RouteTrack} from '~/lib/map/RouteTrack';
import {underLabels} from '~/lib/map/style';
import {metersPerPixel} from '~/lib/map/viewport';
import {Fader, type Faded} from './fade';

const CHEVRON = 'route-chevron';
const EMPTY: FeatureCollection = {type: 'FeatureCollection', features: []};

// px, bigger than the band (half width 3, 5.5, 9)
const STOP = {radius: [2.5, 4.67, 5.5, 8.5], stroke: [1, 2.17, 3, 5.5]};
const STOP_SELECTED = {radius: [4.5, 5.67, 6.5, 9.5], stroke: [1, 2.17, 3, 5.5]};

const ORDER: ExpressionSpecification = ['case', ['get', 'selected'], 1, 0];

type Slot = 0 | 1;
const SLOTS: readonly Slot[] = [0, 1];
const ids = (slot: Slot) => ({
  route: `route-${slot}`,
  sections: `route-sections-${slot}`,
  stops: `route-stops-${slot}`,
  line: `route-line-${slot}`,
  chevrons: `route-chevrons-${slot}`,
  circles: `route-stops-circle-${slot}`,
  terminals: `route-terminals-${slot}`,
});

function faded(slot: Slot): Faded {
  const id = ids(slot);
  return [
    [id.line, 'line-opacity'],
    [id.chevrons, 'icon-opacity'],
    [id.circles, 'circle-opacity'],
    [id.circles, 'circle-stroke-opacity'],
    [id.terminals, 'icon-opacity'],
  ];
}

export interface RouteShape {
  shape: LineString | null;
  stops: readonly (Pick<RouteStop, 'stop_id' | 'lat' | 'lng'> & Partial<Pick<RouteStop, 'stop_name' | 'cluster'>>)[];
}

export interface RouteView {
  shape: RouteShape | null;
  track: RouteTrack | null;
  isSelected: (stopId: string) => boolean;
}

// band, stop dots, O/D squares
export class RouteLayer {
  static readonly HITS = SLOTS.flatMap((slot) => [ids(slot).terminals, ids(slot).circles]);

  readonly #faders = SLOTS.map((slot) => new Fader(faded(slot)));
  #slot: Slot = 0;
  #leaving: Slot | null = null;
  #drawn: RouteShape | null = null;
  #revealing = false;
  #company: string | undefined;
  #zoom = 0;

  addSources(map: MapLibreMap) {
    const chevron = chevronImage();
    if (chevron && !map.hasImage(CHEVRON)) map.addImage(CHEVRON, chevron, {pixelRatio: CHEVRON_PIXEL_RATIO});
    for (const slot of SLOTS) {
      const id = ids(slot);
      for (const s of [id.route, id.sections, id.stops]) map.addSource(s, {type: 'geojson', data: EMPTY});
    }
  }

  addLayers(map: MapLibreMap, company: string | undefined) {
    this.#company = company;
    for (const slot of SLOTS) addSlot(map, slot, routeColor(company));
  }

  paint(map: MapLibreMap, company: string | undefined) {
    this.#company = company;
    paintSlot(map, this.#slot, company);
  }

  set(map: MapLibreMap, view: RouteView) {
    if (view.shape === this.#drawn) {
      if (view.shape) write(map, this.#slot, view);
      return;
    }
    const from = this.#slot;
    const visible = this.#drawn !== null && !this.#revealing;
    this.#drawn = view.shape;

    if (!view.shape) {
      this.#revealing = false;
      this.#fadeOut(map, from);
      if (this.#leaving !== null && this.#leaving !== from) this.#fadeOut(map, this.#leaving);
      this.#leaving = null;
      return;
    }

    const to = visible ? other(from) : from;
    if (visible) this.#leaving = from;
    this.#slot = to;
    this.#revealing = true;
    paintSlot(map, to, this.#company);
    write(map, to, view);
    this.cut(map, view, this.#zoom);
    const id = ids(to);
    this.#faders[to].in(map, [id.route, id.sections, id.stops], () => {
      this.#revealing = false;
      if (this.#leaving !== null) this.#fadeOut(map, this.#leaving);
      this.#leaving = null;
    });
  }

  // only on half zoom steps
  cut(map: MapLibreMap, view: RouteView, zoom: number) {
    this.#zoom = zoom;
    const {shape, track, isSelected} = view;
    if (!shape) return;
    const stops = shape.stops;
    const sections = source(map, ids(this.#slot).sections);
    if (!track) {
      sections?.setData(EMPTY);
      return;
    }
    const mpp = metersPerPixel(zoom, track.points[0]?.[1] ?? 0);
    const margin = (i: number) => clearance(zoom, isSelected(stops[i].stop_id), terminalOf(i, stops.length) !== '');
    sections?.setData(track.sections((i) => margin(i) * mpp));
  }

  #fadeOut(map: MapLibreMap, slot: Slot) {
    this.#faders[slot].out(map, () => {
      const id = ids(slot);
      for (const s of [id.route, id.sections, id.stops]) source(map, s)?.setData(EMPTY);
    });
  }
}

const other = (slot: Slot): Slot => (slot === 0 ? 1 : 0);

function addSlot(map: MapLibreMap, slot: Slot, color: string) {
  const id = ids(slot);
  map.addLayer(
    {
      id: id.line,
      type: 'line',
      source: id.route,
      layout: {'line-cap': 'round', 'line-join': 'round'},
      paint: {
        'line-color': color,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6, 14, 11, 17, 18],
      },
    },
    underLabels(map)
  );
  map.addLayer(
    {
      id: id.chevrons,
      type: 'symbol',
      source: id.sections,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 11, 5, 14, 9, 17, 14],
        'icon-image': CHEVRON,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.35, 14, 0.6, 17, 1],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    underLabels(map)
  );
  map.addLayer(
    {
      id: id.circles,
      type: 'circle',
      source: id.stops,
      filter: ['==', ['get', 'terminal'], ''],
      layout: {'circle-sort-key': ORDER},
      paint: {
        'circle-radius': byZoom('radius'),
        'circle-stroke-width': byZoom('stroke'),
        ...stopColors(color),
      },
    },
    underLabels(map)
  );
  bakeTerminals(map, slot, color);
  map.addLayer(
    {
      id: id.terminals,
      type: 'symbol',
      source: id.stops,
      filter: ['!=', ['get', 'terminal'], ''],
      layout: {
        'icon-image': [
          'concat',
          `route-terminal-${slot}-`,
          ['get', 'terminal'],
          ['case', ['get', 'selected'], '-sel', ''],
        ],
        'icon-size': TERMINAL_SIZE,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'symbol-sort-key': ORDER,
      },
    },
    underLabels(map)
  );
}

function paintSlot(map: MapLibreMap, slot: Slot, company: string | undefined) {
  const id = ids(slot);
  if (!map.getLayer(id.line)) return;
  const color = routeColor(company);
  map.setPaintProperty(id.line, 'line-color', color);
  const colors = stopColors(color);
  map.setPaintProperty(id.circles, 'circle-color', colors['circle-color']);
  map.setPaintProperty(id.circles, 'circle-stroke-color', colors['circle-stroke-color']);
  bakeTerminals(map, slot, color);
}

function write(map: MapLibreMap, slot: Slot, view: RouteView) {
  const {shape, track, isSelected} = view;
  const id = ids(slot);
  const stops = shape?.stops ?? [];
  source(map, id.route)?.setData({
    type: 'FeatureCollection',
    features: shape?.shape ? [{type: 'Feature', geometry: shape.shape, properties: {}}] : [],
  });
  source(map, id.stops)?.setData({
    type: 'FeatureCollection',
    features: stops.map((stop, i) => ({
      type: 'Feature' as const,
      geometry: {type: 'Point' as const, coordinates: track?.points[i] ?? [stop.lng, stop.lat]},
      properties: {
        stop_id: stop.stop_id,
        stop_name: stop.stop_name,
        cluster: stop.cluster,
        selected: isSelected(stop.stop_id),
        terminal: terminalOf(i, stops.length),
      },
    })),
  });
}

function source(map: MapLibreMap, id: string): GeoJSONSource | undefined {
  return map.getSource(id) as GeoJSONSource | undefined;
}

function terminalOf(i: number, n: number): '' | 'O' | 'D' {
  return n < 2 ? '' : i === 0 ? 'O' : i === n - 1 ? 'D' : '';
}

// linear over ZOOMS, like the layers
function atZoom(values: number[], zoom: number): number {
  const z = Math.min(ZOOMS[ZOOMS.length - 1], Math.max(ZOOMS[0], zoom));
  let i = 0;
  while (i < ZOOMS.length - 2 && z > ZOOMS[i + 1]) i++;
  return values[i] + ((values[i + 1] - values[i]) * (z - ZOOMS[i])) / (ZOOMS[i + 1] - ZOOMS[i]);
}

// px free around a stop
function clearance(zoom: number, selected: boolean, terminal: boolean): number {
  if (terminal) return atZoom(TERMINAL_HALF, zoom);
  const m = selected ? STOP_SELECTED : STOP;
  return atZoom(m.radius, zoom) + atZoom(m.stroke, zoom);
}

function byZoom(key: 'radius' | 'stroke'): ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    ...ZOOMS.flatMap((z, i) => [z, ['case', ['get', 'selected'], STOP_SELECTED[key][i], STOP[key][i]]]),
  ] as ExpressionSpecification;
}

// selected inverted
function stopColors(color: string) {
  return {
    'circle-color': ['case', ['get', 'selected'], color, outline()] as ExpressionSpecification,
    'circle-stroke-color': ['case', ['get', 'selected'], outline(), color] as ExpressionSpecification,
  };
}

function bakeTerminals(map: MapLibreMap, slot: Slot, color: string) {
  for (const letter of ['O', 'D'] as const) {
    for (const selected of [false, true]) {
      const id = `route-terminal-${slot}-${letter}${selected ? '-sel' : ''}`;
      const image = routeTerminalImage(letter, color, selected);
      if (!image) continue;
      if (map.hasImage(id)) map.updateImage(id, image);
      else map.addImage(id, image, {pixelRatio: STOP_PIN_PIXEL_RATIO});
    }
  }
}
