import {LngLatBounds, Map as MapLibreMap, type LngLatLike} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {createEffect, createRoot, on} from 'solid-js';
import {theme} from '~/lib/ui/theme';
import {still} from '~/lib/ui/motion';
import {RouteLayer, type RouteShape, type RouteView} from './layers/route';
import styles from './MapCanvas.module.css';
import {RouteTrack} from './RouteTrack';
import {basemapStyle, creditControl, prepareMaps} from './style';

const STOP_ZOOM = 15.5;
const MOVE_MS = 400;
const PADDING = 32; // px

export class RouteMap {
  readonly #map: MapLibreMap;
  readonly #company: string | undefined;
  readonly #layer = new RouteLayer();
  readonly #instant = still();
  #view: RouteView = {shape: null, track: null, isSelected: () => false};
  #stop = 0;
  #near = false;
  #loaded = false;
  #zoomStep = 0;

  static open(frame: HTMLElement, company: string | undefined): RouteMap | null {
    prepareMaps();
    const container = document.createElement('div');
    container.className = styles.map;
    frame.append(container);
    try {
      return new RouteMap(container, company);
    } catch (e) {
      console.error('[mova/map]', e); // no webgl
      container.remove();
      banner(frame, 'Este navegador no puede mostrar el mapa.');
      return null;
    }
  }

  private constructor(container: HTMLElement, company: string | undefined) {
    this.#company = company;
    const map = new MapLibreMap({
      container,
      style: basemapStyle(theme.dark),
      interactive: false,
      fadeDuration: 0,
      attributionControl: false,
    });
    this.#map = map;
    map.addControl(creditControl(styles.credit), 'bottom-right');

    map.on('load', () => {
      this.#addLayers();
      this.#loaded = true;
      this.#draw();
      this.#aim(true);
    });
    map.on('zoom', () => {
      const step = Math.floor(map.getZoom() * 2) / 2;
      if (step === this.#zoomStep) return;
      this.#zoomStep = step;
      if (this.#loaded) this.#layer.cut(map, this.#view, step);
    });
    let failed = false;
    map.on('error', (e) => {
      console.error('[mova/map]', e.error ?? e);
      if (!failed && container.parentElement) banner(container.parentElement, 'No pudimos cargar parte del mapa.');
      failed = true;
    });

    new ResizeObserver(() => {
      map.resize();
      this.#aim(true);
    }).observe(container);

    // setStyle drops custom layers
    createRoot(() =>
      createEffect(
        on(
          () => theme.dark,
          (dark) => {
            map.setStyle(basemapStyle(dark));
            map.once('idle', () => {
              this.#addLayers();
              this.#draw();
            });
          },
          {defer: true}
        )
      )
    );
  }

  show(shape: RouteShape, stop: number, near: boolean) {
    const track = shape.shape ? new RouteTrack(shape.shape, shape.stops) : null;
    this.#view = {shape, track, isSelected: (id) => id === shape.stops[this.#stop]?.stop_id};
    this.#stop = stop;
    this.#near = near;
    this.#draw();
    this.#aim(false);
  }

  select(stop: number) {
    this.#stop = stop;
    this.#draw();
    if (this.#near) this.#aim(false);
  }

  zoom(near: boolean) {
    this.#near = near;
    this.#aim(false);
  }

  #addLayers() {
    this.#layer.addSources(this.#map);
    this.#layer.addLayers(this.#map, this.#company);
  }

  #draw() {
    if (!this.#loaded) return;
    this.#layer.set(this.#map, this.#view);
    this.#layer.cut(this.#map, this.#view, this.#zoomStep);
  }

  #aim(instant: boolean) {
    if (!this.#loaded) return;
    const duration = instant || this.#instant ? 0 : MOVE_MS;
    const {shape, track} = this.#view;
    if (this.#near) {
      const stop = shape?.stops[this.#stop];
      const center: LngLatLike | undefined = track?.points[this.#stop] ?? (stop && [stop.lng, stop.lat]);
      if (center) this.#map.easeTo({center, zoom: STOP_ZOOM, duration});
      return;
    }
    const points = shape?.shape?.coordinates ?? shape?.stops.map((s) => [s.lng, s.lat]) ?? [];
    const bounds = new LngLatBounds();
    for (const [lng, lat] of points) bounds.extend([lng, lat]);
    if (bounds.isEmpty()) return;
    const camera = this.#map.cameraForBounds(bounds, {padding: PADDING});
    if (camera) this.#map.easeTo({...camera, duration});
  }
}

function banner(frame: HTMLElement, text: string) {
  const note = document.createElement('p');
  note.className = `${styles.banner} ${styles.error}`;
  note.textContent = text;
  frame.append(note);
}
