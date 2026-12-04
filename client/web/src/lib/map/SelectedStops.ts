import {Marker, type Map as MapLibreMap} from 'maplibre-gl';
import type {StopItem} from '~/lib/api/types';
import {servicesOf} from '~/lib/domain/providers';
import {STOP_PIN_PIXEL_RATIO, stopPinImage} from './images/stopPin';
import {FADE_OUT_MS} from './layers/fade';
import {platformLabel, stopPoint} from './layers/stops';
import styles from './SelectedStops.module.css';

const SIZE = 92; // image px
// [zoom, scale]
const SCALES: readonly [number, number][] = [
  [11, 0.55],
  [15, 0.78],
  [18, 1],
];

interface Pin {
  marker: Marker;
  body: HTMLDivElement;
  canvas: HTMLCanvasElement;
  label: HTMLSpanElement;
  removal: ReturnType<typeof setTimeout> | null;
}

// dom marker, over bus pins
export class SelectedStops {
  readonly #pins = new Map<string, Pin>();
  readonly #instant = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(
    private readonly map: MapLibreMap,
    private readonly onSelect: (stopId: string, stopName: string) => void
  ) {
    map.on('zoom', this.#scale);
    this.#scale();
  }

  set(stops: StopItem[]) {
    const seen = new Set<string>();
    for (const stop of stops) {
      seen.add(stop.id);
      const pin = this.#pins.get(stop.id) ?? this.#add(stop);
      this.#stay(pin);
      pin.marker.setLngLat(stopPoint(stop));
      pin.label.textContent = platformLabel(stop);
      paint(pin.canvas, stop);
    }
    for (const [id, pin] of this.#pins) if (!seen.has(id)) this.#leave(id, pin);
  }

  destroy() {
    this.map.off('zoom', this.#scale);
    for (const pin of this.#pins.values()) drop(pin);
    this.#pins.clear();
  }

  readonly #scale = () => {
    const zoom = this.map.getZoom();
    let i = 0;
    while (i < SCALES.length - 2 && zoom > SCALES[i + 1][0]) i++;
    const [[z0, s0], [z1, s1]] = [SCALES[i], SCALES[i + 1]];
    const t = Math.min(1, Math.max(0, (zoom - z0) / (z1 - z0)));
    this.map.getContainer().style.setProperty('--selected-stop-scale', String(s0 + (s1 - s0) * t));
  };

  #add(stop: StopItem): Pin {
    const element = document.createElement('div');
    element.className = styles.marker;
    const body = document.createElement('div');
    body.className = styles.pin;
    const canvas = document.createElement('canvas');
    canvas.style.setProperty('--size', `${SIZE / STOP_PIN_PIXEL_RATIO}px`);
    const label = document.createElement('span');
    label.className = styles.platform;
    body.append(canvas, label);
    element.append(body);
    element.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onSelect(stop.id, stop.name);
    });
    const marker = new Marker({element}).setLngLat(stopPoint(stop)).addTo(this.map);
    const pin = {marker, body, canvas, label, removal: null};
    this.#pins.set(stop.id, pin);
    return pin;
  }

  #stay(pin: Pin) {
    if (pin.removal === null) return;
    clearTimeout(pin.removal);
    pin.removal = null;
    pin.body.classList.remove(styles.leaving);
  }

  #leave(id: string, pin: Pin) {
    if (pin.removal !== null) return;
    const remove = () => {
      this.#pins.delete(id);
      drop(pin);
    };
    if (this.#instant) return remove();
    pin.body.classList.add(styles.leaving);
    pin.removal = setTimeout(remove, FADE_OUT_MS);
  }
}

function paint(canvas: HTMLCanvasElement, stop: StopItem) {
  const image = stopPinImage(true, servicesOf(stop.sources), SIZE);
  if (!image) return;
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')?.putImageData(image, 0, 0);
}

function drop(pin: Pin) {
  if (pin.removal !== null) clearTimeout(pin.removal);
  pin.marker.remove();
}
