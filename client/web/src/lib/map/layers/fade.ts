import type {Map as MapLibreMap} from 'maplibre-gl';

export type Faded = readonly (readonly [layer: string, property: string, full?: number])[];

export const scaled = (layers: Faded, level: number): Faded =>
  layers.map(([layer, property, full = 1]) => [layer, property, full * level] as const);

export const FADE_IN_MS = 180;
export const FADE_OUT_MS = 120;

const instant = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function fadeTo(map: MapLibreMap, layers: Faded, level: number, ms: number) {
  // maplibre takes "<property>-transition", its types don't
  const paint = map.setPaintProperty.bind(map) as (layer: string, property: string, value: unknown) => void;
  const duration = instant() ? 0 : ms;
  for (const [layer, property, full = 1] of layers) {
    if (!map.getLayer(layer)) continue;
    paint(layer, `${property}-transition`, {duration, delay: 0});
    paint(layer, property, level * full);
  }
  map.triggerRepaint();
}

function whenLoaded(map: MapLibreMap, sources: readonly string[], done: () => void) {
  const check = () => {
    if (!sources.every((id) => map.getSource(id) && map.isSourceLoaded(id))) return;
    map.off('sourcedata', check);
    map.off('idle', check);
    done();
  };
  map.on('sourcedata', check);
  map.on('idle', check);
}

export class Fader {
  #run = 0;

  constructor(private readonly layers: Faded) {}

  in(map: MapLibreMap, sources: readonly string[], then?: () => void) {
    const run = ++this.#run;
    fadeTo(map, this.layers, 0, 0);
    whenLoaded(map, sources, () => {
      if (run !== this.#run) return;
      fadeTo(map, this.layers, 1, FADE_IN_MS);
      then?.();
    });
  }

  show(map: MapLibreMap, now = false) {
    ++this.#run;
    fadeTo(map, this.layers, 1, now ? 0 : FADE_IN_MS);
  }

  hide(map: MapLibreMap) {
    ++this.#run;
    fadeTo(map, this.layers, 0, FADE_OUT_MS);
  }

  out(map: MapLibreMap, then: () => void) {
    const run = ++this.#run;
    fadeTo(map, this.layers, 0, FADE_OUT_MS);
    setTimeout(() => run === this.#run && then(), instant() ? 0 : FADE_OUT_MS);
  }
}
