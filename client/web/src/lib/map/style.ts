import {layers, namedFlavor, type Flavor, type Pois} from '@protomaps/basemaps';
import {PUBLIC_TILES_URL} from 'astro:env/client';
import {addProtocol, setWorkerUrl, type IControl, type Map as MapLibreMap, type StyleSpecification} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import {Protocol} from 'pmtiles';
import {token} from './paint';

const ASSETS = '/basemap/v4';

export const FONTS = {regular: 'noto-sans-regular', bold: 'noto-sans-medium', italic: 'noto-sans-italic'};

const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

let prepared = false;

export function prepareMaps() {
  if (prepared) return;
  prepared = true;
  setWorkerUrl(workerUrl);
  addProtocol('pmtiles', new Protocol().tile);
}

export function creditControl(className: string): IControl {
  const credit = document.createElement('p');
  credit.className = `maplibregl-ctrl ${className}`;
  credit.innerHTML = ATTRIBUTION;
  return {onAdd: () => credit, onRemove: () => credit.remove()};
}

type Shade = Exclude<keyof Flavor, 'pois' | 'landcover' | 'regular' | 'bold' | 'italic'>;

// palettes/basemap.css roles
const SHADES: Record<string, Shade[]> = {
  earth: ['background', 'earth', 'glacier'],
  area: ['hospital', 'industrial', 'school', 'pedestrian', 'aerodrome', 'military', 'pier'],
  green: ['park_a', 'wood_a', 'scrub_a', 'zoo'],
  'green-deep': ['park_b', 'wood_b', 'scrub_b'],
  sand: ['sand', 'beach'],
  water: ['water'],
  'water-label': ['ocean_label'],
  buildings: ['buildings'],
  road: ['minor_b', 'bridges_minor'],
  'road-major': ['link', 'major', 'highway', 'bridges_link', 'bridges_major', 'bridges_highway'],
  'road-minor': ['other', 'minor_service', 'minor_a', 'bridges_other', 'runway'],
  'road-casing': [
    'minor_service_casing',
    'minor_casing',
    'link_casing',
    'major_casing_early',
    'major_casing_late',
    'highway_casing_early',
    'highway_casing_late',
    'bridges_other_casing',
    'bridges_minor_casing',
    'bridges_link_casing',
    'bridges_major_casing',
    'bridges_highway_casing',
  ],
  tunnel: ['tunnel_other', 'tunnel_minor', 'tunnel_link', 'tunnel_major', 'tunnel_highway'],
  'tunnel-casing': [
    'tunnel_other_casing',
    'tunnel_minor_casing',
    'tunnel_link_casing',
    'tunnel_major_casing',
    'tunnel_highway_casing',
  ],
  rail: ['railway'],
  boundary: ['boundaries'],
  label: ['city_label'],
  'label-soft': ['roads_label_minor', 'roads_label_major', 'subplace_label', 'address_label'],
  'label-faint': ['state_label', 'country_label'],
  'label-halo': [
    'roads_label_minor_halo',
    'roads_label_major_halo',
    'subplace_label_halo',
    'city_label_halo',
    'state_label_halo',
    'address_label_halo',
  ],
};

const LANDCOVER = {
  barren: 'sand',
  farmland: 'green',
  forest: 'green-deep',
  glacier: 'earth',
  grassland: 'green',
  scrub: 'green',
  urban_area: 'area',
} as const;

function flavor(dark: boolean): Flavor {
  const base = namedFlavor(dark ? 'dark' : 'light');
  const own: Flavor = {...base, ...FONTS};
  for (const [role, shades] of Object.entries(SHADES)) {
    for (const shade of shades) own[shade] = token(`--basemap-${role}`, base[shade]);
  }
  if (base.pois) {
    const pois = base.pois;
    own.pois = {...pois};
    for (const p of Object.keys(pois) as (keyof Pois)[]) own.pois[p] = token(`--basemap-poi-${p}`, pois[p]);
  }
  if (base.landcover) {
    const cover = base.landcover;
    own.landcover = {...cover};
    for (const [kind, role] of Object.entries(LANDCOVER) as [keyof typeof LANDCOVER, string][])
      own.landcover[kind] = token(`--basemap-${role}`, cover[kind]);
  }
  return own;
}

// range requests
export function basemapStyle(dark: boolean): StyleSpecification {
  const assets = new URL(ASSETS, location.origin).href;

  return {
    version: 8,
    glyphs: `${assets}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${assets}/sprites/${dark ? 'dark' : 'light'}`,
    sources: {
      protomaps: {type: 'vector', url: `pmtiles://${PUBLIC_TILES_URL}`, attribution: ATTRIBUTION},
    },
    layers: layers('protomaps', flavor(dark), {lang: 'es'}),
  };
}

// first basemap label layer
export function underLabels(map: MapLibreMap): string | undefined {
  return map.getLayer('roads_labels_minor') ? 'roads_labels_minor' : undefined;
}
