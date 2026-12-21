import {layers, namedFlavor} from '@protomaps/basemaps';
import {PUBLIC_TILES_URL} from 'astro:env/client';
import {addProtocol, setWorkerUrl, type IControl, type Map as MapLibreMap, type StyleSpecification} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import {Protocol} from 'pmtiles';

const ASSETS = 'https://protomaps.github.io/basemaps-assets';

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

// range requests
export function basemapStyle(dark: boolean): StyleSpecification {
  const flavor = dark ? 'dark' : 'light';

  return {
    version: 8,
    glyphs: `${ASSETS}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${ASSETS}/sprites/v4/${flavor}`,
    sources: {
      protomaps: {type: 'vector', url: `pmtiles://${PUBLIC_TILES_URL}`, attribution: ATTRIBUTION},
    },
    layers: layers('protomaps', namedFlavor(flavor), {lang: 'es'}),
  };
}

// first basemap label layer
export function underLabels(map: MapLibreMap): string | undefined {
  return map.getLayer('roads_labels_minor') ? 'roads_labels_minor' : undefined;
}
