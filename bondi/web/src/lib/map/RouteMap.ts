import {LngLatBounds, type LngLatLike, type Map as MapLibreMap} from 'maplibre-gl';
import {still} from '~/lib/ui/motion';
import {RouteLayer, type RouteShape, type RouteView} from './layers/route';
import {RouteTrack} from './RouteTrack';
import {followTheme, stillMap} from './still';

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
    const map = stillMap(frame);
    return map && new RouteMap(map, company);
  }

  private constructor(map: MapLibreMap, company: string | undefined) {
    this.#map = map;
    this.#company = company;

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

    new ResizeObserver(() => {
      map.resize();
      this.#aim(true);
    }).observe(map.getContainer());

    followTheme(map, () => {
      this.#addLayers();
      this.#draw();
    });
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
