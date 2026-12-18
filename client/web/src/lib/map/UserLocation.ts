import {Marker, type IControl, type Map as MapLibreMap} from 'maplibre-gl';
import {createEffect, createRoot} from 'solid-js';
import {here, type Fix} from '~/lib/domain/here';
import {metersPerPixel, sheetOffset} from './viewport';

function element(className: string): HTMLDivElement {
  const div = document.createElement('div');
  div.className = className;
  return div;
}

export class UserLocation {
  readonly #map: MapLibreMap;
  readonly #circle = new Marker({element: element('maplibregl-user-location-accuracy-circle'), pitchAlignment: 'map'});
  readonly #dot = new Marker({element: element('maplibregl-user-location-dot')});
  #fix: Fix | null = null;

  constructor(map: MapLibreMap) {
    this.#map = map;
    map.on('zoom', this.#resize);
  }

  set(fix: Fix | null) {
    const shown = this.#fix !== null;
    this.#fix = fix;
    if (!fix) {
      this.#circle.remove();
      this.#dot.remove();
      return;
    }
    this.#circle.setLngLat([fix.lng, fix.lat]);
    this.#dot.setLngLat([fix.lng, fix.lat]);
    if (!shown) {
      this.#circle.addTo(this.#map);
      this.#dot.addTo(this.#map);
    }
    this.#resize();
  }

  destroy() {
    this.#map.off('zoom', this.#resize);
    this.set(null);
  }

  readonly #resize = () => {
    const fix = this.#fix;
    if (!fix) return;
    const size = `${((2 * fix.accuracy) / metersPerPixel(this.#map.getZoom(), fix.lat)).toFixed(2)}px`;
    const style = this.#circle.getElement().style;
    style.width = size;
    style.height = size;
  };
}

export class LocateButton implements IControl {
  static readonly GO_MS = 600;
  static readonly GO_ZOOM = 15;
  static readonly WAITING = 'maplibregl-ctrl-geolocate-waiting';
  static readonly FAILED = 'maplibregl-ctrl-geolocate-active-error';

  readonly #box = element('');
  readonly #button = document.createElement('button');
  #map: MapLibreMap | null = null;
  #dispose: (() => void) | null = null;

  onAdd(map: MapLibreMap): HTMLElement {
    this.#map = map;
    const button = this.#button;
    button.type = 'button';
    button.className = 'maplibregl-ctrl-geolocate';
    button.title = 'Ir a mi ubicación';
    button.setAttribute('aria-label', button.title);
    const icon = document.createElement('span');
    icon.className = 'maplibregl-ctrl-icon';
    icon.setAttribute('aria-hidden', 'true');
    button.replaceChildren(icon);
    button.addEventListener('click', this.#go);
    this.#box.replaceChildren(button);
    this.#dispose = createRoot((dispose) => {
      createEffect(() => button.toggleAttribute('data-off', !here.fix));
      return dispose;
    });
    return this.#box;
  }

  onRemove(): void {
    this.#dispose?.();
    this.#button.removeEventListener('click', this.#go);
    this.#box.remove();
    this.#map = null;
  }

  readonly #go = () => {
    const button = this.#button;
    button.classList.remove(LocateButton.FAILED);
    button.classList.add(LocateButton.WAITING);
    here
      .locate()
      .then((fix) => {
        const map = this.#map;
        if (!map) return;
        const zoom = Math.max(map.getZoom(), LocateButton.GO_ZOOM);
        map.easeTo({center: [fix.lng, fix.lat], zoom, offset: sheetOffset(map), duration: LocateButton.GO_MS});
      })
      .catch(() => button.classList.add(LocateButton.FAILED))
      .finally(() => button.classList.remove(LocateButton.WAITING));
  };
}
